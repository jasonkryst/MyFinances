#!/usr/bin/env python3
"""
Retirement income streams (issue #929).

Social Security, pensions, annuities and other income that does not come from
a balance. A Social Security stream holds up to three claiming options with
one chosen for the plan. The projection shows guaranteed, withdrawal and total
income and the gap; the Health FIRE number subtracts the streams that pay by
the retirement date.
"""

from tests.conftest import assert_no_errors, pin_clock, seed_state, wait_for_api

TODAY = "2026-12-15"
TARGET = "2046-12-15"
ACCOUNT = {"id": 9291, "name": "RI 401k", "type": "Retirement", "retirementSubtype": "401k",
           "startingBalance": 100000, "interestRate": 0, "rateOfReturn": 6, "employerMatchPercent": 0,
           "minimumPayment": 0, "catchUpEligible": False, "hsaCoverageType": "selfOnly", "archived": False}
SNAPSHOT = {"id": 92910, "accountId": 9291, "date": "2026-12-01", "balance": 100000, "contribution": 500}
PERSON = {"id": 9292, "name": "RI Alex"}
RENT = {"id": 9293, "name": "RI Rent", "amount": 3000, "dueDay": 1, "category": "Housing"}
ZERO_INFLATION = {"key": "inflationRatePct", "value": 0}


def _ss(**extra):
    s = {"id": 9294, "name": "RI Social Security", "kind": "socialSecurity", "personId": PERSON["id"], "basis": "today",
         "colaPct": 0, "survivorPct": None, "archived": False, "chosenOption": 0,
         "options": [{"startDate": TARGET, "monthlyAmount": 2000}]}
    s.update(extra)
    return s


def _seed(page, streams=(), settings=(ZERO_INFLATION,), accounts=(ACCOUNT,), snapshots=(SNAPSHOT,), bills=(RENT,), incomes=()):
    pin_clock(page, TODAY)
    seed_state(page, {"accounts": list(accounts), "retirementSnapshots": list(snapshots), "persons": [PERSON],
                      "bills": list(bills), "retirementTargetDate": TARGET, "retirementIncomes": list(streams),
                      "settings": list(settings), "incomes": list(incomes)})


def _open(page):
    page.evaluate("async () => { window.app.switchPage('retirement'); await window.app.renderRetirementPage(); }")
    page.wait_for_selector("#retireIncomeCard", timeout=10000)


def _stream_id(page, name):
    return page.evaluate("(n) => window.app.retirementIncomes.find(s => s.name === n)?.id ?? null", name)


def _money(text):
    return float(text.strip().replace("$", "").replace(",", ""))


def _form(page):
    modal = page.locator("#retireIncomeFormModal")
    modal.wait_for(timeout=5000)
    return modal


def test_add_social_security_with_three_options_and_choose_one(app_page):
    page = app_page
    _seed(page)
    _open(page)
    page.click("#retireIncomeAdd")
    modal = _form(page)
    page.fill("#retireIncomeName", "RI New SS")
    page.select_option("#retireIncomeKind", "socialSecurity")
    page.select_option("#retireIncomePerson", str(page.evaluate("() => window.app.persons[0].id")))
    for k, (date, amount) in enumerate([("2038-12-15", "1400"), ("2043-12-15", "2000"), ("2046-12-15", "2480")]):
        if k > 0:
            page.click("#retireIncomeAddOption")
        row = modal.locator(".retire-income-option").nth(k)
        row.locator("[data-option-date]").fill(date)
        row.locator("[data-option-amount]").fill(amount)
    assert page.locator("#retireIncomeAddOption").is_disabled()
    modal.locator(".retire-income-option").nth(1).locator("input[name='retireIncomeChosen']").check()
    modal.locator("[data-modal-save]").click()
    wait_for_api(page, "/api/retirement-incomes", lambda rows: any(
        r["name"] == "RI New SS" and r["chosenOption"] == 1 and len(r["options"]) == 3 for r in rows))
    page.reload()
    page.wait_for_function("() => window.app?.retirementIncomes?.length === 1")
    _open(page)
    sid = _stream_id(page, "RI New SS")
    row = page.locator(f"#retireIncome-{sid}")
    assert "RI Alex" in row.inner_text()
    assert page.locator(f"#retireIncome-{sid} [data-retire-income-start]").get_attribute("data-retire-income-start") == "2043-12-15"
    assert_no_errors(page)


