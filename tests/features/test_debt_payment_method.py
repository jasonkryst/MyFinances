"""How each debt is paid: the minimum, a fixed amount, or the statement balance.

Projections and cash flow use what will really be paid; debt-to-income keeps the
true minimum; a card paid by statement balance is a monthly expense, so it never
pays off and stays out of the payoff plan.
"""
import pytest

from tests.conftest import (
    expect_alert_and_dismiss, open_debt_form, pin_clock, seed_state, submit_debt_form, wait_for_api,
)

NOTE_BELOW = 'Your fixed amount ($50.00) is below the minimum, so the minimum is used.'


def _state(*debts):
    base = {'debtType': 'creditCard', 'accountBalance': 1200, 'originalBalance': 1500, 'minimumPayment': 35,
            'interestRate': 20, 'dueDate': 15, 'category': 'Credit Card', 'accountId': 1}
    return {
        'accounts': [{'id': 1, 'name': 'Checking', 'type': 'Checking', 'startingBalance': 5000}],
        'incomes': [{'id': 1, 'name': 'Job', 'amount': 2000, 'frequency': 'monthly', 'firstPayDate': '2026-01-01', 'accountId': 1}],
        'debts': [{**base, 'id': i + 1, **d} for i, d in enumerate(debts)],
    }


def _go_debts(page):
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.wait_for_selector('[data-liabilities-subtab="debts"].active', timeout=5000)


def _card(page, name):
    return page.locator('#debtsList .debt-card', has_text=name).first


def _text(card):
    """Lower-cased: the tile labels are upper-cased by CSS, which inner_text() applies."""
    return card.inner_text().lower()


def _debt_id(page, name):
    return page.evaluate('n => window.app.debts.find(d => d.name === n).id', name)


def _fill(page, name, minimum='35'):
    open_debt_form(page)
    page.fill('#debtName', name)
    page.select_option('#debtType', 'creditCard')
    page.fill('#accountBalance', '1200')
    page.fill('#interestRate', '20')
    page.fill('#minimumPayment', minimum)
    page.fill('#dueDate', '15')
    page.select_option('#debtAccount', label='Checking (Checking)')


def _saved(name, method, amount):
    def check(debts):
        d = next((d for d in debts if d['name'] == name), None)
        return d and d['paymentMethod'] == method and d['paymentAmount'] == amount
    return check


@pytest.mark.feature
def test_statement_balance_saved_and_projected(app_page):
    page = app_page
    # The Ledger opens on "Around Today (±7 days)": pin the day so the card's
    # due date (the 15th) is in that window whatever day CI runs.
    pin_clock(page, '2026-12-15')
    seed_state(page, _state())
    _go_debts(page)
    _fill(page, 'Full Card')
    assert page.is_checked('#debtPayMinimum')
    assert page.is_hidden('#debtPaymentAmount')
    fieldset = page.locator('#debtPaymentMethodFieldset')
    for text in ('How you pay it', 'Statement Balance', 'Paid statement balance', 'Fixed Amount',
                 'A fixed amount at or above minimum', 'Minimum Balance', 'Minimum monthly payment amount'):
        assert text in fieldset.inner_text()
    page.check('#debtPayStatement')
    assert 'Usual monthly amount' in fieldset.inner_text()
    assert 'they will be counted twice' in fieldset.inner_text()
    page.fill('#debtPaymentAmount', '800')
    submit_debt_form(page)
    wait_for_api(page, '/api/debts', _saved('Full Card', 'statement', 800))
    page.reload()

    _go_debts(page)
    card = _text(_card(page, 'Full Card'))
    assert 'planned payment' in card and '$800.00' in card and '(estimate)' in card and '$35.00' in card
    assert 'est. payoff' not in card and 'payoff progress' not in card and 'payoff date' not in card
    assert _card(page, 'Full Card').locator('[data-be-shortcut]').count() == 0

    # The form goes back to the default for the next debt.
    open_debt_form(page)
    assert page.is_checked('#debtPayMinimum')
    assert page.is_hidden('#debtPaymentAmount')

    page.click('button[data-page="ledger"]')
    row = page.locator('#ledgerSection tr', has_text='Full Card').first
    row.wait_for(timeout=10000)
    assert '800.00' in row.inner_text()

    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="expenses"]')
    flow = page.locator('#cashFlowSummary')
    flow.get_by_text('Debt payments').first.wait_for(timeout=10000)
    assert '$800.00' in flow.inner_text()
    assert 'Debt minimums' not in flow.inner_text()

    page.click('button[data-page="health"]')
    health = page.locator('#healthSection')
    health.locator('.health-cashflow-row', has_text='Debt payments').wait_for(timeout=10000)
    assert '800.00' in health.locator('.health-cashflow-row', has_text='Debt payments').inner_text()
    dti = page.evaluate("() => document.getElementById('healthDtiGauge').closest('.health-metric-card').innerText")
    assert '1.8%' in dti and '$35.00' in dti and '$800.00' not in dti


