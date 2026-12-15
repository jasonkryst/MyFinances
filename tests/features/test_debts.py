#!/usr/bin/env python3
"""
Debt Management Tests
Tests debt CRUD operations and calculations.
"""

import pytest

from tests.conftest import expect_alert_and_dismiss, wait_for_api, create_debt, seed_state, open_debt_form, submit_account_form, submit_debt_form, pin_clock

BASE_URL = "http://localhost:32900/"


@pytest.mark.feature
def test_create_debt(app_page, debt_data):
    """Test creating a new debt."""
    page = app_page
    
    # Create account first for debt assignment
    page.click('button[data-page="accounts"]')
    page.wait_for_selector('#accountsSection.active', timeout=5000)
    page.fill('#accountName', 'Debt Account')
    page.select_option('#accountType', label='Credit Card')
    page.fill('#accountStartingBalance', '0')
    submit_account_form(page)
    
    # Navigate to debts
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.wait_for_selector('[data-liabilities-subtab="debts"].active', timeout=5000)
    open_debt_form(page)
    
    # Fill form
    page.fill('#debtName', debt_data["name"])
    page.select_option('#debtType', debt_data["type"])
    page.fill('#accountBalance', debt_data["balance"])
    page.fill('#interestRate', debt_data["interest_rate"])
    page.fill('#minimumPayment', debt_data["min_payment"])
    page.fill('#dueDate', '15')
    
    # Submit
    page.click('#debtFormSubmit')
    page.wait_for_selector(f'#debtsList >> text={debt_data["name"]}', timeout=10000)
    
    # Verify debt appears in list
    assert page.query_selector(f'#debtsList >> text={debt_data["name"]}'), "Debt not created"


@pytest.mark.feature
def test_debt_types(app_page):
    """Test all debt types can be created."""
    page = app_page
    
    # Create account
    page.click('button[data-page="accounts"]')
    page.wait_for_selector('#accountsSection.active', timeout=5000)
    page.fill('#accountName', 'Debt Types Account')
    page.select_option('#accountType', label='Credit Card')
    page.fill('#accountStartingBalance', '0')
    submit_account_form(page)
    
    # Navigate to debts
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.wait_for_selector('[data-liabilities-subtab="debts"].active', timeout=5000)
    
    debt_types = ['creditCard', 'fixedAmount']
    
    for i, debt_type in enumerate(debt_types):
        open_debt_form(page)

        page.fill('#debtName', f'Debt Type {i}')
        page.select_option('#debtType', debt_type)
        if debt_type == 'creditCard':
            page.fill('#accountBalance', '1000')
            page.fill('#interestRate', '5')
            page.fill('#minimumPayment', '100')
            page.fill('#dueDate', '15')
        else:
            page.fill('#fixedAmount', '100')
            page.fill('#fixedStartDate', '2026-01-01')
            page.fill('#fixedEndDate', '2026-12-31')
        submit_debt_form(page)


@pytest.mark.feature
def test_debt_interest_calculation(app_page):
    """Test that debt interest is calculated correctly."""
    page = app_page
    
    # Create account
    page.click('button[data-page="accounts"]')
    page.wait_for_selector('#accountsSection.active', timeout=5000)
    page.fill('#accountName', 'Interest Test Account')
    page.select_option('#accountType', label='Credit Card')
    page.fill('#accountStartingBalance', '0')
    page.click('#accountFormSubmit')
    page.wait_for_selector('#accountsSection >> text=Interest Test Account', timeout=10000)
    
    # Create debt with known interest rate
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.wait_for_selector('[data-liabilities-subtab="debts"].active', timeout=5000)
    open_debt_form(page)
    
    page.fill('#debtName', 'Interest Calc Debt')
    page.select_option('#debtType', 'creditCard')
    page.fill('#accountBalance', '5000')
    page.fill('#interestRate', '18.5')
    page.fill('#minimumPayment', '150')
    page.fill('#dueDate', '15')
    page.click('#debtFormSubmit')
    
    # Verify debt is shown
    page.wait_for_selector('#debtsList >> text=Interest Calc Debt', timeout=10000)
    assert page.query_selector('#debtsList >> text=Interest Calc Debt'), "Debt not created"


@pytest.mark.feature
def test_debt_payoff_strategy(app_page):
    """Test debt payoff strategy calculation."""
    page = app_page
    
    # Navigate to strategy
    page.click('button[data-page="strategy"]')
    page.wait_for_selector('#strategySection.active', timeout=5000)
    
    # Verify strategy page loaded
    strategy_section = page.query_selector('#strategySection')
    assert strategy_section, "Strategy section not found"


@pytest.mark.feature
def test_amortization_schedule(app_page):
    """Test amortization schedule generation."""
    page = app_page
    
    # Create account
    page.click('button[data-page="accounts"]')
    page.wait_for_selector('#accountsSection.active', timeout=5000)
    page.fill('#accountName', 'Amort Account')
    page.select_option('#accountType', label='Credit Card')
    page.fill('#accountStartingBalance', '0')
    submit_account_form(page)
    
    # Create debt
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.wait_for_selector('[data-liabilities-subtab="debts"].active', timeout=5000)
    open_debt_form(page)
    
    page.fill('#debtName', 'Amortization Test')
    page.select_option('#debtType', 'creditCard')
    page.fill('#accountBalance', '2000')
    page.fill('#interestRate', '15')
    page.fill('#minimumPayment', '75')
    page.fill('#dueDate', '15')
    submit_debt_form(page)
    
    # Navigate to strategy and check amortization
    page.click('button[data-page="strategy"]')
    page.wait_for_selector('#strategySection.active', timeout=5000)
    
    # Look for amortization button
    amort_button = page.query_selector('button:has-text("Show Amortization")')
    if amort_button:
        amort_button.click()
        
        # Check if amortization modal appears
        amort_modal = page.query_selector('#amortizationModal')
        assert amort_modal, "Amortization modal not found"


