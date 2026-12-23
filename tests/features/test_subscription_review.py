#!/usr/bin/env python3
"""
Subscription review (issue #939).

Recurring > Subscriptions lists the templates in the Subscription category (or
switched in from the edit form), with what each costs a year, its next charge,
a price rise and whether it was reviewed in the last 12 months.
"""

from tests.conftest import BASE_URL, assert_no_errors, pin_clock, seed_state, wait_for_api

BASE = BASE_URL if BASE_URL.endswith("/") else BASE_URL + "/"
TODAY = "2026-12-22"
ACCOUNT = {"id": 9391, "name": "SR Checking", "type": "Checking", "startingBalance": 5000}


def _t(name, **extra):
    t = {"name": name, "type": "subscription", "amount": 10, "frequency": "monthly", "dayOfMonth": 9,
         "category": "Subscription", "accountId": ACCOUNT["id"], "startDate": "2025-01-01"}
    t.update(extra)
    return t


NETFLIX = _t("SR Netflix", amount=15.49, amountChanges=[{"from": "2026-09-01", "amount": 17.99}])
ELECTRIC = _t("SR Electric", category="Utilities", amount=120)
DOMAIN = _t("SR Domain", category="Utilities", amount=20, frequency="yearly", startDate="2025-03-04",
            dayOfMonth=4, subscriptionReview="always")
GYM = _t("SR Gym", amount=40, paused=True)


def _seed(page, templates):
    pin_clock(page, TODAY)
    seed_state(page, {"accounts": [ACCOUNT], "recurringTemplates": list(templates)})


def _path(page):
    return page.evaluate("() => location.pathname")


def _open_subscriptions(page):
    page.evaluate("() => window.app.switchPage('recurring')")
    page.click('.recurring-subtab-btn[data-recurring-subtab="subscriptions"]')
    page.wait_for_selector("#subscriptionsPanel .subscription-row", timeout=10000)


def _row_names(page):
    return page.eval_on_selector_all("#subscriptionsPanel .subscription-row .subscription-name",
                                     "els => els.map(e => e.textContent.trim())")


def _row(page, name):
    return page.locator("#subscriptionsPanel .subscription-row", has_text=name)


def test_subscriptions_tab_lists_members_and_totals(app_page):
    page = app_page
    _seed(page, [NETFLIX, ELECTRIC, DOMAIN, GYM])
    _open_subscriptions(page)
    assert _path(page) == "/recurring/subscriptions"
    # Highest yearly cost first; Electric (Utilities) is not a subscription.
    assert _row_names(page) == ["SR Gym", "SR Netflix", "SR Domain"]
    summary = page.inner_text("#subscriptionsSummary")
    assert "$235.88" in summary, summary  # Netflix 215.88 + Domain 20; paused Gym not counted
    assert "$15.49" in _row(page, "SR Netflix").inner_text()
    assert "$17.99" in _row(page, "SR Netflix").inner_text()
    assert "Paused" in _row(page, "SR Gym").inner_text()
    assert "Mar 4, 2027" in _row(page, "SR Domain").inner_text()
    assert_no_errors(page)


def test_subscriptions_tab_back_returns_to_templates(app_page):
    page = app_page
    _seed(page, [NETFLIX])
    page.evaluate("() => window.app.switchPage('recurring')")
    page.wait_for_selector("#recurringTemplatesPanel:not(.hidden)", timeout=10000)
    assert _path(page) == "/recurring/templates"
    _open_subscriptions(page)
    page.go_back()
    page.wait_for_selector("#recurringTemplatesPanel:not(.hidden)", timeout=10000)
    assert _path(page) == "/recurring/templates"
    assert page.is_hidden("#subscriptionsPanel")
    page.go_forward()
    page.wait_for_selector("#subscriptionsPanel .subscription-row", timeout=10000)


