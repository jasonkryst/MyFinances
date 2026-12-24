#!/usr/bin/env python3
"""
Physical assets (issue #936).

Homes, vehicles, land and valuables live on the Accounts page apart from the
accounts: they count in net worth (Health, snapshots, the trend) and show equity
and loan-to-value against the loans linked to them, but never reach a cash
figure (Ledger, Forecast, Surplus, transfers, account pickers).
"""

from tests.conftest import BASE_URL, assert_no_errors, pin_clock, seed_state
import os as _os
import pytest as _pytest


@_pytest.fixture(autouse=True)
def _probe_trace(request, app_page):
    """PROBE (not for merge): keep a Playwright trace of each test."""
    ctx = app_page.context
    ctx.tracing.start(screenshots=True, snapshots=True)
    yield
    _os.makedirs("/tmp/probe-traces", exist_ok=True)
    ctx.tracing.stop(path=f"/tmp/probe-traces/{request.node.name}.zip")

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


# ---- Task 6: the Property section on Accounts ----

def _open_accounts(page):
    page.on("framenavigated", lambda f: print("NAV", f.url) if f == page.main_frame else None)
    page.on("console", lambda m: print("CONSOLE", m.type, m.text[:200]) if (m.type in ("error", "warning") or m.text.startswith("PROBE")) else None)
    page.on("pageerror", lambda e: print("PAGEERROR", str(e)[:300]))
    page.evaluate("() => { navigator.serviceWorker?.addEventListener('controllerchange', () => console.log('PROBE SW controllerchange')); }")
    page.evaluate("""() => {
        const t0 = performance.now(); const ms = () => Math.round(performance.now() - t0);
        new MutationObserver(recs => { for (const r of recs) {
            for (const n of r.addedNodes) if (n.id && /Modal$/.test(n.id)) console.log('PROBE add ' + n.id + ' @' + ms());
            for (const n of r.removedNodes) if (n.id && /Modal$/.test(n.id)) console.log('PROBE remove ' + n.id + ' @' + ms());
        } }).observe(document.body, { childList: true });
        new MutationObserver(() => console.log('PROBE refresh ' + document.documentElement.dataset.lastRefresh + ' @' + ms()))
            .observe(document.documentElement, { attributes: true, attributeFilter: ['data-last-refresh'] });
        const sec = document.getElementById('assetsSection');
        if (sec) new MutationObserver(() => console.log('PROBE assetsSection rerender @' + ms())).observe(sec, { childList: true });
    }""")
    page.evaluate("() => window.app.switchPage('accounts')")
    page.wait_for_selector("#assetsSection .assets-header", timeout=10000)


def _card(page, name):
    return page.locator("#assetsSection .asset-card", has_text=name)


def _asset(page, name):
    return page.evaluate("(n) => window.app.assets.find(a => a.name === n)", name)


def _click_action(page, name, action):
    _card(page, name).locator(f'[data-asset-action="{action}"]').click()


def test_add_a_home_with_its_mortgage_shows_equity_and_persists(app_page):
    page = app_page
    _seed(page, [])
    _open_accounts(page)
    page.click("#addAssetBtn")
    modal = page.locator("#assetFormModal")
    modal.wait_for(timeout=5000)
    page.fill("#assetName", "PA Maple Ave")
    page.select_option("#assetSubtype", "home")
    assert page.input_value("#assetModel") == "appreciate"
    assert page.input_value("#assetRate") == "3"
    page.select_option("#assetModel", "manual")
    page.fill("#assetValue", "400000")
    page.fill("#assetValueAsOf", "2026-12-01")
    modal.locator(".asset-loan-option", has_text="PA Mortgage").locator("input").check()
    modal.locator("[data-modal-save]").click()
    card = _card(page, "PA Maple Ave")
    card.wait_for(timeout=10000)
    assert "$100,000.00 · LTV 75%" in card.inner_text()
    page.wait_for_function("() => window.app.assets.length === 1 && window.app.assets[0].id > 0", timeout=5000)
    page.reload()
    _open_accounts(page)
    assert "LTV 75%" in _card(page, "PA Maple Ave").inner_text()
    assert_no_errors(page)


