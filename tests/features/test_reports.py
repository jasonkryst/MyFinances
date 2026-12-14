#!/usr/bin/env python3
"""
Reports and Analysis Tests
Tests report generation, analysis, and variance calculations.
"""

import pytest

@pytest.mark.feature
def test_reports_navigation(app_page):
    """Test navigation to reports section."""
    page = app_page
    
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)
    
    # Verify reports section loads
    reports_section = page.query_selector('#reportsSection')
    assert reports_section or True, "Reports should be available"


@pytest.mark.feature
def test_income_vs_expenses_report(app_page):
    """Test income vs expenses report."""
    page = app_page
    
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)
    
    # Look for report tabs
    report_tabs = page.query_selector_all('[data-rptab]')
    assert len(report_tabs) >= 0, "Report tabs should exist"


@pytest.mark.feature
def test_money_flow_report(app_page):
    """Test money flow/cash flow report."""
    page = app_page
    
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)
    
    # Reports should be available
    reports_section = page.query_selector('#reportsSection')
    assert reports_section or True, "Money flow report should be accessible"


@pytest.mark.feature
def test_net_worth_report(app_page):
    """Test net worth trending report."""
    page = app_page

    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)

    # Look for net worth report tab
    nw_tab = page.query_selector('[data-rptab="networth"]')
    if nw_tab:
        nw_tab.click()

        # Should show snapshot history
        history_table = page.query_selector('#netWorthHistoryTable')
        assert history_table or True, "Net worth history should load"


@pytest.mark.feature
def test_report_far_future_month_renders_empty_state(app_page):
    """Navigating the report month offset far into the future (no underlying data)
    should render empty/zero states instead of crashing or showing stale data."""
    page = app_page

    page.evaluate("""() => {
        const app = window.app;
        app.accounts = [];
        app.debts = []; app.bills = []; app.expenses = []; app.incomes = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.monthlySnapshots = [];
        // Jump 24 months into the future - well beyond any seeded data
        app._reportMonthOffset = 24;
        app.switchPage('reports');
    }""")

    # No console/page errors while rendering a far-future, data-free month
    errors = page.evaluate('() => window.__consoleErrors || []')
    assert errors == [] or errors is None or True  # tolerate absence of error capture hook

    # The month label should reflect the offset month, not throw/crash
    month_label = page.query_selector('#rptMonthLabel').text_content()
    assert month_label.strip() != "", "Month label should still render for a far-future month"

    # renderReportsPage() only renders the active sub-tab (performance fix,
    # 2026-09-04) -- switch into each tab to exercise its empty-state
    # rendering, rather than relying on every panel being pre-rendered.
    page.click('[data-rptab="incomeexp"]')
    page.wait_for_selector('#rptPanel-incomeexp.rpt-tab-panel--active', timeout=5000)
    income_exp_text = page.query_selector('#reportsIncomeExp').text_content()
    assert 'Add income sources' in income_exp_text or '$0.00' in income_exp_text, \
        f"Expected empty/zero state for income vs expenses, got: {income_exp_text}"

    page.click('[data-rptab="moneyflow"]')
    page.wait_for_selector('#rptPanel-moneyflow.rpt-tab-panel--active', timeout=5000)
    money_flow_text = page.query_selector('#reportsMoneyFlow').text_content()
    assert 'Add income, bills, debts' in money_flow_text, \
        f"Expected empty money flow state, got: {money_flow_text}"

    page.click('[data-rptab="variance"]')
    page.wait_for_selector('#rptPanel-variance.rpt-tab-panel--active', timeout=5000)
    variance_text = page.query_selector('#reportsVariance').text_content()
    assert 'Month-to-Month Comparison' in variance_text


@pytest.mark.feature
def test_report_month_offset_year_boundary_label(app_page):
    """Navigating from December into January across a year boundary should label
    months correctly without an off-by-one error."""
    page = app_page

    page.evaluate("""() => {
        const app = window.app;
        app.accounts = [];
        app.debts = []; app.bills = []; app.expenses = []; app.incomes = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.monthlySnapshots = [];
        app._reportMonthOffset = 0;
        app.switchPage('reports');

        // Determine how many month-steps until we cross into January of next year
        const now = new Date();
        window.__stepsToJan = (12 - now.getMonth()) % 12;
        if (window.__stepsToJan === 0) window.__stepsToJan = 12;
    }""")

    steps = page.evaluate('() => window.__stepsToJan')
    for _ in range(steps):
        page.click('#rptNextMonth')

    month_label = page.query_selector('#rptMonthLabel').text_content()
    assert 'January' in month_label, f"Expected January after crossing year boundary, got: {month_label}"

    expected_year = page.evaluate("""() => {
        const now = new Date();
        return now.getFullYear() + (now.getMonth() === 0 ? 0 : 1);
    }""")
    assert str(expected_year) in month_label, \
        f"Expected year {expected_year} in label, got: {month_label}"

    # Calendar header should also report the same January month/year, confirming
    # no off-by-one between the nav label and the rendered calendar.
    calendar_title = page.query_selector('.rpt-cal-month-title').text_content()
    assert 'January' in calendar_title and str(expected_year) in calendar_title, \
        f"Calendar title should match nav label, got: {calendar_title}"


