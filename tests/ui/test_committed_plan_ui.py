"""The committed plan card and its dialog (#853): focus, phone layout, contrast, languages."""

import pytest
from playwright.sync_api import expect

from tests.conftest import wait_for_app_ready
from tests.features.test_committed_plan import PLAN, _calculate, _open
from tests.ui.contrast_utils import set_theme, text_contrast


@pytest.mark.ui
def test_dialog_focus(app_page):
    page = app_page
    _open(page)
    _calculate(page)
    page.focus("#commitPlanBtn")
    page.keyboard.press("Enter")
    expect(page.locator("#commitPlanCancelBtn")).to_be_focused()
    page.keyboard.press("Tab")
    expect(page.locator("#commitPlanConfirmBtn")).to_be_focused()
    page.keyboard.press("Tab")
    expect(page.locator("#commitPlanCancelBtn")).to_be_focused()
    page.keyboard.press("Escape")
    expect(page.locator("#commitPlanBtn")).to_be_focused()
    page.keyboard.press("Enter")
    page.click("#commitPlanConfirmBtn")
    # The commit button is gone now, so focus moves to the card's button.
    expect(page.locator("#stopPlanBtn")).to_be_focused()


@pytest.mark.ui
def test_phone_layout(app_page):
    page = app_page
    _open(page, committedPlan=PLAN)
    page.set_viewport_size({"width": 375, "height": 800})
    _calculate(page, "700")
    page.locator("#commitPlanBtn").scroll_into_view_if_needed()
    for selector in ("#stopPlanBtn", "#commitPlanBtn"):
        box = page.locator(selector).bounding_box()
        assert box["height"] >= 44 and box["width"] >= 44, selector
    page.click("#commitPlanBtn")
    for selector in ("#commitPlanConfirmBtn", "#commitPlanCancelBtn"):
        assert page.locator(selector).bounding_box()["height"] >= 44, selector
    assert page.evaluate("""() => ['#committedPlanCard', '#commitPlanRow', '#commitPlanModal .modal-content']
        .filter(s => { const el = document.querySelector(s); return el.scrollWidth > el.clientWidth + 1; })""") == []
    assert page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth")


@pytest.mark.ui
@pytest.mark.parametrize("theme", [{}, {"dark": True}, {"high_contrast": True}], ids=["light", "dark", "high-contrast"])
@pytest.mark.parametrize("amount", [500, 150], ids=["active", "broken"])
def test_contrast(app_page, theme, amount):
    page = app_page
    _open(page, committedPlan={**PLAN, "monthlyPayment": amount})
    _calculate(page, "700")
    set_theme(page, **theme)
    for selector in (".committed-plan-title", ".committed-plan-since", ".committed-plan-facts li",
                     ".committed-plan-status", ".commit-plan-hint"):
        res = text_contrast(page.locator(selector))
        assert res["ratio"] >= 4.5, (selector, res)
    page.click("#commitPlanBtn")
    for selector in ("#commitPlanDetails dt", "#commitPlanDetails dd", "#commitPlanNotes p"):
        res = text_contrast(page.locator(selector))
        assert res["ratio"] >= 4.5, (selector, res)


@pytest.mark.ui
@pytest.mark.parametrize("locale,button,title", [
    ("es", "Dejar de usar este plan", "Plan comprometido"),
    ("pl", "Przestań używać tego planu", "Zatwierdzony plan"),
])
def test_translated(app_page, locale, button, title):
    page = app_page
    _open(page, committedPlan=PLAN)
    page.evaluate("async l => { const { setLocale } = await import('/src/i18n.js'); await setLocale(window.app, l); }", locale)
    page.reload()
    wait_for_app_ready(page)
    page.click('button[data-page="strategy"]')
    expect(page.locator(".committed-plan-title")).to_have_text(title)
    expect(page.locator("#stopPlanBtn")).to_have_text(button)