@pytest.mark.feature
def test_fixed_amount_below_minimum_rejected(app_page):
    page = app_page
    seed_state(page, _state())
    _go_debts(page)
    _fill(page, 'Bad Card')
    page.check('#debtPayFixed')
    page.fill('#debtPaymentAmount', '20')
    page.click('#debtFormSubmit')  # submit-no-wait: rejected before any request
    error = page.locator('#debtPaymentAmountError')
    error.wait_for(state='visible', timeout=5000)
    assert error.inner_text() == 'Enter at least the minimum payment ($35.00).'
    assert page.get_attribute('#debtPaymentAmount', 'aria-invalid') == 'true'
    assert page.evaluate("() => document.activeElement.id") == 'debtPaymentAmount'
    page.fill('#debtPaymentAmount', '')
    page.click('#debtFormSubmit')  # submit-no-wait: rejected before any request
    page.wait_for_function("() => document.getElementById('debtPaymentAmountError').textContent === 'Enter an amount above 0.'")
    assert page.evaluate('() => window.app.debts.length') == 0

    page.fill('#debtPaymentAmount', '35')
    submit_debt_form(page)
    wait_for_api(page, '/api/debts', _saved('Bad Card', 'fixed', 35))


@pytest.mark.feature
def test_update_balance_raises_minimum_above_fixed(app_page):
    page = app_page
    seed_state(page, _state({'name': 'Fixed Card', 'paymentMethod': 'fixed', 'paymentAmount': 50}, {'name': 'Plain Card'}))
    _go_debts(page)
    card = _card(page, 'Fixed Card')
    assert 'planned payment' in _text(card)
    assert 'est. payoff' in _text(card) and '(minimums)' not in _text(card)
    plain = _text(_card(page, 'Plain Card'))
    assert 'planned payment' not in plain and 'est. payoff (minimums)' in plain

    card.locator('[data-debt-action="update-balance"]').click()
    page.wait_for_selector('#updateBalanceModal:not(.hidden)')
    assert page.input_value('#updatePaymentAmountInput') == '50.00'
    page.fill('#updateMinPaymentInput', '60')
    page.click('#confirmUpdateBalance')
    page.wait_for_selector('#updateBalanceModal', state='hidden')
    wait_for_api(page, '/api/debts', lambda ds: any(d['minimumPayment'] == 60 and d['paymentAmount'] == 50 for d in ds))
    text = _text(_card(page, 'Fixed Card'))
    assert '$60.00' in text and NOTE_BELOW.lower() in text

    # The monthly routine can correct the amount in the same window.
    _card(page, 'Fixed Card').locator('[data-debt-action="update-balance"]').click()
    page.wait_for_selector('#updateBalanceModal:not(.hidden)')
    page.fill('#updatePaymentAmountInput', '90')
    page.click('#confirmUpdateBalance')
    wait_for_api(page, '/api/debts', _saved('Fixed Card', 'fixed', 90))
    assert NOTE_BELOW.lower() not in _text(_card(page, 'Fixed Card'))

    _card(page, 'Plain Card').locator('[data-debt-action="update-balance"]').click()
    page.wait_for_selector('#updateBalanceModal:not(.hidden)')
    assert page.is_hidden('#updatePaymentAmountInput')


