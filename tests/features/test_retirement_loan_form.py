#!/usr/bin/env python3
"""
The 401(k) loan's user interface (401(k) loans / account ownership project,
Task 11): the debt form's loan section, the card and its warnings, the inline
editor, the "raise this income" prompt and the account guards.
"""
from datetime import date, timedelta

import pytest

from tests.conftest import open_debt_form, pin_clock, seed_state, submit_debt_form, wait_for_api, wait_for_app_ready

ALEX, SAM = 801, 802  # file ids: the import remaps them to server ids
LOAN = 'Work Loan'
PINNED = '2026-01-14'
ALEX_401K = 'Alex 401k (Alex)'
ALEX_PAY = 'Alex Pay (Alex)'
SAM_PAY = 'Sam Pay (Sam)'
NOTE = "If the pay entered for this income already excludes the loan repayment, don't also add it here."


def _state(loan=None, income_person=ALEX, extra_incomes=None):
    state = {
        'persons': [{'id': ALEX, 'name': 'Alex'}, {'id': SAM, 'name': 'Sam'}],
        'accounts': [
            {'id': 1, 'name': 'Checking', 'type': 'Checking', 'startingBalance': 5000},
            {'id': 2, 'name': 'Alex 401k', 'type': 'Retirement', 'retirementSubtype': '401k',
             'startingBalance': 50000, 'personIds': [ALEX]},
            {'id': 3, 'name': 'Sam 401k', 'type': 'Retirement', 'retirementSubtype': '401k',
             'startingBalance': 20000, 'personIds': [SAM]},
        ],
        'incomes': [
            {'id': 1, 'name': 'Alex Pay', 'amount': 2000, 'frequency': 'biweekly', 'firstPayDate': '2026-01-02',
             'accountId': 1, 'personId': income_person, 'retirementAccountId': 2},
            {'id': 2, 'name': 'Sam Pay', 'amount': 1500, 'frequency': 'monthly', 'firstPayDate': '2026-01-15',
             'accountId': 1, 'personId': SAM, 'retirementAccountId': 3},
        ] + (extra_incomes or []),
        'debts': [],
    }
    if loan is not None:
        base = {'id': 10, 'name': LOAN, 'debtType': 'retirementLoan', 'accountBalance': 2600,
                'originalBalance': 2600, 'interestRate': 0, 'debtStartDate': '2026-01-01', 'category': 'Loan',
                'retirementAccountId': 2, 'incomeId': 1, 'loanPayments': 26, 'paycheckPayment': 100,
                'personIds': [ALEX]}
        base.update(loan)
        state['debts'] = [base]
    return state


def _open_debts(page):
    page.evaluate("() => window.app.switchPage('liabilities')")
    page.wait_for_selector('#liabilitiesSection.active', timeout=5000)
    page.wait_for_selector('#debtsList', timeout=5000)


def _fill_loan(page, account=ALEX_401K, income=ALEX_PAY, amount='10000', rate='8', payments='130', start='2026-01-01'):
    open_debt_form(page)
    page.fill('#debtName', LOAN)
    page.select_option('#debtType', 'retirementLoan')
    page.wait_for_selector('#retirementLoanFields:not(.hidden)', timeout=5000)
    page.select_option('#loanAccount', label=account)
    page.select_option('#loanIncome', label=income)
    page.fill('#accountBalance', amount)
    page.fill('#interestRate', rate)
    page.fill('#loanPayments', payments)
    page.fill('#debtStartDate', start)


def _fmt(page, iso):
    """The app's own short-date text for an ISO date."""
    return page.evaluate("async (d) => (await import('/src/utils.js')).formatShortDate(d)", iso)


def _installment(page, principal, rate, payments, per_year):
    return page.evaluate(
        "async ([a, b, c, d]) => (await import('/src/retirementLoan.js')).computeInstallment(a, b, c, d)",
        [principal, rate, payments, per_year])


def _money(amount):
    return f"${amount:,.2f}"


def _loan_card(page):
    return page.locator('#debtsList .debt-card').filter(has_text=LOAN)


@pytest.mark.feature
def test_form_shows_the_calculated_payment_and_the_payoff_dates_and_saves(app_page):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, PINNED)
    _open_debts(page)
    _fill_loan(page)

    expected = _installment(page, 10000, 8, 130, 26)
    assert expected > 0
    assert _money(expected) in page.inner_text('#loanComputed')
    summary = page.inner_text('#loanSummary')
    first = date(2026, 1, 2)
    last = first + timedelta(days=14 * 129)
    assert _fmt(page, first.isoformat()) in summary
    assert _fmt(page, last.isoformat()) in summary
    assert 'Total interest' in summary

    submit_debt_form(page)
    page.wait_for_function("() => window.app.debts.some(d => d.debtType === 'retirementLoan')")
    saved = page.evaluate("() => window.app.debts.find(d => d.debtType === 'retirementLoan')")
    assert abs(saved['paycheckPayment'] - expected) < 0.005
    assert saved['loanPayments'] == 130
    # Started 2026-01-01 and entered on 2026-01-14: the first paycheck (Jan 2) is already made, so the
    # balance starts from what the schedule still leaves; the principal stays the amount borrowed.
    first_row = page.evaluate(
        "async (pay) => (await import('/src/retirementLoan.js')).buildLoanScheduleWithPayment(10000, 8, 130, 26, pay)[0].balance",
        saved['paycheckPayment'])
    assert saved['accountBalance'] == first_row and saved['originalBalance'] == 10000
    assert saved['debtStartDate'] == '2026-01-01'
    alex_id = page.evaluate("() => window.app.persons.find(p => p.name === 'Alex').id")
    assert saved['personIds'] == [alex_id]
    wait_for_api(page, '/api/debts', lambda rows: any(r['debtType'] == 'retirementLoan' and r['loanPayments'] == 130 for r in rows))

    card = _loan_card(page)
    card.wait_for(timeout=5000)
    text = card.inner_text()
    assert '401(k) loan' in text.lower()
    assert _money(saved['paycheckPayment']) in text and 'per paycheck' in text
    assert '130 paychecks' in text or 'paychecks' in text
    assert _fmt(page, last.isoformat()) in text
    assert 'Alex' in text


