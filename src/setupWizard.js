// First-run setup wizard and the Settings modal that lets users change their
// choice later. Both are plain static modals following the same
// show/hide-via-classList pattern as reconcileModal etc. (see reconciliation.js).
import { getSetting, setSetting, RECONCILIATION_ADJUSTS_BALANCE, LEDGER_SLIP_LATE_ITEMS, SHOW_ARCHIVED_DEBTS, CALENDAR_DETAILED_DESCRIPTIONS, SHOW_ARCHIVED_RECURRING, AUTO_NW_SNAPSHOT, AUTO_POST_CLOSED_MONTHS, ZERO_AMOUNT_POLICY, getZeroAmountPolicy, RETIREMENT_LOAN_RANKING, getRetirementLoanRanking } from './settings.js';
import { t, getCurrentLocale, getCurrencyCode, setCurrencyCode } from './i18n.js';
import { getCsrfCookie, discardBody } from './storage.js';
import { requestLogin } from './loginGate.js';
import { showEmailTestToast, openWhatsNewModal } from './ui.js';
import { initSettingsBackup } from './settingsBackup.js';
import { initSecuritySettings, refreshSecuritySettingsPanel } from './securitySettings.js';
import { initActiveSessions, loadActiveSessions } from './activeSessions.js';
import { initApiTokens, refreshApiTokens } from './apiTokens.js';
import { initNotificationSettings, loadNotificationSettingsForm } from './notificationSettings.js';
import { resetBackupPage } from './dataTransferModal.js';
import { onSettingsPageShown, initSettingsNav, showSettingsPage, showSettingsListQuiet, handleSettingsEscape, isSettingsNarrow, getActiveSettingsPage, refreshSettingsRowValues } from './settingsNav.js';
import { APP_VERSION } from './utils.js';
import { loadChangeHistoryModule, loadTagManagerModule } from './lazyModules.js';
import { renderBackupStatus } from './backupStatusSection.js';
import { renderAttachmentUsage } from './attachments.js';
import { recordSettings, leaveSettings } from './router.js';
import { focusSoon } from './overlayFocus.js';

export function maybeShowSetupWizard(app, isFirstRun) {
    if (!isFirstRun) return;
    const modal = document.getElementById('setupWizardModal');
    const adjustBtn = document.getElementById('setupWizardAdjustBtn');
    const visibleBtn = document.getElementById('setupWizardVisibleBtn');
    if (!modal || !adjustBtn || !visibleBtn) return;

    // Persist a default immediately so a page refresh before the user picks an
    // option doesn't re-show the wizard and block the UI again. The default
    // matches the "No, keep visible" button (false = don't auto-adjust).
    setSetting(app, RECONCILIATION_ADJUSTS_BALANCE, false);

    const close = () => {
        modal.classList.add('hidden');
        modal.classList.remove('flex-visible');
        modal.onkeydown = null;
        modal.onclick = null;
    };

    const choose = (adjusts) => {
        setSetting(app, RECONCILIATION_ADJUSTS_BALANCE, adjusts);
        close();
    };

    adjustBtn.onclick = () => choose(true);
    visibleBtn.onclick = () => choose(false);
    modal.onkeydown = (event) => { if (event.key === 'Escape') { event.preventDefault(); close(); } };
    modal.onclick = (event) => { if (event.target === modal) close(); };

    modal.classList.add('flex-visible');
    modal.classList.remove('hidden');
    focusSoon(() => adjustBtn, 30);
}

let openSettingsImpl = null;
let closeSettingsImpl = null;

// Opens Settings; `page` selects a page (a deep link). With no page, wide
// screens show the last page used this session and narrow ones the list.
export function openSettings(app, opts = {}) {
    if (openSettingsImpl) openSettingsImpl(opts && opts.page);
}

// Closes Settings. `fromHistory`: Back/Forward already moved the address, so
// the close must not step back again (#730).
export function closeSettings(app, { fromHistory = false } = {}) {
    if (closeSettingsImpl) closeSettingsImpl({ fromHistory });
}