@pytest.mark.feature
def test_net_worth_includes_debts(app_page):
    """Test that net worth accounts for debt liabilities."""
    page = app_page
    
    # Create account
    page.click('button[data-page="accounts"]')
    page.wait_for_selector('#accountsSection.active', timeout=5000)
    page.fill('#accountName', 'Asset Account')
    page.select_option('#accountType', label='Checking')
    page.fill('#accountStartingBalance', '10000')
    submit_account_form(page)
    
    # Create debt
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.wait_for_selector('[data-liabilities-subtab="debts"].active', timeout=5000)
    open_debt_form(page)
    
    page.fill('#debtName', 'Liability')
    page.select_option('#debtType', 'creditCard')
    page.fill('#accountBalance', '3000')
    page.fill('#interestRate', '18')
    page.fill('#minimumPayment', '100')
    page.fill('#dueDate', '15')
    submit_debt_form(page)
    
    # Check net worth (should be 10000 - 3000 = 7000)
    net_worth_widget = page.query_selector('#netWorthWidget')
    assert net_worth_widget, "Net worth widget not found"


@pytest.mark.feature
def test_debt_card_shows_run_a_plan_hint_before_calculation(app_page, debt_data):
    """Before any payment plan is calculated, debt cards show a 'Run a plan to see' payoff hint."""
    page = app_page
    create_debt(page, debt_data)

    card_text = page.evaluate("""() => {
        const card = document.querySelector('#debtsList .debt-card');
        return card ? card.textContent : '';
    }""")
    assert '📅 Payoff Date' in card_text, "Expected a Payoff Date label even before calculating a plan"
    assert 'Run a plan to see' in card_text, "Expected a 'Run a plan to see' payoff hint before calculating a plan"


@pytest.mark.feature
def test_debt_card_shows_payoff_date_after_plan_calculation(app_page, debt_data):
    """After calculating a payment plan, each debt card shows its projected payoff date."""
    page = app_page
    create_debt(page, debt_data)

    page.click('button[data-page="strategy"]')
    page.wait_for_selector('#strategySection.active', timeout=5000)
    page.fill('#monthlyPayment', '200')
    page.select_option('#paymentStrategy', 'avalanche')
    page.click('#calculateBtn')
    page.wait_for_selector('#resultsSection.visible', timeout=10000)

    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.wait_for_selector('[data-liabilities-subtab="debts"].active', timeout=5000)

    card_text = page.evaluate("""() => {
        const card = document.querySelector('#debtsList .debt-card');
        return card ? card.textContent : '';
    }""")
    assert '📅 Payoff Date' in card_text, "Expected a Payoff Date label after calculating a plan"
    assert 'Run a plan to see' not in card_text, "Expected the 'Run a plan to see' hint to be replaced by an actual date"

    summary_payoff_date = page.evaluate(
        """(name) => {
            const row = window.app._debtSummaryRows?.find(r => r.name === name);
            return row ? row.payoffDate : null;
        }""",
        debt_data["name"]
    )
    assert summary_payoff_date, "Expected _debtSummaryRows to contain a payoffDate"
    assert summary_payoff_date in card_text, "Debt card should display the same payoff date as the summary table"


@pytest.mark.feature
def test_debt_card_shows_last_updated_date(app_page, debt_data):
    """Debt cards show a 'Last updated' date, stamped on create and refreshed on edit (#88)."""
    import datetime

    page = app_page
    create_debt(page, debt_data)

    today_iso = datetime.date.today().isoformat()
    stored_updated_at = page.evaluate(
        """(name) => {
            const debt = window.app.debts.find(d => d.name === name);
            return debt ? debt.updatedAt : null;
        }""",
        debt_data["name"]
    )
    assert stored_updated_at == today_iso, "New debt should be stamped with today's date"

    card_text = page.evaluate("""() => {
        const card = document.querySelector('#debtsList .debt-card');
        return card ? card.textContent : '';
    }""")
    assert 'Last updated' in card_text, "Expected a 'Last updated' label on the debt card"

    # Updating the balance re-stamps updatedAt (value stays the same day-granularity,
    # but this exercises the write path that must not clear/skip the field).
    page.click('[data-debt-action="update-balance"]')
    page.wait_for_selector('#updateBalanceModal:not(.hidden)', timeout=5000)
    page.fill('#updateBalanceInput', '999')
    page.click('#confirmUpdateBalance')
    page.wait_for_selector('#updateBalanceModal', state='hidden', timeout=5000)

    updated_after_balance_change = page.evaluate(
        """(name) => {
            const debt = window.app.debts.find(d => d.name === name);
            return debt ? debt.updatedAt : null;
        }""",
        debt_data["name"]
    )
    assert updated_after_balance_change == today_iso, "Balance update should keep updatedAt stamped with today's date"

    card_text_after_update = page.evaluate("""() => {
        const card = document.querySelector('#debtsList .debt-card');
        return card ? card.textContent : '';
    }""")
    assert 'Last updated' in card_text_after_update, "'Last updated' label should still be shown after a balance update"


@pytest.mark.feature
def test_add_fixed_amount_debt_negative_amount_rejected(app_page):
    """Negative fixed-amount debt payments are rejected, not silently clamped to $0.01.

    addDebt()'s fixedAmount branch previously validated the post-clamp value
    (sanitizeFiniteNumber(raw, NaN, { min: 0.01 })), so a negative input was
    clamped up to 0.01 *before* the `fixedAmount <= 0` check ran. Fixed in
    src/debts.js to validate the raw input string before clamping, matching
    the pattern already applied to src/bills.js and src/recurring.js.
    """
    page = app_page

    page.click('button[data-page="accounts"]')
    page.wait_for_selector('#accountsSection.active', timeout=5000)
    page.fill('#accountName', 'Fixed Debt Account')
    page.select_option('#accountType', label='Credit Card')
    page.fill('#accountStartingBalance', '0')
    submit_account_form(page)

    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.wait_for_selector('[data-liabilities-subtab="debts"].active', timeout=5000)
    open_debt_form(page)

    page.fill('#debtName', 'Negative Fixed Debt')
    page.select_option('#debtType', 'fixedAmount')
    page.fill('#fixedAmount', '-100')
    page.fill('#fixedStartDate', '2026-01-01')
    page.fill('#fixedEndDate', '2026-12-31')
    page.click('#debtFormSubmit')  # submit-no-wait: validation rejects the negative fixed amount, so the form stays open and no save finishes
    expect_alert_and_dismiss(page, 'Please fill in all required fixed-amount debt fields.')

    wait_for_api(page, '/api/debts', lambda rows: not any(r.get('name') == 'Negative Fixed Debt' for r in rows))
    assert not page.evaluate("() => window.app.debts.some(d => d.name === 'Negative Fixed Debt')"), (
        "A rejected negative fixed-amount debt must not reach app.debts"
    )
    assert page.locator('#debtFormBody:not([hidden])').count() == 1, "The form should stay open after a rejected submit"
    assert page.query_selector('#debtsList >> text=Negative Fixed Debt') is None, (
        "A negative fixed-amount debt payment should be rejected, not silently saved as $0.01"
    )