@pytest.mark.feature
def test_the_loan_appears_on_its_owners_people_card_with_the_badge(app_page):
    page = app_page
    seed_state(page, _state(loan={}))
    page.evaluate("window.app.switchPage('people')")
    page.wait_for_selector('#peopleSection.active', timeout=5000)
    page.wait_for_selector('#peopleList .income-card', timeout=5000)
    alex = page.locator('#peopleList .income-card').filter(has=page.locator('.income-card-name', has_text='Alex'))
    link = alex.locator('.person-link-btn', has_text=LOAN)
    assert link.count() == 1
    assert '401(k) loan' in link.text_content()
    sam = page.locator('#peopleList .income-card').filter(has=page.locator('.income-card-name', has_text='Sam'))
    assert sam.locator('.person-link-btn', has_text=LOAN).count() == 0


@pytest.mark.feature
def test_loan_form_hides_the_credit_card_controls_and_restores_them(app_page):
    page = app_page
    seed_state(page, _state())
    _open_debts(page)
    open_debt_form(page)
    page.select_option('#debtType', 'retirementLoan')
    page.wait_for_selector('#retirementLoanFields:not(.hidden)', timeout=5000)
    for sel in ['#creditLimit', '#debtPromoRate', '#dueDate', '#minimumPayment', '#debtWeekendRule', '#debtAccount', '#debtNextPaymentDue']:
        assert not page.locator(sel).is_visible(), sel
    for sel in ['#loanAccount', '#loanIncome', '#accountBalance', '#interestRate', '#loanPayments', '#loanInstallment', '#debtStartDate']:
        assert page.locator(sel).is_visible(), sel
    page.select_option('#debtType', 'creditCard')
    page.wait_for_selector('#retirementLoanFields', state='hidden', timeout=5000)
    for sel in ['#creditLimit', '#debtPromoRate', '#dueDate', '#minimumPayment', '#debtWeekendRule', '#debtAccount']:
        assert page.locator(sel).is_visible(), sel


@pytest.mark.feature
def test_every_invalid_input_gets_a_plain_message_and_nothing_is_saved(app_page):
    page = app_page
    seed_state(page, _state())
    _open_debts(page)
    open_debt_form(page)
    page.fill('#debtName', LOAN)
    page.select_option('#debtType', 'retirementLoan')
    page.wait_for_selector('#retirementLoanFields:not(.hidden)', timeout=5000)
    page.select_option('#loanAccount', value='')
    page.click('#debtFormSubmit')  # submit-no-wait: validation fails, nothing is saved
    box = page.locator('#loanFormErrors')
    box.wait_for(state='visible', timeout=5000)
    text = box.inner_text()
    for message in ['Choose a 401(k) account.', 'Choose an income that is paid', 'Enter the amount borrowed',
                    'Enter an interest rate', 'Enter the number of paychecks', 'Enter the date the loan starts.']:
        assert message in text, message
    assert page.get_attribute('#loanPayments', 'aria-invalid') == 'true'
    assert page.evaluate("() => window.app.debts.length") == 0


@pytest.mark.feature
def test_choosing_an_income_of_another_person_is_blocked_with_the_message(app_page):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, PINNED)
    _open_debts(page)
    _fill_loan(page, income=SAM_PAY)
    box = page.locator('#loanFormErrors')
    box.wait_for(state='visible', timeout=5000)
    assert 'belongs to someone other than the owner of the 401(k)' in box.inner_text()
    page.click('#debtFormSubmit')  # submit-no-wait: blocked, nothing is saved
    assert page.evaluate("() => window.app.debts.length") == 0
    # The same person's income is accepted and the message goes away.
    page.select_option('#loanIncome', label=ALEX_PAY)
    page.wait_for_function("() => !document.getElementById('loanFormErrors').textContent.trim()")
    submit_debt_form(page)
    page.wait_for_function("() => window.app.debts.length === 1")


@pytest.mark.feature
def test_the_income_defaults_to_the_one_linked_to_the_401k_and_carries_the_note(app_page):
    page = app_page
    seed_state(page, _state())
    _open_debts(page)
    open_debt_form(page)
    page.select_option('#debtType', 'retirementLoan')
    page.select_option('#loanAccount', label=ALEX_401K)
    page.wait_for_function("() => document.getElementById('loanIncome').selectedOptions[0]?.textContent.startsWith('Alex Pay')")
    assert NOTE in page.inner_text('#loanIncomeNote')
    # An income nobody picked follows the account; one the user picked stays.
    page.select_option('#loanAccount', label='Sam 401k (Sam)')
    page.wait_for_function("() => document.getElementById('loanIncome').selectedOptions[0]?.textContent.startsWith('Sam Pay')")


