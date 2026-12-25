// Confirm and choice dialogs that open only after a click (#965): delete,
// archive, sync conflict, Reconcile's unsaved changes and the account and
// person replacement pickers. ui.js wraps each one and loads this module on
// first use, so callers import them from ui.js as before.
import { t } from './i18n.js';
import { escapeHtml } from './utils.js';
import { focusSoon } from './overlayFocus.js';

export function showDeleteConfirmModal(message, confirmLabel = t('common.delete')) {
    return new Promise((resolve) => {
        const modal = document.getElementById('deleteConfirmModal');
        const messageEl = document.getElementById('deleteConfirmMessage');
        const confirmBtn = document.getElementById('deleteConfirmBtn');
        const cancelBtn = document.getElementById('deleteConfirmCancelBtn');
        if (!modal) { resolve(false); return; }
        if (confirmBtn) confirmBtn.textContent = confirmLabel;

        if (messageEl) messageEl.textContent = message;

        const lastFocused = document.activeElement;
        const dismiss = (result) => {
            confirmBtn.onclick = null;
            cancelBtn.onclick = null;
            modal.onkeydown = null;
            modal.classList.add('hidden');
            modal.classList.remove('flex-visible');
            if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
            resolve(result);
        };

        confirmBtn.onclick = () => dismiss(true);
        cancelBtn.onclick = () => dismiss(false);
        modal.onkeydown = (event) => {
            if (event.key === 'Escape') { event.preventDefault(); dismiss(false); return; }
            if (event.key === 'Tab') {
                const focusable = modal.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])');
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!first || !last) return;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        modal.focus();  // immediate focus ensures onkeydown fires for Escape
        focusSoon(() => cancelBtn, 30);
    });
}