@pytest.mark.feature
def test_switch_back_to_minimum_clears_amount(app_page):
    page = app_page
    seed_state(page, _state({'name': 'Fixed Card', 'paymentMethod': 'fixed', 'paymentAmount': 150}))
    _go_debts(page)
    debt_id = _debt_id(page, 'Fixed Card')
    method, amount = f'#inline-payment-method-{debt_id}', f'#inline-payment-amount-{debt_id}'
    _card(page, 'Fixed Card').locator('[data-debt-action="edit"]').click()
    page.wait_for_selector(method)
    assert page.input_value(method) == 'fixed' and page.input_value(amount) == '150'

    # A bad amount is refused before anything else in the editor is applied.
    page.fill(f'#inline-balance-{debt_id}', '1')
    page.fill(amount, '10')
    page.click('[data-debt-action="save-inline"]')
    expect_alert_and_dismiss(page, 'Enter at least the minimum payment ($35.00).')
    assert page.evaluate('() => window.app.debts[0].accountBalance') == 1200

    page.select_option(method, 'minimum')
    assert page.is_hidden(amount)
    page.click('[data-debt-action="save-inline"]')
    wait_for_api(page, '/api/debts', _saved('Fixed Card', 'minimum', None))
    assert 'planned payment' not in _text(_card(page, 'Fixed Card'))


@pytest.mark.feature
def test_zero_balance_statement_card_is_not_paid_off(app_page):
    page = app_page
    seed_state(page, _state({'name': 'Full Card', 'accountBalance': 0, 'paymentMethod': 'statement', 'paymentAmount': 800}))
    _go_debts(page)
    card = _card(page, 'Full Card')
    assert '$800.00' in card.inner_text()
    assert card.locator('.debt-paid-off-btn').count() == 0


@pytest.mark.feature
def test_all_statement_debts_plan_message(app_page):
    page = app_page
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    seed_state(page, _state({'name': 'Full Card', 'paymentMethod': 'statement', 'paymentAmount': 800}))
    page.click('button[data-page="health"]')
    timeline = page.locator('#healthSection .health-metric-card[data-card-nav="strategy"]').first
    timeline.get_by_text('Your active debts are all paid by statement balance, so there is nothing to pay off.').wait_for(timeout=10000)
    assert 'Unable to calculate' not in timeline.inner_text()
    page.click('button[data-page="strategy"]')
    page.fill('#monthlyPayment', '300')
    page.click('#calculateBtn')
    expect_alert_and_dismiss(page, 'Every active debt is paid by statement balance, so there is nothing to plan.')
    assert errors == []


@pytest.mark.feature
def test_archived_statement_card_leaves_the_budget(app_page):
    page = app_page
    seed_state(page, _state(
        {'name': 'Closed Card', 'paymentMethod': 'statement', 'paymentAmount': 800, 'archived': True}, {'name': 'Open Card'}))
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="expenses"]')
    flow = page.locator('#cashFlowSummary')
    flow.get_by_text('Debt payments').first.wait_for(timeout=10000)
    text = flow.inner_text()
    assert 'Open Card' in text and '$35.00' in text
    assert 'Closed Card' not in text and '$800.00' not in text and '$835.00' not in text


@pytest.mark.feature
def test_inline_editor_explains_each_method(app_page):
    page = app_page
    seed_state(page, _state({'name': 'Plain Card'}))
    _go_debts(page)
    debt_id = _debt_id(page, 'Plain Card')
    card = _card(page, 'Plain Card')
    card.locator('[data-debt-action="edit"]').click()
    method = f'#inline-payment-method-{debt_id}'
    page.wait_for_selector(method)
    editor = page.locator('#debtsList .debt-card').first
    assert 'Minimum monthly payment amount' in editor.inner_text()
    page.select_option(method, 'fixed')
    assert 'A fixed amount at or above minimum' in editor.inner_text()
    assert 'Fixed monthly amount' in editor.inner_text()
    assert 'counted twice' not in editor.inner_text()
    page.select_option(method, 'statement')
    assert 'Usual monthly amount' in editor.inner_text()
    assert 'they will be counted twice' in editor.inner_text()
    assert 'Fixed monthly amount' not in editor.inner_text()