@pytest.mark.feature
def test_income_prompt_accept_raises_the_income_from_the_start_date_and_keeps_history(app_page):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, PINNED)
    _open_debts(page)
    _fill_loan(page, amount='2600', rate='0', payments='26', start='2026-02-01')
    submit_debt_form(page)
    prompt = page.locator('#loanIncomePrompt')
    prompt.wait_for(state='visible', timeout=5000)
    text = page.inner_text('#loanIncomePromptText')
    assert 'Raise Alex Pay from' in text and 'take-home pay rises by $100.00' in text and _fmt(page, '2026-02-01') in text
    # Nothing changed until the user accepts.
    income = page.evaluate("() => window.app.incomes.find(i => i.name === 'Alex Pay')")
    assert income['amount'] == 2000 and not income.get('amountChanges')
    page.click('#loanRaiseAccept')
    page.wait_for_function("() => (window.app.incomes.find(i => i.name === 'Alex Pay').amountChanges || []).length === 1")
    after = page.evaluate("() => window.app.incomes.find(i => i.name === 'Alex Pay')")
    assert after['amount'] == 2000
    assert after['amountChanges'] == [{'from': '2026-02-01', 'amount': 2100}]
    wait_for_api(page, '/api/incomes', lambda rows: any(
        r['name'] == 'Alex Pay' and r['amount'] == 2000 and r.get('amountChanges') == [{'from': '2026-02-01', 'amount': 2100}] for r in rows))
    # Earlier pay is untouched (history), later pay is raised.
    on = page.evaluate("""async () => {
        const { getAmountOn } = await import('/src/amountSchedule.js');
        const inc = window.app.incomes.find(i => i.name === 'Alex Pay');
        return [getAmountOn(inc, '2026-01-30'), getAmountOn(inc, '2026-02-01')];
    }""")
    assert on == [2000, 2100]
    assert 'Raised Alex Pay from' in page.inner_text('#loanIncomePromptText')
    # The income card carries the note while a loan uses the income.
    page.evaluate("() => window.app.switchPage('income')")
    page.wait_for_selector('#incomeSection.active', timeout=5000)
    card = page.locator('#incomeSection .income-card').filter(has=page.locator('.income-card-name', has_text='Alex Pay'))
    assert NOTE in card.locator('[data-loan-income-note]').inner_text()
    other = page.locator('#incomeSection .income-card').filter(has=page.locator('.income-card-name', has_text='Sam Pay'))
    assert other.locator('[data-loan-income-note]').count() == 0


@pytest.mark.feature
def test_income_prompt_decline_changes_nothing(app_page):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, PINNED)
    _open_debts(page)
    _fill_loan(page, amount='2600', rate='0', payments='26')
    submit_debt_form(page)
    page.locator('#loanIncomePrompt').wait_for(state='visible', timeout=5000)
    page.click('#loanRaiseDecline')
    page.locator('#loanIncomePrompt').wait_for(state='hidden', timeout=5000)
    income = page.evaluate("() => window.app.incomes.find(i => i.name === 'Alex Pay')")
    assert income['amount'] == 2000 and not income.get('amountChanges')
    rows = wait_for_api(page, '/api/incomes', lambda r: len(r) == 2)
    assert all(not r.get('amountChanges') for r in rows)


@pytest.mark.feature
def test_inline_edit_recalculates_the_payment_and_keeps_a_typed_one(app_page):
    page = app_page
    seed_state(page, _state(loan={'accountBalance': 10000, 'originalBalance': 10000, 'interestRate': 8,
                                  'loanPayments': 130, 'paycheckPayment': 85.0}))
    pin_clock(page, PINNED)
    _open_debts(page)
    card = _loan_card(page)
    card.get_by_role('button', name=f'Edit {LOAN}').click()
    page.wait_for_selector('[id^="inline-loan-payments-"]', timeout=5000)
    loan_id = page.evaluate("() => window.app.debts[0].id")
    # A different term with the payment left alone recalculates it.
    page.fill(f'#inline-loan-payments-{loan_id}', '78')
    calc = _installment(page, 10000, 8, 78, 26)
    page.wait_for_function(
        "([id, a]) => document.getElementById('inline-loan-hint-' + id).textContent.includes(a)", arg=[loan_id, _money(calc)])
    page.get_by_role('button', name=f'Save changes to {LOAN}').click()
    page.wait_for_function("() => !window.app.editingDebtId")
    saved = page.evaluate("() => window.app.debts[0]")
    assert saved['loanPayments'] == 78 and abs(saved['paycheckPayment'] - calc) < 0.005
    wait_for_api(page, '/api/debts', lambda rows: rows and rows[0]['loanPayments'] == 78)
    # A payment the user types is kept.
    page.evaluate(f"() => window.app.startEdit({loan_id})")
    page.wait_for_selector(f'#inline-loan-installment-{loan_id}', timeout=5000)
    page.fill(f'#inline-loan-installment-{loan_id}', '150')
    assert 'differs from the calculated' in page.inner_text(f'#inline-loan-hint-{loan_id}')
    page.get_by_role('button', name=f'Save changes to {LOAN}').click()
    page.wait_for_function("() => !window.app.editingDebtId")
    assert page.evaluate("() => window.app.debts[0].paycheckPayment") == 150


@pytest.mark.feature
def test_early_payoff_ends_only_the_later_deductions(app_page):
    page = app_page
    seed_state(page, _state(loan={}))
    pin_clock(page, PINNED)
    count = """async () => {
        const { getLoanDeductionsInMonth } = await import('/src/recurringOccurrences.js');
        const a = window.app;
        return [0, 1, 2].reduce((s, m) => s + getLoanDeductionsInMonth(a.debts[0], a.incomes, 2026, m).length, 0);
    }"""
    assert page.evaluate(count) == 7  # Jan 2, 16, 30; Feb 13, 27; Mar 13, 27
    loan_id = page.evaluate("() => window.app.debts[0].id")
    page.evaluate(f"() => window.app.updateDebtBalance({loan_id}, 0)")
    wait_for_api(page, '/api/debts', lambda rows: rows and rows[0]['accountBalance'] == 0)
    # Paid off on 2026-01-14: the Jan 2 deduction (already made) stays, every later one is gone.
    assert page.evaluate(count) == 1


@pytest.mark.feature
def test_warnings_render_as_plain_text_with_a_fix_button(app_page):
    page = app_page
    seed_state(page, _state(loan={}))
    pin_clock(page, PINNED)
    _open_debts(page)
    page.evaluate("() => { window.app.debts[0].incomeId = null; window.app.renderDebtsList(); }")
    card = _loan_card(page)
    warning = card.locator('[data-loan-warning="incomeMissing"]')
    warning.wait_for(timeout=5000)
    assert 'income this loan is repaid from is missing' in warning.inner_text()
    warning.get_by_role('button', name=f'Fix {LOAN}').click()
    page.wait_for_selector('[id^="inline-loan-income-"]', timeout=5000)

    # An income that ends before the last payment.
    seed_state(page, _state(loan={}))
    pin_clock(page, PINNED)
    page.evaluate("() => window.app.switchPage('liabilities')")
    page.evaluate("""async () => {
        const inc = window.app.incomes.find(i => i.name === 'Alex Pay');
        inc.endDate = '2026-03-01';
        window.app.renderDebtsList();
    }""")
    page.locator('[data-loan-warning="termOutlivesIncome"]').wait_for(timeout=5000)


