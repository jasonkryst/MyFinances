"""#873: a card's statement closing day.

The card says when the statement closes, what to pay before then to report 30%
of the limit or less, and when today's purchases are due. Planned payments count
first, so nobody is asked for a payment that is already on its way.
"""
import pytest

from tests.conftest import (
    expect_alert_and_dismiss, open_debt_form, pin_clock, seed_state, submit_debt_form, wait_for_api,
)

TODAY = '2026-12-15'
PAY_420 = 'Pay about $420.00 more by around Jan 9, 2027 to report 30% or less'
PURCHASES = 'Purchases made today are due around Feb 5, 2027'


def _state(*debts):
    base = {'debtType': 'creditCard', 'accountBalance': 1920, 'originalBalance': 2000, 'minimumPayment': 0,
            'interestRate': 0, 'dueDate': 5, 'category': 'Credit Card', 'accountId': 1,
            'creditLimit': 5000, 'statementDay': 9, 'balanceAsOf': TODAY}
    return {
        'accounts': [{'id': 1, 'name': 'Checking', 'type': 'Checking', 'startingBalance': 5000}],
        'debts': [{**base, 'id': i + 1, **d} for i, d in enumerate(debts)],
    }


def _open(page, *debts):
    pin_clock(page, TODAY)
    seed_state(page, _state(*debts))
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.wait_for_selector('[data-liabilities-subtab="debts"].active', timeout=5000)


def _card(page, name):
    return page.locator('#debtsList .debt-card', has_text=name).first


def _text(card):
    """Lower-cased: the tile labels are upper-cased by CSS, which inner_text() applies."""
    return card.inner_text().lower()


def _saved(name, day):
    return lambda debts: any(d['name'] == name and d['statementDay'] == day for d in debts)


def _fill(page, name, day):
    open_debt_form(page)
    page.fill('#debtName', name)
    page.select_option('#debtType', 'creditCard')
    page.fill('#accountBalance', '1920')
    page.fill('#interestRate', '0')
    page.fill('#minimumPayment', '0')
    page.fill('#dueDate', '5')
    page.fill('#creditLimit', '5000')
    page.fill('#debtStatementDay', day)


@pytest.mark.feature
def test_closing_day_saved_and_shown(app_page):
    page = app_page
    _open(page)
    _fill(page, 'Visa', '9')
    submit_debt_form(page)
    wait_for_api(page, '/api/debts', _saved('Visa', 9))
    page.reload()
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    _card(page, 'Visa').wait_for(timeout=10000)
    text = _text(_card(page, 'Visa'))
    assert 'statement closes' in text and '~jan 9, 2027' in text
    assert PAY_420.lower() in text and PURCHASES.lower() in text
    assert 'based on your balance' not in text


@pytest.mark.feature
def test_bad_closing_day_is_refused_in_the_form(app_page):
    page = app_page
    _open(page)
    _fill(page, 'Visa', '32')
    for bad in ('32', '2.5', '0'):
        page.fill('#debtStatementDay', bad)
        page.click('#debtFormSubmit')  # submit-no-wait: rejected before any request
        error = page.locator('#debtStatementDayError')
        error.wait_for(state='visible', timeout=5000)
        assert error.inner_text() == 'Enter a day from 1 to 31, or leave it empty.'
        assert page.get_attribute('#debtStatementDay', 'aria-invalid') == 'true'
        assert page.evaluate('() => document.activeElement.id') == 'debtStatementDay'
    assert page.evaluate('() => window.app.debts.length') == 0
    page.fill('#debtStatementDay', '31')
    submit_debt_form(page)
    wait_for_api(page, '/api/debts', _saved('Visa', 31))


@pytest.mark.feature
def test_inline_editor_changes_and_clears_the_day(app_page):
    page = app_page
    _open(page, {'name': 'Visa'})
    debt_id = page.evaluate('() => window.app.debts[0].id')
    field = f'#inline-statement-day-{debt_id}'

    def edit(value):
        _card(page, 'Visa').locator('[data-debt-action="edit"]').click()
        page.wait_for_selector(field)
        page.fill(field, value)

    edit('20')
    page.click('[data-debt-action="save-inline"]')
    wait_for_api(page, '/api/debts', _saved('Visa', 20))
    assert '~dec 20, 2026' in _text(_card(page, 'Visa'))

    # A bad day is refused before anything else in the editor is applied.
    edit('45')
    page.fill(f'#inline-balance-{debt_id}', '1')
    page.click('[data-debt-action="save-inline"]')
    expect_alert_and_dismiss(page, 'Enter a day from 1 to 31, or leave it empty.')
    assert page.evaluate('() => window.app.debts[0].accountBalance') == 1920
    page.fill(f'#inline-balance-{debt_id}', '1920')
    page.fill(field, '')
    page.click('[data-debt-action="save-inline"]')
    wait_for_api(page, '/api/debts', _saved('Visa', None))
    assert 'statement closes' not in _text(_card(page, 'Visa'))


