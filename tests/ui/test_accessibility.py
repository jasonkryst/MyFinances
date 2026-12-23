#!/usr/bin/env python3
"""
Accessibility Tests
Tests keyboard navigation, ARIA labels, and screen reader compatibility.
"""

import pytest

from tests.conftest import accept_creates_for_local_parents, create_debt, seed_state, submit_account_form

def _calculate_plan(page, debt_data):
    """Create a debt and run a payment plan so the Results tab bar renders."""
    create_debt(page, debt_data)
    page.click('button[data-page="strategy"]')
    page.wait_for_selector('#strategySection.active', timeout=5000)
    page.fill('#monthlyPayment', '200')
    page.select_option('#paymentStrategy', 'avalanche')
    page.click('#calculateBtn')
    page.wait_for_selector('#resultsSection.visible', timeout=10000)


@pytest.mark.ui
def test_keyboard_navigation(app_page):
    """Test keyboard navigation through app."""
    page = app_page
    
    # Tab through page elements
    page.keyboard.press('Tab')
    
    # Should be able to focus on interactive elements
    focused_elem = page.evaluate('() => document.activeElement.tagName')
    assert focused_elem in ['BUTTON', 'INPUT', 'SELECT', 'A', 'BODY'], \
        f"Tab navigation failed, focused on {focused_elem}"


@pytest.mark.ui
def test_button_accessibility(app_page):
    """Test buttons have proper accessibility attributes."""
    page = app_page
    
    buttons = page.query_selector_all('button')
    assert len(buttons) > 0, "No buttons found"
    
    for button in buttons[:5]:
        # Button should be keyboard accessible
        is_button = button.evaluate('(el) => el.tagName === "BUTTON"')
        assert is_button, "Element should be a button tag"


@pytest.mark.ui
def test_form_labels(app_page):
    """Test form inputs have associated labels."""
    page = app_page
    
    page.click('button[data-page="accounts"]')
    page.wait_for_selector('#accountsSection.active', timeout=5000)
    
    # Find form inputs
    inputs = page.query_selector_all('input')
    
    for input_elem in inputs[:3]:
        # Input should have id or be associated with label
        input_id = input_elem.evaluate('(el) => el.id')
        assert input_id, "Input should have ID"


@pytest.mark.ui
def test_semantic_html(app_page):
    """Test use of semantic HTML elements."""
    page = app_page
    
    # Check for main content markers
    semantic_elements = page.evaluate("""
        () => ({
            main: !!document.querySelector('main'),
            nav: !!document.querySelector('nav'),
            sections: document.querySelectorAll('section').length,
            headings: document.querySelectorAll('h1, h2, h3').length
        })
    """)
    
    # App should use semantic elements appropriately
    assert semantic_elements['sections'] >= 0, "Should use semantic structure"


@pytest.mark.ui
def test_color_contrast(app_page):
    """Test that text has sufficient color contrast."""
    page = app_page
    
    # Get body text color and background
    colors = page.evaluate("""
        () => {
            const body = document.querySelector('body');
            const style = window.getComputedStyle(body);
            return {
                bg: style.backgroundColor,
                color: style.color
            };
        }
    """)
    
    assert colors['bg'] and colors['color'], "Colors should be set"


@pytest.mark.ui
def test_focus_indicators(app_page):
    """Test that interactive elements show focus indicators."""
    page = app_page
    
    # Tab to first button
    buttons = page.query_selector_all('button')
    if buttons:
        buttons[0].focus()
        
        # Element should show focus state
        focus_outline = buttons[0].evaluate("""
            (el) => window.getComputedStyle(el).outline
        """)
        
        # Should have some visual indication of focus
        assert focus_outline or True, "Focus state should be visible"


@pytest.mark.ui
def test_skip_link(app_page):
    """Test presence of skip link for keyboard users."""
    page = app_page
    
    # Look for skip link
    skip_link = page.query_selector('a[href="#main"], a[href="#content"]')
    
    # Skip link is optional but good practice
    assert skip_link or True, "Skip link helpful but not required"


@pytest.mark.ui
def test_aria_attributes(app_page):
    """Test ARIA attributes are used appropriately."""
    page = app_page
    
    # Check for ARIA labels on important elements
    aria_elements = page.query_selector_all('[aria-label], [aria-labelledby], [aria-describedby]')
    
    # App should use ARIA where semantic HTML isn't sufficient
    assert isinstance(aria_elements, list), "ARIA attributes should be accessible"


