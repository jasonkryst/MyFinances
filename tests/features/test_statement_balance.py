"""#874, #880: a card's statement balances, entered in Update Balance and kept in Balance History.

For a card paid by statement balance, the real bill replaces the usual monthly
amount for the one payment it covers: in the Ledger and on the card.
"""
import pytest

from tests.conftest import assert_no_errors, expect_alert_and_dismiss, pin_clock, seed_state, wait_for_api

TODAY = '2026-12-15'
DECEMBER = {'statements': [{'balance': 812.4, 'closedOn': '2026-12-09'}]}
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
    return lambda ds: {'balance': balance, 'closedOn': closed} in ds[0]['statements']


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
    wait_for_api(page, '/api/debts', lambda ds: ds[0]['accountBalance'] == 1900 and ds[0]['statements'] == DECEMBER['statements'])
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
    wait_for_api(page, '/api/debts', lambda ds: ds[0]['statements'] == [])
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
    wait_for_api(page, '/api/debts', lambda ds: ds[0]['statements'] == [])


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
    assert debt['accountBalance'] == 1920 and debt['statements'] == DECEMBER['statements']


@pytest.mark.feature
def test_after_the_next_close_the_card_asks_for_the_new_statement(app_page):
    page = app_page
    _open(page, {'name': 'Visa', **DECEMBER}, {'name': 'Never'}, today='2027-01-10')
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
    wait_for_api(page, '/api/debts', lambda ds: any(d['statements'] == [*DECEMBER['statements'], {'balance': 640, 'closedOn': '2027-01-09'}] for d in ds))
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


# ── Statement history (#880) ──────────────────────────────────────────────────

BILLS = [{'balance': 600, 'closedOn': '2026-10-09'}, {'balance': 900.5, 'closedOn': '2026-11-09'}, {'balance': 812.4, 'closedOn': '2026-12-09'}]


def _open_history(page, name='Visa'):
    _card(page, name).locator('[data-debt-action="history"]').click()
    page.wait_for_selector('#balanceHistoryModal:not(.hidden)')


def _rows(page):
    """[[closing date, balance, due date]] as shown, newest first."""
    return page.evaluate("""() => [...document.querySelectorAll('#statementHistoryRows tr')]
        .map(tr => [...tr.cells].slice(0, 3).map(td => td.textContent))""")


@pytest.mark.feature
def test_history_lists_every_statement_and_past_payments_keep_theirs(app_page):
    page = app_page
    _open(page, {'name': 'Visa', 'statements': BILLS})
    _open_history(page)
    assert _rows(page) == [
        ['Dec 9, 2026', '$812.40', 'Jan 5, 2027'], ['Nov 9, 2026', '$900.50', 'Dec 5, 2026'], ['Oct 9, 2026', '$600.00', 'Nov 5, 2026']]
    assert page.is_visible('#statementHistoryChart')
    assert page.locator('#statementHistoryChart-sr-table tbody tr').count() == 3
    amounts = page.evaluate("""async () => {
        const { buildProjectedAccountTransactions } = await import('/src/projectionCore.js');
        return buildProjectedAccountTransactions(window.app, 2026, 9, 5, new Date())[window.app.accounts[0].id].txs
            .filter(t => t.type === 'debt').map(t => t.originalAmount);
    }""")
    assert amounts == [-1000, -600, -900.5, -812.4, -1000]
    assert_no_errors(page)