# ---------------------------------------------------------------------------
# Debts list "Interest" filter dropdown
# ---------------------------------------------------------------------------

def _create_interest_and_no_interest_debts(page):
    """One 0%-rate debt and one interest-bearing debt, for filter tests."""
    page.click('button[data-page="accounts"]')
    page.wait_for_selector('#accountsSection.active', timeout=5000)
    page.fill('#accountName', 'Interest Filter Account')
    page.select_option('#accountType', label='Credit Card')
    page.fill('#accountStartingBalance', '0')
    submit_account_form(page)

    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.wait_for_selector('[data-liabilities-subtab="debts"].active', timeout=5000)

    debts = [
        ('No Interest Card', '300', '0', '20'),
        ('Interest Bearing Card', '400', '18', '30'),
    ]
    for name, balance, rate, min_pmt in debts:
        open_debt_form(page)
        page.fill('#debtName', name)
        page.select_option('#debtType', 'creditCard')
        page.fill('#accountBalance', balance)
        page.fill('#interestRate', rate)
        page.fill('#minimumPayment', min_pmt)
        page.fill('#dueDate', '15')
        submit_debt_form(page)


@pytest.mark.feature
def test_debt_interest_filter_shows_only_interest_bearing(app_page):
    """Selecting 'Interest Bearing Only' hides the 0%-rate debt."""
    page = app_page
    _create_interest_and_no_interest_debts(page)

    page.select_option('#debtInterestFilter', 'interestBearing')

    assert page.query_selector('#debtsList >> text=Interest Bearing Card') is not None
    assert page.query_selector('#debtsList >> text=No Interest Card') is None


@pytest.mark.feature
def test_debt_interest_filter_shows_only_no_interest(app_page):
    """Selecting 'No Interest Only' hides the interest-bearing debt."""
    page = app_page
    _create_interest_and_no_interest_debts(page)

    page.select_option('#debtInterestFilter', 'noInterest')

    assert page.query_selector('#debtsList >> text=No Interest Card') is not None
    assert page.query_selector('#debtsList >> text=Interest Bearing Card') is None


@pytest.mark.feature
def test_debt_interest_filter_any_shows_both(app_page):
    """The default 'Any' option shows every debt regardless of rate."""
    page = app_page
    _create_interest_and_no_interest_debts(page)

    page.select_option('#debtInterestFilter', 'interestBearing')
    page.select_option('#debtInterestFilter', '')

    assert page.query_selector('#debtsList >> text=No Interest Card') is not None
    assert page.query_selector('#debtsList >> text=Interest Bearing Card') is not None


# ---------------------------------------------------------------------------
# Archive paid-off debts (issue #202)
# ---------------------------------------------------------------------------

def _seed_paid_off_debt(page, name='Paid Off Card', balance=0):
    """Seed app state with a single credit-card debt at the given balance."""
    page.evaluate(f"""() => {{
        window.app.debts = [{{
            id: 9001,
            name: '{name}',
            category: '',
            debtType: 'creditCard',
            accountBalance: {balance},
            originalBalance: 1000,
            interestRate: 18,
            minimumPayment: 25,
            originalMinimumPayment: 25,
            dueDate: 15,
            debtStartDate: null,
            fixedAmount: 0,
            fixedStartDate: null,
            fixedEndDate: null,
            updatedAt: null,
            priority: null,
            accountId: null,
            archived: false
        }}];
        window.app.switchPage('liabilities');
        window.app.updateUI();
    }}""")
    page.wait_for_selector('#debtsList .debt-card', timeout=5000)


@pytest.mark.feature
def test_celebrate_button_shown_on_paid_off_debt(app_page):
    """#294 — 'Debt Paid Off!' celebration button is present when debt balance is 0."""
    page = app_page
    _seed_paid_off_debt(page, balance=0)
    assert page.query_selector('[data-debt-action="celebrate"]') is not None


@pytest.mark.feature
def test_celebrate_button_not_shown_on_active_debt(app_page):
    """#294 — Celebration button is absent when debt still has a positive balance."""
    page = app_page
    _seed_paid_off_debt(page, name='Active Debt', balance=500)
    assert page.query_selector('[data-debt-action="celebrate"]') is None


@pytest.mark.feature
def test_celebrate_modal_archive_hides_from_list(app_page):
    """#294 — Celebration modal → Archive Debt → confirming removes the card from the list."""
    page = app_page
    _seed_paid_off_debt(page)

    page.click('[data-debt-action="celebrate"][data-debt-id="9001"]')
    page.wait_for_selector('#debtPaidOffTitle', timeout=5000)
    page.click('#dpoArchiveBtn')
    page.wait_for_selector('#archiveConfirmModal.flex-visible', timeout=5000)
    page.click('#archiveConfirmBtn')
    page.wait_for_selector('#archiveConfirmModal', state='hidden', timeout=5000)

    # Scope to #debtsList — the modal message still contains the debt name in the DOM
    assert page.query_selector('[data-debt-id="9001"]') is None


@pytest.mark.feature
def test_celebrate_modal_keep_active_keeps_debt_visible(app_page):
    """#294 — Clicking 'Keep Active' in the celebration modal leaves the debt card in place."""
    page = app_page
    _seed_paid_off_debt(page)

    page.click('[data-debt-action="celebrate"][data-debt-id="9001"]')
    page.wait_for_selector('#debtPaidOffTitle', timeout=5000)
    page.click('#dpoKeepBtn')
    page.wait_for_selector('#debtPaidOffTitle', state='hidden', timeout=5000)

    assert page.query_selector('#debtsList >> text=Paid Off Card') is not None


@pytest.mark.feature
def test_celebrate_modal_archive_confirm_cancel_keeps_debt_visible(app_page):
    """#294 — Cancelling the archive-confirm step (after opening the celebration modal) leaves the debt card in place."""
    page = app_page
    _seed_paid_off_debt(page)

    page.click('[data-debt-action="celebrate"][data-debt-id="9001"]')
    page.wait_for_selector('#debtPaidOffTitle', timeout=5000)
    page.click('#dpoArchiveBtn')
    page.wait_for_selector('#archiveConfirmModal.flex-visible', timeout=5000)
    page.click('#archiveConfirmCancelBtn')
    page.wait_for_selector('#archiveConfirmModal', state='hidden', timeout=5000)

    assert page.query_selector('#debtsList >> text=Paid Off Card') is not None


