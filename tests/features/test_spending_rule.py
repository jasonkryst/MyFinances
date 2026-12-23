#!/usr/bin/env python3
"""
Spending rule (issue #940).

A card on Liabilities -> Expenses (Category budgets) shows each group's share
of net income (Needs, Wants, Savings & debt) against a 50/30/20, 70/20/10,
60/20/20 or custom rule, with the dollar gap; spending in no group is listed,
not hidden. Each budget row picks its category's group. Health warns when
Needs is above 60% of net income two months in a row.
"""

from tests.conftest import pin_clock, seed_state, wait_for_api

API_PUT_JS = """async ([path, body]) => {
    const csrf = (document.cookie.match(/csrf=([^;]+)/) || [])[1];
    const res = await fetch(path, {
        method: 'PUT', credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: JSON.stringify(body)
    });
    await res.text();
    return res.status;
}"""

TODAY = "2026-12-15"
ACCOUNT = {"id": 9401, "name": "SR Checking", "type": "Checking", "startingBalance": 20000}
PAY = {"id": 9402, "name": "SR Pay", "amount": 5000, "frequency": "monthly", "firstPayDate": "2026-01-01",
       "accountId": ACCOUNT["id"]}


def _expense(eid, name, amount, date, category):
    return {"id": eid, "name": name, "budgetAmount": amount, "date": date, "category": category,
            "accountId": ACCOUNT["id"]}


DECEMBER = [
    _expense(9411, "SR Rent", 1500, "2026-12-05", "Housing"),
    _expense(9412, "SR Restaurants", 1900, "2026-12-06", "Dining"),
    _expense(9413, "SR Model trains", 100, "2026-12-07", "Hobbies"),
]


def _seed(page, expenses=DECEMBER, settings=()):
    pin_clock(page, TODAY)
    seed_state(page, {"accounts": [ACCOUNT], "incomes": [PAY], "expenses": list(expenses),
                      "settings": list(settings)})


def _open_panel(page):
    page.evaluate("() => window.app.switchPage('liabilities')")
    page.click('[data-liabilities-subtab="expenses"]')
    page.wait_for_selector('#spendingRuleCard .sr-group', timeout=5000)


def _group(page, group):
    return page.locator(f'#spendingRuleCard .sr-group[data-group="{group}"]')


def _setting(page, key):
    rows = wait_for_api(page, '/api/settings', lambda body: isinstance(body, list))
    return next((r["value"] for r in rows if r["key"] == key), None)


def test_card_shows_each_group_against_the_rule_with_the_gap(app_page):
    page = app_page
    _seed(page)
    _open_panel(page)
    assert _group(page, "needs").locator(".sr-group-line").inner_text() == "Needs: 30% (target 50%)"
    assert _group(page, "needs").locator(".sr-gap").inner_text() == "$1,000.00 under"
    wants = _group(page, "wants")
    assert wants.locator(".sr-group-line").inner_text() == "Wants: 38% (target 30%)"
    assert wants.locator(".sr-gap").inner_text() == "$400.00 over"
    assert "sr-over" in wants.locator(".sr-gap").get_attribute("class")
    assert wants.locator("progress").get_attribute("value") == "38.0"
    # Spending in no group is shown, not hidden.
    loose = page.locator("#spendingRuleCard .sr-loose").inner_text()
    assert "$100.00" in loose and "Hobbies" in loose


def test_picking_a_group_for_a_category_saves_it_and_moves_the_spending(app_page):
    page = app_page
    _seed(page)
    _open_panel(page)
    row = page.locator('#categoryBudgetsPanel .cb-row[data-category="Hobbies"]')
    assert row.locator(".cb-group").input_value() == "none"
    row.locator(".cb-group").select_option("wants")
    page.wait_for_function(
        "() => /Wants: 40%/.test(document.querySelector('#spendingRuleCard .sr-group[data-group=\"wants\"]').textContent)",
        timeout=5000)
    assert page.locator("#spendingRuleCard .sr-loose").count() == 0
    wait_for_api(page, "/api/settings", lambda rows: any(r["key"] == "scg:hobbies" and r["value"] == "wants" for r in rows))
    page.reload()
    page.wait_for_function("() => document.documentElement.dataset.appReady === 'true'", timeout=15000)
    _open_panel(page)
    assert "Wants: 40%" in _group(page, "wants").inner_text()