def test_kind_other_than_social_security_has_one_option(app_page):
    page = app_page
    _seed(page)
    _open(page)
    page.click("#retireIncomeAdd")
    _form(page)
    page.select_option("#retireIncomeKind", "pension")
    assert page.locator("#retireIncomeAddOption").is_hidden()
    page.select_option("#retireIncomeKind", "socialSecurity")
    assert page.locator("#retireIncomeAddOption").is_visible()


def test_summary_shows_guaranteed_withdrawal_total_and_gap(app_page):
    page = app_page
    _seed(page, streams=[_ss()])
    _open(page)
    summary = page.locator("#retireIncomeSummary")
    summary.wait_for(timeout=10000)
    guaranteed = _money(page.inner_text("#retireIncomeGuaranteedVal"))
    withdrawal = _money(page.inner_text("#retireIncomeWithdrawalVal"))
    total = _money(page.inner_text("#retireIncomeTotalVal"))
    assert guaranteed == 2000.00
    assert withdrawal == _money(page.inner_text("#retireMonthlyWithdrawalVal"))
    assert abs(total - (guaranteed + withdrawal)) < 0.011
    gap = page.locator("#retireIncomeGapVal")
    if total >= 3000:
        assert gap.get_attribute("data-covered") == "true"
    else:
        assert abs(_money(gap.inner_text()) - (3000 - total)) < 0.011


def test_start_date_money_pension_in_todays_money(app_page):
    page = app_page
    pension = _ss(id=9295, name="RI Pension", kind="pension", basis="start")
    _seed(page, streams=[pension], settings=[{"key": "inflationRatePct", "value": 3}])
    _open(page)
    page.wait_for_selector("#retireIncomeGuaranteedVal", timeout=10000)
    assert abs(_money(page.inner_text("#retireIncomeGuaranteedVal")) - 2000 / 1.03 ** 20) < 0.011
    page.locator('#retireProjectionPanel [data-dollars-view="nominal"]').click()
    page.wait_for_function("() => document.querySelector('#retireProjectionPanel [data-dollars-view=\"nominal\"]')?.getAttribute('aria-pressed') === 'true'")
    assert _money(page.inner_text("#retireIncomeGuaranteedVal")) == 2000.00


def test_fire_card_subtracts_started_streams_only(app_page):
    page = app_page
    early = _ss(options=[{"startDate": TARGET, "monthlyAmount": 500}])
    late = _ss(id=9296, name="RI Late Pension", kind="pension", options=[{"startDate": "2050-01-01", "monthlyAmount": 900}])
    # A paycheck, so the card has a surplus and prints its FIRE number.
    checking = {"id": 9297, "name": "RI Checking", "type": "Checking", "startingBalance": 1000, "archived": False}
    pay = {"id": 9298, "name": "RI Pay", "amount": 5000, "frequency": "monthly", "firstPayDate": "2026-01-01",
           "accountId": 9297, "category": "Salary"}
    _seed(page, streams=[early, late], bills=[dict(RENT, amount=2500)], accounts=[ACCOUNT, checking], incomes=[pay])
    page.evaluate("() => window.app.switchPage('health')")
    line = page.locator("#healthFireCard #healthFireGuaranteed")
    line.wait_for(timeout=10000)
    text = line.inner_text()
    assert "$6,000.00 a year" in text
    assert "1 income stream that starts after your retirement date is left out." in text
    assert "FIRE Number: $600,000.00" in page.inner_text("#healthFireCard")


def test_invalid_option_is_refused(app_page):
    page = app_page
    _seed(page)
    _open(page)
    page.click("#retireIncomeAdd")
    modal = _form(page)
    page.fill("#retireIncomeName", "RI Bad")
    row = modal.locator(".retire-income-option").first
    row.locator("[data-option-date]").fill("2046-12-15")
    row.locator("[data-option-amount]").fill("-5")
    modal.locator("[data-modal-save]").click()
    assert row.locator("[data-option-amount]").get_attribute("aria-invalid") == "true"
    assert modal.is_visible()
    assert page.evaluate("() => window.app.retirementIncomes.length") == 0


