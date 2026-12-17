"""Committing to a payoff plan (#853, #865): calculating only shows a plan; committing makes
future months use it, until it is replaced or stopped."""

import json

import pytest
from playwright.sync_api import expect

from tests.conftest import assert_no_errors, create_debt, pin_clock, seed_state, wait_for_api, wait_for_app_ready

USUAL = [["A", -100], ["B", -100]]
PLANNED = [["A", -293.13], ["B", -206.87]]
PLAN = {"strategy": "avalanche", "monthlyPayment": 500, "lumpSums": [], "startMonth": "2026-12",
        "committedOn": "2026-12-10"}

_MONTH_JS = """async ([year, month]) => {
    const { getLedgerTransactionsForMonth } = await import('/src/ledgerTransactions.js');
    const { getEffectiveAmount } = await import('/src/ledgerStateCore.js');
    return getLedgerTransactionsForMonth(window.app, year, month).filter(t => t.type === 'debt')
        .map(t => [t.name, Math.round(getEffectiveAmount(window.app, t) * 100) / 100]).sort();
}"""


def _debt(name, balance, rate, due, **extra):
    return {"name": name, "debtType": "creditCard", "category": "Credit Card", "accountBalance": balance,
            "minimumPayment": 100, "interestRate": rate, "dueDate": due, "balanceAsOf": "2026-12-10",
            "accountId": 1, **extra}


def _state(**extra):
    return {"accounts": [{"id": 1, "name": "Checking", "type": "Checking", "startingBalance": 20000}],
            "debts": [_debt("A", 1000, 0, 15, id=1), _debt("B", 600, 10, 20, id=2)], **extra}


def _open(page, **extra):
    pin_clock(page, "2026-12-10")
    wait_for_app_ready(page)
    seed_state(page, _state(**extra))
    wait_for_app_ready(page)
    page.click('button[data-page="strategy"]')
    page.wait_for_selector("#strategySection.active")


def _calculate(page, amount="500", strategy="avalanche"):
    page.fill("#monthlyPayment", amount)
    page.select_option("#paymentStrategy", strategy)
    page.click("#calculateBtn")
    page.wait_for_selector("#resultsSection.visible")


def _january(page):
    return page.evaluate(_MONTH_JS, [2027, 0])


def _commit(page):
    page.click("#commitPlanBtn")
    page.click("#commitPlanConfirmBtn")
    expect(page.locator("#commitPlanModal")).to_be_hidden()


def _saved(check):
    return lambda s: check(s.get("committedPlan"))


@pytest.mark.feature
def test_only_committing_changes_future_months(app_page):
    page = app_page
    _open(page)
    expect(page.locator("#committedPlanCard")).to_be_hidden()
    _calculate(page)
    assert _january(page) == USUAL
    expect(page.locator("#commitPlanBtn")).to_have_text("Commit to this plan")

    _commit(page)
    expect(page.locator("#committedPlanCard")).to_contain_text("Avalanche, $500.00 a month")
    expect(page.locator("#committedPlanCard")).to_contain_text("Debt-free Mar 2027")
    expect(page.locator("#commitPlanRow")).to_be_hidden()
    assert _january(page) == PLANNED

    wait_for_api(page, "/api/plan-settings", _saved(lambda p: p and p["monthlyPayment"] == 500))
    page.reload()
    wait_for_app_ready(page)
    assert _january(page) == PLANNED
    page.click('button[data-page="liabilities"]')
    expect(page.locator("#debtsList .debt-est-payoff").first).to_be_visible()
    expect(page.locator("#debtsList")).to_contain_text("Est. payoff (your plan)")
    assert_no_errors(page)


@pytest.mark.feature
@pytest.mark.parametrize("how", ["cancel", "escape"])
def test_leaving_the_dialog_saves_nothing(app_page, how):
    page = app_page
    _open(page)
    _calculate(page)
    page.click("#commitPlanBtn")
    expect(page.locator("#commitPlanModal")).to_be_visible()
    if how == "cancel":
        page.click("#commitPlanCancelBtn")
    else:
        page.keyboard.press("Escape")
    expect(page.locator("#commitPlanModal")).to_be_hidden()
    assert page.evaluate("() => window.app.committedPlan") is None
    assert _january(page) == USUAL


@pytest.mark.feature
def test_commits_what_was_calculated_not_what_the_form_says(app_page):
    page = app_page
    _open(page)
    _calculate(page)
    page.fill("#monthlyPayment", "900")
    page.select_option("#paymentStrategy", "snowball")
    _commit(page)
    wait_for_api(page, "/api/plan-settings",
                 _saved(lambda p: p and p["monthlyPayment"] == 500 and p["strategy"] == "avalanche"))


@pytest.mark.feature
def test_replace_needs_a_confirmation(app_page):
    page = app_page
    _open(page, committedPlan=PLAN)
    _calculate(page)
    expect(page.locator("#commitPlanRow")).to_be_hidden()
    _calculate(page, "700")
    expect(page.locator("#commitPlanBtn")).to_have_text("Replace committed plan")
    assert _january(page) == PLANNED
    page.click("#commitPlanBtn")
    expect(page.locator("#commitPlanDetails")).to_contain_text("Avalanche, $500.00 a month")
    page.click("#commitPlanConfirmBtn")
    expect(page.locator("#committedPlanCard")).to_contain_text("$700.00 a month")
    assert _january(page) != PLANNED


@pytest.mark.feature
def test_stop_goes_back_to_the_usual_payments(app_page):
    page = app_page
    _open(page, committedPlan=PLAN)
    assert _january(page) == PLANNED
    page.click("#stopPlanBtn")
    page.click("#commitPlanConfirmBtn")
    expect(page.locator("#committedPlanCard")).to_be_hidden()
    assert _january(page) == USUAL
    wait_for_api(page, "/api/plan-settings", _saved(lambda p: p is None))