def test_add_form_requires_a_name(app_page):
    page = app_page
    _seed(page, [])
    _open_accounts(page)
    page.click("#addAssetBtn")
    page.fill("#assetValue", "1000")
    page.locator("#assetFormModal [data-modal-save]").click()
    page.wait_for_selector("#assetNameError:not(.hidden)", timeout=5000)
    assert page.get_attribute("#assetName", "aria-invalid") == "true"
    assert page.evaluate("() => window.app.assets.length") == 0


def test_update_value_keeps_the_earlier_value_in_history(app_page):
    page = app_page
    _seed(page, [_home()])
    _open_accounts(page)
    _click_action(page, "PA Elm St", "update")
    page.fill("#assetNewValue", "420000")
    page.fill("#assetNewValueDate", "2026-12-15")
    page.locator("#assetUpdateValueModal [data-modal-save]").click()
    page.wait_for_selector("#assetUpdateValueModal", state="detached", timeout=5000)
    assert "$120,000.00 · LTV 71%" in _card(page, "PA Elm St").inner_text()
    _click_action(page, "PA Elm St", "history")
    modal = page.locator("#assetHistoryModal")
    modal.wait_for(timeout=5000)
    items = modal.locator(".asset-history-list li").all_inner_texts()
    assert items[0].endswith("$420,000.00") and items[1].endswith("$400,000.00")
    page.wait_for_selector("#assetValueChart-sr-table", state="attached", timeout=5000)
    page.keyboard.press("Escape")
    page.wait_for_selector("#assetHistoryModal", state="detached", timeout=5000)
    page.wait_for_function("() => window.app.assets[0].valueHistory.length === 1", timeout=5000)
    assert_no_errors(page)


def test_sold_archives_the_ticked_loan_and_moves_the_card(app_page):
    page = app_page
    _seed(page, [_home()], debts=[{**MORTGAGE, "minimumPayment": 0}])
    _open_accounts(page)
    _click_action(page, "PA Elm St", "sold")
    modal = page.locator("#assetSoldModal")
    modal.wait_for(timeout=5000)
    box = modal.locator(".asset-loan-option", has_text="PA Mortgage").locator("input")
    assert box.is_checked()
    assert "one-off transaction" in modal.inner_text()
    page.fill("#assetSoldDate", "2026-12-15")
    modal.locator("[data-modal-save]").click()
    page.wait_for_selector("#assetSoldModal", state="detached", timeout=5000)
    page.wait_for_function("() => window.app.debts.find(d => d.name === 'PA Mortgage').archived === true", timeout=5000)
    assert page.evaluate("() => window.app.debts.find(d => d.name === 'PA Mortgage').accountBalance") == 0
    sold = page.locator("#assetsSection .assets-sold")
    assert "Sold (1)" in sold.locator("summary").inner_text()
    # The home (400,000) and its archived mortgage (300,000) leave together:
    # assets fall back to cash alone, and net worth falls by the equity.
    text = _health_card(page, "healthDebtToAssetCard").inner_text()
    assert "$0.00 liabilities" in text and "$19,700.00 assets" in text
    assert "Property" not in text
    assert_no_errors(page)


def test_a_future_sale_date_leaves_the_loan_alone(app_page):
    page = app_page
    _seed(page, [_home()])
    _open_accounts(page)
    _click_action(page, "PA Elm St", "sold")
    modal = page.locator("#assetSoldModal")
    modal.wait_for(timeout=5000)
    page.fill("#assetSoldDate", "2027-03-01")
    assert modal.locator(".asset-loans-field input").is_disabled()
    assert modal.locator("#assetSoldFutureNote").is_visible()
    modal.locator("[data-modal-save]").click()
    page.wait_for_selector("#assetSoldModal", state="detached", timeout=5000)
    debt = page.evaluate("() => window.app.debts.find(d => d.name === 'PA Mortgage')")
    assert not debt.get("archived") and debt["accountBalance"] == 300000
    assert "Sells on" in _card(page, "PA Elm St").inner_text()


