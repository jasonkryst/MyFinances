#!/usr/bin/env python3
"""
Today's money (issue #928).

Long-range figures (the Retirement projection, its monthly income and Coast
FIRE, the Net Worth projection) show what they will buy at today's prices by
default, at the plan's inflation rate (2.5% a year unless set). Face value is
one click away; the choice is one device preference for the whole app.
"""

from tests.conftest import assert_no_errors, pin_clock, seed_state, wait_for_api

TODAY = "2026-12-15"
TARGET = "2046-12-15"  # 240 months away
RETIRE = {"id": 9281, "name": "IV 401k", "type": "Retirement", "retirementSubtype": "401k",
          "startingBalance": 100000, "interestRate": 0, "rateOfReturn": 6, "employerMatchPercent": 0,
          "minimumPayment": 0, "catchUpEligible": False, "hsaCoverageType": "selfOnly", "archived": False}
SNAPSHOT = {"id": 92810, "accountId": RETIRE["id"], "date": "2026-12-01", "balance": 100000, "contribution": 500}


def _seed(page, settings=()):
    pin_clock(page, TODAY)
    seed_state(page, {"accounts": [RETIRE], "retirementSnapshots": [SNAPSHOT], "retirementTargetDate": TARGET,
                      "settings": list(settings)})


def _open_retirement(page):
    page.evaluate("async () => { window.app.switchPage('retirement'); await window.app.renderRetirementPage(); }")
    page.wait_for_selector("#retireProjectionPanel [data-dollars-controls]", timeout=10000)


def _money(text):
    return float(text.strip().replace("$", "").replace(",", ""))


def _nominal_total(page):
    return page.evaluate("() => window.app.computeAccountProjection(window.app.accounts[0].id)")


def _combined(page):
    item = page.locator("#retireProjectionPanel .acct-balance-item", has_text="Combined")
    return _money(item.locator(".acct-balance-value").inner_text())


def test_retirement_shows_todays_money_by_default_and_face_value_on_request(app_page):
    page = app_page
    _seed(page)
    _open_retirement(page)
    nominal = _nominal_total(page)
    assert nominal > 100000
    real = _combined(page)
    assert abs(real - nominal / 1.025 ** 20) < 0.02  # 20 years at 2.5%
    assert page.locator("#retireDollarsLabel").inner_text() == "In today's money, at 2.5% inflation a year."
    today_btn = page.locator('#retireProjectionPanel [data-dollars-view="real"]')
    face_btn = page.locator('#retireProjectionPanel [data-dollars-view="nominal"]')
    assert today_btn.get_attribute("aria-pressed") == "true" and today_btn.inner_text() == "Today's money"
    # The monthly income is worked out from the balance in today's money.
    income = _money(page.inner_text("#retireMonthlyWithdrawalVal"))
    assert abs(income - real * 0.04 / 12) < 0.02

    face_btn.click()
    page.wait_for_function("() => document.querySelector('#retireProjectionPanel [data-dollars-view=\"nominal\"]')?.getAttribute('aria-pressed') === 'true'")
    assert abs(_combined(page) - nominal) < 0.02
    assert page.locator("#retireDollarsLabel").inner_text() == "At face value: the amount on each date, before inflation."
    assert page.evaluate("() => document.activeElement?.getAttribute('data-dollars-view')") == "nominal"
    assert_no_errors(page)


def test_the_choice_is_one_preference_for_the_whole_app(app_page):
    page = app_page
    _seed(page)
    _open_retirement(page)
    page.locator('#retireProjectionPanel [data-dollars-view="nominal"]').click()
    page.reload()
    page.wait_for_function("() => window.app?.accounts?.length === 1")
    _open_retirement(page)
    assert page.locator('#retireProjectionPanel [data-dollars-view="nominal"]').get_attribute("aria-pressed") == "true"
    page.evaluate("""async () => {
        window.app.switchPage('reports');
        document.getElementById('rptTab-networth').click();
        await window.app.renderReportsPage();
    }""")
    page.wait_for_selector("#reportsNetWorth [data-dollars-controls]", timeout=10000)
    assert page.locator('#reportsNetWorth [data-dollars-view="nominal"]').get_attribute("aria-pressed") == "true"


def test_zero_inflation_makes_both_views_agree(app_page):
    page = app_page
    _seed(page, settings=[{"key": "inflationRatePct", "value": 0}])
    _open_retirement(page)
    real = _combined(page)
    assert abs(real - _nominal_total(page)) < 0.01
    assert page.locator("#retireDollarsLabel").inner_text() == "In today's money, at 0% inflation a year."


def test_the_rate_is_saved_and_a_bad_one_refused(app_page):
    page = app_page
    _seed(page)
    _open_retirement(page)
    page.locator("#retireProjectionPanel .dollars-explainer summary").click()
    rate = page.locator("#retireInflationRate")
    assert page.locator("label[for='retireInflationRate']").inner_text() == "Inflation rate (% a year)"
    rate.fill("20")
    rate.dispatch_event("change")
    error = page.locator("#retireInflationRateError")
    assert error.is_visible() and error.inner_text() == "Enter a rate from 0 to 15%."
    assert rate.input_value() == "2.5" and rate.get_attribute("aria-invalid") == "true"

    rate.fill("4")
    rate.dispatch_event("change")
    wait_for_api(page, "/api/settings",
                 lambda rows: any(x.get("key") == "inflationRatePct" and x.get("value") == 4 for x in rows))
    page.wait_for_function("() => document.getElementById('retireDollarsLabel')?.textContent.includes('4%')")
    assert abs(_combined(page) - _nominal_total(page) / 1.04 ** 20) < 0.02
    assert page.evaluate("() => document.activeElement?.id") == "retireInflationRate"


def test_net_worth_projection_in_todays_money(app_page):
    page = app_page
    pin_clock(page, TODAY)
    seed_state(page, {"monthlySnapshots": [{"date": "2026-12-15", "totalAssets": 12345, "totalLiabilities": 0,
                                            "netWorth": 12345, "debtPaymentMade": 0, "incomeReceived": 0, "source": "manual"}]})
    page.evaluate("""async () => {
        window.app._netWorthProjectionYears = 1;
        window.app.switchPage('reports');
        document.getElementById('rptTab-networth').click();
        await window.app.renderReportsPage();
    }""")
    page.wait_for_selector("#reportsNetWorth [data-dollars-controls]", timeout=10000)
    rows = lambda: page.evaluate("""() => Array.from(document.querySelectorAll('#rptNetWorthTrendChart-sr-table tbody tr'))
        .map(tr => Array.from(tr.querySelectorAll('td')).map(td => td.textContent)).filter(r => r[3] === 'Yes')""")
    projected = rows()
    assert len(projected) == 12
    assert _money(projected[11][1]) == round(12345 / 1.025, 2)  # a year out, flat model
    page.locator('#reportsNetWorth [data-dollars-view="nominal"]').click()
    page.wait_for_function("() => document.querySelector('#reportsNetWorth [data-dollars-view=\"nominal\"]')?.getAttribute('aria-pressed') === 'true'")
    assert all(_money(r[1]) == 12345 for r in rows())


def test_health_fire_card_says_todays_money(app_page):
    page = app_page
    pin_clock(page, TODAY)
    seed_state(page, {"bills": [{"id": 9289, "name": "IV Rent", "amount": 1000, "dueDay": 1, "category": "Housing"}]})
    page.evaluate("() => window.app.switchPage('health')")
    note = page.locator("#healthFireCard #healthFireDollars")
    note.wait_for(timeout=10000)
    assert note.inner_text() == "In today's money: today's expenses, net worth and surplus, with no growth or inflation."
