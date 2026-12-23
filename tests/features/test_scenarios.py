#!/usr/bin/env python3
"""
Scenarios sandbox (issue #930).

Plan > Scenarios lists changes (an income change, a new recurring cost or
income, a one-off, an extra debt payment, a refinance) and shows Baseline
beside Scenario. A scenario is session-only: it is never written to the
server and never changes the app's state.
"""

import json

from tests.conftest import BASE_URL, pin_clock, seed_state, wait_for_app_ready

BASE = BASE_URL if BASE_URL.endswith("/") else BASE_URL + "/"

TODAY = "2026-12-15"
ACCOUNT = {"id": 9301, "name": "SC Checking", "type": "Checking", "startingBalance": 3000}
SAVINGS = {"id": 9302, "name": "SC Savings", "type": "Savings", "startingBalance": 8000}
PAY = {"id": 9303, "name": "SC Pay", "amount": 4000, "frequency": "monthly", "firstPayDate": "2026-01-01",
       "accountId": ACCOUNT["id"]}
RENT = {"id": 9304, "name": "SC Rent", "type": "subscription", "category": "Housing", "amount": 2500,
        "frequency": "monthly", "dayOfMonth": 3, "startDate": "2026-01-03", "accountId": ACCOUNT["id"]}
CARD = {"id": 9305, "name": "SC Card", "debtType": "creditCard", "accountBalance": 5000, "minimumPayment": 150,
        "interestRate": 24, "dueDate": 10, "accountId": ACCOUNT["id"]}

# Everything a scenario could touch, compared before and after.
STATE_JS = """() => JSON.stringify({
    incomes: app.incomes, debts: app.debts, accounts: app.accounts,
    recurringTemplates: app.recurringTemplates, manualTransactions: app.manualTransactions,
    committedPlan: app.committedPlan, bills: app.bills, expenses: app.expenses
})"""


def _seed(page, **state):
    pin_clock(page, TODAY)
    base = {"accounts": [ACCOUNT, SAVINGS], "incomes": [PAY], "recurringTemplates": [RENT], "debts": [CARD]}
    base.update(state)
    seed_state(page, base)


def _open(page):
    page.evaluate("() => window.app.switchPage('strategy', { subTab: 'scenarios' })")
    page.wait_for_selector("#scenariosRoot #scnResults", timeout=10000)


def _result_row(page, label):
    return page.locator("#scnResults tbody tr", has=page.locator("th", has_text=label))


def _add_one_off(page, name, amount, date, direction="cost", account=ACCOUNT["name"]):
    page.select_option("#scnKind", "oneOff")
    page.fill("#scnName", name)
    page.select_option("#scnDirection", direction)
    page.fill("#scnAmount", str(amount))
    page.fill("#scnDate", date)
    page.select_option("#scnAccount", label=account)
    page.click("#scnAdd")
    page.wait_for_selector(f"#scnList li:has-text('{name}')", timeout=5000)


def _track_writes(page):
    writes = []
    page.on("request", lambda r: writes.append(f"{r.method} {r.url}")
            if r.method != "GET" and ("/api/" in r.url or "/auth/" in r.url) else None)
    return writes


def test_scenarios_tab_has_its_own_address_and_back_returns(app_page):
    page = app_page
    _seed(page)
    page.click('.page-button[data-page="strategy"]')
    page.wait_for_selector("#strategySection.active", timeout=5000)
    assert page.evaluate("() => location.pathname") == "/plan/strategy"
    tab = page.locator('.plan-subtab-btn[data-plan-subtab="scenarios"]')
    tab.click()
    page.wait_for_selector("#scenariosRoot #scnResults", timeout=10000)
    assert page.evaluate("() => location.pathname") == "/plan/scenarios"
    assert tab.get_attribute("aria-pressed") == "true"
    assert page.locator("#planPanel-strategy").is_hidden()
    assert page.locator("#scnEmpty").is_visible()
    page.go_back()
    page.wait_for_function("() => location.pathname === '/plan/strategy'", timeout=5000)
    assert page.locator("#planPanel-scenarios").is_hidden()
    assert page.locator("#planPanel-strategy").is_visible()


def test_deep_link_opens_scenarios(app_page):
    page = app_page
    _seed(page)
    page.goto(BASE + "plan/scenarios", wait_until="networkidle", timeout=60000)
    wait_for_app_ready(page)
    page.wait_for_selector("#strategySection.active", timeout=10000)
    page.wait_for_selector("#scenariosRoot #scnResults", timeout=10000)
    assert page.locator('.plan-subtab-btn[data-plan-subtab="scenarios"]').get_attribute("aria-pressed") == "true"


