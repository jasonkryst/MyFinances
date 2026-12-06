#!/usr/bin/env python3
"""
The "Debt paid off!" and "Goal complete" dialogs are real modals: a fixed overlay
over the page with a styled card, not bare text appended at the bottom of the page.
"""

import pytest

_BOX_JS = """(labelledby) => {
    const dlg = document.querySelector(`[aria-labelledby="${labelledby}"]`);
    if (!dlg) return null;
    const card = dlg.firstElementChild;
    const o = dlg.getBoundingClientRect(), c = card.getBoundingClientRect();
    return {
        position: getComputedStyle(dlg).position,
        overlay: { w: Math.round(o.width), h: Math.round(o.height) },
        viewport: { w: window.innerWidth, h: window.innerHeight },
        cardBg: getComputedStyle(card).backgroundColor,
        cardInView: c.top >= 0 && c.bottom <= window.innerHeight && c.left >= 0 && c.right <= window.innerWidth,
        buttons: [...dlg.querySelectorAll('button')].map(b => { const r = b.getBoundingClientRect(); return r.width > 0 && r.bottom <= window.innerHeight && r.top >= 0; }),
        scrollY: window.scrollY,
    };
}"""


def _assert_real_modal(page, labelledby):
    box = page.evaluate(_BOX_JS, labelledby)
    assert box, f'dialog {labelledby} not found'
    assert box['position'] == 'fixed', box
    assert box['overlay']['w'] >= box['viewport']['w'] - 1 and box['overlay']['h'] >= box['viewport']['h'] - 1, box
    assert box['cardBg'] not in ('rgba(0, 0, 0, 0)', 'transparent'), f"the card needs a background: {box}"
    assert box['cardInView'], f"the card must be inside the viewport: {box}"
    assert box['buttons'] and all(box['buttons']), f"every button must be on screen: {box}"


def _open_debt_dialog(page):
    page.evaluate("""() => {
        const app = window.app;
        app.accounts = []; app.incomes = []; app.bills = []; app.expenses = []; app.recurringTemplates = [];
        app.debts = [{ id: 9801, name: 'Great Escape', debtType: 'creditCard', accountBalance: 0, originalBalance: 1000,
                       minimumPayment: 25, interestRate: 15, dueDate: 5 }];
        app.switchPage('liabilities');
    }""")
    page.wait_for_selector('[data-debt-action="celebrate"]', timeout=10000)
    page.locator('[data-debt-action="celebrate"]').first.scroll_into_view_if_needed()
    page.locator('[data-debt-action="celebrate"]').first.click()
    page.wait_for_selector('[aria-labelledby="debtPaidOffTitle"]', timeout=5000)


def _open_goal_dialog(page):
    page.evaluate("""() => {
        const app = window.app;
        app.accounts = [{ id: 9805, name: 'Goal Savings', type: 'Savings', startingBalance: 600 }];
        app.incomes = []; app.bills = []; app.expenses = []; app.recurringTemplates = []; app.debts = [];
        app.sinkingFunds = [{ id: 9802, name: 'Trip', targetAmount: 500, currentAmount: 500, allocationMethod: 'fixed',
                              monthlyAllocation: 50, accountId: 9805, archived: false }];
        app.switchPage('savings');
    }""")
    page.wait_for_selector('[data-savings-subtab="sinking"]', timeout=10000)
    page.locator('[data-savings-subtab="sinking"]').click()
    page.wait_for_selector('[data-sinking-action="complete"]', timeout=10000)
    page.locator('[data-sinking-action="complete"]').first.scroll_into_view_if_needed()
    page.locator('[data-sinking-action="complete"]').first.click()
    page.wait_for_selector('[aria-labelledby="sinkingCompleteTitle"]', timeout=5000)


@pytest.mark.ui
@pytest.mark.parametrize('width', [390, 1280])
def test_debt_paid_off_dialog_is_a_real_modal(app_page, width):
    page = app_page
    page.set_viewport_size({'width': width, 'height': 800})
    _open_debt_dialog(page)
    _assert_real_modal(page, 'debtPaidOffTitle')
    assert 'Great Escape is paid off' in page.locator('[aria-labelledby="debtPaidOffTitle"]').inner_text()
    page.keyboard.press('Escape')
    page.wait_for_selector('[aria-labelledby="debtPaidOffTitle"]', state='detached', timeout=5000)


@pytest.mark.ui
@pytest.mark.parametrize('width', [390, 1280])
def test_goal_complete_dialog_is_a_real_modal(app_page, width):
    page = app_page
    page.set_viewport_size({'width': width, 'height': 800})
    _open_goal_dialog(page)
    _assert_real_modal(page, 'sinkingCompleteTitle')
    page.locator('#scKeepBtn').click()
    page.wait_for_selector('[aria-labelledby="sinkingCompleteTitle"]', state='detached', timeout=5000)
