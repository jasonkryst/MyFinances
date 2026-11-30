"""401(k) loans in the payoff strategy, the Bonus Advisor and the totals.

A loan is ranked by what it costs your own 401(k) (the linked account's expected
return) or by its stated rate, chosen in Settings. It stays out of total debt and
net worth (it is owed to yourself) but counts in the monthly minimums.
"""
import re

import pytest

from tests.conftest import open_settings_page, pin_clock, seed_state, wait_for_api, wait_for_app_ready

LOAN = 'Work Loan'
CARD = 'Store Card'
EFFECTIVE_LABEL = 'Ranked by effective cost: interest paid returns to your own 401(k)'
STATED_LABEL = 'Ranked by stated rate'
# 61.50 per biweekly paycheck is 61.50 * 26 / 12 a month.
LOAN_MONTHLY = '$133.25'


def _state(card_rate=7, with_loan=True, rate_of_return=9):
    accounts = [
        {'id': 1, 'name': 'Checking', 'type': 'Checking', 'startingBalance': 5000},
        {'id': 2, 'name': 'Work 401k', 'type': 'Retirement', 'retirementSubtype': '401k',
         'startingBalance': 50000, 'rateOfReturn': rate_of_return},
    ]
    incomes = [{'id': 1, 'name': 'Job', 'amount': 2000, 'frequency': 'biweekly',
                'firstPayDate': '2026-01-02', 'accountId': 1}]
    debts = [{'id': 1, 'name': CARD, 'debtType': 'creditCard', 'accountBalance': 6000, 'originalBalance': 6000,
              'minimumPayment': 100, 'interestRate': card_rate, 'dueDate': 15, 'category': 'Credit Card'}]
    if with_loan:
        debts.append({'id': 2, 'name': LOAN, 'debtType': 'retirementLoan', 'accountBalance': 5000,
                      'originalBalance': 5000, 'interestRate': 6, 'dueDate': 1, 'category': 'Loan',
                      'retirementAccountId': 2, 'incomeId': 1, 'loanPayments': 130, 'paycheckPayment': 61.5})
    return {'accounts': accounts, 'incomes': incomes, 'debts': debts}


def _calculate(page, payment='1000', strategy='avalanche', phone=False):
    if phone:  # the header page buttons are replaced by the tab bar at phone width
        page.evaluate("() => window.app.switchPage('strategy')")
    else:
        page.click('button[data-page="strategy"]')
    page.wait_for_selector('#strategySection.active', timeout=5000)
    page.fill('#monthlyPayment', payment)
    page.select_option('#paymentStrategy', strategy)
    page.click('#calculateBtn')
    page.wait_for_selector('#resultsSection.visible', timeout=5000)


def _first_target(page):
    """The debt that gets the most in month 1: the first one in the strategy order."""
    return page.evaluate(
        "() => [...window.app.lastPaymentPlan[0].payments].sort((a, b) => b.payment - a.payment)[0].debtName")


def _summary_text(page):
    return page.inner_text('#debtSummaryTableBody')


def _set_ranking(page, value):
    open_settings_page(page, 'advanced')
    page.select_option('#settingRetirementLoanRanking', value)
    wait_for_api(page, '/api/settings',
                 lambda rows: any(r.get('key') == 'retirementLoanRanking' and r.get('value') == value for r in rows))
    page.click('#settingsModalCloseBtn')


@pytest.mark.feature
def test_effective_ranking_puts_loan_ahead_of_lower_cost_card(app_page):
    page = app_page
    seed_state(page, _state(card_rate=7))
    _calculate(page)
    assert _first_target(page) == LOAN          # 9% effective beats the 7% card
    text = _summary_text(page)
    assert EFFECTIVE_LABEL in text


@pytest.mark.feature
def test_effective_ranking_keeps_a_22_percent_card_first(app_page):
    page = app_page
    seed_state(page, _state(card_rate=22))
    _calculate(page)
    assert _first_target(page) == CARD


@pytest.mark.feature
def test_stated_ranking_orders_by_the_stated_rate_and_changes_the_label(app_page):
    page = app_page
    seed_state(page, _state(card_rate=7))
    _calculate(page)
    assert _first_target(page) == LOAN
    _set_ranking(page, 'stated')
    # The plan on screen is recalculated with the new ranking: 6% now loses to the 7% card.
    page.wait_for_function(
        "() => [...window.app.lastPaymentPlan[0].payments].sort((a, b) => b.payment - a.payment)[0].debtName === 'Store Card'",
        timeout=5000)
    assert _first_target(page) == CARD
    assert STATED_LABEL in _summary_text(page)
    assert EFFECTIVE_LABEL not in _summary_text(page)