@pytest.mark.feature
def test_a_statement_can_be_corrected_and_deleted(app_page):
    page = app_page
    _open(page, {'name': 'Visa', 'statements': BILLS})
    _open_history(page)
    page.get_by_role('button', name='Edit statement from Dec 9, 2026').click()
    row = page.locator('#statementHistoryRows tr').first
    balance, closed = row.get_by_label('Statement balance'), row.get_by_label('Closing date')
    for value, message in [('-1', 'Enter a statement balance of 0 or more.'), ('', 'Enter a statement balance of 0 or more.')]:
        balance.fill(value)
        row.get_by_role('button', name='Save').click()
        assert page.inner_text('#statementHistoryError') == message
    balance.fill('820')
    closed.fill('2026-11-09')
    row.get_by_role('button', name='Save').click()
    assert page.inner_text('#statementHistoryError') == 'This bill is already in the list.'
    closed.fill('2026-12-08')
    row.get_by_role('button', name='Save').click()
    wait_for_api(page, '/api/debts', lambda ds: ds[0]['statements'] == [*BILLS[:2], {'balance': 820, 'closedOn': '2026-12-08'}])
    assert _rows(page)[0] == ['Dec 8, 2026', '$820.00', 'Jan 5, 2027']
    assert 'statement: $820.00 will be paid jan 5, 2027' in _text(page)

    page.get_by_role('button', name='Delete statement from Oct 9, 2026').click()
    assert len(_rows(page)) == 3, 'the first press only asks'
    page.get_by_role('button', name='Confirm delete statement from Oct 9, 2026').click()
    wait_for_api(page, '/api/debts', lambda ds: len(ds[0]['statements']) == 2)
    assert len(_rows(page)) == 2 and not page.is_visible('#statementAverage')

    page.keyboard.press('Escape')
    page.wait_for_selector('#balanceHistoryModal', state='hidden')
    assert page.evaluate("() => document.activeElement.dataset.debtAction") == 'history', 'focus returns to the redrawn card'


@pytest.mark.feature
def test_the_average_is_used_only_when_accepted(app_page):
    page = app_page
    _open(page, {'name': 'Visa', 'statements': BILLS})
    _open_history(page)
    assert page.inner_text('#statementAverageText') == 'Your last 3 statements average $770.97.'
    assert page.evaluate("async () => (await (await fetch('/api/debts')).json())[0].paymentAmount") == 1000
    page.click('#useStatementAverage')
    wait_for_api(page, '/api/debts', lambda ds: ds[0]['paymentAmount'] == 770.97)
    assert not page.is_visible('#useStatementAverage'), 'nothing left to apply'
    page.reload()
    _go_debts(page)
    assert page.evaluate("() => window.app.debts[0].paymentAmount") == 770.97


@pytest.mark.feature
def test_statements_show_only_for_a_card_paid_by_them(app_page):
    page = app_page
    _open(page, {'name': 'Visa'}, {'name': 'Fixed', 'paymentMethod': 'fixed', 'statements': BILLS})
    _open_history(page)
    assert 'No statements yet.' in page.inner_text('#statementHistory')
    for hidden in ('#statementHistoryTable', '#statementHistoryChart', '#statementAverage'):
        assert not page.is_visible(hidden), hidden
    page.click('#balanceHistoryCloseBtn')
    _open_history(page, 'Fixed')
    assert not page.is_visible('#statementHistory')
    page.click('#balanceHistoryCloseBtn')
    page.evaluate("() => window.app.showBalanceHistoryModal({ kind: 'account', id: window.app.accounts[0].id })")
    assert not page.is_visible('#statementHistory')
    debts = page.evaluate("async () => (await (await fetch('/api/debts')).json())")
    assert next(d for d in debts if d['name'] == 'Fixed')['statements'] == BILLS, 'kept for when the method changes back'


@pytest.mark.feature
def test_statement_controls_are_big_enough_to_tap_on_a_phone(app_page):
    page = app_page
    _open(page, {'name': 'Visa', 'statements': BILLS})
    page.set_viewport_size({'width': 390, 'height': 844})
    page.evaluate("() => window.app.showBalanceHistoryModal({ kind: 'debt', id: window.app.debts[0].id })")
    page.get_by_role('button', name='Edit statement from Dec 9, 2026').click()
    small = page.evaluate("""() => [...document.querySelectorAll('#statementHistory button, #statementHistory input')]
        .map(el => [el.textContent || el.type, el.getBoundingClientRect()]).filter(([, r]) => r.width < 44 || r.height < 44).map(([name]) => name)""")
    assert small == []
    fits = page.evaluate("() => { const m = document.querySelector('#balanceHistoryModal .modal-content'); return m.scrollWidth <= m.clientWidth; }")
    assert fits, 'the window scrolls sideways'