def test_a_sold_card_settles_loans_left_by_a_sale_dated_ahead(app_page):
    page = app_page
    _seed(page, [_home(soldOn="2026-12-01")])
    _open_accounts(page)
    card = page.locator("#assetsSection .assets-sold .asset-card", has_text="PA Elm St")
    page.click("#assetsSection .assets-sold > summary")
    card.locator('[data-asset-action="settle"]').click()
    modal = page.locator("#assetSoldModal")
    modal.wait_for(timeout=5000)
    assert page.input_value("#assetSoldDate") == "2026-12-01"
    assert modal.locator(".asset-loans-field input").is_checked()
    modal.locator("[data-modal-save]").click()
    page.wait_for_selector("#assetSoldModal", state="detached", timeout=5000)
    debt = page.evaluate("() => window.app.debts.find(d => d.name === 'PA Mortgage')")
    assert debt["archived"] is True and debt["accountBalance"] == 0 and debt["archivedOn"] == "2026-12-01"
    assert page.locator('#assetsSection [data-asset-action="settle"]').count() == 0


def test_a_future_sale_date_keeps_the_card_in_the_list(app_page):
    page = app_page
    _seed(page, [_home(soldOn="2027-03-01")])
    _open_accounts(page)
    card = page.locator("#assetsSection > .assets-list .asset-card", has_text="PA Elm St")
    assert "Sells on" in card.inner_text()
    assert page.locator("#assetsSection .assets-sold").count() == 0


def test_editing_after_the_linked_loan_was_deleted_still_saves(app_page):
    page = app_page
    _seed(page, [_home()])
    debt_id = page.evaluate("() => window.app.debts[0].id")
    csrf = page.evaluate("document.cookie.split('; ').find(r => r.startsWith('csrf='))?.split('=')[1] || ''")
    res = page.request.delete(f"{BASE_URL.rstrip('/')}/api/debts/{debt_id}", headers={"X-CSRF-Token": csrf})
    assert res.status == 204
    page.reload()
    _open_accounts(page)
    assert "None" in _card(page, "PA Elm St").inner_text()
    _click_action(page, "PA Elm St", "edit")
    page.fill("#assetName", "PA Elm Street")
    page.locator("#assetFormModal [data-modal-save]").click()
    page.wait_for_selector("#assetFormModal", state="detached", timeout=5000)
    page.reload()
    _open_accounts(page)
    _card(page, "PA Elm Street").wait_for(timeout=10000)
    assert_no_errors(page)


def test_no_account_picker_lists_an_asset(app_page):
    page = app_page
    _seed(page, [_home()])
    # Each page's own account picker lists the account once it is filled.
    for target, picker in (("ledger", "#ledgerAccountFilter"), ("liabilities", "#debtAccount"),
                           ("recurring", "#recurringAccount")):
        page.evaluate("(p) => window.app.switchPage(p)", target)
        page.wait_for_function(
            "(sel) => [...(document.querySelector(sel)?.options || [])].some(o => o.textContent.includes('PA Checking'))",
            arg=picker, timeout=10000)
        options = page.evaluate("() => [...document.querySelectorAll('select option')].map(o => o.textContent)")
        assert not any("PA Elm St" in o for o in options), target


def test_a_refresh_waits_while_the_update_value_dialog_is_open(app_page):
    page = app_page
    _seed(page, [_home()])
    _open_accounts(page)
    _click_action(page, "PA Elm St", "update")
    page.fill("#assetNewValue", "123456")
    page.evaluate("() => document.activeElement.blur()")
    # A return to the tab asks for a refresh; the open dialog makes it wait.
    page.evaluate("""() => {
        window.__ENV__ = Object.assign(window.__ENV__ || {}, { REFRESH_ON_FOCUS_SECONDS: 0 });
        let vis = 'hidden';
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => vis });
        document.dispatchEvent(new Event('visibilitychange'));
        vis = 'visible';
        document.dispatchEvent(new Event('visibilitychange'));
    }""")
    page.wait_for_function("() => document.documentElement.dataset.refreshDeferred === 'modal-open'", timeout=5000)
    assert page.input_value("#assetNewValue") == "123456"
    assert page.locator("#assetUpdateValueModal").is_visible()
    # Saving after the refresh lands on the record the refresh loaded.
    page.locator("#assetUpdateValueModal [data-modal-save]").click()
    page.wait_for_selector("#assetUpdateValueModal", state="detached", timeout=5000)
    page.reload()
    page.wait_for_function("() => window.app.assets[0]?.value === 123456", timeout=10000)