def test_delete_and_undo(app_page):
    page = app_page
    _seed(page, streams=[_ss(colaPct=2)])
    _open(page)
    sid = _stream_id(page, "RI Social Security")
    page.click(f'#retireIncome-{sid} [data-retire-income-action="delete"]')
    page.click("#deleteConfirmBtn")
    wait_for_api(page, "/api/retirement-incomes", lambda rows: len(rows) == 0)
    page.click("#undoToastBtn")
    wait_for_api(page, "/api/retirement-incomes", lambda rows: len(rows) == 1 and float(rows[0]["colaPct"]) == 2
                 and rows[0]["options"] == [{"startDate": TARGET, "monthlyAmount": 2000}])


def test_deleted_owner_shows_no_owner(app_page):
    page = app_page
    _seed(page, streams=[_ss()])
    pid = page.evaluate("() => window.app.persons[0].id")
    page.evaluate(f"() => fetch('/api/persons/{pid}', {{ method: 'DELETE', headers: {{ 'X-CSRF-Token': document.cookie.match(/csrf=([^;]+)/)[1] }} }})")
    wait_for_api(page, "/api/retirement-incomes", lambda rows: rows and rows[0]["personId"] is None)
    page.reload()
    page.wait_for_function("() => window.app?.retirementIncomes?.length === 1")
    _open(page)
    sid = _stream_id(page, "RI Social Security")
    assert "No owner" in page.inner_text(f"#retireIncome-{sid}")
    assert_no_errors(page)


def test_claiming_comparison_breakeven(app_page):
    page = app_page
    three = _ss(colaPct=3, options=[{"startDate": "2038-12-15", "monthlyAmount": 1400},
                                    {"startDate": "2043-12-15", "monthlyAmount": 2000},
                                    {"startDate": "2046-12-15", "monthlyAmount": 2480}], chosenOption=1)
    _seed(page, streams=[three], settings=[{"key": "inflationRatePct", "value": 3}])
    _open(page)
    sid = _stream_id(page, "RI Social Security")
    rows = page.locator(f"#retireIncomeCompare-{sid} tbody tr")
    assert rows.count() == 3
    assert rows.nth(1).get_attribute("data-breakeven") == "2055-08-15"
    assert rows.nth(0).get_attribute("data-breakeven") == ""


def test_panel_names_a_stream_that_starts_after_the_target(app_page):
    page = app_page
    late = _ss(id=9296, name="RI Late Pension", kind="pension", options=[{"startDate": "2050-01-01", "monthlyAmount": 900}])
    _seed(page, streams=[_ss(), late])
    _open(page)
    line = page.locator("#retireIncomeSummary #retireIncomeLater")
    line.wait_for(timeout=10000)
    assert "RI Late Pension" in line.inner_text()
    assert _money(page.inner_text("#retireIncomeGuaranteedVal")) == 2000.00


def test_chosen_option_follows_its_date_when_entered_out_of_order(app_page):
    page = app_page
    _seed(page)
    _open(page)
    page.click("#retireIncomeAdd")
    modal = _form(page)
    page.fill("#retireIncomeName", "RI Unsorted")
    for k, (date, amount) in enumerate([("2046-12-15", "2480"), ("2038-12-15", "1400")]):
        if k > 0:
            page.click("#retireIncomeAddOption")
        row = modal.locator(".retire-income-option").nth(k)
        row.locator("[data-option-date]").fill(date)
        row.locator("[data-option-amount]").fill(amount)
    modal.locator(".retire-income-option").nth(0).locator("input[name='retireIncomeChosen']").check()
    modal.locator("[data-modal-save]").click()
    wait_for_api(page, "/api/retirement-incomes", lambda rows: any(
        r["name"] == "RI Unsorted" and r["options"][r["chosenOption"]]["startDate"] == "2046-12-15" for r in rows))