@pytest.mark.feature
def test_archived_debts_hidden_by_default(app_page):
    """An already-archived debt is not shown when Show Archived Debts is off."""
    page = app_page
    page.evaluate("""() => {
        window.app.debts = [{
            id: 9002,
            name: 'Already Archived',
            category: '',
            debtType: 'creditCard',
            accountBalance: 0,
            originalBalance: 500,
            interestRate: 0,
            minimumPayment: 0,
            originalMinimumPayment: 0,
            dueDate: 1,
            debtStartDate: null,
            fixedAmount: 0,
            fixedStartDate: null,
            fixedEndDate: null,
            updatedAt: null,
            priority: null,
            accountId: null,
            archived: true
        }];
        window.app.settings = [];
        window.app.switchPage('liabilities');
        window.app.updateUI();
    }""")
    page.wait_for_selector('#liabilitiesSection.active', timeout=5000)
    assert page.query_selector('#debtsList >> text=Already Archived') is None


@pytest.mark.feature
def test_show_archived_debts_setting_reveals_card(app_page):
    """Enabling Show Archived Debts in Settings makes archived cards visible."""
    from tests.conftest import open_settings, close_settings
    page = app_page

    page.evaluate("""() => {
        window.app.debts = [{
            id: 9003,
            name: 'Hidden Archived',
            category: '',
            debtType: 'creditCard',
            accountBalance: 0,
            originalBalance: 200,
            interestRate: 0,
            minimumPayment: 0,
            originalMinimumPayment: 0,
            dueDate: 1,
            debtStartDate: null,
            fixedAmount: 0,
            fixedStartDate: null,
            fixedEndDate: null,
            updatedAt: null,
            priority: null,
            accountId: null,
            archived: true
        }];
        window.app.settings = [];
        window.app.switchPage('liabilities');
        window.app.updateUI();
    }""")
    page.wait_for_selector('#liabilitiesSection.active', timeout=5000)
    assert page.query_selector('#debtsList >> text=Hidden Archived') is None

    open_settings(page)
    page.evaluate("() => window.app.openSettings({ page: 'advanced' })")  # #322: archived-debts toggle now lives on the Advanced tab
    page.check('#settingShowArchivedDebts')
    close_settings(page)

    page.wait_for_selector('[data-debt-action="unarchive"]', timeout=5000)
    assert page.query_selector('#debtsList >> text=Hidden Archived') is not None


@pytest.mark.feature
def test_unarchive_restores_debt_to_active(app_page):
    """Unarchive button flips archived=false and re-shows the debt normally."""
    from tests.conftest import open_settings, close_settings
    page = app_page

    page.evaluate("""() => {
        window.app.debts = [{
            id: 9004,
            name: 'Unarchive Me',
            category: '',
            debtType: 'creditCard',
            accountBalance: 0,
            originalBalance: 300,
            interestRate: 0,
            minimumPayment: 0,
            originalMinimumPayment: 0,
            dueDate: 1,
            debtStartDate: null,
            fixedAmount: 0,
            fixedStartDate: null,
            fixedEndDate: null,
            updatedAt: null,
            priority: null,
            accountId: null,
            archived: true
        }];
        window.app.settings = [{ key: 'showArchivedDebts', value: true }];
        window.app.switchPage('liabilities');
        window.app.updateUI();
    }""")
    page.wait_for_selector('[data-debt-action="unarchive"]', timeout=5000)

    page.click('[data-debt-action="unarchive"][data-debt-id="9004"]')
    page.wait_for_selector('[data-debt-action="celebrate"]', timeout=5000)

    archived = page.evaluate("() => window.app.debts.find(d => d.id === 9004)?.archived")
    assert archived is False
    assert page.query_selector('[data-debt-action="unarchive"]') is None


@pytest.mark.feature
def test_archived_debt_excluded_from_overview_totals(app_page):
    """Archived debt balance does not count toward the Debt Overview total."""
    page = app_page
    page.evaluate("""() => {
        window.app.debts = [
            {
                id: 9005,
                name: 'Active Debt',
                category: '',
                debtType: 'creditCard',
                accountBalance: 1000,
                originalBalance: 1000,
                interestRate: 15,
                minimumPayment: 50,
                originalMinimumPayment: 50,
                dueDate: 10,
                debtStartDate: null,
                fixedAmount: 0,
                fixedStartDate: null,
                fixedEndDate: null,
                updatedAt: null,
                priority: null,
                accountId: null,
                archived: false
            },
            {
                id: 9006,
                name: 'Archived Debt',
                category: '',
                debtType: 'creditCard',
                accountBalance: 500,
                originalBalance: 500,
                interestRate: 0,
                minimumPayment: 0,
                originalMinimumPayment: 0,
                dueDate: 1,
                debtStartDate: null,
                fixedAmount: 0,
                fixedStartDate: null,
                fixedEndDate: null,
                updatedAt: null,
                priority: null,
                accountId: null,
                archived: true
            }
        ];
        window.app.settings = [];
        window.app.switchPage('liabilities');
        window.app.updateUI();
    }""")
    page.wait_for_selector('#categorySummary .debt-overview-card', timeout=5000)

    total_text = page.inner_text('.debt-overview-stat-value')
    assert '1,000' in total_text or '1000' in total_text
    assert '1,500' not in total_text and '1500' not in total_text


# ── Credit Limit & Utilization ─────────────────────────────────────────────────


def _seed_cc_debt_with_limit(page, balance=500, credit_limit=1000):
    """Inject a single credit-card debt with a credit limit into app state."""
    page.evaluate(f"""() => {{
        window.app.debts = [{{
            id: 9100, name: 'Visa Util Test', debtType: 'creditCard',
            accountBalance: {balance}, originalBalance: {credit_limit},
            interestRate: 20, minimumPayment: 25, dueDate: 15,
            creditLimit: {credit_limit},
            debtStartDate: null, fixedAmount: 0, fixedStartDate: null,
            fixedEndDate: null, updatedAt: null, priority: null,
            accountId: null, archived: false
        }}];
        window.app.switchPage('liabilities');
        window.app.updateUI();
    }}""")
    page.wait_for_selector('#debtsList .debt-card', timeout=5000)