def test_escape_closes_each_dialog_and_back_stays_on_accounts(app_page):
    page = app_page
    _seed(page, [_home()])
    _open_accounts(page)
    for action, modal_id in (("edit", "#assetFormModal"), ("update", "#assetUpdateValueModal"),
                             ("sold", "#assetSoldModal"), ("history", "#assetHistoryModal")):
        _click_action(page, "PA Elm St", action)
        page.wait_for_selector(modal_id, timeout=5000)
        page.keyboard.press("Escape")
        page.wait_for_selector(modal_id, state="detached", timeout=5000)
    _click_action(page, "PA Elm St", "update")
    page.wait_for_selector("#assetUpdateValueModal", timeout=5000)
    page.go_back()
    page.wait_for_selector("#assetUpdateValueModal", state="detached", timeout=5000)
    assert page.evaluate("() => location.pathname") == "/accounts"


def test_card_buttons_are_44px_on_phones(app_page):
    page = app_page
    page.set_viewport_size({"width": 390, "height": 844})
    _seed(page, [_home()])
    _open_accounts(page)
    sizes = page.eval_on_selector_all("#assetsSection .asset-actions .btn",
                                      "els => els.map(e => [e.getBoundingClientRect().width, e.getBoundingClientRect().height])")
    assert sizes and all(w >= 44 and h >= 44 for w, h in sizes), sizes


def test_command_palette_opens_the_asset_card(app_page):
    page = app_page
    _seed(page, [_home()])
    page.click("#commandPaletteBtn")
    page.wait_for_selector("#commandPaletteInput:focus", timeout=5000)
    page.fill("#commandPaletteInput", "PA Elm")
    page.wait_for_selector(".cmdpal-item:has-text('PA Elm St')", timeout=5000)
    page.keyboard.press("Enter")
    page.wait_for_function("() => document.activeElement?.dataset?.assetAction === 'edit'", timeout=10000)
    assert page.evaluate("() => location.pathname") == "/accounts"


# ---- Follow-ups: #946 undo or correct a sale, #947 fixed-amount loans, #948 archived links ----

FIXED_LOAN = {"id": 9366, "name": "PA Solar Loan", "debtType": "fixedAmount", "fixedAmount": 450,
              "fixedEndDate": "2029-06-01", "interestRate": 0, "minimumPayment": 0, "dueDate": 3}


def _debt(page, name):
    return page.evaluate("(n) => window.app.debts.find(d => d.name === n)", name)


def _sell(page, name, date="2026-12-10"):
    _click_action(page, name, "sold")
    modal = page.locator("#assetSoldModal")
    modal.wait_for(timeout=5000)
    page.fill("#assetSoldDate", date)
    modal.locator("[data-modal-save]").click()
    page.wait_for_selector("#assetSoldModal", state="detached", timeout=5000)
    page.click("#assetsSection .assets-sold > summary")


def test_selling_settles_a_fixed_amount_loan_out_of_liabilities(app_page):
    page = app_page
    _seed(page, [_home(linkedDebtIds=[FIXED_LOAN["id"]])], debts=[FIXED_LOAN])
    _open_accounts(page)
    _sell(page, "PA Elm St")
    page.wait_for_function("() => window.app.debts.find(d => d.name === 'PA Solar Loan').archived === true", timeout=5000)
    loan = _debt(page, "PA Solar Loan")
    assert loan["fixedAmount"] == 0 and loan["fixedEndDate"] == "2026-12-10"
    assert "$0.00 liabilities" in _health_card(page, "healthDebtToAssetCard").inner_text()