def test_switching_kind_away_from_social_security_keeps_the_chosen_option(app_page):
    page = app_page
    three = _ss(options=[{"startDate": "2038-12-15", "monthlyAmount": 1400},
                         {"startDate": "2043-12-15", "monthlyAmount": 2000},
                         {"startDate": "2046-12-15", "monthlyAmount": 2480}], chosenOption=1)
    _seed(page, streams=[three])
    _open(page)
    sid = _stream_id(page, "RI Social Security")
    page.click(f'#retireIncome-{sid} [data-retire-income-action="edit"]')
    modal = _form(page)
    page.select_option("#retireIncomeKind", "pension")
    assert modal.locator(".retire-income-option").count() == 1
    modal.locator("[data-modal-save]").click()
    wait_for_api(page, "/api/retirement-incomes", lambda rows: rows and rows[0]["kind"] == "pension"
                 and rows[0]["options"] == [{"startDate": "2043-12-15", "monthlyAmount": 2000}] and rows[0]["chosenOption"] == 0)


def test_a_name_the_sanitizer_empties_is_refused(app_page):
    page = app_page
    _seed(page, streams=[_ss()])
    _open(page)
    sid = _stream_id(page, "RI Social Security")
    page.click(f'#retireIncome-{sid} [data-retire-income-action="edit"]')
    modal = _form(page)
    page.fill("#retireIncomeName", "<>")
    modal.locator("[data-modal-save]").click()
    assert page.locator("#retireIncomeName").get_attribute("aria-invalid") == "true"
    assert modal.is_visible()
    assert page.evaluate("() => window.app.retirementIncomes[0].name") == "RI Social Security"


def test_undo_after_the_owner_was_deleted_restores_without_owner(app_page):
    page = app_page
    _seed(page, streams=[_ss()])
    _open(page)
    sid = _stream_id(page, "RI Social Security")
    page.click(f'#retireIncome-{sid} [data-retire-income-action="delete"]')
    page.click("#deleteConfirmBtn")
    wait_for_api(page, "/api/retirement-incomes", lambda rows: len(rows) == 0)
    pid = PERSON["id"]
    page.evaluate("""async (pid) => {
        const real = window.app.persons.find(p => p.name === 'RI Alex');
        await fetch('/api/persons/' + real.id, { method: 'DELETE', headers: { 'X-CSRF-Token': document.cookie.match(/csrf=([^;]+)/)[1] } });
        window.app.persons = window.app.persons.filter(p => p !== real);
    }""", pid)
    page.click("#undoToastBtn")
    wait_for_api(page, "/api/retirement-incomes", lambda rows: len(rows) == 1 and rows[0]["personId"] is None)


def test_health_without_a_target_date_says_not_started(app_page):
    page = app_page
    late = _ss(id=9296, name="RI Late Pension", kind="pension", options=[{"startDate": "2050-01-01", "monthlyAmount": 900}])
    checking = {"id": 9297, "name": "RI Checking", "type": "Checking", "startingBalance": 1000, "archived": False}
    pay = {"id": 9298, "name": "RI Pay", "amount": 5000, "frequency": "monthly", "firstPayDate": "2026-01-01",
           "accountId": 9297, "category": "Salary"}
    pin_clock(page, TODAY)
    seed_state(page, {"accounts": [ACCOUNT, checking], "persons": [PERSON], "bills": [RENT], "incomes": [pay],
                      "retirementIncomes": [late], "settings": [ZERO_INFLATION]})
    page.evaluate("() => window.app.switchPage('health')")
    line = page.locator("#healthFireCard #healthFireGuaranteed")
    line.wait_for(timeout=10000)
    assert "1 income stream that has not started yet is left out." in line.inner_text()


def test_opening_the_form_never_takes_focus_from_a_field_already_in_use(app_page):
    """The dialog's first-field focus must not fire after the user has moved on (CI-only flake on #977)."""
    page = app_page
    _seed(page)
    _open(page)
    focused = page.evaluate("""async () => {
        document.getElementById('retireIncomeAdd').click();
        const amount = document.querySelector('#retireIncomeFormModal [data-option-amount]');
        amount.focus();
        await new Promise(r => setTimeout(r, 120));
        return document.activeElement === amount;
    }""")
    assert focused
