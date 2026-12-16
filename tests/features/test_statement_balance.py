"""#874: a card's latest statement balance, entered in Update Balance.

For a card paid by statement balance, the real bill replaces the usual monthly
amount for the one payment it covers: in the Ledger and on the card.
"""
import pytest

from tests.conftest import expect_alert_and_dismiss, pin_clock, seed_state, wait_for_api

TODAY = '2026-12-15'
DECEMBER = {'statementBalance': 812.4, 'statementClosedOn': '2026-12-09'}
WILL_PAY = 'statement: $812.40 will be paid jan 5, 2027'
ASK = 'enter your new statement balance'


def _open(page, *debts, today=TODAY):
    base = {'debtType': 'creditCard', 'accountBalance': 1920, 'originalBalance': 2000, 'minimumPayment': 35,
            'interestRate': 0, 'dueDate': 5, 'category': 'Credit Card', 'accountId': 1, 'creditLimit': 9000,
            'statementDay': 9, 'balanceAsOf': TODAY, 'paymentMethod': 'statement', 'paymentAmount': 1000}
    pin_clock(page, today)
    seed_state(page, {
        'accounts': [{'id': 1, 'name': 'Checking', 'type': 'Checking', 'startingBalance': 5000}],
        'debts': [{**base, 'id': i + 1, **d} for i, d in enumerate(debts)],
    })
    _go_debts(page)


def _go_debts(page):
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.wait_for_selector('[data-liabilities-subtab="debts"].active', timeout=5000)


def _card(page, name='Visa'):
    return page.locator('#debtsList .debt-card', has_text=name).first


def _text(page, name='Visa'):
    """Lower-cased: the tile labels are upper-cased by CSS, which inner_text() applies."""
    card = _card(page, name)
    card.wait_for(timeout=10000)
    return card.inner_text().lower()


def _open_window(page, name='Visa'):
    _card(page, name).locator('[data-debt-action="update-balance"]').click()
    page.wait_for_selector('#updateBalanceModal:not(.hidden)')
    # The window focuses its first field just after opening; typing before that lands there.
    page.wait_for_selector('#updateBalanceInput:focus')


def _save(page):
    page.click('#confirmUpdateBalance')
    page.wait_for_selector('#updateBalanceModal', state='hidden')


def _saved(balance, closed):
    return lambda ds: ds[0]['statementBalance'] == balance and ds[0]['statementClosedOn'] == closed


@pytest.mark.feature
def test_entered_statement_is_saved_shown_and_in_the_ledger(app_page):
    page = app_page
    _open(page, {'name': 'Visa'})
    before = _text(page)
    assert '$1,000.00' in before and '(estimate)' in before
    assert 'will be paid' not in before and ASK not in before

    _open_window(page)
    assert page.input_value('#updateStatementInput') == ''
    hint = page.inner_text('#updateStatementHint')
    assert 'Statement from around Dec 9, 2026, paid Jan 5, 2027.' in hint
    page.fill('#updateStatementInput', '812.40')
    _save(page)
    wait_for_api(page, '/api/debts', _saved(812.4, '2026-12-09'))
    page.reload()
    _go_debts(page)
    text = _text(page)
    assert WILL_PAY in text
    assert '(estimate)' not in text and '$1,000.00' not in text

    amounts = page.evaluate('''async () => {
        const { buildProjectedAccountTransactions } = await import('/src/projectionCore.js');
        return buildProjectedAccountTransactions(window.app, 2027, 0, 2, new Date())[window.app.accounts[0].id].txs
            .filter(t => t.type === 'debt').map(t => t.originalAmount);
    }''')
    assert amounts == [-812.4, -1000]


@pytest.mark.feature
def test_saved_statement_can_be_kept_changed_and_cleared(app_page):
    page = app_page
    _open(page, {'name': 'Visa', **DECEMBER})
    _open_window(page)
    assert page.input_value('#updateStatementInput') == '812.40'
    page.fill('#updateBalanceInput', '1900')
    _save(page)
    wait_for_api(page, '/api/debts', lambda ds: ds[0]['accountBalance'] == 1900 and ds[0]['statementBalance'] == 812.4)
    assert WILL_PAY in _text(page)

    _open_window(page)
    page.fill('#updateStatementInput', '0')
    _save(page)
    wait_for_api(page, '/api/debts', _saved(0, '2026-12-09'))
    assert 'statement: nothing to pay on jan 5, 2027' in _text(page)

    _open_window(page)
    assert page.input_value('#updateStatementInput') == '0.00'
    page.fill('#updateStatementInput', '')
    _save(page)
    wait_for_api(page, '/api/debts', _saved(None, None))
    text = _text(page)
    assert '(estimate)' in text and 'nothing to pay' not in text


@pytest.mark.feature
def test_statement_survives_a_corrected_closing_day(app_page):
    page = app_page
    _open(page, {'name': 'Visa', **DECEMBER, 'statementDay': 10})
    assert WILL_PAY in _text(page)
    _open_window(page)
    assert page.input_value('#updateStatementInput') == '812.40'
    page.fill('#updateStatementInput', '')
    _save(page)
    wait_for_api(page, '/api/debts', _saved(None, None))


@pytest.mark.feature
def test_negative_statement_is_refused_and_nothing_is_saved(app_page):
    page = app_page
    _open(page, {'name': 'Visa', **DECEMBER})
    _open_window(page)
    page.fill('#updateBalanceInput', '50')
    page.fill('#updateStatementInput', '-1')
    page.click('#confirmUpdateBalance')
    expect_alert_and_dismiss(page, 'Enter a statement balance of 0 or more, or leave it empty.')
    debt = page.evaluate("async () => (await (await fetch('/api/debts')).json())[0]")
    assert debt['accountBalance'] == 1920 and debt['statementBalance'] == 812.4


@pytest.mark.feature
def test_after_the_next_close_the_card_asks_for_the_new_statement(app_page):
    page = app_page
    _open(page, {'name': 'Visa', **DECEMBER}, {'name': 'Never', 'statementBalance': None}, today='2027-01-10')
    text = _text(page)
    assert ASK in text and '(estimate)' in text and '$1,000.00' in text
    assert 'will be paid' not in text
    assert ASK not in _text(page, 'Never')

    _open_window(page)
    assert page.input_value('#updateStatementInput') == ''
    assert 'Statement from around Jan 9, 2027, paid Feb 5, 2027.' in page.inner_text('#updateStatementHint')
    # Leaving it empty keeps the old statement on record, so the card still asks.
    _save(page)
    assert ASK in _text(page)
    _open_window(page)
    page.fill('#updateStatementInput', '640')
    _save(page)
    wait_for_api(page, '/api/debts', lambda ds: any(d['statementBalance'] == 640 and d['statementClosedOn'] == '2027-01-09' for d in ds))
    assert 'statement: $640.00 will be paid feb 5, 2027' in _text(page)


@pytest.mark.feature
def test_field_only_for_a_statement_card_with_its_days(app_page):
    page = app_page
    _open(page, {'name': 'Visa'}, {'name': 'Fixed', 'paymentMethod': 'fixed'}, {'name': 'NoClose', 'statementDay': None},
          {'name': 'NoDue', 'dueDate': None})
    for name, shown in [('Visa', True), ('Fixed', False), ('NoClose', False), ('NoDue', False)]:
        _open_window(page, name)
        assert page.is_visible('#updateStatementInput') is shown, name
        page.click('#cancelUpdateBalanceBtn')
        page.wait_for_selector('#updateBalanceModal', state='hidden')