@pytest.mark.feature
def test_effective_mode_falls_back_to_the_stated_rate_without_a_return(app_page):
    page = app_page
    seed_state(page, _state(card_rate=7, rate_of_return=0))
    _calculate(page)
    assert _first_target(page) == CARD          # 6% stated < 7%
    assert 'no expected return is set' in _summary_text(page)


@pytest.mark.feature
def test_snowball_ignores_the_ranking_mode(app_page):
    page = app_page
    seed_state(page, _state(card_rate=7))
    _calculate(page, strategy='snowball')
    assert _first_target(page) == LOAN          # smaller balance (5,000 < 6,000)
    _set_ranking(page, 'stated')
    page.wait_for_function("() => window.app.lastPaymentPlan && window.app.lastPaymentPlan.length > 0")
    assert _first_target(page) == LOAN


@pytest.mark.feature
def test_loan_minimum_counts_and_missing_income_warns(app_page):
    page = app_page
    seed_state(page, _state())
    page.evaluate("() => { window.app.incomes = []; }")
    _calculate(page)
    assert 'income this loan is paid from was not found' in _summary_text(page)
    # The stored installment counted monthly is the fallback minimum.
    assert '$61.50' in _summary_text(page)


@pytest.mark.feature
def test_ranking_setting_defaults_to_effective_and_persists_across_reload(app_page):
    page = app_page
    open_settings_page(page, 'advanced')
    assert page.input_value('#settingRetirementLoanRanking') == 'effective'
    page.click('#settingsModalCloseBtn')
    _set_ranking(page, 'stated')
    page.reload()
    wait_for_app_ready(page)
    open_settings_page(page, 'advanced')
    assert page.input_value('#settingRetirementLoanRanking') == 'stated'


@pytest.mark.feature
def test_ranking_setting_rejects_an_invalid_value_on_the_server(app_page):
    page = app_page
    status = page.evaluate(
        """async () => {
            const csrf = (document.cookie.match(/csrf=([^;]+)/) || [])[1] || '';
            const r = await fetch('/api/settings/retirementLoanRanking', {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
                body: JSON.stringify({ value: 'cheapest' }),
            });
            return r.status;
        }""")
    assert status == 400


def _bonus_advice(page):
    page.click('button[data-page="income"]')
    page.wait_for_selector('#incomeSection.active', timeout=5000)
    page.click('#bonusFormToggle')
    page.wait_for_selector('#bonusFormBody:not([hidden])', timeout=5000)
    page.fill('#bonusName', 'Advice bonus')
    page.fill('#bonusAmount', '1000')
    page.fill('#bonusDate', '2026-05-01')
    page.select_option('#bonusAccount', index=1)
    page.click('#bonusAdviceBtn')
    page.wait_for_selector('#bonusAdviceResult:not(:empty)', timeout=5000)
    return page.inner_text('#bonusAdviceResult')


@pytest.mark.feature
def test_bonus_advisor_targets_the_loan_when_it_ranks_first_and_labels_it(app_page):
    page = app_page
    seed_state(page, _state(card_rate=7))
    text = _bonus_advice(page)
    assert f'extra toward {LOAN}' in text
    assert EFFECTIVE_LABEL in text


@pytest.mark.feature
def test_bonus_advisor_follows_the_stated_ranking(app_page):
    page = app_page
    seed_state(page, _state(card_rate=7))
    _set_ranking(page, 'stated')
    text = _bonus_advice(page)
    assert f'extra toward {CARD}' in text
    assert EFFECTIVE_LABEL not in text


def _debt_overview(page):
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.wait_for_selector('#categorySummary .debt-overview-stat', timeout=5000)
    values = page.locator('#categorySummary .debt-overview-stat .debt-overview-stat-value')
    return values.nth(0).inner_text(), values.nth(1).inner_text()


def _snapshot(page):
    return page.evaluate(
        """async () => {
            const s = await window.app.captureNetWorthSnapshot({ source: 'manual', silent: true, skipMilestone: true });
            return { assets: s.totalAssets, liabilities: s.totalLiabilities, netWorth: s.netWorth };
        }""")