def test_a_change_compares_and_nothing_is_written(app_page):
    page = app_page
    _seed(page)
    _open(page)
    before = page.evaluate(STATE_JS)
    writes = _track_writes(page)

    _add_one_off(page, "SC Roof", 9000, "2027-01-20")
    row = _result_row(page, "Lowest balance: SC Checking")
    cells = row.locator("td").all_inner_texts()
    assert "-" in cells[1] or "−" in cells[1], cells  # the scenario goes below zero
    assert "Jan 20" in cells[1], cells
    # The change is lowest against lowest: today's $3,000 against Jan 20's.
    assert cells[0] == "$3,000.00", cells
    assert cells[2] == "−$7,650.00", cells
    assert "scn-bad" in row.locator("td").nth(2).get_attribute("class")
    runway = _result_row(page, "First month cash goes below zero").locator("td").all_inner_texts()
    assert runway[0].startswith("Not in the next"), runway
    assert "2027" in runway[1], runway
    assert page.locator("#scenariosAnnounce").inner_text().startswith("Added: SC Roof")

    page.select_option("#scnKind", "debtExtra")
    page.select_option("#scnDebt", label=CARD["name"])
    page.fill("#scnAmount", "300")
    page.click("#scnAdd")
    page.wait_for_selector("#scnList li:has-text('SC Card')", timeout=5000)
    interest = _result_row(page, "Interest still to pay").locator("td").all_inner_texts()
    assert "scn-good" in _result_row(page, "Interest still to pay").locator("td").nth(2).get_attribute("class")
    assert interest[0] != interest[1], interest

    page.select_option("#scnHorizon", "60")
    page.wait_for_function("() => document.querySelectorAll('#scnCashChart-sr-table tbody tr').length === 61",
                           timeout=5000)

    assert page.evaluate(STATE_JS) == before
    assert writes == [], writes


def test_every_kind_from_the_form_changes_nothing(app_page):
    page = app_page
    _seed(page)
    _open(page)
    before = page.evaluate(STATE_JS)
    writes = _track_writes(page)

    page.select_option("#scnKind", "incomeChange")
    page.select_option("#scnIncome", label=PAY["name"])
    page.fill("#scnFrom", "2027-03-01")
    page.check("#scnEnds")
    page.click("#scnAdd")
    page.wait_for_selector("#scnList li:has-text('SC Pay stops')", timeout=5000)

    page.select_option("#scnKind", "newRecurring")
    page.fill("#scnName", "SC Childcare")
    page.fill("#scnAmount", "1200")
    page.select_option("#scnFrequency", "monthly")
    page.fill("#scnStart", "2027-02-05")
    page.click("#scnAdd")
    page.wait_for_selector("#scnList li:has-text('SC Childcare')", timeout=5000)

    page.select_option("#scnKind", "refinance")
    page.select_option("#scnDebt", label=CARD["name"])
    page.fill("#scnFrom", "2027-02-01")
    page.fill("#scnRate", "7")
    page.click("#scnAdd")
    page.wait_for_selector("#scnList li:has-text('7%')", timeout=5000)

    _add_one_off(page, "SC Gift", 500, "2027-04-01", direction="income", account=SAVINGS["name"])
    assert page.locator("#scnList li").count() == 4
    assert page.locator("#scnList .scn-skipped").count() == 0
    assert page.evaluate(STATE_JS) == before
    assert writes == [], writes


def test_a_form_error_points_at_the_field(app_page):
    page = app_page
    _seed(page)
    _open(page)
    page.select_option("#scnKind", "oneOff")
    page.fill("#scnName", "SC Nothing")
    page.fill("#scnDate", "2027-01-05")
    page.click("#scnAdd")
    error = page.locator("#scnError")
    assert error.is_visible()
    assert error.inner_text() == "Enter an amount above zero."
    amount = page.locator("#scnAmount")
    assert amount.get_attribute("aria-invalid") == "true"
    assert "scnError" in amount.get_attribute("aria-describedby")
    assert page.evaluate("() => document.activeElement.id") == "scnAmount"
    assert page.locator("#scnList").count() == 0

    page.fill("#scnAmount", "50")
    page.fill("#scnDate", "")
    page.click("#scnAdd")
    assert error.inner_text().startswith("Enter a valid date")
    assert page.locator("#scnDate").get_attribute("aria-invalid") == "true"
    assert page.locator("#scnAmount").get_attribute("aria-invalid") is None


def test_remove_and_clear(app_page):
    page = app_page
    _seed(page)
    _open(page)
    _add_one_off(page, "SC One", 100, "2027-01-05")
    _add_one_off(page, "SC Two", 200, "2027-01-06")
    remove = page.locator('[data-scn-remove="0"]')
    assert remove.get_attribute("aria-label") == f"Remove {page.locator('#scnList li').first.locator('span').first.inner_text()}"
    remove.click()
    page.wait_for_function("() => document.querySelectorAll('#scnList li').length === 1", timeout=5000)
    assert "SC Two" in page.locator("#scnList li").inner_text()
    page.click("#scnClear")
    page.wait_for_selector("#scnEmpty", timeout=5000)
    assert page.locator("#scenariosAnnounce").inner_text() == "All changes removed."


def test_a_scenario_is_gone_after_a_reload(app_page):
    page = app_page
    _seed(page)
    _open(page)
    _add_one_off(page, "SC Temp", 100, "2027-01-05")
    page.reload(wait_until="networkidle")
    page.wait_for_selector("#strategySection.active", timeout=10000)
    page.wait_for_selector("#scenariosRoot #scnResults", timeout=10000)
    assert page.locator("#scnEmpty").is_visible()
    stored = page.evaluate("() => JSON.stringify(Object.assign({}, localStorage, sessionStorage))")
    assert "SC Temp" not in stored and "scnList" not in stored, json.loads(stored).keys()


def test_baseline_matches_with_no_changes(app_page):
    page = app_page
    _seed(page)
    _open(page)
    for row in page.locator("#scnResults tbody tr").all():
        cells = row.locator("td").all_inner_texts()
        assert cells[0] == cells[1], cells