@pytest.mark.feature
def test_deleting_an_income_the_loan_uses_shows_the_missing_income_warning(app_page):
    page = app_page
    seed_state(page, _state(loan={}))
    pin_clock(page, PINNED)
    _open_debts(page)
    income_id = page.evaluate("() => window.app.incomes.find(i => i.name === 'Alex Pay').id")
    page.evaluate(f"() => window.app.deleteIncome({income_id})")
    wait_for_api(page, '/api/debts', lambda rows: rows and rows[0]['incomeId'] is None)
    page.reload()
    page.evaluate("() => window.app.switchPage('liabilities')")
    _loan_card(page).locator('[data-loan-warning="incomeMissing"]').wait_for(timeout=5000)


def _account_id(page, name):
    return page.evaluate("(n) => window.app.accounts.find(a => a.name === n).id", name)


@pytest.mark.feature
def test_deleting_the_401k_with_a_loan_is_blocked_with_the_message(app_page):
    page = app_page
    seed_state(page, _state(loan={}))
    acct = _account_id(page, 'Alex 401k')
    page.evaluate(f"() => {{ window.app.deleteAccount({acct}); }}")
    page.wait_for_selector('#alertModalOkBtn', state='visible', timeout=5000)
    assert page.text_content('#alertModalMessage') == 'This account has a 401(k) loan. Delete or change the loan first.'
    page.click('#alertModalOkBtn')
    assert page.evaluate(f"() => window.app.accounts.some(a => a.id === {acct})")
    wait_for_api(page, '/api/accounts', lambda rows: any(r['id'] == acct for r in rows))


@pytest.mark.feature
def test_server_refusal_of_an_account_delete_is_shown_in_the_modal(app_page):
    """Another device added a loan after this page loaded: the server's 409 message is what the user sees."""
    page = app_page
    seed_state(page, _state(loan={}))
    acct = _account_id(page, 'Alex 401k')
    page.evaluate("() => { window.app.debts = []; }")  # this page does not know about the loan
    page.evaluate(f"() => {{ window.app.deleteAccount({acct}); }}")
    page.wait_for_selector('#deleteConfirmModal:not(.hidden)', timeout=5000)
    page.click('#deleteConfirmBtn')
    page.wait_for_selector('#alertModalOkBtn', state='visible', timeout=5000)
    assert page.text_content('#alertModalMessage') == 'This account has a 401(k) loan. Delete or change the loan first.'
    page.click('#alertModalOkBtn')
    page.wait_for_function(f"() => window.app.accounts.some(a => a.id === {acct})")


@pytest.mark.feature
def test_retyping_the_401k_with_a_loan_is_blocked_with_the_message(app_page):
    page = app_page
    seed_state(page, _state(loan={}))
    acct = _account_id(page, 'Alex 401k')
    page.evaluate("() => window.app.switchPage('accounts')")
    page.wait_for_selector('#accountsSection.active', timeout=5000)
    page.evaluate(f"() => window.app.startEditAccount({acct})")
    page.wait_for_selector(f'#ac-type-{acct}', timeout=5000)
    page.select_option(f'#ac-type-{acct}', value='Savings')
    page.click(f'[data-account-action="save"][data-account-id="{acct}"]')
    page.wait_for_selector('#alertModalOkBtn', state='visible', timeout=5000)
    assert page.text_content('#alertModalMessage') == (
        'This 401(k) has a loan. Delete or change the loan before changing the account type or subtype.')
    page.click('#alertModalOkBtn')
    assert page.evaluate(f"() => window.app.accounts.find(a => a.id === {acct}).type") == 'Retirement'


@pytest.mark.feature
def test_an_owner_change_carries_to_the_loan(app_page):
    page = app_page
    seed_state(page, _state(loan={}, income_person=None))
    acct = _account_id(page, 'Alex 401k')
    sam = page.evaluate("() => window.app.persons.find(p => p.name === 'Sam').id")
    page.evaluate("() => window.app.switchPage('accounts')")
    page.wait_for_selector('#accountsSection.active', timeout=5000)
    page.evaluate(f"() => window.app.startEditAccount({acct})")
    page.wait_for_selector(f'#ac-owner-{acct}', timeout=5000)
    page.select_option(f'#ac-owner-{acct}', value=str(sam))
    page.click(f'[data-account-action="save"][data-account-id="{acct}"]')
    page.wait_for_function(f"() => window.app.debts[0].personIds.length === 1 && window.app.debts[0].personIds[0] === {sam}")
    wait_for_api(page, '/api/debts', lambda rows: rows and rows[0]['personIds'] == [sam])
    wait_for_api(page, '/api/accounts', lambda rows: any(r['id'] == acct and r['personIds'] == [sam] for r in rows))


@pytest.mark.feature
def test_an_owner_change_the_loans_income_does_not_match_is_blocked(app_page):
    page = app_page
    seed_state(page, _state(loan={}))
    acct = _account_id(page, 'Alex 401k')
    sam = page.evaluate("() => window.app.persons.find(p => p.name === 'Sam').id")
    page.evaluate("() => window.app.switchPage('accounts')")
    page.wait_for_selector('#accountsSection.active', timeout=5000)
    page.evaluate(f"() => window.app.startEditAccount({acct})")
    page.wait_for_selector(f'#ac-owner-{acct}', timeout=5000)
    page.select_option(f'#ac-owner-{acct}', value=str(sam))
    page.click(f'[data-account-action="save"][data-account-id="{acct}"]')
    page.wait_for_selector('#alertModalOkBtn', state='visible', timeout=5000)
    assert 'repaid from an income that belongs to someone else' in page.text_content('#alertModalMessage')
    page.click('#alertModalOkBtn')
    alex = page.evaluate("() => window.app.persons.find(p => p.name === 'Alex').id")
    assert page.evaluate(f"() => window.app.accounts.find(a => a.id === {acct}).personIds") == [alex]


