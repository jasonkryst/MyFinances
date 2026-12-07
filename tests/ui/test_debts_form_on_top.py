#!/usr/bin/env python3
"""
Liabilities > Debts: on desktop the Add New Debt form sits at the top, full width, above the
debt list (like Accounts and Recurring), instead of in a narrow column beside the list.
"""

import pytest

DESKTOP = {"width": 1440, "height": 900}
PHONE = {"width": 390, "height": 844}


def _open(page):
    page.evaluate("() => window.app.switchPage('liabilities')")
    page.wait_for_selector('#debtFormToggle', state='visible', timeout=5000)


def _boxes(page):
    return page.evaluate("""() => {
        const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height }; };
        return { form: r('.debts-form-card'), list: r('.debts-list-col'), panel: r('.debts-layout') };
    }""")


@pytest.mark.ui
def test_desktop_form_is_above_the_list_at_full_width(app_page):
    page = app_page
    page.set_viewport_size(DESKTOP)
    _open(page)
    b = _boxes(page)
    assert b['form']['y'] + b['form']['h'] <= b['list']['y'] + 1, b
    assert b['form']['w'] >= b['panel']['w'] * 0.95, b
    assert b['list']['w'] >= b['panel']['w'] * 0.95, b


@pytest.mark.ui
def test_desktop_form_still_opens_and_is_not_sticky(app_page):
    page = app_page
    page.set_viewport_size(DESKTOP)
    _open(page)
    assert page.evaluate("() => getComputedStyle(document.querySelector('.debts-form-card')).position") != 'sticky'
    page.click('#debtFormToggle')
    page.wait_for_selector('#debtName', state='visible', timeout=5000)


@pytest.mark.ui
def test_phone_keeps_form_above_list(app_page):
    page = app_page
    page.set_viewport_size(PHONE)
    _open(page)
    b = _boxes(page)
    assert b['form']['y'] + b['form']['h'] <= b['list']['y'] + 1, b