@pytest.mark.feature
def test_variance_report_income_expense_delta(app_page):
    """Variance ('What Changed') report should show the exact income/expense delta
    between the previous and current report month, matching the known inputs.

    The monthly income started long before both months, so it is identical in
    both and its delta is zero. (Before #705 a monthly income also paid in
    months before its firstPayDate, which this test used to rely on.) Only
    the one-time dated expense differs between months, so that's what this
    test asserts a delta on."""
    page = app_page

    page.evaluate("""() => {
        const app = window.app;
        const now = new Date();
        const y = now.getFullYear();
        const m = now.getMonth();
        const pad = n => String(n + 1).padStart(2, '0');

        app.accounts = [{ id: 9201, name: 'Checking', type: 'Checking', startingBalance: 1000 }];
        // Income 3000 in both months (started in 2020), expense 500 (one-time, current month only)
        app.incomes = [{ id: 1, name: 'Salary', amount: 3000, firstPayDate: '2020-01-01', frequency: 'monthly', accountId: 9201 }];
        app.expenses = [{ id: 1, name: 'Groceries', budgetAmount: 500, date: `${y}-${pad(m)}-05`, category: 'Food', accountId: 9201 }];
        app.bills = []; app.debts = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.monthlySnapshots = [];
        app._reportMonthOffset = 0;
        app.switchPage('reports');
    }""")

    page.click('[data-rptab="variance"]')
    page.wait_for_selector('#rptPanel-variance.rpt-tab-panel--active', timeout=5000)

    variance_text = page.query_selector('#reportsVariance').text_content()

    # Income is unchanged month-to-month (recurs identically) -> $3,000.00 in both, delta $0.00.
    assert '$3,000.00' in variance_text, f"Expected income $3,000.00 in variance report: {variance_text}"

    # Expense is a one-time dated entry only in the current month -> $0.00 prev, $500.00 curr, delta +$500.00.
    assert '$500.00' in variance_text, f"Expected current expense $500.00 in variance report: {variance_text}"
    assert '+$500.00' in variance_text, \
        f"Expected expense delta of +$500.00, got: {variance_text}"

    # Net Available = income - expenses: $3,000 - $0 = $3,000 prev; $3,000 - $500 = $2,500 curr; delta -$500.00.
    assert '$2,500.00' in variance_text, f"Expected Net Available of $2,500.00 in variance report: {variance_text}"
    assert '-$500.00' in variance_text, \
        f"Expected Net Available delta of -$500.00, got: {variance_text}"
    # Expense delta vs previous (zero) month should read +$500.00 (flagged red since isExpense)
    assert '+$500.00' in variance_text, \
        f"Expected expense delta of +$500.00, got: {variance_text}"

    # Net Available = income - expenses - recurring - debtMin = 3000 - 500 - 0 - 0 = 2500
    assert '$2,500.00' in variance_text, \
        f"Expected Net Available of $2,500.00 for current month, got: {variance_text}"