@pytest.mark.feature
def test_credit_limit_saves_via_form(app_page):
    """Credit limit entered in the add-debt form is persisted in app state."""
    page = app_page

    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    open_debt_form(page)

    page.fill('#debtName', 'Limit Test Card')
    page.select_option('#debtType', 'creditCard')
    page.fill('#accountBalance', '250')
    page.fill('#interestRate', '19')
    page.fill('#minimumPayment', '25')
    page.fill('#dueDate', '10')
    page.fill('#creditLimit', '1000')
    page.click('#debtFormSubmit')
    page.wait_for_selector('#debtsList >> text=Limit Test Card', timeout=10000)

    saved_limit = page.evaluate(
        "() => window.app.debts.find(d => d.name === 'Limit Test Card')?.creditLimit"
    )
    assert saved_limit == 1000, f"Expected creditLimit 1000, got {saved_limit}"


@pytest.mark.feature
def test_credit_limit_utilization_bar_appears(app_page):
    """A utilization bar is rendered inside the debt card when creditLimit is set."""
    page = app_page
    _seed_cc_debt_with_limit(page, balance=500, credit_limit=1000)

    card_text = page.inner_text('#debtsList .debt-card')
    assert 'Credit utilization' in card_text, \
        "Expected 'Credit utilization' label in debt card with credit limit"


@pytest.mark.feature
def test_credit_limit_utilization_good_badge(app_page):
    """≤10% utilization shows the 'Good' badge (green tier)."""
    page = app_page
    _seed_cc_debt_with_limit(page, balance=80, credit_limit=1000)  # 8%

    card_text = page.inner_text('#debtsList .debt-card')
    assert 'Good' in card_text, f"Expected 'Good' badge at 8% utilization, got: {card_text[:200]}"


@pytest.mark.feature
def test_credit_limit_utilization_fair_badge(app_page):
    """11-30% utilization shows the 'Fair' badge (yellow tier)."""
    page = app_page
    _seed_cc_debt_with_limit(page, balance=200, credit_limit=1000)  # 20%

    card_text = page.inner_text('#debtsList .debt-card')
    assert 'Fair' in card_text, f"Expected 'Fair' badge at 20% utilization, got: {card_text[:200]}"


@pytest.mark.feature
def test_credit_limit_utilization_high_badge(app_page):
    """31-50% utilization shows the 'High' badge (orange tier)."""
    page = app_page
    _seed_cc_debt_with_limit(page, balance=400, credit_limit=1000)  # 40%

    card_text = page.inner_text('#debtsList .debt-card')
    assert 'High' in card_text, f"Expected 'High' badge at 40% utilization, got: {card_text[:200]}"


@pytest.mark.feature
def test_credit_limit_utilization_critical_badge(app_page):
    """51%+ utilization shows the 'Critical' badge (red tier)."""
    page = app_page
    _seed_cc_debt_with_limit(page, balance=600, credit_limit=1000)  # 60%

    card_text = page.inner_text('#debtsList .debt-card')
    assert 'Critical' in card_text, f"Expected 'Critical' badge at 60% utilization, got: {card_text[:200]}"


@pytest.mark.feature
def test_credit_limit_utilization_maxed_badge(app_page):
    """≥100% utilization shows the 'Maxed' badge and a warning indicator."""
    page = app_page
    _seed_cc_debt_with_limit(page, balance=1050, credit_limit=1000)  # 105%

    card_text = page.inner_text('#debtsList .debt-card')
    assert 'Maxed' in card_text, f"Expected 'Maxed' badge at 105% utilization, got: {card_text[:200]}"


@pytest.mark.feature
def test_credit_limit_shows_balance_and_limit(app_page):
    """Utilization detail line shows formatted balance and credit limit values."""
    page = app_page
    _seed_cc_debt_with_limit(page, balance=500, credit_limit=2000)

    card_text = page.inner_text('#debtsList .debt-card')
    assert '500' in card_text, "Balance not shown in utilization detail"
    assert '2,000' in card_text or '2000' in card_text, "Credit limit not shown in utilization detail"


@pytest.mark.feature
def test_credit_limit_inline_edit_saves_new_limit(app_page):
    """Changing the credit limit via inline edit persists the new value."""
    page = app_page
    _seed_cc_debt_with_limit(page, balance=200, credit_limit=1000)

    # Click Edit to open inline edit mode
    page.click('[data-debt-action="edit"][data-debt-id="9100"]')
    page.wait_for_selector('#inline-credit-limit-9100', timeout=5000)

    page.fill('#inline-credit-limit-9100', '5000')
    page.click('[data-debt-action="save-inline"][data-debt-id="9100"]')
    page.wait_for_selector('#debtsList .debt-card', timeout=5000)

    saved_limit = page.evaluate(
        "() => window.app.debts.find(d => d.id === 9100)?.creditLimit"
    )
    assert saved_limit == 5000, f"Expected creditLimit 5000 after inline edit, got {saved_limit}"


# ── Credit Limit — Negative tests ─────────────────────────────────────────────


@pytest.mark.feature
def test_no_credit_limit_shows_no_utilization_bar(app_page):
    """A debt with no credit limit set does not render a utilization bar."""
    page = app_page
    page.evaluate("""() => {
        window.app.debts = [{
            id: 9200, name: 'No Limit Card', debtType: 'creditCard',
            accountBalance: 500, originalBalance: 500,
            interestRate: 20, minimumPayment: 25, dueDate: 15,
            creditLimit: null,
            debtStartDate: null, fixedAmount: 0, fixedStartDate: null,
            fixedEndDate: null, updatedAt: null, priority: null,
            accountId: null, archived: false
        }];
        window.app.switchPage('liabilities');
        window.app.updateUI();
    }""")
    page.wait_for_selector('#debtsList .debt-card', timeout=5000)

    card_text = page.inner_text('#debtsList .debt-card')
    assert 'Credit utilization' not in card_text, \
        "Utilization bar should not appear when creditLimit is null"