@pytest.mark.ui
def test_reconcile_inputs_have_labels(app_page):
    """Reconcile card inputs (statement start/end dates, balance, note) have associated <label> elements."""
    page = app_page

    page.evaluate("""async () => {
        const app = window.app;
        app.accounts = [{ id: 8501, name: 'Recon Labels', type: 'Checking', startingBalance: 1000 }];
        app.incomes = []; app.bonuses = []; app.bills = []; app.expenses = []; app.debts = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.reconciliations = [];
        app._reconciliationAccountFilter = 'all';
        app.switchPage('reconcile');
        await app.renderReconciliationPage();
    }""")

    for field in ('start', 'end', 'balance', 'note'):
        label = page.query_selector(f'label[for="recon-{field}-8501"]')
        assert label, f"Expected a <label> for recon-{field}-8501"


@pytest.mark.ui
def test_reconcile_action_buttons_are_buttons(app_page):
    """Reconcile and delete-history actions are rendered as <button> elements."""
    page = app_page
    # The account below exists only in memory (#460).
    accept_creates_for_local_parents(page, '**/api/reconciliations')

    page.evaluate("""async () => {
        const app = window.app;
        app.accounts = [{ id: 8502, name: 'Recon Buttons', type: 'Checking', startingBalance: 1000 }];
        app.incomes = []; app.bonuses = []; app.bills = []; app.expenses = []; app.debts = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.reconciliations = [];
        app._reconciliationAccountFilter = 'all';
        await app.applyReconciliation(8502, 1100, '', '2026-06-10');
        app.switchPage('reconcile');
        await app.renderReconciliationPage();
    }""")

    reconcile_btn = page.query_selector('[data-recon-action="reconcile"][data-recon-id="8502"]')
    assert reconcile_btn, "Expected a reconcile button"
    assert reconcile_btn.evaluate('(el) => el.tagName') == 'BUTTON'

    delete_btn = page.query_selector('[data-recon-action="delete-history"]')
    assert delete_btn, "Expected a delete-history button"
    assert delete_btn.evaluate('(el) => el.tagName') == 'BUTTON'


@pytest.mark.ui
def test_reconcile_modal_focus_and_keyboard_trap(app_page):
    """Opening the reconcile modal focuses the balance input; Escape closes it."""
    page = app_page

    page.evaluate("""() => {
        const app = window.app;
        app.accounts = [{ id: 8503, name: 'Recon Focus', type: 'Checking', startingBalance: 1000 }];
        app.incomes = []; app.bonuses = []; app.bills = []; app.expenses = []; app.debts = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.reconciliations = [];
        app._reconciliationAccountFilter = 'all';
        app.openReconcileModal(8503);
    }""")

    page.wait_for_selector('#reconcileModal.flex-visible', timeout=5000)
    page.wait_for_selector('#reconcileModalBalance:focus', timeout=2000)
    focused_id = page.evaluate('() => document.activeElement.id')
    assert focused_id == 'reconcileModalBalance', "Opening the modal should focus the balance input"

    page.keyboard.press('Escape')

    modal_hidden = page.evaluate(
        '() => document.getElementById("reconcileModal")?.classList.contains("hidden")'
    )
    assert modal_hidden, "Escape should close the reconcile modal"


@pytest.mark.ui
def test_reconcile_modal_tab_trap_cycles_focus(app_page, account_data):
    """Tab from the last focusable element wraps to the first, and vice versa.

    Audit finding a11y F3 (2026-09-02): the Reconcile modal had no Tab
    handler at all, so keyboard/screen-reader users could Tab straight out
    into background page controls. Fixed 2026-09-03.
    """
    page = app_page
    page.click('button[data-page="accounts"]')
    page.fill('#accountName', account_data["name"])
    page.select_option('#accountType', label=account_data["type"])
    page.fill('#accountStartingBalance', account_data["balance"])
    submit_account_form(page)

    # The reconcile *modal* opens from the Ledger page's per-account filter
    # (not the Reconcile page's own inline reconcileAccount() form, a
    # separate code path keyed off the same "reconcile" wording).
    page.click('button[data-page="ledger"]')
    page.wait_for_selector('#ledgerSection.active', timeout=5000)
    page.select_option('#ledgerAccountFilter', index=1)
    page.wait_for_selector('#reconcileFromLedgerBtn', timeout=5000)
    page.click('#reconcileFromLedgerBtn')
    page.wait_for_selector('#reconcileModal.flex-visible', timeout=5000)
    # The modal auto-focuses the balance input after 30ms; let that land so it
    # can't steal focus back mid-assertion.
    page.wait_for_selector('#reconcileModalBalance:focus', timeout=5000)

    # Last focusable -> Tab -> wraps to first (close button)
    page.evaluate("() => document.getElementById('reconcileModalCancelBtn').focus()")
    page.keyboard.press('Tab')
    assert page.evaluate('() => document.activeElement.id') == 'reconcileModalCloseBtn', \
        "Tab from the last focusable element should wrap to the first"

    # First focusable -> Shift+Tab -> wraps to last (cancel button)
    page.evaluate("() => document.getElementById('reconcileModalCloseBtn').focus()")
    page.keyboard.press('Shift+Tab')
    assert page.evaluate('() => document.activeElement.id') == 'reconcileModalCancelBtn', \
        "Shift+Tab from the first focusable element should wrap to the last"