@pytest.mark.feature
def test_the_form_fits_on_a_320px_phone_at_150_percent_text(app_page):
    page = app_page
    page.set_viewport_size({'width': 320, 'height': 700})
    seed_state(page, _state())
    page.evaluate("() => { document.documentElement.style.fontSize = '150%'; }")
    page.evaluate("() => window.app.switchPage('liabilities')")
    page.wait_for_selector('#liabilitiesSection.active', timeout=5000)
    _fill_loan(page)
    page.wait_for_function("() => document.getElementById('loanComputed').textContent.includes('Calculated payment')")
    fits = page.evaluate("""() => {
        const root = document.getElementById('retirementLoanFields');
        const box = root.getBoundingClientRect();
        const wide = [...root.querySelectorAll('*')].filter(n => n.getBoundingClientRect().right > document.documentElement.clientWidth + 1);
        return { right: box.right, viewport: document.documentElement.clientWidth,
                 pageScroll: document.documentElement.scrollWidth, wide: wide.map(n => n.id || n.className) };
    }""")
    assert fits['right'] <= fits['viewport']
    assert fits['pageScroll'] <= fits['viewport'] + 1
    assert fits['wide'] == []


@pytest.mark.feature
def test_new_controls_have_accessible_names_that_start_with_their_visible_text_and_44px_targets(app_page):
    page = app_page
    page.set_viewport_size({'width': 390, 'height': 800})
    seed_state(page, _state(loan={}))
    pin_clock(page, PINNED)
    _open_debts(page)
    page.evaluate("() => { window.app.debts[0].incomeId = null; window.app.renderDebtsList(); }")
    # Labelled form controls.
    open_debt_form(page)
    page.select_option('#debtType', 'retirementLoan')
    page.wait_for_selector('#retirementLoanFields:not(.hidden)', timeout=5000)
    names = page.evaluate("""() => ['loanAccount', 'loanIncome', 'loanPayments', 'loanInstallment', 'loanCurrentBalance'].map(id => {
        const label = document.querySelector('label[for="' + id + '"]');
        const box = document.getElementById(id).getBoundingClientRect();
        return { id, label: label ? label.textContent.trim() : null, height: box.height };
    })""")
    for item in names:
        assert item['label'], item
        assert item['height'] >= 44, item
    # The card's Fix button names the loan and is 44px tall on phones.
    card = _loan_card(page)
    fix = card.locator('[data-loan-warning] button').first
    fix.wait_for(timeout=5000)
    label = fix.get_attribute('aria-label')
    assert label == f'Fix {LOAN}' and label.startswith(fix.inner_text().strip())
    box = fix.bounding_box()
    assert box['height'] >= 44 and box['width'] >= 44
    # The prompt's buttons.
    page.evaluate("""async () => {
        const m = await import('/src/retirementLoanForm.js');
        m.offerLoanIncomePrompt(window.app, { debtType: 'retirementLoan', incomeId: window.app.incomes[0].id,
            paycheckPayment: 100, debtStartDate: '2026-02-01' });
    }""")
    for button_id in ['loanRaiseAccept', 'loanRaiseDecline']:
        button = page.locator('#' + button_id)
        aria = button.get_attribute('aria-label')
        assert aria.startswith(button.inner_text().strip()), (aria, button.inner_text())
        b = button.bounding_box()
        assert b['height'] >= 44 and b['width'] >= 44, (button_id, b)


@pytest.mark.feature
def test_required_loan_controls_are_marked_and_the_start_date_label_says_required(app_page):
    page = app_page
    seed_state(page, _state())
    _open_debts(page)
    open_debt_form(page)
    label = page.locator('label[for="debtStartDate"]')
    assert 'optional' in label.inner_text().lower()
    page.select_option('#debtType', 'retirementLoan')
    page.wait_for_selector('#retirementLoanFields:not(.hidden)', timeout=5000)
    assert label.inner_text().startswith('Loan start date *')
    for sel in ['#loanAccount', '#loanIncome', '#loanPayments', '#debtStartDate']:
        assert page.get_attribute(sel, 'aria-required') == 'true', sel
    page.select_option('#debtType', 'creditCard')
    assert 'optional' in label.inner_text().lower()
    for sel in ['#loanAccount', '#loanIncome', '#loanPayments', '#debtStartDate']:
        assert page.get_attribute(sel, 'aria-required') is None, sel


@pytest.mark.feature
def test_a_payment_below_the_first_interest_warns_without_blocking(app_page):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, PINNED)
    _open_debts(page)
    _fill_loan(page, amount='10000', rate='10', payments='26')
    warn = page.locator('#loanBalloonWarn')
    assert warn.inner_text() == ''
    page.fill('#loanInstallment', '5')  # first biweekly interest is about $38
    page.wait_for_function("() => document.getElementById('loanBalloonWarn').textContent.length > 0")
    assert 'less than the interest' in warn.inner_text()
    assert page.get_attribute('#loanInstallment', 'aria-describedby').split().count('loanBalloonWarn') == 1
    submit_debt_form(page)  # non-blocking: the loan is saved
    page.wait_for_function("() => window.app.debts.some(d => d.paycheckPayment === 5)")


@pytest.mark.feature
def test_typing_does_not_rewrite_the_live_region_until_the_field_is_committed(app_page):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, PINNED)
    _open_debts(page)
    _fill_loan(page)
    page.evaluate("""() => {
        window.__live = 0;
        const obs = new MutationObserver(list => { window.__live += list.length; });
        obs.observe(document.getElementById('loanAnnounce'), { childList: true, characterData: true, subtree: true });
        window.__liveEls = ['loanComputed', 'loanOverrideHint', 'loanSummary'].filter(id => document.getElementById(id).hasAttribute('aria-live'));
    }""")
    assert page.evaluate("() => window.__liveEls") == []
    page.focus('#loanPayments')
    page.fill('#loanPayments', '')
    page.keyboard.type('104')
    assert page.evaluate("() => window.__live") == 0
    page.press('#loanPayments', 'Tab')  # change fires on commit
    page.wait_for_function("() => window.__live > 0")
    assert 'Calculated payment' in page.inner_text('#loanAnnounce')