def test_subscriptions_deep_link_opens_tab(app_page):
    page = app_page
    _seed(page, [NETFLIX])
    page.goto(BASE + "recurring/subscriptions", wait_until="networkidle", timeout=60000)
    page.wait_for_selector("#subscriptionsPanel .subscription-row", timeout=10000)
    assert page.get_attribute('.recurring-subtab-btn[data-recurring-subtab="subscriptions"]', "aria-pressed") == "true"


def test_subscriptions_empty_state(app_page):
    page = app_page
    _seed(page, [ELECTRIC])
    page.evaluate("() => window.app.switchPage('recurring')")
    page.click('.recurring-subtab-btn[data-recurring-subtab="subscriptions"]')
    page.wait_for_selector("#subscriptionsPanel .subscriptions-empty", timeout=10000)
    assert page.locator("#subscriptionsPanel .subscription-row").count() == 0


# ---- Task 4: review actions and the edit-form switch ----

def _id_of(page, name):
    return page.evaluate("(n) => window.app.recurringTemplates.find(r => r.name === n).id", name)


def _api_row(rows, name):
    return next((r for r in rows if r["name"] == name), None)


def test_reviewed_keep_it_persists(app_page):
    page = app_page
    _seed(page, [NETFLIX])
    _open_subscriptions(page)
    tid = _id_of(page, "SR Netflix")
    page.click(f'[data-subscription-reviewed="{tid}"]')
    wait_for_api(page, "/api/recurring-templates",
                 lambda rows: (_api_row(rows, "SR Netflix") or {}).get("lastReviewedOn") == TODAY)
    page.reload()
    _open_subscriptions(page)
    assert "Reviewed Dec 2026" in _row(page, "SR Netflix").inner_text()
    assert "not reviewed" not in page.inner_text("#subscriptionsSummary")
    assert page.locator(f'[data-subscription-reviewed="{tid}"]').count() == 0
    assert_no_errors(page)


def test_cancelled_archives_with_end_date_and_undo(app_page):
    page = app_page
    _seed(page, [_t("SR Cancel Me", cancelBy="2026-12-20")])  # cancel-by already passed
    _open_subscriptions(page)
    tid = _id_of(page, "SR Cancel Me")
    assert "Cancel by" in _row(page, "SR Cancel Me").inner_text()
    page.click(f'[data-subscription-cancelled="{tid}"]')
    page.click("#deleteConfirmBtn")
    wait_for_api(page, "/api/recurring-templates", lambda rows: (lambda r: r and r.get("archived") is True
                 and r.get("endDate") == TODAY and r.get("cancelBy") is None)(_api_row(rows, "SR Cancel Me")))
    page.wait_for_selector("#subscriptionsPanel .subscriptions-empty", timeout=10000)
    page.locator("#undoToastBtn").click()
    wait_for_api(page, "/api/recurring-templates", lambda rows: (lambda r: r and r.get("archived") is False
                 and r.get("endDate") is None and r.get("cancelBy") == "2026-12-20")(_api_row(rows, "SR Cancel Me")))
    page.wait_for_selector("#subscriptionsPanel .subscription-row", timeout=10000)
    assert_no_errors(page)


def test_dates_dialog_sets_trial_and_closes_on_escape(app_page):
    page = app_page
    _seed(page, [NETFLIX])
    _open_subscriptions(page)
    tid = _id_of(page, "SR Netflix")
    page.click(f'[data-subscription-dates="{tid}"]')
    page.wait_for_selector("#subscriptionDatesModal", timeout=5000)
    page.fill("#subscriptionTrialEndsInput", "2026-12-29")
    page.click("#subscriptionDatesSaveBtn")
    wait_for_api(page, "/api/recurring-templates",
                 lambda rows: (_api_row(rows, "SR Netflix") or {}).get("trialEndsOn") == "2026-12-29")
    page.wait_for_selector("#subscriptionDatesModal", state="detached", timeout=5000)
    assert "Trial ends Dec 29, 2026" in _row(page, "SR Netflix").inner_text()
    before = page.evaluate("() => [location.pathname, history.length]")
    page.click(f'[data-subscription-dates="{tid}"]')
    page.wait_for_selector("#subscriptionDatesModal", timeout=5000)
    page.keyboard.press("Escape")
    page.wait_for_selector("#subscriptionDatesModal", state="detached", timeout=5000)
    assert page.evaluate("() => [location.pathname, history.length]") == before
    assert_no_errors(page)