@pytest.mark.feature
def test_plan_leaves_statement_cards_out_and_says_so(app_page):
    page = app_page
    seed_state(page, _state(
        {'name': 'Full Card', 'paymentMethod': 'statement', 'paymentAmount': 800},
        {'name': 'Fixed Card', 'paymentMethod': 'fixed', 'paymentAmount': 150}))
    page.click('button[data-page="strategy"]')
    page.fill('#monthlyPayment', '150')
    page.click('#calculateBtn')
    page.wait_for_function('() => !!window.app.lastPaymentPlan')
    names = page.evaluate('() => [...new Set(window.app.lastPaymentPlan.flatMap(m => m.payments.map(p => p.debtName)))]')
    assert names == ['Fixed Card']
    page.wait_for_selector('#totalDebtLoanNote:not(.hidden)')
    assert page.inner_text('#totalDebtLoanNote') == '1 card paid by statement balance is not in this plan.'


def _calculate(page, amount):
    page.click('button[data-page="strategy"]')
    page.fill('#monthlyPayment', amount)
    page.click('#calculateBtn')


def _save_method(page, name, method, amount):
    """Change how a debt is paid in the inline editor."""
    _go_debts(page)
    debt_id = _debt_id(page, name)
    _card(page, name).locator('[data-debt-action="edit"]').click()
    page.select_option(f'#inline-payment-method-{debt_id}', method)
    page.fill(f'#inline-payment-amount-{debt_id}', amount)
    page.click('[data-debt-action="save-inline"]')
    wait_for_api(page, '/api/debts', _saved(name, method, float(amount)))


@pytest.mark.feature
def test_plan_note_follows_the_plan_on_screen(app_page):
    page = app_page
    seed_state(page, _state({'name': 'First Card'}, {'name': 'Second Card'}))
    _calculate(page, '300')
    page.wait_for_selector('#resultsSection.visible')
    _save_method(page, 'First Card', 'statement', '800')
    page.click('button[data-page="strategy"]')
    page.wait_for_selector('#planStaleWarning', state='visible')
    # The plan shown still pays both cards. Await a redraw: the page draws it after a lazy import.
    page.evaluate('() => window.app.displayPaymentPlan()')
    assert page.is_hidden('#totalDebtLoanNote')
    page.click('#planStaleRecalcBtn')
    page.wait_for_selector('#totalDebtLoanNote:not(.hidden)')
    assert page.inner_text('#totalDebtLoanNote') == '1 card paid by statement balance is not in this plan.'


@pytest.mark.feature
def test_old_plan_is_cleared_when_nothing_is_left_to_plan(app_page):
    page = app_page
    seed_state(page, _state({'name': 'Only Card'}))
    _calculate(page, '300')
    page.wait_for_selector('#resultsSection.visible')
    _save_method(page, 'Only Card', 'statement', '800')
    page.click('button[data-page="strategy"]')
    page.click('#planStaleRecalcBtn')
    expect_alert_and_dismiss(page, 'Every active debt is paid by statement balance, so there is nothing to plan.')
    assert page.is_hidden('#resultsSection') and page.is_hidden('#planStaleWarning')
    assert page.evaluate('() => window.app.lastPaymentPlan === null && window.app.lastSummary === null')