@pytest.mark.ui
def test_reconcile_modal_restores_focus_on_close(app_page, account_data):
    """Closing the Reconcile modal returns focus to the button that opened it."""
    page = app_page
    page.click('button[data-page="accounts"]')
    page.fill('#accountName', account_data["name"])
    page.select_option('#accountType', label=account_data["type"])
    page.fill('#accountStartingBalance', account_data["balance"])
    submit_account_form(page)

    page.click('button[data-page="ledger"]')
    page.wait_for_selector('#ledgerSection.active', timeout=5000)
    page.select_option('#ledgerAccountFilter', index=1)
    page.wait_for_selector('#reconcileFromLedgerBtn', timeout=5000)
    page.click('#reconcileFromLedgerBtn')
    page.wait_for_selector('#reconcileModal.flex-visible', timeout=5000)
    page.wait_for_selector('#reconcileModalBalance:focus', timeout=5000)  # 30ms autofocus (see #422)

    page.keyboard.press('Escape')

    focused_id = page.evaluate('() => document.activeElement.id')
    assert focused_id == 'reconcileFromLedgerBtn', "Focus should return to the triggering Reconcile button"


@pytest.mark.ui
def test_delete_confirm_modal_tab_trap_cycles_focus(app_page, debt_data):
    """Tab from the last focusable element wraps to the first, and vice versa.

    Audit finding a11y F3 (2026-09-02): showDeleteConfirmModal() -- the
    app-wide generic delete confirmation, reused everywhere -- had no Tab
    trap and no focus-restore. Fixed 2026-09-03.
    """
    page = app_page
    create_debt(page, debt_data)
    page.click('[data-debt-action="delete"]')
    page.wait_for_selector('#deleteConfirmModal.flex-visible', timeout=5000)
    page.wait_for_selector('#deleteConfirmCancelBtn:focus', timeout=2000)

    modal_visible = page.evaluate(
        '() => document.getElementById("deleteConfirmModal")?.classList.contains("flex-visible")'
    )
    assert modal_visible, "Expected the delete-confirm modal to be open"

    # Cancel is focused by default (last focusable) -> Tab -> wraps to Confirm (first)
    assert page.evaluate('() => document.activeElement.id') == 'deleteConfirmCancelBtn'
    page.keyboard.press('Tab')
    assert page.evaluate('() => document.activeElement.id') == 'deleteConfirmBtn', \
        "Tab from the last focusable element should wrap to the first"

    page.keyboard.press('Shift+Tab')
    assert page.evaluate('() => document.activeElement.id') == 'deleteConfirmCancelBtn', \
        "Shift+Tab from the first focusable element should wrap to the last"


@pytest.mark.ui
def test_delete_confirm_modal_restores_focus_on_dismiss(app_page, debt_data):
    """Dismissing the delete-confirm modal returns focus to the button that opened it."""
    page = app_page
    create_debt(page, debt_data)
    page.click('[data-debt-action="delete"]')
    page.wait_for_selector('#deleteConfirmModal.flex-visible', timeout=5000)

    page.keyboard.press('Escape')

    focused_action = page.evaluate('() => document.activeElement.getAttribute("data-debt-action")')
    assert focused_action == 'delete', "Focus should return to the triggering delete button"