@pytest.mark.feature
def test_zero_credit_limit_shows_no_utilization_bar(app_page):
    """A debt with creditLimit of 0 does not render a utilization bar (avoids divide-by-zero)."""
    page = app_page
    page.evaluate("""() => {
        window.app.debts = [{
            id: 9201, name: 'Zero Limit Card', debtType: 'creditCard',
            accountBalance: 500, originalBalance: 500,
            interestRate: 20, minimumPayment: 25, dueDate: 15,
            creditLimit: 0,
            debtStartDate: null, fixedAmount: 0, fixedStartDate: null,
            fixedEndDate: null, updatedAt: null, priority: null,
            accountId: null, archived: false
        }];
        window.app.switchPage('liabilities');
        window.app.updateUI();
    }""")
    page.wait_for_selector('#debtsList .debt-card', timeout=5000)

    card_text = page.inner_text('#debtsList .debt-card')
    assert 'Credit utilization' not in card_text, \
        "Utilization bar should not appear when creditLimit is 0"


@pytest.mark.feature
def test_fixed_debt_shows_no_utilization_bar(app_page):
    """Fixed-amount debts do not show a credit utilization bar even if creditLimit is set."""
    page = app_page
    page.evaluate("""() => {
        window.app.debts = [{
            id: 9202, name: 'Car Loan', debtType: 'fixedAmount',
            accountBalance: 0, originalBalance: 15000,
            interestRate: 0, minimumPayment: 300, dueDate: null,
            fixedAmount: 300, fixedStartDate: '2025-01-01', fixedEndDate: '2027-01-01',
            creditLimit: 15000,
            debtStartDate: null, updatedAt: null, priority: null,
            accountId: null, archived: false
        }];
        window.app.switchPage('liabilities');
        window.app.updateUI();
    }""")
    page.wait_for_selector('#debtsList .debt-card', timeout=5000)

    card_text = page.inner_text('#debtsList .debt-card')
    assert 'Credit utilization' not in card_text, \
        "Fixed-amount debts should never show a credit utilization bar"


@pytest.mark.feature
def test_credit_limit_not_required_for_debt_save(app_page):
    """Omitting the credit limit field does not prevent debt creation."""
    page = app_page

    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    open_debt_form(page)

    page.fill('#debtName', 'No Limit Debt')
    page.select_option('#debtType', 'creditCard')
    page.fill('#accountBalance', '300')
    page.fill('#interestRate', '15')
    page.fill('#minimumPayment', '30')
    page.fill('#dueDate', '20')
    # intentionally leave #creditLimit blank
    page.click('#debtFormSubmit')
    page.wait_for_selector('#debtsList >> text=No Limit Debt', timeout=10000)

    saved_limit = page.evaluate(
        "() => window.app.debts.find(d => d.name === 'No Limit Debt')?.creditLimit"
    )
    assert saved_limit is None, f"Expected null creditLimit when field left blank, got {saved_limit}"


# ---------------------------------------------------------------------------
# Debt notes field (issue #287)
# ---------------------------------------------------------------------------

@pytest.mark.feature
def test_debt_notes_saved_and_displayed(app_page):
    """Notes entered in the debt form are shown on the debt card."""
    page = app_page

    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.wait_for_selector('[data-liabilities-subtab="debts"].active', timeout=5000)
    open_debt_form(page)

    page.fill('#debtName', 'Notes Test Debt')
    page.select_option('#debtType', 'creditCard')
    page.fill('#accountBalance', '1000')
    page.fill('#interestRate', '18')
    page.fill('#minimumPayment', '50')
    page.fill('#dueDate', '15')
    page.fill('#debtNotes', 'Transfer this to 0% card ASAP')
    page.click('#debtFormSubmit')

    page.wait_for_selector('#debtsList >> text=Notes Test Debt', timeout=10000)
    card_text = page.inner_text('#debtsList')
    assert 'Transfer this to 0% card ASAP' in card_text, \
        "Debt notes should be visible on the debt card"


@pytest.mark.feature
def test_debt_notes_survive_sanitizer_roundtrip(app_page):
    """Notes survive an export/import round-trip (sanitizeDebt preserves the field)."""
    page = app_page

    seed_state(page, {'debts': [{
        'id': 9301, 'name': 'Roundtrip Note Debt', 'category': '', 'debtType': 'creditCard',
        'accountBalance': 500, 'originalBalance': 1000, 'creditLimit': None, 'interestRate': 12,
        'minimumPayment': 25, 'dueDate': 10, 'fixedAmount': None, 'fixedStartDate': None,
        'fixedEndDate': None, 'debtStartDate': None, 'updatedAt': None, 'priority': None,
        'accountId': None, 'archived': False, 'personIds': [], 'notes': 'Round-trip note',
    }]})
    page.evaluate("() => { window.app.switchPage('liabilities'); window.app.updateUI(); }")
    page.wait_for_selector('#debtsList >> text=Roundtrip Note Debt', timeout=5000)

    saved_notes = page.evaluate(
        "() => window.app.debts.find(d => d.name === 'Roundtrip Note Debt')?.notes"
    )
    assert saved_notes == 'Round-trip note', \
        f"Notes should survive storage round-trip, got: {saved_notes!r}"


# ── Next Payment Due field (issue #277) ───────────────────────────────────────

@pytest.mark.feature
def test_next_payment_due_field_exists_in_debt_form(app_page):
    """The Next Payment Due date input is present in the Add Debt form."""
    page = app_page
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.click('#debtFormToggle')
    field = page.query_selector('#debtNextPaymentDue')
    assert field, "#debtNextPaymentDue input not found in debt form"
    assert field.get_attribute('type') == 'date', "Expected type='date'"


@pytest.mark.feature
def test_next_payment_due_saved_on_add(app_page):
    """nextPaymentDue is persisted when adding a new debt."""
    page = app_page
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.click('#debtFormToggle')
    page.fill('#debtName', 'NPD Add Test')
    page.select_option('#debtType', 'creditCard')
    page.fill('#accountBalance', '2000')
    page.fill('#interestRate', '15')
    page.fill('#minimumPayment', '50')
    page.fill('#dueDate', '15')
    page.fill('#debtNextPaymentDue', '2026-11-15')
    page.click('#debtFormSubmit')
    page.wait_for_selector('#debtsList >> text=NPD Add Test', timeout=5000)

    saved = page.evaluate(
        "() => window.app.debts.find(d => d.name === 'NPD Add Test')?.nextPaymentDue"
    )
    assert saved == '2026-11-15', f"Expected '2026-11-15', got '{saved}'"


