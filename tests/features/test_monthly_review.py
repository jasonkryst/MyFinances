#!/usr/bin/env python3
"""
Monthly review (issue #938).

Reports > Monthly review shows last month by default: income, spending, what
was left and the savings rate against the 3-month average; the net worth change
split into debt paid down, savings and the rest; debt progress; budgets over;
the spending rule; the biggest category changes; housekeeping with a link to
fix each item; and next month's largest items.
"""

from tests.conftest import pin_clock, seed_state, wait_for_api

TODAY = "2026-12-02"
ACCOUNT = {"id": 9501, "name": "MR Checking", "type": "Checking", "startingBalance": 20000}
PAY = {"id": 9502, "name": "MR Pay", "amount": 5000, "frequency": "monthly", "firstPayDate": "2026-01-01",
       "accountId": ACCOUNT["id"]}


def _expense(eid, name, amount, date, category):
    return {"id": eid, "name": name, "budgetAmount": amount, "date": date, "category": category,
            "accountId": ACCOUNT["id"]}


EXPENSES = [
    _expense(9510 + i, f"MR Rent {m}", 1500, f"2026-{m:02d}-05", "Housing") for i, m in enumerate((8, 9, 10, 11))
] + [
    _expense(9520 + i, f"MR Dinners {m}", 300, f"2026-{m:02d}-06", "Dining") for i, m in enumerate((8, 9, 10))
] + [
    _expense(9530, "MR Dinners 11", 900, "2026-11-06", "Dining"),
    _expense(9531, "MR Insurance", 700, "2026-12-15", "Insurance"),
]
SNAPSHOTS = [
    {"date": "2026-10-31", "totalAssets": 15000, "totalLiabilities": 5000, "netWorth": 10000, "source": "manual"},
    {"date": "2026-11-30", "totalAssets": 16500, "totalLiabilities": 4500, "netWorth": 12000, "source": "manual"},
]
FUND = {"id": 9540, "name": "MR Car fund", "allocationMethod": "target_date", "targetAmount": 1200,
        "currentAmount": 0, "targetDate": "2026-12-31", "monthlyAllocation": 10,
        "accountId": ACCOUNT["id"]}


def _seed(page, **state):
    pin_clock(page, TODAY)
    base = {"accounts": [ACCOUNT], "incomes": [PAY], "expenses": EXPENSES, "monthlySnapshots": SNAPSHOTS,
            "sinkingFunds": [FUND]}
    base.update(state)
    seed_state(page, base)


def _open(page):
    page.evaluate("""async () => {
        window.app.switchPage('reports');
        document.getElementById('rptTab-monthreview').click();
        await window.app.renderReportsPage();
    }""")
    page.wait_for_selector("#reportsMonthReview #mrMonthLabel", timeout=10000)


def _figure(page, name):
    return page.locator(f'#reportsMonthReview .mr-figure[data-figure="{name}"]')


def test_defaults_to_last_month_with_the_headline_against_the_average(app_page):
    page = app_page
    _seed(page)
    _open(page)
    assert page.locator("#mrMonthLabel").inner_text() == "November 2026"
    assert page.locator("#mrRunning").count() == 0
    assert _figure(page, "income").locator(".mr-value").inner_text() == "$5,000.00"
    spending = _figure(page, "spending")
    assert spending.locator(".mr-value").inner_text() == "$2,400.00"
    assert spending.locator(".mr-avg").inner_text() == "3-month average $1,800.00"
    assert _figure(page, "net").locator(".mr-value").inner_text() == "$2,600.00"
    # The shared month controls are hidden, like Year in review's.
    assert page.locator("#rptMonthLabel").is_hidden()


def test_net_worth_change_is_split_into_its_parts(app_page):
    page = app_page
    _seed(page)
    _open(page)
    assert page.locator("#mrNetWorthLine").inner_text() == "Net worth changed by +$2,000.00 over the month."
    items = page.locator("#mrNetWorth li").all_inner_texts()
    assert items == ["Debt paid down: +$500.00", "Added to savings: $0.00", "Market and value changes: +$1,500.00"]


def test_biggest_changes_and_coming_up(app_page):
    page = app_page
    _seed(page)
    _open(page)
    assert page.locator("#mrChanges li").all_inner_texts() == [
        "Dining: $600.00 more than its 3-month average ($300.00)"]
    up = page.locator("#mrComingUp li").all_inner_texts()
    # Outflows only (the December payday is income), largest first.
    assert up[0].startswith("MR Insurance") and up[0].endswith("$700.00")
    assert not any(t.startswith("MR Pay") for t in up)