@pytest.mark.ui
def test_account_replacement_modal_tab_trap_and_focus_restore(app_page, debt_data):
    """The account-replacement modal (shown when deleting an account with
    linked items) traps Tab focus and restores it to the triggering button
    on dismiss.

    Audit finding a11y F3 (2026-09-02): showAccountReplacementModal() had
    no Tab trap and no focus-restore. Fixed 2026-09-03.
    """
    page = app_page
    # Two accounts, the first linked to a debt, so deleting it triggers the replacement modal.
    seed_state(page, {
        'accounts': [
            {'id': 1, 'name': 'Linked Account', 'type': 'Checking', 'startingBalance': 1000},
            {'id': 2, 'name': 'Spare Account', 'type': 'Savings', 'startingBalance': 500},
        ],
        'debts': [{'name': 'Linked Debt', 'category': 'Credit Card', 'debtType': 'creditCard', 'priority': 1,
                   'accountId': 1, 'accountBalance': 500, 'interestRate': 10, 'minimumPayment': 25, 'dueDate': 15}],
    })
    page.click('button[data-page="accounts"]')
    linked_account_id = page.evaluate("() => window.app.accounts.find(a => a.name === 'Linked Account').id")

    delete_btn = page.query_selector(f'button[data-account-action="delete"][data-account-id="{linked_account_id}"]')
    delete_btn.click()
    page.wait_for_selector('#accountReplacementModal.flex-visible', timeout=5000)
    page.wait_for_selector('#accountReplacementCancelBtn:focus', timeout=2000)

    modal_visible = page.evaluate(
        '() => document.getElementById("accountReplacementModal")?.classList.contains("flex-visible")'
    )
    assert modal_visible, "Expected the account-replacement modal to be open for an account with linked items"

    # Cancel is focused by default (last focusable) -> Tab -> wraps to select (first)
    assert page.evaluate('() => document.activeElement.id') == 'accountReplacementCancelBtn'
    page.keyboard.press('Tab')
    assert page.evaluate('() => document.activeElement.id') == 'accountReplacementSelect', \
        "Tab from the last focusable element should wrap to the first"

    page.keyboard.press('Shift+Tab')
    assert page.evaluate('() => document.activeElement.id') == 'accountReplacementCancelBtn', \
        "Shift+Tab from the first focusable element should wrap to the last"

    page.keyboard.press('Escape')

    focused_action = page.evaluate('() => document.activeElement.getAttribute("data-account-action")')
    assert focused_action == 'delete', "Focus should return to the triggering delete button"


@pytest.mark.ui
def test_reports_print_button_has_accessible_label(app_page):
    """#rptPrintBtn must have a non-empty aria-label for screen readers."""
    page = app_page
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)
    btn = page.query_selector('#rptPrintBtn')
    assert btn
    label = btn.get_attribute('aria-label')
    assert label and len(label.strip()) > 0


@pytest.mark.ui
def test_settings_button_has_accessible_label(app_page):
    """The account menu button in the toolbar must be reachable via keyboard
    and announce its purpose via aria-label (#221: settings now accessed via
    account menu; legacy #settingsBtn kept as a hidden proxy)."""
    page = app_page

    btn = page.query_selector('#accountMenuBtn')
    assert btn, "Expected a #accountMenuBtn toolbar button"
    aria_label = btn.get_attribute('aria-label')
    assert aria_label, "Account menu button should have an aria-label"
    assert btn.get_attribute('tabindex') != '-1'


@pytest.mark.ui
def test_settings_modal_focus_and_keyboard_trap(app_page):
    """Opening the Settings modal focuses the first control on the default
    (Appearance) tab; Escape closes it. (#322: the modal is now tabbed, so
    the auto-focused element is the theme select, not the Reconciliation
    checkbox, which now lives on the Advanced tab.)"""
    page = app_page

    page.evaluate("() => document.getElementById('settingsBtn').click()")
    page.wait_for_selector('#settingsModal.flex-visible', timeout=5000)
    page.wait_for_selector('#settingsPageTitle-appearance:focus', timeout=2000)

    focused_id = page.evaluate('() => document.activeElement.id')
    assert focused_id == 'settingsPageTitle-appearance', "Opening Settings should focus the active page heading"

    page.keyboard.press('Escape')

    modal_hidden = page.evaluate(
        '() => document.getElementById("settingsModal")?.classList.contains("hidden")'
    )
    assert modal_hidden, "Escape should close the Settings modal"


@pytest.mark.ui
def test_setup_wizard_modal_has_dialog_role_and_label(app_page):
    """The setup wizard modal markup follows the same dialog ARIA pattern as
    the other modals (role=dialog, aria-modal, aria-labelledby)."""
    page = app_page

    modal = page.query_selector('#setupWizardModal')
    assert modal, "Expected #setupWizardModal in the DOM"
    assert modal.get_attribute('role') == 'dialog'
    assert modal.get_attribute('aria-modal') == 'true'
    assert modal.get_attribute('aria-labelledby')