@pytest.mark.feature
def test_prompt_takes_focus_closes_on_escape_without_a_history_entry(app_page):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, PINNED)
    _open_debts(page)
    _fill_loan(page, amount='2600', rate='0', payments='26')
    before = page.evaluate("() => history.length")
    submit_debt_form(page)
    page.locator('#loanIncomePrompt').wait_for(state='visible', timeout=5000)
    assert page.evaluate("() => document.getElementById('loanIncomePrompt').contains(document.activeElement)")
    assert page.get_attribute('#loanIncomePromptText', 'role') == 'status'
    page.keyboard.press('Tab')
    page.keyboard.press('Tab')  # focus is free to leave
    assert not page.evaluate("() => document.getElementById('loanIncomePrompt').contains(document.activeElement)")
    page.focus('#loanRaiseDecline')
    page.keyboard.press('Escape')
    page.locator('#loanIncomePrompt').wait_for(state='hidden', timeout=5000)
    assert page.evaluate("() => history.length") == before


@pytest.mark.feature
def test_a_failed_loan_save_after_an_owner_change_reloads_the_server_state(app_page):
    page = app_page
    seed_state(page, _state(loan={}, income_person=None))
    acct = _account_id(page, 'Alex 401k')
    alex = page.evaluate("() => window.app.persons.find(p => p.name === 'Alex').id")
    sam = page.evaluate("() => window.app.persons.find(p => p.name === 'Sam').id")
    page.route('**/api/debts/*', lambda route: route.fulfill(status=500, body='{}', content_type='application/json')
               if route.request.method == 'PATCH' else route.continue_())
    page.evaluate("() => window.app.switchPage('accounts')")
    page.wait_for_selector('#accountsSection.active', timeout=5000)
    page.evaluate(f"() => window.app.startEditAccount({acct})")
    page.wait_for_selector(f'#ac-owner-{acct}', timeout=5000)
    page.select_option(f'#ac-owner-{acct}', value=str(sam))
    page.click(f'[data-account-action="save"][data-account-id="{acct}"]')
    # The local loan goes back to what the server holds (Alex), not left ahead of it.
    page.wait_for_function(f"() => window.app.debts[0].personIds.length === 1 && window.app.debts[0].personIds[0] === {alex}")
    page.unroute('**/api/debts/*')


def _calculate_plan(page, payment='1000'):
    page.evaluate("() => window.app.switchPage('strategy')")
    page.wait_for_selector('#strategySection.active', timeout=5000)
    page.fill('#monthlyPayment', payment)
    page.click('#calculateBtn')
    page.wait_for_selector('#resultsSection.visible', timeout=5000)


def _saved_loan(page):
    page.wait_for_function("() => window.app.debts.some(d => d.debtType === 'retirementLoan')")
    return page.evaluate("() => window.app.debts.find(d => d.debtType === 'retirementLoan')")


@pytest.mark.feature
def test_a_back_dated_loan_starts_from_the_schedule_balance_so_the_plan_and_the_card_agree(app_page):
    """A 5-year loan that started two years ago: the balance is what the schedule leaves today, so the
    plan's payoff month is the card's last payment month (not five years from today)."""
    page = app_page
    state = _state()
    state['incomes'][0]['firstPayDate'] = '2024-01-05'
    seed_state(page, state)
    pin_clock(page, PINNED)
    _open_debts(page)
    _fill_loan(page, amount='6500', rate='0', payments='130', start='2024-01-05')
    # The field names the balance it would use and starts empty (empty = use it).
    assert _money(3850) in page.inner_text('#loanCurrentBalanceHint')
    assert page.input_value('#loanCurrentBalance') == ''
    submit_debt_form(page)
    saved = _saved_loan(page)
    # 53 paydays (Jan 5 2024 .. Jan 2 2026) of 50 are made: 77 left.
    assert saved['originalBalance'] == 6500
    assert saved['accountBalance'] == 3850
    wait_for_api(page, '/api/debts', lambda rows: any(r['debtType'] == 'retirementLoan' and r['accountBalance'] == 3850 for r in rows))

    summary = page.evaluate("""async () => {
        const { getLoanPlanSummary } = await import('/src/recurringOccurrences.js');
        const a = window.app; const d = a.debts.find(x => x.debtType === 'retirementLoan');
        return getLoanPlanSummary(d, a.incomes, '2026-01-14');
    }""")
    assert summary['remaining'] == 77
    # Only the loan's own monthly minimum (50 x 26 / 12 = 108.33) plus a cent: no extra pays it early.
    _calculate_plan(page, '108.34')
    last_plan_month = page.evaluate("""() => {
        const rows = window.app.lastPaymentPlan.filter(m => m.payments.some(p => p.debtName === 'Work Loan' && p.payment > 0));
        const d = new Date(rows[rows.length - 1].date);
        return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    }""")
    assert last_plan_month == summary['last'][:7], (last_plan_month, summary['last'])


@pytest.mark.feature
@pytest.mark.parametrize('start', ['2026-01-14', '2026-06-01'])
def test_a_loan_starting_today_or_later_keeps_the_full_principal(app_page, start):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, PINNED)
    _open_debts(page)
    _fill_loan(page, amount='10000', rate='8', payments='130', start=start)
    # Today (Jan 14) is not a payday, so a loan starting today or later has made no paycheck yet.
    assert _money(10000) in page.inner_text('#loanCurrentBalanceHint')
    submit_debt_form(page)
    saved = _saved_loan(page)
    assert saved['accountBalance'] == 10000 and saved['originalBalance'] == 10000