@pytest.mark.feature
def test_hint_follows_the_planned_payment_balance_date_and_limit(app_page):
    page = app_page
    _open(
        page,
        {'name': 'Covered', 'paymentMethod': 'statement', 'paymentAmount': 1000},
        {'name': 'Stale', 'balanceAsOf': '2026-12-01'},
        {'name': 'Unlimited', 'creditLimit': None},
        {'name': 'Dayless', 'statementDay': None},
        {'name': 'Aging', 'balanceAsOf': '2026-09-01', 'paymentMethod': 'fixed', 'paymentAmount': 200},
    )
    aging = _text(_card(page, 'Aging'))
    assert ('your planned payments since sep 1, 2026 should bring this card to 30% or less before it closes, '
            'not counting newer purchases') in aging
    assert 'your planned payment brings' not in aging and 'based on your balance' not in aging

    covered = _text(_card(page, 'Covered'))
    assert 'your planned payment brings this card to 30% or less before it closes' in covered
    assert 'pay about' not in covered

    stale = _text(_card(page, 'Stale'))
    assert PAY_420.lower() in stale and 'based on your balance from dec 1, 2026' in stale

    unlimited = _text(_card(page, 'Unlimited'))
    assert '~jan 9, 2027' in unlimited and PURCHASES.lower() in unlimited
    assert 'pay about' not in unlimited

    dayless = _text(_card(page, 'Dayless'))
    assert 'statement closes' not in dayless and 'pay about' not in dayless and 'purchases made' not in dayless


@pytest.mark.feature
def test_adding_a_day_does_not_make_an_old_balance_look_current(app_page):
    page = app_page
    old = {'balanceAsOf': None, 'updatedAt': '2026-11-20'}
    _open(page, {'name': 'Visa', 'statementDay': None, **old}, {'name': 'Closed', 'archived': True, **old})
    debt_id = page.evaluate("() => window.app.debts.find(d => d.name === 'Visa').id")
    _card(page, 'Visa').locator('[data-debt-action="edit"]').click()
    page.wait_for_selector(f'#inline-statement-day-{debt_id}')
    page.fill(f'#inline-statement-day-{debt_id}', '9')
    page.click('[data-debt-action="save-inline"]')
    wait_for_api(page, '/api/debts', lambda ds: any(d['id'] == debt_id and d['statementDay'] == 9 and d['balanceAsOf'] == '2026-11-20' for d in ds))
    assert 'based on your balance from nov 20, 2026' in _text(_card(page, 'Visa'))

    # Bringing a card back from the archive changes the last-updated date too.
    other = page.evaluate("() => window.app.debts.find(d => d.name === 'Closed').id")
    page.evaluate('id => window.app.unarchiveDebt(id)', other)
    wait_for_api(page, '/api/debts', lambda ds: any(d['id'] == other and not d['archived'] and d['balanceAsOf'] == '2026-11-20' for d in ds))


@pytest.mark.feature
def test_health_breakdown_shows_the_same_hint(app_page):
    page = app_page
    _open(page, {'name': 'Visa'}, {'name': 'Fine', 'accountBalance': 100})
    page.click('button[data-page="health"]')
    page.click('#healthCardUtilToggle')
    detail = page.locator('#healthCardUtilDetail')
    detail.wait_for(state='visible', timeout=5000)
    assert PAY_420 in detail.locator('.health-card-util-row', has_text='Visa').inner_text()
    assert 'Pay about' not in detail.locator('.health-card-util-row', has_text='Fine').inner_text()


@pytest.mark.feature
def test_reminder_message(app_page):
    page = app_page
    _open(page, {'name': 'Visa', 'statementDay': 18})
    message = page.evaluate("""async () => {
        const nc = await import('/src/notificationsCenter.js');
        return nc.notificationMessage('statementClosing', { name: 'Visa', closeDate: '2026-12-18', daysUntil: 3, amount: 420 });
    }""")
    assert message == 'Visa: the statement closes around Dec 18, 2026. Pay about $420.00 more by then to report 30% or less of the limit.'


@pytest.mark.feature
def test_closing_day_field_on_a_phone_and_by_debt_type(app_page):
    page = app_page
    _open(page, {'name': 'Visa', 'balanceAsOf': '2026-12-01'})
    page.set_viewport_size({'width': 375, 'height': 800})
    assert page.evaluate('() => document.documentElement.scrollWidth <= window.innerWidth')
    open_debt_form(page)
    page.select_option('#debtType', 'creditCard')
    box = page.locator('#debtStatementDay').bounding_box()
    assert box['height'] >= 44
    assert page.locator('label[for="debtStatementDay"]').inner_text() == 'Statement closing day (credit cards, optional)'
    assert page.evaluate('() => document.documentElement.scrollWidth <= window.innerWidth')
    for kind in ('fixedAmount', 'retirementLoan'):
        page.select_option('#debtType', kind)
        assert page.is_hidden('#debtStatementDay')