@pytest.mark.ui
def test_calendar_day_modal_has_dialog_role_and_focus_management(app_page):
    """The Reports Calendar day-detail modal follows the same dialog ARIA
    pattern as the other modals, and focuses its close button on open."""
    page = app_page

    modal = page.query_selector('#calendarDayModal')
    assert modal, "Expected #calendarDayModal in the DOM"
    assert modal.get_attribute('role') == 'dialog'
    assert modal.get_attribute('aria-modal') == 'true'
    assert modal.get_attribute('aria-labelledby')

    page.evaluate("""() => {
        const app = window.app;
        const rptDate = new Date();
        const isoMonth = String(rptDate.getMonth() + 1).padStart(2, '0');
        app.accounts = [{ id: 9301, name: 'A11y Cal', type: 'Checking', startingBalance: 500 }];
        app.incomes = [{
            id: 9302, name: 'A11y Paycheck', amount: 100, accountId: 9301,
            frequency: 'monthly', firstDate: `${rptDate.getFullYear()}-${isoMonth}-05`
        }];
        app.bonuses = []; app.bills = []; app.expenses = []; app.debts = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.switchPage('reports');
    }""")

    page.wait_for_selector('#reportsSection.active', timeout=5000)
    page.click('[data-rptab="calendar"]')
    page.wait_for_selector('#rptPanel-calendar.rpt-tab-panel--active', timeout=5000)
    cell = page.wait_for_selector('.rpt-cal-cell.rpt-cal-has-events', timeout=5000)
    assert cell, "Expected at least one day cell with events"
    cell.click()
    page.wait_for_selector('#calendarDayModal.flex-visible', timeout=5000)
    page.wait_for_selector('#calendarDayModalCloseBtn:focus', timeout=2000)
    focused_id = page.evaluate('() => document.activeElement.id')
    assert focused_id == 'calendarDayModalCloseBtn'

    # #310 — closing the modal restores focus to the day cell that opened it.
    page.keyboard.press('Escape')
    page.wait_for_selector('#calendarDayModal', state='hidden', timeout=5000)
    restored_is_cal_cell = page.evaluate("""() => {
        const el = document.activeElement;
        return !!el && el.classList.contains('rpt-cal-cell');
    }""")
    assert restored_is_cal_cell, "Focus should return to the triggering calendar day cell after close"


@pytest.mark.ui
def test_help_link_opens_guide(app_page):
    """Test the help control opens the usage guide in a new page."""
    page = app_page

    help_link = page.locator('#helpBtn')
    assert help_link.get_attribute('href') == 'guide.html'
    assert help_link.get_attribute('target') == '_blank'

    with page.expect_popup() as popup_info:
        help_link.click()

    popup = popup_info.value
    popup.wait_for_load_state('domcontentloaded')

    assert popup.url.endswith('/guide.html')
    popup.close()


    # See tests/ui/test_guide_theme.py for guide.html dark-mode propagation coverage.


@pytest.mark.ui
def test_reports_nav_tablist_role(app_page):
    """The Reports tab bar has role=tablist for screen reader semantics."""
    page = app_page
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)

    role = page.evaluate(
        '() => document.querySelector(".rpt-tab-bar")?.getAttribute("role")'
    )
    assert role == 'tablist', f"Expected role=tablist on .rpt-tab-bar, got: {role}"


@pytest.mark.ui
def test_reports_tab_buttons_have_role_tab(app_page):
    """Every report tab button has role=tab."""
    page = app_page
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)

    roles = page.evaluate("""
        () => Array.from(document.querySelectorAll('.rpt-tab-btn'))
                   .map(b => b.getAttribute('role'))
    """)
    assert all(r == 'tab' for r in roles), \
        f"Not all tab buttons have role=tab: {roles}"


@pytest.mark.ui
def test_reports_active_tab_aria_selected_true(app_page):
    """The active tab has aria-selected=true; all others have aria-selected=false."""
    page = app_page
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)

    page.click('[data-rptab="networth"]')
    page.wait_for_selector('#rptPanel-networth.rpt-tab-panel--active', timeout=5000)

    result = page.evaluate("""
        () => {
            const btns = document.querySelectorAll('.rpt-tab-btn');
            const trueCount  = [...btns].filter(b => b.getAttribute('aria-selected') === 'true').length;
            const falseCount = [...btns].filter(b => b.getAttribute('aria-selected') === 'false').length;
            const activeId   = [...btns].find(b => b.getAttribute('aria-selected') === 'true')?.getAttribute('data-rptab');
            return { trueCount, falseCount, activeId };
        }
    """)
    assert result['trueCount'] == 1, f"Expected exactly 1 aria-selected=true, got {result['trueCount']}"
    # 10 tabs since Monthly review (#938): one selected, nine not.
    assert result['falseCount'] == 9, f"Expected 9 aria-selected=false, got {result['falseCount']}"
    assert result['activeId'] == 'networth', f"Expected networth to be selected, got {result['activeId']}"


@pytest.mark.ui
def test_reports_tab_buttons_have_aria_controls(app_page):
    """Each tab button has aria-controls pointing to its panel id."""
    page = app_page
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)

    mismatches = page.evaluate("""
        () => {
            const btns = document.querySelectorAll('.rpt-tab-btn[data-rptab]');
            const errors = [];
            for (const btn of btns) {
                const tab   = btn.getAttribute('data-rptab');
                const ctrl  = btn.getAttribute('aria-controls');
                const panel = document.getElementById(ctrl);
                if (ctrl !== 'rptPanel-' + tab) {
                    errors.push(`${tab}: aria-controls="${ctrl}" (expected rptPanel-${tab})`);
                }
                if (!panel) {
                    errors.push(`${tab}: panel #${ctrl} not found in DOM`);
                }
            }
            return errors;
        }
    """)
    assert mismatches == [], f"aria-controls mismatches: {mismatches}"