def test_edit_form_review_switch(app_page):
    page = app_page
    refund = _t("SR Refund", type="reimbursement", category="Reimbursement")
    _seed(page, [ELECTRIC, refund])
    page.evaluate("() => window.app.switchPage('recurring')")
    eid, rid = _id_of(page, "SR Electric"), _id_of(page, "SR Refund")
    page.click(f'[data-recurring-action="edit"][data-recurring-id="{rid}"]')
    assert page.locator(f"#re-subreview-{rid}").count() == 0  # only subscription-type items get the switch
    page.click('[data-recurring-action="cancel"]')
    page.click(f'[data-recurring-action="edit"][data-recurring-id="{eid}"]')
    page.select_option(f"#re-subreview-{eid}", "always")
    page.click(f'[data-recurring-action="save"][data-recurring-id="{eid}"]')
    wait_for_api(page, "/api/recurring-templates",
                 lambda rows: (_api_row(rows, "SR Electric") or {}).get("subscriptionReview") == "always")
    page.click('.recurring-subtab-btn[data-recurring-subtab="subscriptions"]')
    page.wait_for_selector("#subscriptionsPanel .subscription-row", timeout=10000)
    assert _row_names(page) == ["SR Electric"]
    assert_no_errors(page)


# ---- Task 6: Health points out unreviewed subscriptions ----

def test_health_subscription_insight(app_page):
    page = app_page
    _seed(page, [NETFLIX, _t("SR Music", amount=10.99)])
    page.evaluate("() => window.app.switchPage('health')")
    panel = page.locator("#healthRecommendationsPanel")
    panel.wait_for(timeout=10000)
    item = panel.locator(".health-recommendation-item", has_text="Subscriptions")
    assert "2 have not been reviewed in 12 months" in item.inner_text()
    assert "$347.76" in item.inner_text()  # 215.88 + 131.88 a year
    item.locator("[data-health-nav]").click()
    page.wait_for_selector("#subscriptionsPanel .subscription-row", timeout=10000)
    assert _path(page) == "/recurring/subscriptions"
    assert_no_errors(page)


def test_health_no_subscription_insight_when_all_reviewed(app_page):
    page = app_page
    _seed(page, [_t("SR Music", amount=10.99, lastReviewedOn="2026-06-01")])
    page.evaluate("() => window.app.switchPage('health')")
    page.locator("#healthRecommendationsPanel").wait_for(timeout=10000)
    assert page.locator("#healthRecommendationsPanel .health-recommendation-item", has_text="Subscriptions").count() == 0


# ---- Final review fixes ----

def test_opening_a_subscription_does_not_pin_the_templates_pager(app_page):
    """Review #1: the name link reveals the template once; the pager stays free afterwards."""
    page = app_page
    _seed(page, [NETFLIX])
    _open_subscriptions(page)
    _row(page, "SR Netflix").locator(".subscription-name").click()
    page.wait_for_selector("#recurringTemplatesPanel:not(.hidden) [id^='recurring-card-']", timeout=10000)
    page.wait_for_function("() => window.app._revealRecurringId == null", timeout=5000)


def test_subscription_name_is_44px_wide_on_phones(app_page):
    """Review #5: a one-letter name still gives a 44x44 tap target."""
    page = app_page
    page.set_viewport_size({"width": 390, "height": 844})
    _seed(page, [_t("X", amount=9)])
    _open_subscriptions(page)
    box = _row(page, "X").locator(".subscription-name").bounding_box()
    assert box["width"] >= 44 and box["height"] >= 44, box