export function initSettingsModal(app) {
    const modal = document.getElementById('settingsModal');
    const settingsBtn = document.getElementById('settingsBtn');
    const closeBtn = document.getElementById('settingsModalCloseBtn');
    const adjustsCheckbox = document.getElementById('settingReconciliationAdjusts');
    const slipLateCheckbox = document.getElementById('settingLedgerSlipLateItems');
    const showArchivedCheckbox = document.getElementById('settingShowArchivedDebts');
    const calendarDetailedCheckbox = document.getElementById('settingCalendarDetailed');
    const showArchivedRecurringCheckbox = document.getElementById('settingShowArchivedRecurring');
    const autoNwSnapshotCheckbox = document.getElementById('settingAutoNwSnapshot');
    const autoPostCheckbox = document.getElementById('settingAutoPostClosedMonths');
    const zeroPolicySelect = document.getElementById('settingZeroAmountPolicy');
    const loanRankingSelect = document.getElementById('settingRetirementLoanRanking');
    const sendTestEmailBtn = document.getElementById('settingsSendTestEmailBtn');
    const localeSelect = document.getElementById('settingLocale');
    const currencySelect = document.getElementById('settingCurrency');
    const themeSelect = document.getElementById('themeSwitcher');
    if (!modal || !settingsBtn || !closeBtn || !adjustsCheckbox || !localeSelect || !currencySelect) return;

    initSettingsBackup(app);
    initSecuritySettings(app);
    initActiveSessions(app);
    initApiTokens(app);
    initNotificationSettings(app);
    initSettingsNav(modal);
    // #683/#581: the Security page lists active sessions and API tokens each
    // time it is shown.
    onSettingsPageShown('security', () => {
        loadActiveSessions(app);
        refreshApiTokens(app);
    });
    // #932: the Advanced page lists the tags in use, for rename and merge.
    onSettingsPageShown('advanced', () => {
        loadTagManagerModule().then(mod => mod.renderTagManager(app)).catch(() => {});
    });
    // #582: the Backup page shows the server's backup status each time it is shown.
    onSettingsPageShown('backup', () => { renderBackupStatus(app); renderAttachmentUsage(app); });
    // #580: the Change history page loads its module and entries when shown.
    onSettingsPageShown('history', () => {
        loadChangeHistoryModule()
            .then(mod => mod.renderChangeHistory())
            .catch(() => {
                const status = document.getElementById('changeHistoryStatus');
                if (status) status.textContent = t('history.error');
            });
    });

    const versionEl = document.getElementById('settingsAboutVersion');
    if (versionEl) versionEl.textContent = APP_VERSION;

    let lastFocused = null;

    const close = ({ fromHistory = false } = {}) => {
        if (modal.classList.contains('hidden')) return;
        modal.classList.add('hidden');
        modal.classList.remove('flex-visible');
        modal.onkeydown = null;
        if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
        // #730: the address drops ?settings (Back over the entry opening pushed).
        if (!fromHistory) leaveSettings();
    };
    closeSettingsImpl = close;

    const open = (page) => {
        // #730: opening pushes an address; reopening while open replaces it.
        const wasOpen = !modal.classList.contains('hidden');
        if (!wasOpen) lastFocused = document.activeElement;
        adjustsCheckbox.checked = Boolean(getSetting(app, RECONCILIATION_ADJUSTS_BALANCE, false));
        if (slipLateCheckbox) slipLateCheckbox.checked = Boolean(getSetting(app, LEDGER_SLIP_LATE_ITEMS, false));
        if (showArchivedCheckbox) showArchivedCheckbox.checked = Boolean(getSetting(app, SHOW_ARCHIVED_DEBTS, false));
        // #864: on unless turned off.
        if (calendarDetailedCheckbox) calendarDetailedCheckbox.checked = getSetting(app, CALENDAR_DETAILED_DESCRIPTIONS, true) !== false;
        if (showArchivedRecurringCheckbox) showArchivedRecurringCheckbox.checked = Boolean(getSetting(app, SHOW_ARCHIVED_RECURRING, false));
        if (autoNwSnapshotCheckbox) autoNwSnapshotCheckbox.checked = Boolean(getSetting(app, AUTO_NW_SNAPSHOT, false));
        if (autoPostCheckbox) autoPostCheckbox.checked = Boolean(getSetting(app, AUTO_POST_CLOSED_MONTHS, false));
        if (zeroPolicySelect) zeroPolicySelect.value = getZeroAmountPolicy(app);
        if (loanRankingSelect) loanRankingSelect.value = getRetirementLoanRanking(app);
        refreshSecuritySettingsPanel(app);
        loadNotificationSettingsForm(app);
        localeSelect.value = getCurrentLocale();
        currencySelect.value = getCurrencyCode();
        refreshSettingsRowValues();
        resetBackupPage();
        recordSettings(page || '', wasOpen ? 'replace' : 'push');
        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        if (page) showSettingsPage(page, { focus: false });
        else if (isSettingsNarrow()) showSettingsListQuiet();
        else showSettingsPage(getActiveSettingsPage(), { focus: false });
        modal.onkeydown = (event) => {
            if (event.key === 'Escape') {
                // A dialog opened on top (About → Shortcuts / What's New) owns
                // Escape: this handler runs first while focus is still inside
                // Settings, and must not close Settings too.
                const onTop = Array.from(document.querySelectorAll('.modal-overlay:not(.hidden)'))
                    .some(el => el !== modal && el.getClientRects().length > 0);
                if (onTop) return;
                event.preventDefault();
                if (!handleSettingsEscape()) close();
            }
        };
        // Focus right away (the modal is already displayed), so Tab pressed
        // immediately after opening is inside the dialog.
        const target = (page || !isSettingsNarrow())
            ? document.getElementById(`settingsPageTitle-${getActiveSettingsPage()}`)
            : modal.querySelector('.settings-row');
        (target || closeBtn).focus();
    };
    openSettingsImpl = open;

    // Every control saves on change; there is no Done button (7.20.0).
    // A setting can change what a page shows (archived items, reconciliation
    // mode, $0 policy), so the open page re-renders in place, as Done used to.
    const onSetting = (el, key, read) => {
        if (el) el.addEventListener('change', () => {
            setSetting(app, key, read(el));
            app.refreshCurrentPageData();
        });
    };
    onSetting(adjustsCheckbox, RECONCILIATION_ADJUSTS_BALANCE, el => el.checked);
    onSetting(slipLateCheckbox, LEDGER_SLIP_LATE_ITEMS, el => el.checked);
    onSetting(showArchivedCheckbox, SHOW_ARCHIVED_DEBTS, el => el.checked);
    onSetting(calendarDetailedCheckbox, CALENDAR_DETAILED_DESCRIPTIONS, el => el.checked);
    onSetting(showArchivedRecurringCheckbox, SHOW_ARCHIVED_RECURRING, el => el.checked);
    onSetting(autoNwSnapshotCheckbox, AUTO_NW_SNAPSHOT, el => el.checked);
    onSetting(autoPostCheckbox, AUTO_POST_CLOSED_MONTHS, el => el.checked);
    onSetting(zeroPolicySelect, ZERO_AMOUNT_POLICY, el => el.value);
    // The ranking changes the Plan's avalanche order, so a plan already on
    // screen is recalculated before the open page re-renders.
    if (loanRankingSelect) loanRankingSelect.addEventListener('change', () => {
        setSetting(app, RETIREMENT_LOAN_RANKING, loanRankingSelect.value);
        app.recalculateLoanRankedPlan();
        app.refreshCurrentPageData();
    });
    localeSelect.addEventListener('change', () => {
        app.setLocale(localeSelect.value);
        refreshSettingsRowValues();
        localeSelect.focus();
    });
    currencySelect.addEventListener('change', () => {
        setCurrencyCode(currencySelect.value);
        app.refreshCurrentPageData();
        refreshSettingsRowValues();
    });
    if (themeSelect) themeSelect.addEventListener('change', refreshSettingsRowValues);

    const whatsNewBtn = document.getElementById('settingsAboutWhatsNewBtn');
    if (whatsNewBtn) whatsNewBtn.addEventListener('click', () => openWhatsNewModal());
    const shortcutsBtn = document.getElementById('settingsAboutShortcutsBtn');
    if (shortcutsBtn) shortcutsBtn.addEventListener('click', () => app.openKeyboardShortcuts());

    settingsBtn.onclick = () => openSettings(app);
    closeBtn.onclick = () => close();
    if (sendTestEmailBtn) {
        sendTestEmailBtn.onclick = async () => {
            sendTestEmailBtn.disabled = true;
            try {
                const res = await fetch('/api/notifications/test-email', {
                    method: 'POST',
                    headers: { 'X-CSRF-Token': getCsrfCookie() }
                });
                await discardBody(res);
                if (res.status === 401) {
                    await requestLogin(app);
                    return;
                }
                if (res.status === 200) {
                    showEmailTestToast('success', 'Test email sent — check your inbox.');
                } else if (res.status === 503) {
                    showEmailTestToast('info', "SMTP isn't configured on this server.");
                } else if (res.status === 429) {
                    showEmailTestToast('info', 'Too many requests — try again in a few minutes.');
                } else {
                    showEmailTestToast('error', 'Failed to send test email.');
                }
            } catch {
                showEmailTestToast('error', 'Failed to send test email.');
            } finally {
                sendTestEmailBtn.disabled = false;
            }
        };
    }
    modal.onclick = (event) => {
        if (event.target === modal) close();
    };
}