@pytest.mark.feature
def test_the_current_balance_field_overrides_the_schedule_and_is_validated(app_page):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, PINNED)
    _open_debts(page)
    _fill_loan(page, amount='10000', rate='0', payments='100', start='2025-01-03')
    page.fill('#loanCurrentBalance', '12000')
    page.click('#debtFormSubmit')  # submit-no-wait: validation fails, nothing is saved
    page.wait_for_selector('#loanFormErrors .loan-form-error', timeout=5000)
    assert 'no more than the amount borrowed' in page.inner_text('#loanFormErrors')
    assert page.get_attribute('#loanCurrentBalance', 'aria-invalid') == 'true'
    assert page.evaluate("() => window.app.debts.length") == 0

    page.fill('#loanCurrentBalance', '-5')
    page.click('#debtFormSubmit')  # submit-no-wait: validation fails, nothing is saved
    page.wait_for_selector('#loanFormErrors .loan-form-error', timeout=5000)
    assert page.evaluate("() => window.app.debts.length") == 0

    page.fill('#loanCurrentBalance', '4321.5')
    submit_debt_form(page)
    saved = _saved_loan(page)
    assert saved['accountBalance'] == 4321.5 and saved['originalBalance'] == 10000
    wait_for_api(page, '/api/debts', lambda rows: any(r['accountBalance'] == 4321.5 for r in rows))


@pytest.mark.feature
def test_inline_loan_editor_inputs_have_programmatic_names_and_a_linked_hint(app_page):
    page = app_page
    seed_state(page, _state(loan={}))
    pin_clock(page, PINNED)
    _open_debts(page)
    loan_id = page.evaluate("() => window.app.debts[0].id")
    page.evaluate("(id) => { window.app.editingDebtId = id; window.app.renderDebtsList(); }", loan_id)
    page.wait_for_selector(f'#inline-loan-installment-{loan_id}', timeout=5000)
    info = page.evaluate("""(id) => {
        const wanted = ['loan-principal', 'balance', 'interest', 'loan-payments', 'loan-installment', 'loan-income', 'start-date-cc', 'priority'];
        return wanted.map(k => {
            const c = document.getElementById('inline-' + k + '-' + id);
            return { id: c.id, label: c.labels && c.labels[0] ? c.labels[0].textContent.trim() : '', described: c.getAttribute('aria-describedby') };
        });
    }""", loan_id)
    for item in info:
        assert item['label'], item
    installment = [i for i in info if i['id'].startswith('inline-loan-installment-')][0]
    assert installment['described'] == f'inline-loan-hint-{loan_id}'
    assert page.locator(f'#inline-loan-hint-{loan_id}').count() == 1


@pytest.mark.feature
def test_changing_the_person_of_an_income_a_loan_uses_is_blocked_with_a_plain_message(app_page):
    page = app_page
    seed_state(page, _state(loan={}))
    pin_clock(page, PINNED)
    income_id, sam_id, alex_id = page.evaluate("""() => [
        window.app.incomes.find(i => i.name === 'Alex Pay').id,
        window.app.persons.find(p => p.name === 'Sam').id,
        window.app.persons.find(p => p.name === 'Alex').id]""")
    page.evaluate("() => window.app.switchPage('income')")
    page.wait_for_selector('#incomeSection.active', timeout=5000)

    def save_person(person_id):
        page.evaluate("(id) => { window.app.startEditIncome(id); }", income_id)
        page.wait_for_selector(f'#ie-person-{income_id}', timeout=5000)
        page.select_option(f'#ie-person-{income_id}', str(person_id))
        page.evaluate("(id) => { window.app.saveEditIncome(id); }", income_id)  # not awaited: a refusal waits on its alert

    # Sam does not own Alex's 401(k): refused, nothing saved.
    save_person(sam_id)
    page.wait_for_selector('#alertModal:not(.hidden)', timeout=5000)
    message = page.inner_text('#alertModalMessage')
    assert '401(k) loan' in message and 'owner' in message
    page.click('#alertModalOkBtn')
    page.wait_for_selector('#alertModal.hidden', state='attached', timeout=5000)
    assert page.evaluate("(id) => window.app.incomes.find(i => i.id === id).personId", income_id) == alex_id
    assert wait_for_api(page, '/api/incomes', lambda rows: any(r['id'] == income_id and r['personId'] == alex_id for r in rows))

    # Saving the same person is fine.
    save_person(alex_id)
    wait_for_api(page, '/api/incomes', lambda rows: any(r['id'] == income_id and r['personId'] == alex_id for r in rows))
    assert page.evaluate("window.app.editingIncomeId") is None


@pytest.mark.feature
def test_changing_the_person_of_an_income_no_loan_uses_is_not_blocked(app_page):
    page = app_page
    side = {'id': 3, 'name': 'Side Pay', 'amount': 100, 'frequency': 'monthly', 'firstPayDate': '2026-01-20',
            'accountId': 1, 'personId': SAM}
    seed_state(page, _state(loan={}, extra_incomes=[side]))
    pin_clock(page, PINNED)
    sam_pay, alex_id = page.evaluate("""() => [window.app.incomes.find(i => i.name === 'Side Pay').id,
        window.app.persons.find(p => p.name === 'Alex').id]""")
    page.evaluate("() => window.app.switchPage('income')")
    page.wait_for_selector('#incomeSection.active', timeout=5000)
    page.evaluate("(id) => window.app.startEditIncome(id)", sam_pay)
    page.wait_for_selector(f'#ie-person-{sam_pay}', timeout=5000)
    page.select_option(f'#ie-person-{sam_pay}', str(alex_id))
    page.evaluate("(id) => window.app.saveEditIncome(id)", sam_pay)
    wait_for_api(page, '/api/incomes', lambda rows: any(r['id'] == sam_pay and r['personId'] == alex_id for r in rows))