@pytest.mark.feature
def test_payoff_warnings_name_the_planned_payment(app_page):
    page = app_page
    big = {'accountBalance': 10000, 'originalBalance': 10000, 'interestRate': 24}
    seed_state(page, _state(
        {**big, 'name': 'Fixed Sinking', 'paymentMethod': 'fixed', 'paymentAmount': 100},
        {**big, 'name': 'Fixed Slow', 'paymentMethod': 'fixed', 'paymentAmount': 220},
        {**big, 'name': 'Minimum Sinking', 'minimumPayment': 100},
        {**big, 'name': 'Minimum Slow', 'minimumPayment': 220}))
    _go_debts(page)

    def title(name):
        return _card(page, name).locator('.neg-amort-badge').get_attribute('title')

    def badge(name):
        return _card(page, name).locator('.debt-min-trap-badge').inner_text()

    assert title('Fixed Sinking').startswith('Your planned payment barely covers interest')
    assert title('Minimum Sinking').startswith('Your minimum payment barely covers interest')
    assert 'Slow payoff' in badge('Fixed Slow')
    assert 'Min. payment trap' in badge('Minimum Slow')


@pytest.mark.feature
def test_statement_card_has_no_interest_estimate_or_promo_payoff(app_page):
    page = app_page
    promo = {'promoRate': 0, 'promoEndDate': '2099-06-30', 'debtStartDate': '2025-01-01'}
    seed_state(page, _state(
        {**promo, 'name': 'Full Card', 'paymentMethod': 'statement', 'paymentAmount': 800}, {**promo, 'name': 'Plain Card'}))
    _go_debts(page)
    plain, full = _text(_card(page, 'Plain Card')), _text(_card(page, 'Full Card'))
    for text in ('est. interest paid to date', 'to clear it before the promo ends'):
        assert text in plain
        assert text not in full
    assert '0% until jun 2099' in full


@pytest.mark.feature
def test_unrelated_edit_saves_while_fixed_amount_is_below_the_minimum(app_page):
    page = app_page
    seed_state(page, _state({'name': 'Fixed Card', 'paymentMethod': 'fixed', 'paymentAmount': 50, 'minimumPayment': 60}))
    _go_debts(page)
    debt_id = _debt_id(page, 'Fixed Card')
    _card(page, 'Fixed Card').locator('[data-debt-action="edit"]').click()
    page.fill(f'#inline-notes-{debt_id}', 'Call the bank')
    page.click('[data-debt-action="save-inline"]')
    wait_for_api(page, '/api/debts', lambda ds: any(
        d['notes'] == 'Call the bank' and d['paymentMethod'] == 'fixed' and d['paymentAmount'] == 50 for d in ds))

    # Touching the amount or the minimum still asks for enough.
    for field, value, least in (('payment-amount', '55', '60.00'), ('min', '70', '70.00')):
        _card(page, 'Fixed Card').locator('[data-debt-action="edit"]').click()
        page.fill(f'#inline-{field}-{debt_id}', value)
        page.click('[data-debt-action="save-inline"]')
        expect_alert_and_dismiss(page, f'Enter at least the minimum payment (${least}).')
        page.click('[data-debt-action="cancel-inline"]')


@pytest.mark.feature
def test_payment_method_phone_and_keyboard(app_page):
    page = app_page
    seed_state(page, _state())
    page.set_viewport_size({'width': 375, 'height': 800})
    page.evaluate("() => window.app.switchPage('liabilities')")
    page.click('[data-liabilities-subtab="debts"]')
    open_debt_form(page)
    page.select_option('#debtType', 'creditCard')
    heights = page.eval_on_selector_all('#debtPaymentMethodFieldset .debt-pay-option', 'els => els.map(e => e.getBoundingClientRect().height)')
    assert len(heights) == 3 and min(heights) >= 44
    page.focus('#debtPayMinimum')
    page.keyboard.press('ArrowDown')
    assert page.is_checked('#debtPayFixed')
    assert page.is_visible('#debtPaymentAmount')
    assert page.locator('label[for="debtPaymentAmount"]').inner_text().startswith('Fixed monthly amount')
    page.keyboard.press('ArrowDown')
    assert page.is_checked('#debtPayStatement')
    assert page.evaluate('() => document.documentElement.scrollWidth <= window.innerWidth')

    # A 401(k) loan or fixed-amount debt has no method of its own.
    for kind in ('fixedAmount', 'retirementLoan'):
        page.select_option('#debtType', kind)
        assert page.is_hidden('#debtPaymentMethodFieldset')
