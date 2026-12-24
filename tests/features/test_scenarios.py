#!/usr/bin/env python3
"""
Scenarios sandbox (issue #930).

Plan > Scenarios lists changes (an income change, a new recurring cost or
income, a one-off, an extra debt payment, a refinance) and shows Baseline
beside Scenario. Working changes are session-only, and no financial record is
ever written. A scenario can be saved (#957): only its changes are stored, and
opening it recomputes against the data as it is then.
"""

import json

from tests.conftest import BASE_URL, pin_clock, seed_state, wait_for_api, wait_for_app_ready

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



def _financial_writes(writes):
    return [w for w in writes if "/api/scenarios" not in w]


def _save(page, name):
    page.fill("#scnSaveName", name)
    page.click("#scnSave")
    page.wait_for_selector(f"#scnSavedList li:has-text('{name}')", timeout=5000)


def test_save_then_reopen_recomputes_against_current_data(app_page):
    page = app_page
    _seed(page)
    _open(page)
    writes = _track_writes(page)
    before = page.evaluate(STATE_JS)
    _add_one_off(page, "SC Roof", 9000, "2027-01-20")
    _save(page, "SC Roof plan")
    assert page.locator("#scenariosAnnounce").inner_text() == "Saved scenario SC Roof plan."
    saved = wait_for_api(page, "/api/scenarios", lambda rows: len(rows) == 1)[0]
    assert saved["name"] == "SC Roof plan" and saved["horizon"] == 12
    assert [a["kind"] for a in saved["adjustments"]] == ["oneOff"]
    assert page.evaluate(STATE_JS) == before
    assert _financial_writes(writes) == [], writes
    assert [w.split(" ")[0] for w in writes] == ["POST"], writes

    # The account changes after saving; reopening uses the balance as it is now.
    page.evaluate("""async () => {
        const acc = app.accounts.find(a => a.name === 'SC Checking');
        const { pgPatch } = await import('/src/postgresSync.js');
        acc.startingBalance = 5000;
        await pgPatch(app, `/api/accounts/${acc.id}`, { startingBalance: 5000 });
    }""")
    wait_for_api(page, "/api/accounts", lambda rows: any(float(r["startingBalance"]) == 5000 for r in rows))
    page.reload()
    _open(page)
    assert page.locator("#scnEmpty").is_visible()  # working changes are not kept
    page.click("[data-scn-open]")
    page.wait_for_selector("#scnList li:has-text('SC Roof')", timeout=5000)
    assert page.locator("#scnSaveName").input_value() == "SC Roof plan"
    assert page.locator("#scnSave").inner_text() == "Save changes"
    cells = _result_row(page, "Lowest balance: SC Checking").locator("td").all_inner_texts()
    assert cells[0] == "$5,000.00", cells
    assert cells[2] == "−$7,650.00", cells
    assert page.locator("#scenariosAnnounce").inner_text().startswith("Opened scenario SC Roof plan")


def test_save_changes_and_save_as_new(app_page):
    page = app_page
    _seed(page)
    _open(page)
    _add_one_off(page, "SC One", 100, "2027-01-05")
    _save(page, "SC First")
    first = wait_for_api(page, "/api/scenarios", lambda rows: len(rows) == 1)[0]
    _add_one_off(page, "SC Two", 200, "2027-01-06")
    page.select_option("#scnHorizon", "24")
    page.fill("#scnSaveName", "SC First, edited")
    page.click("#scnSave")
    rows = wait_for_api(page, "/api/scenarios",
                        lambda rows: len(rows) == 1 and len(rows[0]["adjustments"]) == 2)
    assert rows[0]["id"] == first["id"] and rows[0]["name"] == "SC First, edited" and rows[0]["horizon"] == 24

    page.fill("#scnSaveName", "SC Copy")
    page.click("#scnSaveNew")
    rows = wait_for_api(page, "/api/scenarios", lambda rows: len(rows) == 2)
    assert sorted(r["name"] for r in rows) == ["SC Copy", "SC First, edited"]
    # The copy is now the open one: its row is marked and its Open button is current.
    current = page.locator(".scn-saved-current")
    assert current.locator(".scn-saved-name").inner_text() == "SC Copy"
    assert current.locator("[data-scn-open]").get_attribute("aria-current") == "true"
    assert page.locator(".scn-saved-count").all_inner_texts() == ["2 changes", "2 changes"]


def test_save_needs_a_name_and_a_change(app_page):
    page = app_page
    _seed(page)
    _open(page)
    writes = _track_writes(page)
    page.click("#scnSave")
    error = page.locator("#scnSaveError")
    assert error.inner_text() == "Name the scenario to save it."
    assert page.locator("#scnSaveName").get_attribute("aria-invalid") == "true"
    assert page.evaluate("() => document.activeElement.id") == "scnSaveName"
    page.fill("#scnSaveName", "SC Nothing")
    page.click("#scnSave")
    assert error.inner_text() == "Add at least one change before saving."
    assert writes == [], writes
    assert page.locator("#scnSavedEmpty").is_visible()


def test_delete_asks_first_and_keeps_the_changes_on_screen(app_page):
    page = app_page
    _seed(page)
    _open(page)
    _add_one_off(page, "SC Keep", 100, "2027-01-05")
    _save(page, "SC Doomed")
    wait_for_api(page, "/api/scenarios", lambda rows: len(rows) == 1)
    delete = page.locator("[data-scn-delete]")
    assert delete.get_attribute("aria-label") == "Delete scenario SC Doomed"

    delete.click()
    page.wait_for_selector("#deleteConfirmModal:not(.hidden)", timeout=5000)
    assert "SC Doomed" in page.locator("#deleteConfirmMessage").inner_text()
    page.click("#deleteConfirmCancelBtn")
    assert page.locator("#scnSavedList li").count() == 1

    delete.click()
    page.wait_for_selector("#deleteConfirmModal:not(.hidden)", timeout=5000)
    page.click("#deleteConfirmBtn")
    page.wait_for_selector("#scnSavedEmpty", timeout=5000)
    wait_for_api(page, "/api/scenarios", lambda rows: rows == [])
    assert page.locator("#scnList li:has-text('SC Keep')").count() == 1
    assert page.locator("#scnSave").inner_text() == "Save scenario"


def test_a_saved_change_whose_debt_is_gone_shows_as_not_applying(app_page):
    page = app_page
    _seed(page, scenarios=[{"id": 1, "name": "SC Seeded", "horizon": 24, "adjustments": [
        {"kind": "debtExtra", "debtId": CARD["id"], "amount": 300},
        {"kind": "debtExtra", "debtId": 999999, "amount": 300},
    ]}])
    _open(page)
    page.click("[data-scn-open]")
    page.wait_for_selector("#scnList li.scn-skipped", timeout=5000)
    items = page.locator("#scnList li")
    assert items.count() == 2
    assert "SC Card" in items.nth(0).inner_text() and "scn-skipped" not in (items.nth(0).get_attribute("class") or "")
    assert page.locator("#scnHorizon").input_value() == "24"