def test_a_suggested_group_can_be_taken_out_of_the_rule(app_page):
    page = app_page
    _seed(page)
    _open_panel(page)
    row = page.locator('#categoryBudgetsPanel .cb-row[data-category="Housing"]')
    assert row.locator(".cb-group").input_value() == "needs"
    row.locator(".cb-group").select_option("none")
    page.wait_for_function(
        "() => /Needs: 0%/.test(document.querySelector('#spendingRuleCard .sr-group[data-group=\"needs\"]').textContent)",
        timeout=5000)
    assert "Housing" in page.locator("#spendingRuleCard .sr-loose").inner_text()


def test_choosing_a_preset_rule_saves_it_and_moves_the_targets(app_page):
    page = app_page
    _seed(page)
    _open_panel(page)
    page.select_option("#spendingRuleSelect", "70/20/10")
    page.wait_for_function(
        "() => /target 70%/.test(document.querySelector('#spendingRuleCard .sr-group[data-group=\"needs\"]').textContent)",
        timeout=5000)
    wait_for_api(page, "/api/settings", lambda rows: any(r["key"] == "spendingRule" and r["value"] == "70/20/10" for r in rows))
    assert page.locator("#spendingRuleCustom").is_hidden()


def test_a_custom_rule_must_add_up_to_100(app_page):
    page = app_page
    _seed(page)
    _open_panel(page)
    page.select_option("#spendingRuleSelect", "custom")
    inputs = page.locator("#spendingRuleCustom .sr-custom-input")
    # 50/30/20 is filled in and adds up, so choosing Custom saves it as is.
    wait_for_api(page, "/api/settings", lambda rows: any(r["key"] == "spendingRule" and r["value"] == "custom:50/30/20" for r in rows))
    # Not adding up: an error, and nothing saved.
    inputs.nth(0).fill("60")
    inputs.nth(0).dispatch_event("change")
    page.wait_for_selector("#spendingRuleCustomError:not(.hidden)", timeout=5000)
    assert _setting(page, "spendingRule") == "custom:50/30/20"
    inputs = page.locator("#spendingRuleCustom .sr-custom-input")
    inputs.nth(1).fill("20")
    inputs.nth(1).dispatch_event("change")
    wait_for_api(page, "/api/settings", lambda rows: any(r["key"] == "spendingRule" and r["value"] == "custom:60/20/20" for r in rows))
    page.wait_for_function(
        "() => /target 60%/.test(document.querySelector('#spendingRuleCard .sr-group[data-group=\"needs\"]').textContent)",
        timeout=5000)


def test_the_server_refuses_a_rule_that_does_not_add_up(app_page):
    page = app_page
    _seed(page)
    assert page.evaluate(API_PUT_JS, ["/api/settings/spendingRule", {"value": "custom:60/30/20"}]) == 400
    assert page.evaluate(API_PUT_JS, ["/api/settings/scg%3Adining", {"value": "luxury"}]) == 400
    # The positive control: the same requests with valid values are accepted.
    assert page.evaluate(API_PUT_JS, ["/api/settings/spendingRule", {"value": "custom:60/20/20"}]) == 200
    assert page.evaluate(API_PUT_JS, ["/api/settings/scg%3Adining", {"value": "needs"}]) == 200


HIGH_NEEDS = [
    _expense(9421, "SR October rent", 3500, "2026-10-05", "Housing"),
    _expense(9422, "SR November rent", 3500, "2026-11-05", "Housing"),
]


def _recommendations(page):
    page.evaluate("() => window.app.switchPage('health')")
    page.wait_for_selector("#healthRecommendationsPanel", timeout=10000)
    return page.locator("#healthRecommendationsPanel")


def test_health_warns_when_needs_is_above_60_percent_two_months_running(app_page):
    page = app_page
    _seed(page, expenses=HIGH_NEEDS)
    panel = _recommendations(page)
    page.wait_for_function(
        "() => /Needs spending/.test(document.getElementById('healthRecommendationsPanel').textContent)",
        timeout=10000)
    assert "70% of your net income last month" in panel.inner_text()


def test_health_says_nothing_when_needs_was_high_only_one_month(app_page):
    page = app_page
    _seed(page, expenses=[HIGH_NEEDS[1], _expense(9423, "SR October rent", 2500, "2026-10-05", "Housing")])
    panel = _recommendations(page)
    # The late insights are added after the panel paints: wait for that pass.
    page.wait_for_selector('[data-late-insights="done"]', state="attached", timeout=10000)
    assert "Needs spending" not in panel.inner_text()