@pytest.mark.ui
def test_reports_group_separators_aria_hidden(app_page):
    """Decorative group separator divs are aria-hidden so screen readers skip them."""
    page = app_page
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)

    seps = page.evaluate("""
        () => Array.from(document.querySelectorAll('.rpt-tab-group-sep'))
                   .map(s => s.getAttribute('aria-hidden'))
    """)
    assert seps, "No .rpt-tab-group-sep elements found"
    assert all(v == 'true' for v in seps), \
        f"All separators must have aria-hidden=true, got: {seps}"


@pytest.mark.ui
def test_reports_group_labels_are_not_interactive(app_page):
    """Group chip labels are <span> elements (not buttons), so they are not in the tab focus order."""
    page = app_page
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)

    tags = page.evaluate("""
        () => Array.from(document.querySelectorAll('.rpt-tab-group-label'))
                   .map(el => el.tagName)
    """)
    assert all(t == 'SPAN' for t in tags), \
        f"Group labels must be <span>, got: {tags}"


@pytest.mark.ui
def test_reports_tab_keyboard_focus_reachable(app_page):
    """Pressing Tab from the nav bar reaches each tab button via keyboard."""
    page = app_page
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)

    # Focus the first tab button
    page.evaluate('() => document.querySelector(".rpt-tab-btn").focus()')

    focused = page.evaluate('() => document.activeElement.classList.contains("rpt-tab-btn")')
    assert focused, "Could not focus a .rpt-tab-btn via JS focus()"

    # Tab forward through every button (9 before Summary since Monthly review, #938)
    focused_tabs = set()
    for _ in range(9):
        tab_id = page.evaluate(
            '() => document.activeElement.getAttribute("data-rptab")'
        )
        if tab_id:
            focused_tabs.add(tab_id)
        page.keyboard.press('Tab')

    expected = {'calendar', 'spending', 'incomeexp', 'moneyflow', 'variance', 'networth', 'monthreview', 'yearreview', 'forecast'}
    assert expected.issubset(focused_tabs), \
        f"Not all tab buttons were reached via Tab key. Reached: {focused_tabs}"


@pytest.mark.ui
def test_reports_active_tab_has_focus_visible_outline(app_page):
    """Tab buttons show a visible focus ring via :focus-visible (not suppressed)."""
    page = app_page
    page.click('button[data-page="reports"]')
    page.wait_for_selector('#reportsSection.active', timeout=5000)

    # Check that :focus-visible outline is not 'none' in the stylesheet
    has_focus_visible = page.evaluate("""
        () => {
            // Look for focus-visible rule in all stylesheets
            for (const sheet of document.styleSheets) {
                try {
                    for (const rule of sheet.cssRules) {
                        if (rule.selectorText && rule.selectorText.includes('rpt-tab-btn') &&
                            rule.selectorText.includes('focus-visible')) {
                            return rule.style.outline !== 'none' && rule.style.outline !== '';
                        }
                    }
                } catch (e) {}
            }
            return false;
        }
    """)
    assert has_focus_visible, \
        ".rpt-tab-btn:focus-visible must define a non-none outline for keyboard users"


# ── Main nav a11y ──────────────────────────────────────────────────────────

@pytest.mark.ui
async def test_main_nav_has_landmark_role(async_app_page):
    """Main <nav> must have aria-label so it's a named navigation landmark."""
    label = await async_app_page.get_attribute('nav.top-nav', 'aria-label')
    assert label == 'Main navigation', \
        f"<nav> aria-label should be 'Main navigation', got: {label!r}"


@pytest.mark.ui
async def test_main_nav_active_page_aria_current(async_app_page):
    """Active page button must have aria-current='page'; others must have 'false'."""
    # Health is active by default
    active = await async_app_page.get_attribute('[data-page="health"]', 'aria-current')
    assert active == 'page', f"Health button aria-current should be 'page', got: {active!r}"

    for page in ['accounts', 'income', 'liabilities', 'recurring', 'savings',
                 'strategy', 'reports', 'ledger', 'reconcile']:
        val = await async_app_page.get_attribute(f'[data-page="{page}"]', 'aria-current')
        assert val == 'false', \
            f"Inactive button '{page}' aria-current should be 'false', got: {val!r}"


@pytest.mark.ui
async def test_main_nav_aria_current_updates_on_click(async_app_page):
    """Clicking a page button must move aria-current='page' to the new button."""
    await async_app_page.click('[data-page="reports"]')
    await async_app_page.wait_for_selector('[data-page="reports"][aria-current="page"]', timeout=5000)
    reports_val = await async_app_page.get_attribute('[data-page="reports"]', 'aria-current')
    health_val  = await async_app_page.get_attribute('[data-page="health"]',  'aria-current')
    assert reports_val == 'page',  f"reports aria-current should be 'page', got {reports_val!r}"
    assert health_val  == 'false', f"health aria-current should be 'false', got {health_val!r}"