// A record changed in another tab or device while this tab edited the same
// field (#578). Resolves true for "Keep my changes", false for "Use the other
// version". Escape picks the other version: it overwrites nothing on the server.
export function showSyncConflictModal(recordName) {
    return new Promise((resolve) => {
        const modal = document.getElementById('syncConflictModal');
        const messageEl = document.getElementById('syncConflictMessage');
        const keepBtn = document.getElementById('syncConflictKeepBtn');
        const theirsBtn = document.getElementById('syncConflictTheirsBtn');
        if (!modal || !keepBtn || !theirsBtn) { resolve(false); return; }
        if (messageEl) {
            messageEl.textContent = recordName
                ? t('sync.conflictMessage', { name: recordName })
                : t('sync.conflictMessageUnnamed');
        }

        const lastFocused = document.activeElement;
        const dismiss = (keepMine) => {
            keepBtn.onclick = null;
            theirsBtn.onclick = null;
            modal.onkeydown = null;
            modal.classList.add('hidden');
            modal.classList.remove('flex-visible');
            if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
            resolve(keepMine);
        };

        keepBtn.onclick = () => dismiss(true);
        theirsBtn.onclick = () => dismiss(false);
        modal.onkeydown = (event) => {
            if (event.key === 'Escape') { event.preventDefault(); dismiss(false); return; }
            if (event.key === 'Tab') {
                const first = keepBtn;
                const last = theirsBtn;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        modal.focus();
        focusSoon(() => theirsBtn, 30);
    });
}

// Tri-state confirm for closing the Reconcile modal with unsaved changes
// (issue #343): 'save' persists in-progress state, 'discard' drops it,
// 'cancel' (including Escape) leaves the Reconcile modal open untouched —
// unlike showDeleteConfirmModal, Escape here must NOT be treated as the
// destructive option.
export function showReconSaveProgressModal() {
    return new Promise((resolve) => {
        const modal = document.getElementById('reconSaveProgressModal');
        const saveBtn = document.getElementById('reconSaveProgressSaveBtn');
        const discardBtn = document.getElementById('reconSaveProgressDiscardBtn');
        const keepEditingBtn = document.getElementById('reconSaveProgressKeepEditingBtn');
        if (!modal || !saveBtn || !discardBtn || !keepEditingBtn) { resolve('cancel'); return; }

        const lastFocused = document.activeElement;
        const dismiss = (result) => {
            saveBtn.onclick = null;
            discardBtn.onclick = null;
            keepEditingBtn.onclick = null;
            modal.onkeydown = null;
            modal.classList.add('hidden');
            modal.classList.remove('flex-visible');
            if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
            resolve(result);
        };

        saveBtn.onclick = () => dismiss('save');
        discardBtn.onclick = () => dismiss('discard');
        keepEditingBtn.onclick = () => dismiss('cancel');
        modal.onkeydown = (event) => {
            if (event.key === 'Escape') { event.preventDefault(); dismiss('cancel'); return; }
            if (event.key === 'Tab') {
                const focusable = modal.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])');
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!first || !last) return;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        modal.focus();
        focusSoon(() => saveBtn, 30);
    });
}

export function showArchiveConfirmModal(debtName) {
    return new Promise((resolve) => {
        const modal = document.getElementById('archiveConfirmModal');
        const messageEl = document.getElementById('archiveConfirmMessage');
        const confirmBtn = document.getElementById('archiveConfirmBtn');
        const cancelBtn = document.getElementById('archiveConfirmCancelBtn');
        if (!modal) { resolve(false); return; }

        if (messageEl) messageEl.textContent = t('modals.archiveDebtMsg', { name: debtName });

        const lastFocused = document.activeElement;
        const dismiss = (result) => {
            confirmBtn.onclick = null;
            cancelBtn.onclick = null;
            modal.onkeydown = null;
            modal.classList.add('hidden');
            modal.classList.remove('flex-visible');
            if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
            resolve(result);
        };

        confirmBtn.onclick = () => dismiss(true);
        cancelBtn.onclick = () => dismiss(false);
        modal.onkeydown = (event) => {
            if (event.key === 'Escape') { event.preventDefault(); dismiss(false); return; }
            if (event.key === 'Tab') {
                const focusable = modal.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])');
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!first || !last) return;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        modal.focus();
        focusSoon(() => cancelBtn, 30);
    });
}