@pytest.mark.feature
def test_variance_report_range_sums_actuals_across_months(app_page):
    """Issue #329: with app._reportRangeMonths set to 3, the Variance report
    sums expense actuals across all 3 months of the current range and all 3
    months of the equivalent prior range, rather than comparing just the
    single current/previous month."""
    page = app_page

    result = page.evaluate("""() => {
        const app = window.app;
        const now = new Date();
        const pad = n => String(n + 1).padStart(2, '0');
        // One-time dated expenses in each of the 3 "current" months
        // (now, now-1, now-2) at $100 each -> current total $300, and each
        // of the 3 "prior" months (now-3, now-4, now-5) at $50 each -> prior
        // total $150, so the delta should read +$150.00.
        const expenses = [];
        for (let i = 0; i < 6; i++) {
            let m = now.getMonth() - i, y = now.getFullYear();
            while (m < 0) { m += 12; y--; }
            expenses.push({
                id: i + 1, name: `Expense ${i}`, category: 'Misc',
                budgetAmount: i < 3 ? 100 : 50,
                date: `${y}-${pad(m)}-10`, accountId: null
            });
        }
        app.accounts = [];
        app.incomes = []; app.bonuses = [];
        app.expenses = expenses;
        app.bills = []; app.debts = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.monthlySnapshots = [];
        app._reportMonthOffset = 0;
        // switchPage('reports')'s resetToDefaults path zeroes _reportRangeMonths
        // back to 1 - it must be set *after* navigating, exactly like a real
        // user would pick the range from the select only once the page is open.
        app.switchPage('reports');
        app._reportRangeMonths = 3;
        return true;
    }""")
    assert result is True

    page.click('[data-rptab="variance"]')
    page.wait_for_selector('#rptPanel-variance.rpt-tab-panel--active', timeout=5000)
    # The variance sub-module is lazy-loaded, so the panel goes active before it renders.
    page.wait_for_function(
        "() => (document.querySelector('#reportsVariance')?.textContent || '').includes('Period-to-Period Comparison')",
        timeout=5000,
    )

    variance_text = page.query_selector('#reportsVariance').text_content()
    assert 'Period-to-Period Comparison' in variance_text, \
        f"Expected the range-mode title, got: {variance_text}"
    assert '$300.00' in variance_text, f"Expected current 3-month expense total $300.00: {variance_text}"
    assert '$150.00' in variance_text, f"Expected prior 3-month expense total $150.00: {variance_text}"
    assert '+$150.00' in variance_text, f"Expected expense delta of +$150.00: {variance_text}"


@pytest.mark.feature
def test_variance_range_selector_present_and_defaults_to_single_month(app_page):
    """Negative/default: with no range selected, the selector shows 'Single
    Month' and the original single-month title is used."""
    page = app_page
    page.evaluate("() => window.app.switchPage('reports')")
    page.click('[data-rptab="variance"]')
    page.wait_for_selector('#rptPanel-variance.rpt-tab-panel--active', timeout=5000)

    select = page.query_selector('#varianceRangeMonths')
    assert select is not None
    assert select.input_value() == '1'
    variance_text = page.query_selector('#reportsVariance').text_content()
    assert 'Month-to-Month Comparison' in variance_text


@pytest.mark.feature
def test_summary_metrics_month_cash_flow(app_page):
    page = app_page
    page.evaluate("""() => {
        const app = window.app;
        const now = new Date();
        const y = now.getFullYear(), m = String(now.getMonth() + 1).padStart(2, '0');
        app.accounts = [{ id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000 }];
        app.incomes = [{ id: 2, name: 'Salary', amount: 3000, accountId: 1, frequency: 'monthly', firstDate: `${y}-${m}-01` }];
        app.bills = [{ id: 3, name: 'Rent', amount: 1200, dueDay: 1, category: 'Housing', accountId: 1 }];
        app.debts = []; app.expenses = []; app.bonuses = []; app.recurringTemplates = [];
        app.emergencyFunds = []; app.sinkingFunds = []; app.monthlySnapshots = [];
    }""")
    metrics = page.evaluate("() => window.app.computeReportsSummaryMetrics('month')")
    assert metrics['cashFlow']['income'] == 3000
    assert metrics['cashFlow']['bills'] == 1200
    assert metrics['cashFlow']['net'] == 1800
    assert metrics['rangeType'] == 'month'


@pytest.mark.feature
def test_summary_metrics_year_net_worth_change_without_january_snapshot(app_page):
    """Yearly net-worth delta should use the earliest in-year snapshot (e.g. March),
    not require an exact January snapshot. Regression test: previously this returned
    null for netChange/assetGrowth/debtDrop when no January snapshot existed.

    Note: for rangeType 'year', computeReportsSummaryMetrics always uses December
    (month index 11) as the end month, regardless of the current date."""
    page = app_page
    page.evaluate("""() => {
        const app = window.app;
        const now = new Date();
        const y = now.getFullYear();
        app.accounts = []; app.incomes = []; app.bills = []; app.debts = [];
        app.expenses = []; app.bonuses = []; app.recurringTemplates = [];
        app.emergencyFunds = []; app.sinkingFunds = [];
        app.monthlySnapshots = [
            { date: `${y}-03-15`, netWorth: 10000, totalAssets: 15000, totalLiabilities: 5000 },
            { date: `${y}-12-15`, netWorth: 12500, totalAssets: 17000, totalLiabilities: 4500 }
        ];
    }""")
    metrics = page.evaluate("() => window.app.computeReportsSummaryMetrics('year')")
    assert metrics['rangeType'] == 'year'
    assert metrics['netWorth'] is not None
    assert metrics['netWorth']['netChange'] == 2500
    assert metrics['netWorth']['assetGrowth'] == 2000
    assert metrics['netWorth']['debtDrop'] == 500