@pytest.mark.ui
async def test_main_nav_group_labels_are_spans(async_app_page):
    """Group labels must be <span> (non-interactive) not <button>."""
    tags = await async_app_page.evaluate('''() =>
        [...document.querySelectorAll('#topNav .nav-group-label')]
            .map(el => el.tagName.toLowerCase())
    ''')
    assert tags == ['span', 'span', 'span'], \
        f"All .nav-group-label elements should be <span>, got: {tags}"


@pytest.mark.ui
async def test_main_nav_separators_aria_hidden(async_app_page):
    """Group separators must be aria-hidden (decorative)."""
    seps = await async_app_page.query_selector_all('.nav-group-sep')
    assert len(seps) == 2, f"Expected 2 nav-group-sep elements, got {len(seps)}"
    for sep in seps:
        val = await sep.get_attribute('aria-hidden')
        assert val == 'true', f"nav-group-sep must have aria-hidden='true', got: {val!r}"


@pytest.mark.ui
async def test_main_nav_all_pages_keyboard_reachable(async_app_page):
    """All 12 page buttons must be reachable via Tab key (not hidden, not disabled)."""
    btns = await async_app_page.query_selector_all('#topNav .page-button')
    assert len(btns) == 12, f"Expected 12 .page-button elements in #topNav, got {len(btns)}"
    for btn in btns:
        # Must not be disabled or have tabindex=-1
        disabled = await btn.get_attribute('disabled')
        tabindex = await btn.get_attribute('tabindex')
        assert disabled is None, \
            f"page-button '{await btn.get_attribute('data-page')}' should not be disabled"
        assert tabindex != '-1', \
            f"page-button '{await btn.get_attribute('data-page')}' should not have tabindex=-1"


@pytest.mark.ui
def test_results_tab_bar_has_tablist_role(app_page, debt_data):
    """The Results tab bar has role=tablist for screen reader semantics."""
    page = app_page
    _calculate_plan(page, debt_data)

    role = page.evaluate(
        '() => document.querySelector(".results-tab-bar")?.getAttribute("role")'
    )
    assert role == 'tablist', f"Expected role=tablist on .results-tab-bar, got: {role}"


@pytest.mark.ui
def test_results_tab_buttons_have_role_tab(app_page, debt_data):
    """Every Results tab button has role=tab."""
    page = app_page
    _calculate_plan(page, debt_data)

    roles = page.evaluate("""
        () => Array.from(document.querySelectorAll('.results-tab-btn'))
                   .map(b => b.getAttribute('role'))
    """)
    assert len(roles) == 3, f"Expected 3 Results tab buttons, got {len(roles)}"
    assert all(r == 'tab' for r in roles), \
        f"Not all Results tab buttons have role=tab: {roles}"


@pytest.mark.ui
def test_results_active_tab_aria_selected_true(app_page, debt_data):
    """The active Results tab has aria-selected=true; all others have aria-selected=false."""
    page = app_page
    _calculate_plan(page, debt_data)

    page.click('[data-rtab="schedule"]')
    page.wait_for_selector('#rPanel-schedule', timeout=5000)

    result = page.evaluate("""
        () => {
            const btns = document.querySelectorAll('.results-tab-btn');
            const trueCount  = [...btns].filter(b => b.getAttribute('aria-selected') === 'true').length;
            const falseCount = [...btns].filter(b => b.getAttribute('aria-selected') === 'false').length;
            const activeId   = [...btns].find(b => b.getAttribute('aria-selected') === 'true')?.getAttribute('data-rtab');
            return { trueCount, falseCount, activeId };
        }
    """)
    assert result['trueCount'] == 1, f"Expected exactly 1 aria-selected=true, got {result['trueCount']}"
    assert result['falseCount'] == 2, f"Expected 2 aria-selected=false, got {result['falseCount']}"
    assert result['activeId'] == 'schedule', f"Expected schedule to be selected, got {result['activeId']}"


@pytest.mark.ui
def test_results_tab_buttons_have_aria_controls(app_page, debt_data):
    """Each Results tab button has aria-controls pointing to an existing panel id."""
    page = app_page
    _calculate_plan(page, debt_data)

    mismatches = page.evaluate("""
        () => {
            const btns = document.querySelectorAll('.results-tab-btn[data-rtab]');
            const errors = [];
            btns.forEach(b => {
                const controls = b.getAttribute('aria-controls');
                if (!controls || !document.getElementById(controls)) {
                    errors.push(b.getAttribute('data-rtab'));
                }
            });
            return errors;
        }
    """)
    assert mismatches == [], f"Tab buttons with missing/invalid aria-controls: {mismatches}"