@pytest.mark.feature
def test_a_failed_save_keeps_the_old_plan(app_page_no_sw):
    page = app_page_no_sw
    _open(page, committedPlan=PLAN)
    _calculate(page, "700")
    page.route("**/api/plan-settings", lambda route: route.fulfill(status=500, body="{}")
               if route.request.method == "PATCH" else route.continue_())
    _commit(page)
    expect(page.locator("#syncErrorBanner")).to_be_visible()
    expect(page.locator("#committedPlanCard")).to_contain_text("$500.00 a month")
    expect(page.locator("#commitPlanBtn")).to_have_text("Replace committed plan")
    assert _january(page) == PLANNED


@pytest.mark.feature
def test_a_plan_that_no_longer_covers_the_payments(app_page):
    page = app_page
    _open(page, committedPlan={**PLAN, "monthlyPayment": 150})
    expect(page.locator("#committedPlanCard")).to_contain_text("at least $200.00 a month")
    assert _january(page) == USUAL
    _calculate(page)
    _commit(page)
    expect(page.locator("#committedPlanCard")).to_contain_text("Your future months use this plan.")
    assert _january(page) == PLANNED


@pytest.mark.feature
def test_the_card_counts_debts_with_no_due_date(app_page):
    page = app_page
    _open(page, committedPlan=PLAN)
    expect(page.locator(".committed-plan-note")).to_have_count(0)
    state = _state(committedPlan=PLAN)
    state["debts"].append(_debt("C", 300, 5, None, id=3))
    seed_state(page, state)
    wait_for_app_ready(page)
    page.click('button[data-page="strategy"]')
    expect(page.locator("#committedPlanCard")).to_contain_text("1 debt has no due date")


@pytest.mark.feature
def test_hostile_text_is_never_markup(app_page):
    """Every text the card shows comes from the sanitized plan; a hostile one is dropped."""
    page = app_page
    bad = '<img src=x onerror="window.__xss=1">'
    state = _state(committedPlan={**PLAN, "strategy": bad, "committedOn": bad, "startMonth": bad})
    state["debts"][0]["name"] = bad
    pin_clock(page, "2026-12-10")
    wait_for_app_ready(page)
    seed_state(page, state)
    wait_for_app_ready(page)
    page.click('button[data-page="strategy"]')
    _calculate(page)
    _commit(page)
    assert page.locator("#committedPlanCard img, #commitPlanModal img").count() == 0
    assert page.evaluate("() => window.__xss") is None


@pytest.mark.feature
def test_lump_sums_survive_a_backup_restored_months_later(app_page):
    """The list is stored with the month it starts in, so a February lump sum stays February's."""
    page = app_page
    _open(page, perMonthStimulus=[0, 0, 250], stimulusStartMonth="2026-12", committedPlan={
        **PLAN, "lumpSums": [{"month": "2027-02", "amount": 250}]})
    with page.expect_download() as download:
        page.evaluate("async () => { const { exportAllJSON } = await import('/src/dataExport.js'); exportAllJSON(window.app); }")
    with open(download.value.path(), encoding="utf-8") as f:
        backup = f.read()
    page.clock.set_system_time("2027-01-10T12:00:00")
    seed_state(page, json.loads(backup))
    wait_for_app_ready(page)
    page.click('button[data-page="strategy"]')
    _calculate(page)
    assert page.evaluate("() => window.app.perMonthStimulus") == [0, 250]
    assert page.evaluate("() => window.app.committedPlan.lumpSums") == [{"month": "2027-02", "amount": 250}]


@pytest.mark.feature
def test_clear_all_data_removes_the_plan(app_page):
    page = app_page
    _open(page, committedPlan=PLAN)
    page.evaluate("async () => { const { clearAllData } = await import('/src/storage.js'); await clearAllData(window.app); }")
    wait_for_api(page, "/api/plan-settings", _saved(lambda p: p is None))
    page.reload()
    wait_for_app_ready(page)
    assert page.evaluate("() => window.app.committedPlan") is None


@pytest.mark.feature
def test_adding_and_archiving_a_debt_keeps_earlier_months(app_page):
    """Both days are saved, so a debt added or archived later never changes what the others were paid."""
    page = app_page
    _open(page, committedPlan=PLAN)
    december = page.evaluate(_MONTH_JS, [2026, 11])
    page.clock.set_system_time("2027-01-25T12:00:00")
    page.reload()
    wait_for_app_ready(page)
    page.click('button[data-page="liabilities"]')
    create_debt(page, {"name": "Late", "type": "creditCard", "balance": "4000", "interest_rate": "30", "min_payment": "80"})
    wait_for_api(page, "/api/debts", lambda ds: any(d["name"] == "Late" and d["addedOn"] == "2027-01-25" for d in ds))
    later = [r for r in page.evaluate(_MONTH_JS, [2026, 11]) if r[0] != "Late"]
    assert later == december
    late_id = page.evaluate("() => window.app.debts.find(d => d.name === 'Late').id")
    page.evaluate("id => { window.app.archiveDebt(id); }", late_id)
    page.click("#archiveConfirmBtn")
    wait_for_api(page, "/api/debts", lambda ds: any(d["name"] == "Late" and d["archivedOn"] == "2027-01-25" for d in ds))
    page.evaluate("id => { window.app.unarchiveDebt(id); }", late_id)
    wait_for_api(page, "/api/debts", lambda ds: any(d["name"] == "Late" and d["archivedOn"] is None for d in ds))