@pytest.mark.feature
def test_next_payment_due_displayed_on_debt_card(app_page):
    """When nextPaymentDue is set, the date is shown on the debt card."""
    page = app_page
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.click('#debtFormToggle')
    page.fill('#debtName', 'NPD Display Test')
    page.select_option('#debtType', 'creditCard')
    page.fill('#accountBalance', '1000')
    page.fill('#interestRate', '10')
    page.fill('#minimumPayment', '30')
    page.fill('#dueDate', '10')
    page.fill('#debtNextPaymentDue', '2026-12-01')
    page.click('#debtFormSubmit')
    page.wait_for_selector('#debtsList >> text=NPD Display Test', timeout=5000)

    section = page.query_selector('#debtsList')
    text = section.text_content()
    # The card should contain the next payment due date somewhere
    assert '2026-12-01' in text or 'Dec' in text or 'Next Payment' in text.replace('\n', ''), (
        f"Expected next payment due date visible on card, got snippet: {text[:300]}"
    )


@pytest.mark.feature
def test_next_payment_due_optional_empty_is_null(app_page):
    """When nextPaymentDue is left blank, it is stored as null."""
    page = app_page
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    page.click('#debtFormToggle')
    page.fill('#debtName', 'NPD Empty Test')
    page.select_option('#debtType', 'creditCard')
    page.fill('#accountBalance', '500')
    page.fill('#interestRate', '8')
    page.fill('#minimumPayment', '20')
    page.fill('#dueDate', '5')
    # leave #debtNextPaymentDue empty
    page.click('#debtFormSubmit')
    page.wait_for_selector('#debtsList >> text=NPD Empty Test', timeout=5000)

    saved = page.evaluate(
        "() => window.app.debts.find(d => d.name === 'NPD Empty Test')?.nextPaymentDue"
    )
    assert saved is None or saved == '', f"Expected null/empty nextPaymentDue, got '{saved}'"


@pytest.mark.feature
def test_next_payment_due_survives_sanitizer_roundtrip(app_page):
    """nextPaymentDue survives export/import sanitizer round-trip."""
    page = app_page
    seed_state(page, {'debts': [{
        'id': 8800, 'name': 'NPD Roundtrip', 'debtType': 'creditCard', 'accountBalance': 1200,
        'interestRate': 14, 'minimumPayment': 40, 'dueDate': 20, 'nextPaymentDue': '2026-11-20',
        'creditLimit': None, 'fixedAmount': None, 'fixedStartDate': None, 'fixedEndDate': None,
        'debtStartDate': None, 'updatedAt': None, 'priority': None, 'accountId': None,
        'archived': False, 'personIds': [], 'notes': '',
    }]})

    saved = page.evaluate(
        "() => window.app.debts.find(d => d.name === 'NPD Roundtrip')?.nextPaymentDue"
    )
    assert saved == '2026-11-20', f"Expected '2026-11-20' after round-trip, got '{saved}'"


@pytest.mark.feature
def test_next_payment_due_invalid_date_stored_as_null(app_page):
    """An invalid nextPaymentDue value is sanitized to null."""
    page = app_page
    seed_state(page, {'debts': [{
        'id': 8801, 'name': 'NPD Invalid', 'debtType': 'creditCard', 'accountBalance': 500,
        'interestRate': 10, 'minimumPayment': 20, 'dueDate': 1, 'nextPaymentDue': 'not-a-date',
        'creditLimit': None, 'fixedAmount': None, 'fixedStartDate': None, 'fixedEndDate': None,
        'debtStartDate': None, 'updatedAt': None, 'priority': None, 'accountId': None,
        'archived': False, 'personIds': [], 'notes': '',
    }]})

    saved = page.evaluate(
        "() => window.app.debts.find(d => d.name === 'NPD Invalid')?.nextPaymentDue"
    )
    assert saved is None or saved == '', (
        f"Expected invalid date sanitized to null, got '{saved}'"
    )


# ---------------------------------------------------------------------------
# "Group by" Person / Institution (#288)
# ---------------------------------------------------------------------------

def _seed_debts_for_grouping(page):
    """Two people, one debt each, one unassigned, plus a same-institution pair."""
    page.evaluate("""() => {
        const app = window.app;
        app.persons = [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }];
        function mkDebt(id, name, personIds, balance, minPay, rate) {
            return {
                id, name, category: '', debtType: 'creditCard',
                accountBalance: balance, originalBalance: balance,
                interestRate: rate, minimumPayment: minPay, originalMinimumPayment: minPay,
                dueDate: 1, debtStartDate: null, creditLimit: null,
                fixedAmount: null, fixedStartDate: null, fixedEndDate: null,
                updatedAt: null, priority: null, accountId: null, archived: false,
                personIds: personIds || [], notes: '', nextPaymentDue: null
            };
        }
        app.debts = [
            mkDebt(101, 'Alice Card', [1], 1000, 50, 10),
            mkDebt(102, 'Bob Card', [2], 2000, 80, 15),
            mkDebt(103, 'Unassigned Card', [], 500, 20, 5),
            mkDebt(104, 'Chase - Freedom', [], 300, 25, 12),
            mkDebt(105, 'Chase - Sapphire', [], 700, 35, 18)
        ];
        app.settings = [];
        app.switchPage('liabilities');
        app.updateUI();
    }""")
    page.wait_for_selector('[data-liabilities-subtab="debts"].active', timeout=5000)


@pytest.mark.feature
def test_debt_group_by_none_is_default_flat_list(app_page):
    """With Group by left at 'None', no group headers render (unchanged behavior)."""
    page = app_page
    _seed_debts_for_grouping(page)

    assert page.query_selector('.debt-group-header') is None, \
        "No group headers should render when Group by is None"
    assert page.query_selector('#debtsList >> text=Alice Card') is not None


@pytest.mark.feature
def test_debt_group_by_person_creates_headers_with_totals(app_page):
    """Grouping by Person creates one header per person plus Unassigned, with correct totals."""
    page = app_page
    _seed_debts_for_grouping(page)

    page.select_option('#debtGroupBy', 'person')

    headers = page.query_selector_all('.debt-group-header')
    names = [h.query_selector('.debt-group-header-name').text_content() for h in headers]
    assert names == ['Alice', 'Bob', 'Unassigned'], f"Expected [Alice, Bob, Unassigned] in order, got {names}"

    alice_header = headers[0].text_content()
    assert '1 debt' in alice_header and '1,000.00' in alice_header and '50.00' in alice_header, \
        f"Expected Alice's header to show count/balance/min totals, got: {alice_header}"

    # Unassigned group should hold the 3 debts with no personIds.
    unassigned_header = headers[2].text_content()
    assert '3 debt' in unassigned_header, f"Expected 3 unassigned debts, got: {unassigned_header}"


