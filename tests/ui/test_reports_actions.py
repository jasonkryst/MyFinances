#!/usr/bin/env python3
"""
Reports Page Action Tests
Tests the Net Worth "Capture Snapshot Now" button, and the Reports Calendar
day-detail modal (compact dot indicators + click/keyboard-triggered modal).
"""

import pytest


def _seed_calendar_day(page):
    """Seed a single income event landing on the 5th of the current report month."""
    page.evaluate("""async () => {
        const app = window.app;
        const rptDate = new Date();
        const isoDay = String(5).padStart(2, '0');
        const isoMonth = String(rptDate.getMonth() + 1).padStart(2, '0');
        app.accounts = [{ id: 9201, name: 'Cal Checking', type: 'Checking', startingBalance: 1000 }];
        app.incomes = [{
            id: 9202, name: 'Cal Paycheck', amount: 1500, accountId: 9201,
            frequency: 'monthly', firstDate: `${rptDate.getFullYear()}-${isoMonth}-${isoDay}`
        }];
        app.debts = []; app.bills = []; app.expenses = []; app.bonuses = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.monthlySnapshots = [];
        app.switchPage('reports');
        await app.renderReportsPage();
    }""")


@pytest.mark.ui
def test_calendar_day_with_events_is_clickable_and_shows_dots(app_page):
    """A day with events renders compact dot indicators and is keyboard/click reachable."""
    page = app_page
    _seed_calendar_day(page)

    cell = page.query_selector('.rpt-cal-cell.rpt-cal-has-events')
    assert cell, "Expected at least one day cell with events"
    assert cell.get_attribute('role') == 'button'
    assert cell.get_attribute('tabindex') == '0'
    dots = cell.query_selector_all('.rpt-cal-dot')
    assert len(dots) >= 1, "Day cell should render at least one compact event dot"

    # The old inline per-event chip markup should no longer be rendered in the cell itself.
    assert cell.query_selector('.rpt-cal-evt') is None


@pytest.mark.ui
def test_calendar_day_click_opens_modal_with_full_event_details(app_page):
    """Clicking a day cell with events opens the day-detail modal showing the full event list."""
    page = app_page
    _seed_calendar_day(page)

    cell = page.wait_for_selector('.rpt-cal-cell.rpt-cal-has-events', timeout=5000)
    cell.click()
    page.wait_for_selector('#calendarDayModal.flex-visible', timeout=5000)

    modal = page.query_selector('#calendarDayModal')
    assert modal
    assert 'flex-visible' in (modal.get_attribute('class') or '')

    body_text = page.query_selector('#calendarDayModalBody').text_content()
    assert 'Cal Paycheck' in body_text
    assert '$1,500.00' in body_text

    # openCalendarDayModal uses modal.onkeydown (fires only when modal has focus).
    # Wait for the setTimeout(closeBtn.focus, 30ms) before pressing Escape.
    page.wait_for_function(
        "() => document.activeElement === document.getElementById('calendarDayModalCloseBtn')",
        timeout=2000
    )
    page.keyboard.press('Escape')
    page.wait_for_selector('#calendarDayModal', state='hidden', timeout=3000)
    modal = page.query_selector('#calendarDayModal')
    assert 'hidden' in (modal.get_attribute('class') or '')


@pytest.mark.ui
def test_calendar_day_keyboard_enter_opens_modal(app_page):
    """Enter/Space on a focused day cell opens the modal (keyboard parity with click)."""
    page = app_page
    _seed_calendar_day(page)

    cell = page.query_selector('.rpt-cal-cell.rpt-cal-has-events')
    cell.focus()
    page.keyboard.press('Enter')
    page.wait_for_selector('#commandPaletteOverlay', state='hidden', timeout=5000)

    modal = page.query_selector('#calendarDayModal')
    assert 'flex-visible' in (modal.get_attribute('class') or '')


@pytest.mark.ui
def test_net_worth_capture_snapshot_button(app_page):
    """Test the Capture Snapshot Now button creates and updates a net worth snapshot."""
    page = app_page

    page.evaluate("""async () => {
        const app = window.app;
        app.accounts = [{ id: 9101, name: 'Snapshot Test', type: 'Checking', startingBalance: 1000 }];
        app.debts = []; app.bills = []; app.expenses = []; app.incomes = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.monthlySnapshots = [];
        app.switchPage('reports');
        await app.renderReportsPage();
    }""")

    page.click('[data-rptab="networth"]')
    page.wait_for_selector('#rptPanel-networth.rpt-tab-panel--active', timeout=5000)

    capture_btn = page.query_selector('#captureSnapshotBtn')
    assert capture_btn, "Expected a Capture Snapshot Now button"
    capture_btn.click()

    snapshot_count = page.evaluate('() => (window.app.monthlySnapshots || []).length')
    assert snapshot_count == 1, "Capturing a snapshot should add one entry"

    net_worth_text = page.evaluate("""() => {
        const stats = Array.from(document.querySelectorAll('#reportsNetWorth .nw-report-stat'));
        const stat = stats.find(el => el.textContent.includes('Current Net Worth'));
        return stat ? stat.querySelector('strong')?.textContent : '';
    }""")
    assert '$1,000.00' in net_worth_text, f"Expected net worth of $1,000.00, got {net_worth_text}"

    # Increase the account balance and re-capture; the same-month snapshot should update in place
    page.evaluate('() => { window.app.accounts[0].startingBalance = 2000; }')

    page.click('#captureSnapshotBtn')

    snapshot_count = page.evaluate('() => (window.app.monthlySnapshots || []).length')
    assert snapshot_count == 1, "Re-capturing within the same month should update, not duplicate, the snapshot"

    net_worth_text = page.evaluate("""() => {
        const stats = Array.from(document.querySelectorAll('#reportsNetWorth .nw-report-stat'));
        const stat = stats.find(el => el.textContent.includes('Current Net Worth'));
        return stat ? stat.querySelector('strong')?.textContent : '';
    }""")
    assert '$2,000.00' in net_worth_text, f"Expected net worth of $2,000.00, got {net_worth_text}"

    widget_text = page.evaluate('() => document.getElementById("netWorthWidget")?.textContent || ""')
    assert '$2,000.00' in widget_text, "Net worth widget should reflect the updated snapshot"