@pytest.mark.feature
def test_loan_is_excluded_from_total_debt_and_net_worth_but_counts_in_minimums(app_page):
    page = app_page
    seed_state(page, _state(with_loan=False))
    total_without, min_without = _debt_overview(page)
    nw_without = _snapshot(page)

    seed_state(page, _state(with_loan=True))
    total_with, min_with = _debt_overview(page)
    nw_with = _snapshot(page)

    assert total_with == total_without                  # owed to yourself: not total debt
    assert nw_with == nw_without                        # assets, liabilities and net worth unchanged
    assert min_without == '$100.00'
    assert min_with == '$233.25'                        # card 100 + loan 61.50 x 26 / 12
    assert LOAN_MONTHLY in page.inner_text('#categorySummary')


def _note(page):
    return page.locator('#totalDebtLoanNote')


@pytest.mark.feature
def test_plan_total_debt_notes_the_included_loan_with_its_amount(app_page):
    page = app_page
    seed_state(page, _state())
    _calculate(page)
    assert _note(page).is_visible()
    assert _note(page).inner_text() == 'Includes 401(k) loan: $5,000.00'
    assert _note(page).get_attribute('aria-hidden') is None
    # The total itself still includes the principal (card 6,000 + loan 5,000).
    assert page.inner_text('#totalDebtValue') == '$11,000.00'


@pytest.mark.feature
def test_plan_total_debt_has_no_note_without_a_loan(app_page):
    page = app_page
    seed_state(page, _state(with_loan=False))
    _calculate(page)
    assert _note(page).is_hidden()
    assert _note(page).inner_text() == ''


@pytest.mark.feature
def test_plan_total_debt_has_no_note_for_an_archived_loan(app_page):
    page = app_page
    state = _state()
    state['debts'][1]['archived'] = True
    seed_state(page, state)
    _calculate(page)
    assert _note(page).is_hidden()
    assert page.inner_text('#totalDebtValue') == '$6,000.00'


@pytest.mark.feature
def test_plan_total_debt_note_fits_at_320px_with_large_text(app_page):
    page = app_page
    page.set_viewport_size({'width': 320, 'height': 700})
    seed_state(page, _state())
    page.evaluate("() => { document.documentElement.style.fontSize = '150%'; }")
    _calculate(page, phone=True)
    assert _note(page).is_visible()
    fits = page.evaluate(
        """() => {
            const n = document.getElementById('totalDebtLoanNote');
            const box = n.getBoundingClientRect();
            return {
                noteRight: box.right,
                viewport: document.documentElement.clientWidth,
                pageScroll: document.documentElement.scrollWidth,
                noteScroll: n.scrollWidth <= n.clientWidth + 1,
            };
        }""")
    assert fits['noteRight'] <= fits['viewport']
    assert fits['pageScroll'] <= fits['viewport'] + 1
    assert fits['noteScroll']


@pytest.mark.feature
def test_home_purchase_dti_matches_health_and_counts_the_loan(app_page):
    page = app_page
    with_loan = _state()
    with_loan['incomes'][0]['amount'] = 3000   # biweekly 3000 -> ~6,500/month
    with_loan['settings'] = [{'key': 'healthHousingCostOverride', 'value': 1800}]
    without = _state(with_loan=False)
    without['incomes'][0]['amount'] = 3000
    without['settings'] = with_loan['settings']

    def home_back_end():
        page.click('button[data-page="savings"]')
        page.wait_for_selector('#savingsSection.active', timeout=5000)
        page.click('[data-savings-subtab="home"]')
        page.wait_for_selector('[data-savings-subtab="home"].active', timeout=5000)
        if page.locator('#hpTargetPrice:visible').count() == 0:
            page.click('#hpFormToggle')
            page.wait_for_selector('#hpFormBody.visible', timeout=5000)
        page.fill('#hpTargetPrice', '400000')
        page.fill('#hpDownPaymentPct', '10')
        page.fill('#hpCurrentSavings', '10000')
        page.fill('#hpMonthlyContribution', '500')
        page.fill('#hpHousingCostEstimate', '1800')
        page.click('#hpSaveBtn')
        page.wait_for_selector('.hp-card', timeout=5000)
        return page.locator('.hp-card').nth(1).locator('.health-badge').nth(1).inner_text()

    def health_back_end():
        page.click('button[data-page="health"]')
        page.wait_for_selector('#healthMortgageDtiPanel .health-badge', timeout=10000)
        return page.locator('#healthMortgageDtiPanel .health-badge').nth(1).inner_text()

    seed_state(page, without)
    home_without = home_back_end()
    health_without = health_back_end()
    assert home_without == health_without

    seed_state(page, with_loan)
    home_with = home_back_end()
    health_with = health_back_end()
    assert home_with == health_with
    assert float(home_with.rstrip('%')) > float(home_without.rstrip('%'))