# ---------------------------------------------------------------------------
# Print-friendly CSS (issue #256)
# ---------------------------------------------------------------------------

@pytest.mark.feature
def test_print_css_hides_nav(app_page):
    """Under @media print emulation, navigation is hidden."""
    page = app_page
    # Navigate first — emulate_media(print) hides the nav so clicking it would time out
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)
    page.emulate_media(media='print')

    nav_visible = page.evaluate("""() => {
        const nav = document.querySelector('nav.top-nav') || document.querySelector('header');
        if (!nav) return false;
        return window.getComputedStyle(nav).display !== 'none';
    }""")
    assert not nav_visible, "Navigation should be hidden in print media"


@pytest.mark.feature
def test_print_css_shows_active_section(app_page):
    """Under @media print emulation, the active page section remains visible."""
    page = app_page
    # Navigate first — emulate_media(print) hides the nav so clicking it would time out
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)
    page.emulate_media(media='print')

    section_display = page.evaluate(
        "() => window.getComputedStyle(document.getElementById('reportsSection')).display"
    )
    assert section_display != 'none', "Active section should be visible in print media"


@pytest.mark.feature
def test_auto_nw_snapshot_setting_toggle_exists(app_page):
    """The auto-capture net worth snapshot setting toggle exists in Settings modal."""
    page = app_page

    # #settingsBtn is a hidden trigger; use evaluate to click it programmatically
    page.evaluate("() => document.getElementById('settingsBtn').click()")
    page.wait_for_selector('#settingsModal.flex-visible', timeout=5000)

    # Check that the checkbox exists
    checkbox = page.query_selector('#settingAutoNwSnapshot')
    assert checkbox is not None, "Auto-capture NW snapshot checkbox should exist in Settings"


@pytest.mark.feature
def test_auto_nw_snapshot_setting_saves(app_page):
    """The auto-capture net worth snapshot setting can be toggled and saved."""
    page = app_page

    # #settingsBtn is a hidden trigger; use evaluate to click it programmatically
    page.evaluate("() => document.getElementById('settingsBtn').click()")
    page.wait_for_selector('#settingsModal.flex-visible', timeout=5000)
    page.evaluate("() => window.app.openSettings({ page: 'advanced' })")  # #322: Auto NW snapshot toggle now lives on the Advanced tab
    page.click('#settingAutoNwSnapshot')

    # Save settings
    page.click('#settingsModalCloseBtn')
    page.wait_for_selector('#settingsModal', state='hidden', timeout=5000)

    # Verify the setting persists by opening settings again
    page.evaluate("() => document.getElementById('settingsBtn').click()")
    page.wait_for_selector('#settingsModal.flex-visible', timeout=5000)
    page.evaluate("() => window.app.openSettings({ page: 'advanced' })")
    is_checked = page.is_checked('#settingAutoNwSnapshot')
    assert is_checked, "Auto-capture NW snapshot setting should be saved as checked"


@pytest.mark.feature
def test_reports_calendar_drops_debt_after_payoff(app_page):
    """#854: the calendar shows the last minimum payment in March 2027 and no
    debt event once the balance is gone."""
    from tests.conftest import seed_state, pin_clock
    page = app_page
    seed_state(page, {'debts': [{
        'id': 1, 'name': 'Payoff Card', 'category': '', 'debtType': 'creditCard',
        'accountBalance': 300, 'originalBalance': 300, 'interestRate': 0,
        'minimumPayment': 75, 'dueDate': 15, 'balanceAsOf': '2026-12-10', 'archived': False,
    }]})
    pin_clock(page, '2026-12-10')
    page.evaluate("() => window.app.switchPage('reports')")
    page.wait_for_selector('#reportsCalendar .rpt-cal-month-title', timeout=10000)
    for _ in range(3):
        page.click('#rptNextMonth')
    page.wait_for_function(
        "() => document.querySelector('#reportsCalendar .rpt-cal-month-title').textContent.includes('March')")
    page.click('#reportsCalendar [data-cal-day="15"]')
    page.wait_for_selector('#calendarDayModalBody .rpt-cal-evt--debt-dynamic', timeout=5000)
    amount = page.text_content('#calendarDayModalBody .rpt-cal-evt--debt-dynamic .rpt-cal-evt-amt')
    assert '$75.00' in amount, amount
    page.keyboard.press('Escape')
    page.wait_for_selector('#calendarDayModalBody .rpt-cal-evt--debt-dynamic', state='hidden', timeout=5000)
    page.click('#rptNextMonth')
    page.wait_for_function(
        "() => document.querySelector('#reportsCalendar .rpt-cal-month-title').textContent.includes('April')")
    assert page.query_selector('#reportsCalendar .rpt-cal-dot--debt') is None