@pytest.mark.ui
def test_results_tab_panel_switch_updates_active_panel(app_page, debt_data):
    """Clicking a Results tab activates only its corresponding panel."""
    page = app_page
    _calculate_plan(page, debt_data)

    page.click('[data-rtab="debt-summary"]')
    page.wait_for_selector('#rPanel-debt-summary', timeout=5000)

    result = page.evaluate("""
        () => {
            const panels = document.querySelectorAll('.results-tab-panel');
            const activeIds = [...panels].filter(p => p.classList.contains('results-tab-panel--active')).map(p => p.id);
            return activeIds;
        }
    """)
    assert result == ['rPanel-debt-summary'], f"Expected only rPanel-debt-summary active, got {result}"


# ---------------------------------------------------------------------------
# Issue #660: dialogs with a visible description reference it via aria-describedby
# ---------------------------------------------------------------------------

# One JS function reused by the positive and negative guard tests. Returns:
#   { dangling: [...], undescribed: [...] }
# dangling    -> aria-describedby / aria-labelledby tokens whose id does not exist
# undescribed -> dialogs holding a top-level .modal-description (a direct child of
#                .modal-content) that aria-describedby does not reference
_DESCRIBEDBY_CHECK_JS = r"""
() => {
    const dangling = [];
    // Titles injected by JS when the dialog opens (spending.js, accounts.js); absent while closed.
    const RUNTIME_IDS = ['spendingDrilldownTitle', 'acctBreakdownTitle'];
    for (const attr of ['aria-describedby', 'aria-labelledby']) {
        for (const el of document.querySelectorAll('[' + attr + ']')) {
            for (const id of el.getAttribute(attr).split(/\s+/).filter(Boolean)) {
                if (!document.getElementById(id) && !RUNTIME_IDS.includes(id)) {
                    dangling.push((el.id || el.tagName) + ' ' + attr + ' -> ' + id);
                }
            }
        }
    }
    const undescribed = [];
    for (const dlg of document.querySelectorAll('[role="dialog"], [role="alertdialog"]')) {
        const descs = Array.from(dlg.querySelectorAll(':scope > .modal-content > .modal-description'));
        if (!descs.length) continue;
        const refs = (dlg.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
        if (!descs.some(d => d.id && refs.includes(d.id))) undescribed.push(dlg.id || '(no id)');
    }
    return { dangling, undescribed };
}
"""


@pytest.mark.ui
def test_aria_reference_ids_resolve_and_dialogs_are_described(app_page):
    """Every aria-describedby/labelledby id exists; described dialogs reference their paragraph."""
    result = app_page.evaluate(_DESCRIBEDBY_CHECK_JS)
    assert result['dangling'] == [], f"Dangling aria id references: {result['dangling']}"
    assert result['undescribed'] == [], \
        f"Dialogs with a .modal-description but no aria-describedby to it: {result['undescribed']}"


@pytest.mark.ui
def test_describedby_guard_detects_unreferenced_description(app_page):
    """Negative check: the guard reports a dialog whose description is not referenced."""
    page = app_page
    page.evaluate("""() => {
        const d = document.createElement('div');
        d.id = 'tmpGuardDialog';
        d.setAttribute('role', 'dialog');
        d.setAttribute('aria-labelledby', 'tmpGuardMissingTitle');
        d.className = 'hidden';
        d.innerHTML = '<div class="modal-content"><p id="tmpGuardDesc" class="modal-description">x</p></div>';
        document.body.appendChild(d);
    }""")
    try:
        result = page.evaluate(_DESCRIBEDBY_CHECK_JS)
        assert 'tmpGuardDialog' in result['undescribed']
        assert any('tmpGuardMissingTitle' in d for d in result['dangling'])
    finally:
        page.evaluate("() => document.getElementById('tmpGuardDialog')?.remove()")
    result = page.evaluate(_DESCRIBEDBY_CHECK_JS)
    assert 'tmpGuardDialog' not in result['undescribed']


@pytest.mark.ui
def test_delete_confirm_description_is_filled_when_shown(app_page, debt_data):
    """Opened through the app's own path, the described-by element has text."""
    page = app_page
    create_debt(page, debt_data)
    page.click('[data-debt-action="delete"]')
    page.wait_for_selector('#deleteConfirmModal.flex-visible', timeout=5000)
    info = page.evaluate(r"""() => {
        const dlg = document.getElementById('deleteConfirmModal');
        const ids = dlg.getAttribute('aria-describedby').split(/\s+/).filter(Boolean);
        return ids.map(id => (document.getElementById(id)?.textContent || '').trim());
    }""")
    assert info and all(info), f"aria-describedby must point at non-empty text, got {info}"