def _health_cards(page):
    """The debt-to-asset card and the live net worth the FIRE card shows (its years-to-FIRE depends on the
    surplus, which the loan does lower, so only the net worth figure is compared)."""
    page.click('button[data-page="health"]')
    page.wait_for_selector('#healthDebtToAssetCard', timeout=10000)
    page.wait_for_selector('#healthFireCard', timeout=10000)
    fire = page.inner_text('#healthFireCard')
    match = re.search(r'Net worth \(live\): (\S+)', fire)
    assert match, fire
    return page.inner_text('#healthDebtToAssetCard'), match.group(1)


def _with_bill(state):
    """A bill, so the FIRE card (which carries the live net worth) is drawn."""
    state['bills'] = [{'id': 1, 'name': 'Rent', 'amount': 900, 'dueDay': 1, 'category': 'Rent / Mortgage', 'accountId': 1}]
    return state


@pytest.mark.feature
def test_health_net_worth_and_debt_to_asset_are_neutral_to_the_loan_deductions(app_page):
    """Health's live net worth and debt-to-asset ratio use the asset total Reports uses: the loan
    deductions that left a counted account are added back, so the loan changes neither."""
    page = app_page
    seed_state(page, _with_bill(_state(with_loan=False)))
    pin_clock(page, '2026-01-20')
    without = _health_cards(page)

    seed_state(page, _with_bill(_state(with_loan=True)))
    pin_clock(page, '2026-01-20')
    with_loan = _health_cards(page)
    # The raw checking balance IS lower by the deductions; the add-back is what makes the cards equal.
    lower = page.evaluate("""() => {
        const a = window.app; const id = a.accounts.find(x => x.name === 'Checking').id;
        const withLoan = a.computeAccountBalance(id, 2026, 0);
        const saved = a.debts; a.debts = [];
        const without = a.computeAccountBalance(id, 2026, 0);
        a.debts = saved;
        return withLoan < without;
    }""")
    assert lower

    assert with_loan == without
    assert with_loan[1].startswith('$')
    # And it is the same figure Reports' snapshot uses.
    seed_state(page, _state(with_loan=True))
    pin_clock(page, '2026-01-20')
    snap = _snapshot(page)
    seed_state(page, _state(with_loan=False))
    pin_clock(page, '2026-01-20')
    assert _snapshot(page) == snap


def _mortgage_dti(page):
    page.click('button[data-page="health"]')
    page.wait_for_selector('#healthMortgageDtiPanel .health-badge', timeout=10000)
    return page.locator('#healthMortgageDtiPanel .health-badge').nth(1).inner_text()


@pytest.mark.feature
def test_a_loan_paid_off_early_leaves_the_minimums_and_the_dti(app_page):
    """Update Balance to 0 (a loan that is not archived): its installment no longer counts toward
    the monthly minimums or the debt-to-income ratio; an open loan still does."""
    def state(loan_balance):
        s = _state(with_loan=True)
        s['incomes'][0]['amount'] = 3000
        s['settings'] = [{'key': 'healthHousingCostOverride', 'value': 1800}]
        s['debts'][1]['accountBalance'] = loan_balance
        s['debts'][1]['updatedAt'] = '2026-02-10'
        return s

    page = app_page
    seed_state(page, state(5000))
    pin_clock(page, '2026-02-10')
    open_total, open_min = _debt_overview(page)
    open_dti = _mortgage_dti(page)
    assert open_min == '$233.25'

    seed_state(page, state(0))
    pin_clock(page, '2026-02-10')
    _, paid_min = _debt_overview(page)
    paid_dti = _mortgage_dti(page)
    assert paid_min == '$100.00'
    assert float(paid_dti.rstrip('%')) < float(open_dti.rstrip('%'))

    without = state(5000)
    without['debts'] = without['debts'][:1]
    seed_state(page, without)
    pin_clock(page, '2026-02-10')
    assert _mortgage_dti(page) == paid_dti