@pytest.mark.ui
def test_reports_print_button_calls_window_print(app_page):
    """The Reports page Print button invokes window.print()."""
    page = app_page
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)

    page.evaluate("() => { window.__printCalled = false; window.print = () => { window.__printCalled = true; }; }")
    page.click('#rptPrintBtn')

    assert page.evaluate('() => window.__printCalled') is True


@pytest.mark.ui
def test_report_tab_switching_toggles_panel_visibility(app_page):
    """Clicking each report tab (data-rptab) should activate its panel and
    deactivate the others, mirroring the schedule-tab pattern used elsewhere."""
    page = app_page

    page.evaluate("""async () => {
        const app = window.app;
        app.accounts = []; app.debts = []; app.bills = []; app.expenses = [];
        app.incomes = []; app.recurringTemplates = []; app.emergencyFunds = [];
        app.sinkingFunds = []; app.monthlySnapshots = [];
        app.switchPage('reports');
        await app.renderReportsPage();
    }""")

    tabs = ['calendar', 'spending', 'incomeexp', 'moneyflow', 'variance', 'networth', 'forecast']

    for tab in tabs:
        page.click(f'[data-rptab="{tab}"]')

        active_panel = page.query_selector(f'#rptPanel-{tab}')
        assert active_panel, f"Panel for tab '{tab}' should exist"
        assert 'rpt-tab-panel--active' in active_panel.get_attribute('class'), \
            f"Panel '{tab}' should be active after clicking its tab"

        active_btn = page.query_selector(f'[data-rptab="{tab}"]')
        assert 'rpt-tab-btn--active' in active_btn.get_attribute('class'), \
            f"Tab button '{tab}' should be marked active"
        assert active_btn.get_attribute('aria-selected') == 'true', \
            f"Tab button '{tab}' should have aria-selected=true"

        # All other panels should be inactive (hidden)
        for other in tabs:
            if other == tab:
                continue
            other_panel = page.query_selector(f'#rptPanel-{other}')
            assert 'rpt-tab-panel--active' not in other_panel.get_attribute('class'), \
                f"Panel '{other}' should not be active while '{tab}' is selected"


@pytest.mark.ui
def test_calendar_debt_line_links_to_the_debt(app_page):
    """The debt line in the day modal has a link that closes the modal, opens the
    Debts page and highlights that debt's card."""
    page = app_page
    page.evaluate("""async () => {
        const app = window.app;
        const now = new Date();
        app.accounts = [{ id: 9201, name: 'Cal Checking', type: 'Checking', startingBalance: 1000 }];
        app.debts = [{ id: 9203, name: 'Cal Visa', debtType: 'creditCard', accountBalance: 1200, originalBalance: 1200,
                       minimumPayment: 40, interestRate: 20, dueDate: 5, accountId: 9201, debtStartDate: `${now.getFullYear() - 1}-01-01` }];
        app.incomes = []; app.bills = []; app.expenses = []; app.bonuses = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.monthlySnapshots = [];
        app._reportMonthOffset = 0;
        app.switchPage('reports');
        await app.renderReportsPage();
    }""")
    page.locator('[data-cal-day="5"]').click()
    modal = page.locator('#calendarDayModal')
    modal.wait_for(state='visible')

    link = modal.locator('[data-cal-debt-id]')
    assert link.count() == 1
    label = link.get_attribute('aria-label')
    assert 'Cal Visa' in label, label
    link.click()

    modal.wait_for(state='hidden')
    page.wait_for_selector('#liabilitiesSection.active', timeout=5000)
    card = page.locator('#debt-card-9203')
    card.wait_for(state='visible', timeout=5000)
    page.wait_for_function("() => document.getElementById('debt-card-9203').classList.contains('ledger-nav-highlight')",
                           timeout=5000)


@pytest.mark.ui
def test_summary_tab_monthly_yearly_toggle(app_page):
    """Switching to the Summary tab and toggling Yearly updates the period label."""
    page = app_page
    page.click('button[data-page="reports"]')
    page.click('[data-rptab="summary"]')
    page.wait_for_selector('#rptPanel-summary.rpt-tab-panel--active', timeout=5000)

    heading = page.query_selector('#reportsSummary h3')
    assert heading and 'Summary Report' in heading.text_content()

    page.click('[data-rpt-summary-range="year"]')
    heading = page.query_selector('#reportsSummary h3')
    import datetime
    assert str(datetime.date.today().year) in heading.text_content()