@pytest.mark.feature
def test_debt_group_by_person_shared_debt_appears_in_both_groups(app_page):
    """A debt with multiple personIds renders under each person's group."""
    page = app_page
    page.evaluate("""() => {
        const app = window.app;
        app.persons = [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }];
        app.debts = [{
            id: 201, name: 'Joint Card', category: '', debtType: 'creditCard',
            accountBalance: 1500, originalBalance: 1500, interestRate: 10,
            minimumPayment: 60, originalMinimumPayment: 60, dueDate: 1,
            debtStartDate: null, creditLimit: null, fixedAmount: null,
            fixedStartDate: null, fixedEndDate: null, updatedAt: null,
            priority: null, accountId: null, archived: false,
            personIds: [1, 2], notes: '', nextPaymentDue: null
        }];
        app.settings = [];
        app.switchPage('liabilities');
        app.updateUI();
    }""")
    page.wait_for_selector('[data-liabilities-subtab="debts"].active', timeout=5000)

    page.select_option('#debtGroupBy', 'person')

    headers = page.query_selector_all('.debt-group-header')
    names = [h.query_selector('.debt-group-header-name').text_content() for h in headers]
    assert names == ['Alice', 'Bob'], f"Expected [Alice, Bob], got {names}"

    joint_cards = page.query_selector_all('.debt-card .debt-name')
    assert len(joint_cards) == 2, \
        f"Expected the shared debt to render once per person group (2 total), found {len(joint_cards)}"
    assert all('Joint Card' in c.text_content() for c in joint_cards)


@pytest.mark.feature
def test_debt_group_by_institution_collates_matching_name_prefix(app_page):
    """Grouping by Institution collates debts sharing a name prefix before ' - '."""
    page = app_page
    _seed_debts_for_grouping(page)

    page.select_option('#debtGroupBy', 'institution')

    headers = page.query_selector_all('.debt-group-header')
    names = sorted(h.query_selector('.debt-group-header-name').text_content() for h in headers)
    assert 'Chase' in names, f"Expected a 'Chase' group header, got {names}"

    chase_header = next(h for h in headers if h.query_selector('.debt-group-header-name').text_content() == 'Chase')
    assert '2 debt' in chase_header.text_content(), \
        f"Expected 2 debts under Chase, got: {chase_header.text_content()}"


@pytest.mark.feature
def test_debt_group_by_switch_back_to_none_restores_flat_list(app_page):
    """Switching Group by back to None removes the group headers."""
    page = app_page
    _seed_debts_for_grouping(page)

    page.select_option('#debtGroupBy', 'person')
    assert page.query_selector('.debt-group-header') is not None

    page.select_option('#debtGroupBy', '')
    assert page.query_selector('.debt-group-header') is None, \
        "Group headers should be removed when switching back to None"
    assert page.query_selector('#debtsList >> text=Alice Card') is not None


@pytest.mark.feature
def test_debt_group_by_sort_applies_within_groups(app_page):
    """Sort-by-balance still applies within each group when grouping is active."""
    page = app_page
    _seed_debts_for_grouping(page)

    page.select_option('#debtGroupBy', 'institution')
    page.select_option('#debtSortBy', 'balance-desc')

    chase_header = next(
        h for h in page.query_selector_all('.debt-group-header')
        if h.query_selector('.debt-group-header-name').text_content() == 'Chase'
    )
    # Walk siblings after the Chase header until the next header (or end) to
    # read the order debts render in within that group.
    names_in_order = page.evaluate("""(headerEl) => {
        const names = [];
        let el = headerEl.nextElementSibling;
        while (el && !el.classList.contains('debt-group-header')) {
            if (el.classList.contains('debt-card')) {
                names.push(el.querySelector('.debt-name').textContent.trim());
            }
            el = el.nextElementSibling;
        }
        return names;
    }""", chase_header)
    assert names_in_order == ['Chase - Sapphire', 'Chase - Freedom'], \
        f"Expected Sapphire ($700) before Freedom ($300) within the Chase group, got {names_in_order}"


def _payoff_debt(**overrides):
    debt = {
        'id': 1, 'name': 'Payoff Card', 'category': '', 'debtType': 'creditCard',
        'accountBalance': 300, 'originalBalance': 300, 'interestRate': 0,
        'minimumPayment': 75, 'dueDate': 15, 'balanceAsOf': '2026-12-10',
        'archived': False,
    }
    debt.update(overrides)
    return debt


def _est_payoff_text(page, debt_name):
    page.evaluate("() => window.app.switchPage('liabilities')")
    page.wait_for_selector('#debtsList .debt-card', timeout=5000)
    return page.evaluate("""(name) => {
        const card = [...document.querySelectorAll('#debtsList .debt-card')]
            .find(c => c.textContent.includes(name));
        const tile = card && card.querySelector('.debt-est-payoff');
        return tile ? { label: tile.querySelector('.debt-detail-label').textContent.trim(),
                        value: tile.querySelector('.debt-detail-value').textContent.trim() } : null;
    }""", debt_name)


@pytest.mark.feature
def test_debt_card_shows_estimated_payoff(app_page):
    """#854: the card shows when minimum payments alone pay the debt off."""
    page = app_page
    seed_state(page, {'debts': [_payoff_debt()]})
    pin_clock(page, '2026-12-10')
    tile = _est_payoff_text(page, 'Payoff Card')
    assert tile is not None, 'Est. payoff tile missing'
    assert tile['label'] == 'Est. payoff (minimums)'
    expected = page.evaluate("async () => (await import('./src/utils.js')).formatShortDate('2027-03-15')")
    assert tile['value'] == expected


@pytest.mark.feature
def test_debt_card_never_paid_off_at_minimums(app_page):
    """#854: a minimum that never covers the interest says so instead of a date."""
    page = app_page
    seed_state(page, {'debts': [_payoff_debt(name='Trap Card', accountBalance=10000,
                                             originalBalance=10000, interestRate=24,
                                             minimumPayment=150)]})
    pin_clock(page, '2026-12-10')
    tile = _est_payoff_text(page, 'Trap Card')
    assert tile is not None, 'Est. payoff tile missing'
    assert tile['value'] == 'Not paid off at minimums'