def _top_form_save(page, name=None, balance=None):
    """Save a debt through the legacy top-form edit path (saveEdit), the way a submit of debtForm
    with editingDebtId set does, keeping every other field as the debt has it."""
    page.evaluate(
        """async ({ name, balance }) => {
            const app = window.app;
            const d = app.debts.find(x => x.debtType === 'retirementLoan');
            app.editingDebtId = d.id;
            const set = (id, v) => { document.getElementById(id).value = v; };
            set('debtName', name ?? d.name);
            set('accountBalance', String(balance ?? d.accountBalance));
            set('interestRate', String(d.interestRate ?? 0));
            set('priority', '');
            set('minimumPayment', String(d.minimumPayment ?? 0));
            set('dueDate', String(d.dueDate || 1));
            await app.saveEdit();
        }""",
        {'name': name, 'balance': balance})


def _loan_row(page):
    return page.evaluate(
        """async () => (await (await fetch('/api/debts')).json()).find(d => d.debtType === 'retirementLoan')""")


@pytest.mark.feature
def test_top_form_edit_zeroing_a_loan_balance_records_the_payoff_date(app_page):
    page = app_page
    seed_state(page, _state(loan={}))
    pin_clock(page, PINNED)
    _top_form_save(page, balance=0)
    wait_for_api(page, '/api/debts', lambda rows: rows and rows[0]['accountBalance'] == 0)
    assert page.evaluate("() => window.app.debts[0].paidOffOn") == PINNED
    assert _loan_row(page)['paidOffOn'] == PINNED


@pytest.mark.feature
def test_top_form_edit_raising_a_paid_off_loan_balance_clears_the_payoff_date(app_page):
    page = app_page
    seed_state(page, _state(loan={'accountBalance': 0, 'paidOffOn': '2026-01-05'}))
    pin_clock(page, PINNED)
    assert page.evaluate("() => window.app.debts[0].paidOffOn") == '2026-01-05'
    _top_form_save(page, balance=500)
    wait_for_api(page, '/api/debts', lambda rows: rows and rows[0]['accountBalance'] == 500)
    assert page.evaluate("() => window.app.debts[0].paidOffOn") is None
    assert _loan_row(page)['paidOffOn'] is None


@pytest.mark.feature
def test_top_form_edit_renaming_never_touches_the_payoff_date(app_page):
    page = app_page
    seed_state(page, _state(loan={'accountBalance': 0, 'paidOffOn': '2026-01-05'}))
    pin_clock(page, PINNED)
    _top_form_save(page, name='Renamed Loan')
    wait_for_api(page, '/api/debts', lambda rows: rows and rows[0]['name'] == 'Renamed Loan')
    assert _loan_row(page)['paidOffOn'] == '2026-01-05'
    assert page.evaluate("() => window.app.debts[0].paidOffOn") == '2026-01-05'


def _payoff_tile(page):
    tile = _loan_card(page).locator('.debt-payoff-detail')
    tile.wait_for(timeout=5000)
    return tile


@pytest.mark.feature
def test_payoff_tile_shows_the_last_scheduled_payday_without_a_plan(app_page):
    """#851: the schedule's last payday is known without running a plan."""
    page = app_page
    seed_state(page, _state(loan={}))
    pin_clock(page, PINNED)
    _open_debts(page)
    text = _payoff_tile(page).inner_text()
    # 26 biweekly paydays from Jan 2, 2026: the last is Dec 18, 2026.
    assert _fmt(page, '2026-12-18') in text
    assert 'on the payroll schedule' in text
    assert 'Run a plan to see' not in text


@pytest.mark.feature
def test_payoff_tile_shows_the_plan_payoff_beside_the_schedule(app_page):
    """#851: after a plan has run, an earlier payoff shows beside the schedule's date."""
    page = app_page
    seed_state(page, _state(loan={}))
    pin_clock(page, PINNED)
    _open_debts(page)
    page.evaluate("""(name) => {
        window.app._debtSummaryRows = [{ name, payoffDate: 'Aug 2026' }];
        window.app.renderDebtsList();
    }""", LOAN)
    text = _payoff_tile(page).inner_text()
    assert _fmt(page, '2026-12-18') in text
    assert 'plan payoff: Aug 2026' in text
    assert 'on the payroll schedule' not in text


@pytest.mark.feature
def test_payoff_tile_falls_back_to_the_plan_tile_when_the_income_ends_first(app_page):
    """#851 (negative): no scheduled last payday, so the ordinary plan tile shows."""
    page = app_page
    seed_state(page, _state(loan={}))
    pin_clock(page, PINNED)
    _open_debts(page)
    page.evaluate("""() => {
        window.app.incomes.find(i => i.name === 'Alex Pay').endDate = '2026-03-01';
        window.app.renderDebtsList();
    }""")
    page.locator('[data-loan-warning="termOutlivesIncome"]').wait_for(timeout=5000)
    text = _payoff_tile(page).inner_text()
    assert 'Run a plan to see' in text
    assert 'on the payroll schedule' not in text


@pytest.mark.feature
def test_an_extra_payment_moves_the_last_payment_and_paychecks_left_earlier(app_page):
    """#851: Update Balance dates the balance; later paydays deduct from it at the
    same installment, so the loan ends sooner (it survives a reload)."""
    page = app_page
    seed_state(page, _state(loan={}))
    pin_clock(page, PINNED)
    _open_debts(page)
    card = _loan_card(page)
    assert '25 paychecks' in card.inner_text()  # Jan 2 made; Jan 16 .. Dec 18 left
    loan_id = page.evaluate("() => window.app.debts[0].id")
    # The schedule leaves 2500 after Jan 2; paying 500 extra leaves 2000.
    page.evaluate(f"() => window.app.updateDebtBalance({loan_id}, 2000)")
    wait_for_api(page, '/api/debts', lambda rows: rows and rows[0]['accountBalance'] == 2000
                 and rows[0]['balanceAsOf'] == PINNED)
    page.reload()
    wait_for_app_ready(page)
    _open_debts(page)
    text = _loan_card(page).inner_text()
    # 2000 / 100 = 20 more paychecks: the 21st payday, Oct 9, is the last.
    assert '20 paychecks' in text
    assert _fmt(page, '2026-10-09') in text
    assert _fmt(page, '2026-12-18') not in text