export function showAccountReplacementModal(app, id) {
    return new Promise((resolve) => {
        const modal = document.getElementById('accountReplacementModal');
        const titleEl = document.getElementById('accountReplacementTitle');
        const infoEl = document.getElementById('accountReplacementInfo');
        const linksEl = document.getElementById('accountReplacementLinks');
        const select = document.getElementById('accountReplacementSelect');
        const confirmBtn = document.getElementById('accountReplacementConfirmBtn');
        const cancelBtn = document.getElementById('accountReplacementCancelBtn');
        if (!modal) { resolve(null); return; }

        const account = app.accounts.find(a => a.id === id);
        const otherAccounts = app.accounts.filter(a => a.id !== id);

        const linked = {
            'Income': app.incomes.filter(i => i.accountId === id),
            'Bonuses': (app.bonuses || []).filter(b => b.accountId === id),
            'Debts': app.debts.filter(d => d.accountId === id),
            'Bills': app.bills.filter(b => b.accountId === id),
            'Expenses': app.expenses.filter(e => e.accountId === id),
            'Recurring Transfers': (app.recurringTemplates || []).filter(r => r.accountId === id || r.targetAccountId === id),
        };

        if (titleEl) titleEl.textContent = `Delete Account: ${account?.name ?? ''}`;
        if (infoEl) infoEl.textContent = 'This account has linked items. Select a replacement account before deleting.';

        if (linksEl) {
            linksEl.innerHTML = Object.entries(linked)
                .filter(([, items]) => items.length > 0)
                .map(([label, items]) =>
                    `<div class="acct-replacement-group"><strong>${escapeHtml(label)}:</strong> ${items.map(i => escapeHtml(i.name)).join(', ')}</div>`)
                .join('');
        }

        if (select) {
            select.innerHTML = [
                `<option value="">— Select a replacement account —</option>`,
                ...otherAccounts.map(a => `<option value="${a.id}">${escapeHtml(a.name)} (${escapeHtml(a.type)})</option>`),
            ].join('');
        }
        if (confirmBtn) confirmBtn.disabled = true;

        const onSelectChange = () => { if (confirmBtn) confirmBtn.disabled = !select?.value; };
        if (select) select.onchange = onSelectChange;

        const lastFocused = document.activeElement;
        const dismiss = (result) => {
            if (confirmBtn) confirmBtn.onclick = null;
            if (cancelBtn) cancelBtn.onclick = null;
            if (select) select.onchange = null;
            modal.onkeydown = null;
            modal.classList.add('hidden');
            modal.classList.remove('flex-visible');
            if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
            resolve(result);
        };

        if (confirmBtn) confirmBtn.onclick = () => dismiss(parseInt(select.value, 10));
        if (cancelBtn) cancelBtn.onclick = () => dismiss(null);
        modal.onkeydown = (event) => {
            if (event.key === 'Escape') { event.preventDefault(); dismiss(null); return; }
            if (event.key === 'Tab') {
                const focusable = modal.querySelectorAll('button, input, select, [tabindex]:not([tabindex="-1"])');
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!first || !last) return;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        modal.focus();
        focusSoon(() => cancelBtn, 30);
    });
}

// Resolves with: null (cancelled), null also for "unassign" when no other persons,
// or a person id (number) to reassign to, or null for "unassign" from the modal.
export function showPersonReplacementModal(app, personId, otherPersons, linkedDebts) {
    return new Promise((resolve) => {
        const modal = document.getElementById('personReplacementModal');
        const titleEl = document.getElementById('personReplacementTitle');
        const infoEl = document.getElementById('personReplacementInfo');
        const linksEl = document.getElementById('personReplacementLinks');
        const select = document.getElementById('personReplacementSelect');
        const confirmBtn = document.getElementById('personReplacementConfirmBtn');
        const cancelBtn = document.getElementById('personReplacementCancelBtn');
        if (!modal) { resolve(null); return; }

        const person = (app.persons || []).find(p => p.id === personId);
        if (titleEl) titleEl.textContent = t('people.replaceTitleNamed', { name: person?.name ?? '' });
        if (infoEl) infoEl.textContent = t('people.replaceInfo');

        if (linksEl) {
            linksEl.innerHTML = linkedDebts.map(d =>
                `<div class="acct-replacement-group">${escapeHtml(d.name)}</div>`
            ).join('');
        }

        if (select) {
            select.innerHTML = [
                `<option value="">${escapeHtml(t('people.replaceUnassign'))}</option>`,
                ...otherPersons.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`),
            ].join('');
        }

        const lastFocused = document.activeElement;
        const dismiss = (result) => {
            if (confirmBtn) confirmBtn.onclick = null;
            if (cancelBtn) cancelBtn.onclick = null;
            modal.onkeydown = null;
            modal.classList.add('hidden');
            modal.classList.remove('flex-visible');
            if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
            resolve(result);
        };

        // confirm resolves with the chosen person id (or null to unassign); cancel resolves with undefined
        if (confirmBtn) confirmBtn.onclick = () => dismiss(select?.value ? parseInt(select.value, 10) : null);
        if (cancelBtn) cancelBtn.onclick = () => dismiss(undefined);
        modal.onkeydown = (event) => {
            if (event.key === 'Escape') { event.preventDefault(); dismiss(undefined); return; }
            if (event.key === 'Tab') {
                const focusable = modal.querySelectorAll('button, input, select, [tabindex]:not([tabindex="-1"])');
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!first || !last) return;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        modal.focus();
        focusSoon(() => cancelBtn, 30);
    });
}
