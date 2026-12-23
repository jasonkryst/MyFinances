#!/usr/bin/env python3
"""
Physical assets (issue #936).

Homes, vehicles, land and valuables live on the Accounts page apart from the
accounts: they count in net worth (Health, snapshots, the trend) and show equity
and loan-to-value against the loans linked to them, but never reach a cash
figure (Ledger, Forecast, Surplus, transfers, account pickers).
"""

from tests.conftest import assert_no_errors, pin_clock, seed_state

TODAY = "2026-12-15"
ACCOUNT = {"id": 9361, "name": "PA Checking", "type": "Checking", "startingBalance": 5000}
MORTGAGE = {"id": 9362, "name": "PA Mortgage", "accountBalance": 300000, "interestRate": 6,
            "minimumPayment": 2000, "dueDate": 1, "accountId": ACCOUNT["id"]}
RENT = {"id": 9363, "name": "PA Utilities", "amount": 300, "dueDay": 5, "accountId": ACCOUNT["id"]}
# A healthy income, so Health's own warnings (savings rate, cash flow) don't
# crowd the property recommendation out of the top three.
PAY = {"id": 9365, "name": "PA Pay", "amount": 15000, "frequency": "monthly", "firstPayDate": "2026-01-01",
       "accountId": ACCOUNT["id"]}


def _home(**extra):
    h = {"id": 9364, "name": "PA Elm St", "subtype": "home", "value": 400000, "valueAsOf": "2026-12-01",
         "valueModel": "manual", "annualRatePct": 0, "linkedDebtIds": [MORTGAGE["id"]]}
    h.update(extra)
    return h


def _seed(page, assets=(), debts=(MORTGAGE,), **extra):
    pin_clock(page, TODAY)
    state = {"accounts": [ACCOUNT], "debts": list(debts), "bills": [RENT], "incomes": [PAY], "assets": list(assets)}
    state.update(extra)
    seed_state(page, state)


def _fire_net_worth(page):
    """The FIRE card's "Net worth (live)" figure (its surplus line moves with
    the mortgage payment, which is cash and correctly stays)."""
    text = _health_card(page, "healthFireCard").inner_text()
    line = next(x for x in text.splitlines() if x.startswith("Net worth (live):"))
    return line.split(":", 1)[1].strip()


def _health_card(page, card_id):
    page.evaluate("() => window.app.switchPage('health')")
    card = page.locator(f"#{card_id}")
    card.wait_for(timeout=10000)
    return card


# ---- Task 5: Health ----

def test_health_debt_to_asset_counts_the_home(app_page):
    page = app_page
    _seed(page, [_home()])
    text = _health_card(page, "healthDebtToAssetCard").inner_text()
    assert "Property: $400,000.00" in text
    assert "$417,700.00 assets" in text  # the account's 17,700 plus the home
    assert "0.72" in text  # 300,000 / 417,700
    assert_no_errors(page)


def test_health_fire_progress_leaves_out_the_home_and_its_mortgage(app_page):
    # A home and the mortgage linked to it leave FIRE progress together: the
    # card reads exactly as it does with neither.
    page = app_page
    _seed(page, [], debts=[])
    without = _fire_net_worth(page)
    # No payment, so the checking balance is the same in both cases.
    _seed(page, [_home()], debts=[{**MORTGAGE, "minimumPayment": 0}])
    assert _fire_net_worth(page) == without == "$19,700.00"
    assert_no_errors(page)


def test_health_flags_a_home_loan_above_80_percent(app_page):
    page = app_page
    _seed(page, [_home()], debts=[{**MORTGAGE, "accountBalance": 330000}])
    page.evaluate("() => window.app.switchPage('health')")
    panel = page.locator("#healthRecommendationsPanel")
    panel.wait_for(timeout=10000)
    item = panel.locator(".health-recommendation-item", has_text="Home loan-to-value")
    assert "PA Elm St is 83% loan-to-value. PMI may apply above 80%." in item.inner_text()
    assert_no_errors(page)


def test_health_no_flag_at_75_percent(app_page):
    page = app_page
    _seed(page, [_home()])
    page.evaluate("() => window.app.switchPage('health')")
    page.locator("#healthRecommendationsPanel").wait_for(timeout=10000)
    assert page.locator("#healthRecommendationsPanel .health-recommendation-item", has_text="Home loan-to-value").count() == 0