def test_undo_sale_offers_the_settled_loans_unticked_and_restores_a_ticked_one(app_page):
    page = app_page
    _seed(page, [_home(linkedDebtIds=[MORTGAGE["id"], FIXED_LOAN["id"]])], debts=[MORTGAGE, FIXED_LOAN])
    _open_accounts(page)
    _sell(page, "PA Elm St")
    page.wait_for_function("() => window.app.assets[0].settledLoans.length === 2", timeout=5000)
    _card(page, "PA Elm St").locator('[data-asset-action="unsell"]').click()
    modal = page.locator("#assetUndoSaleModal")
    modal.wait_for(timeout=5000)
    boxes = modal.locator(".asset-loans-field input")
    assert boxes.count() == 2
    assert not boxes.nth(0).is_checked() and not boxes.nth(1).is_checked()
    modal.locator(".asset-loan-option", has_text="PA Solar Loan").locator("input").check()
    modal.locator("[data-modal-save]").click()
    page.wait_for_selector("#assetUndoSaleModal", state="detached", timeout=5000)
    # The property is back in the main list; only the ticked loan came back.
    page.locator("#assetsSection > .assets-list .asset-card", has_text="PA Elm St").wait_for(timeout=5000)
    assert page.locator("#assetsSection .assets-sold").count() == 0
    solar = _debt(page, "PA Solar Loan")
    assert not solar["archived"] and solar["fixedAmount"] == 450 and solar["fixedEndDate"] == "2029-06-01"
    mortgage = _debt(page, "PA Mortgage")
    assert mortgage["archived"] is True and mortgage["accountBalance"] == 0
    page.reload()
    page.wait_for_function("() => window.app.assets[0]?.soldOn === null && window.app.assets[0].settledLoans.length === 0", timeout=10000)
    assert_no_errors(page)


def test_correcting_the_sale_date_moves_the_settled_loans_archive_date(app_page):
    page = app_page
    _seed(page, [_home()])
    _open_accounts(page)
    _sell(page, "PA Elm St")
    _click_action(page, "PA Elm St", "edit")
    page.wait_for_selector("#assetFormModal", timeout=5000)
    assert page.input_value("#assetSoldOn") == "2026-12-10"
    page.fill("#assetSoldOn", "2026-11-20")
    page.locator("#assetFormModal [data-modal-save]").click()
    page.wait_for_selector("#assetFormModal", state="detached", timeout=5000)
    page.wait_for_function("() => window.app.assets[0].soldOn === '2026-11-20'", timeout=5000)
    assert _debt(page, "PA Mortgage")["archivedOn"] == "2026-11-20"


def test_a_sold_date_cannot_be_cleared_from_edit(app_page):
    page = app_page
    _seed(page, [_home(soldOn="2026-12-01")])
    _open_accounts(page)
    page.click("#assetsSection .assets-sold > summary")
    _click_action(page, "PA Elm St", "edit")
    page.wait_for_selector("#assetFormModal", timeout=5000)
    page.fill("#assetSoldOn", "")
    page.locator("#assetFormModal [data-modal-save]").click()
    page.wait_for_selector("#assetSoldOnError:not(.hidden)", timeout=5000)
    assert page.evaluate("() => window.app.assets[0].soldOn") == "2026-12-01"


def test_editing_keeps_the_link_to_an_archived_loan(app_page):
    page = app_page
    _seed(page, [_home()], debts=[{**MORTGAGE, "archived": True, "archivedOn": "2026-10-01"}])
    _open_accounts(page)
    _click_action(page, "PA Elm St", "edit")
    page.fill("#assetName", "PA Elm Street")
    page.locator("#assetFormModal [data-modal-save]").click()
    page.wait_for_selector("#assetFormModal", state="detached", timeout=5000)
    page.reload()
    page.wait_for_function("() => window.app.assets[0]?.name === 'PA Elm Street'", timeout=10000)
    mortgage_id = _debt(page, "PA Mortgage")["id"]
    assert page.evaluate("() => window.app.assets[0].linkedDebtIds") == [mortgage_id]