def test_housekeeping_lists_items_and_each_link_opens_where_to_fix_it(app_page):
    page = app_page
    _seed(page)
    _open(page)
    hk = page.locator("#mrHousekeeping")
    assert "MR Car fund is behind schedule." in hk.inner_text()
    # November's rows were never cleared and are more than a week old.
    rent = hk.locator("li", has_text="MR Rent 11")
    assert "is not cleared yet" in rent.inner_text()
    rent.locator("button.mr-fix").click()
    page.wait_for_function("() => location.pathname.endsWith('/ledger')", timeout=10000)
    assert page.evaluate("() => window.app._ledgerClearedFilter") == "uncleared"


def test_the_fund_link_opens_sinking_funds(app_page):
    page = app_page
    _seed(page)
    _open(page)
    page.locator("#mrHousekeeping li", has_text="MR Car fund").locator("button.mr-fix").click()
    page.wait_for_function("() => location.pathname.endsWith('/savings/sinking')", timeout=10000)


def test_stepping_months_and_the_current_month_limit(app_page):
    page = app_page
    _seed(page)
    _open(page)
    page.click("#mrNextMonth")
    page.wait_for_function("() => document.getElementById('mrMonthLabel').textContent === 'December 2026'", timeout=5000)
    assert page.locator("#mrRunning").is_visible()
    assert page.locator("#mrNextMonth").is_disabled()
    page.click("#mrPrevMonth")
    page.click("#mrPrevMonth")
    page.wait_for_function("() => document.getElementById('mrMonthLabel').textContent === 'October 2026'", timeout=5000)
    assert page.locator("#mrAnnounce").inner_text() == "October 2026"


def test_without_snapshots_the_net_worth_section_says_so(app_page):
    page = app_page
    _seed(page, monthlySnapshots=[], sinkingFunds=[])
    _open(page)
    assert "No net worth snapshot on both sides" in page.locator("#mrNetWorth").inner_text()
    assert page.locator("#mrNetWorthLine").count() == 0
    assert page.locator("#mrDebt .mr-note").inner_text() == "No debt payments this month."
    # Housekeeping still lists the rows to clear, and no fund item.
    assert page.locator("#mrHousekeeping li", has_text="MR Car fund").count() == 0
    assert page.locator("#mrHousekeeping li", has_text="MR Rent 11").count() == 1


def test_with_nothing_to_tidy_the_review_says_so(app_page):
    page = app_page
    _seed(page, incomes=[], expenses=[], monthlySnapshots=[], sinkingFunds=[])
    _open(page)
    assert page.locator("#mrHousekeepingDone").inner_text() == "Nothing to tidy up. Nice work."
    assert page.locator("#mrHousekeeping").count() == 0
    assert page.locator("#mrChanges").count() == 0


def test_housekeeping_looks_back_three_months_at_most(app_page):
    page = app_page
    _seed(page)
    _open(page)
    for _ in range(3):
        page.click("#mrPrevMonth")
    page.wait_for_function("() => document.getElementById('mrMonthLabel').textContent === 'August 2026'", timeout=5000)
    hk = page.locator("#mrHousekeeping")
    # October through December only: November's rent is listed, August's is not.
    assert hk.locator("li", has_text="MR Rent 11").count() == 1
    assert hk.locator("li", has_text="MR Rent 8").count() == 0


def test_the_review_notification_opens_its_month(app_page):
    """The monthly review notification (#938) opens Reports > Monthly review at the month it is about."""
    page = app_page
    _seed(page)
    page.evaluate("() => window.app.switchPage('notifications')")
    page.wait_for_function("() => document.documentElement.dataset.notificationsPageReady === 'true'")
    page.evaluate("""async () => {
        const nc = await import('/src/notificationsCenter.js');
        const s = nc.getNotificationsState();
        s.all.unshift({ id: 999997, type: 'monthlyReview', createdAt: new Date().toISOString(), readAt: null, resolvedAt: null,
            params: { year: 2026, month: 9, income: 5000, spending: 1800, net: 3200, savingsRatePct: 10, netWorthChange: null, housekeepingCount: 0 } });
        nc.renderNotificationsCenter();
    }""")
    row = page.locator("#notificationsPageList .notif-row", has_text="review is ready")
    assert "income $5,000.00, spending $1,800.00, savings rate 10%" in row.inner_text()
    row.locator(".notif-row-view").click()
    page.wait_for_function("() => document.getElementById('mrMonthLabel')?.textContent === 'October 2026'", timeout=10000)
    assert page.evaluate("() => location.pathname").endswith("/reports/monthreview")


def test_the_review_can_be_turned_off_in_settings(app_page):
    page = app_page
    page.evaluate("() => window.app.openSettings({ page: 'notifications' })")
    box = page.locator("#settingNotifyMonthlyReview")
    box.wait_for(state="visible", timeout=5000)
    assert box.is_checked(), "on by default"
    box.uncheck()
    wait_for_api(page, "/api/settings",
                 lambda rows: any(r.get("key") == "notifyMonthlyReview" and r.get("value") is False for r in rows))
