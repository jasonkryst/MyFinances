// The Ledger's "posted on" prompt: ticking Cleared on a row, or its edit-date
// button, asks for the date the transaction really posted. The row then sits
// on that date in the running balance (see ledgerEffectiveDate.js). Built on
// demand like the Recurring Mark-as-paid modal; closes on Escape (Back sends
// one through router.js closeInnermost) and never adds a history entry.

import { escapeHtml, formatShortDate, todayISO, markFieldInvalid, clearFieldInvalid, withBusy } from './utils.js';
import { t } from './i18n.js';
import { makeBackgroundInert, rememberFocus, restoreFocus } from './overlayFocus.js';
import { isValidPostedDate, POSTED_DATE_MAX_DRIFT_DAYS } from './ledgerEffectiveDate.js';

const MODAL_ID = 'ledgerPostedDateModal';
const DAY_MS = 86400000;

function isRealDate(value) {
    return isValidPostedDate(value, value);
}

function shiftISO(iso, days) {
    return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/**
 * The date the prompt opens on: the row's current posted date (editing), else
 * today for a slipped (overdue) row, which is the day it is already shown on,
 * else its due date. `today` is a YYYY-MM-DD string.
 */
export function defaultPostedDate(tx, today) {
    if (tx && isRealDate(tx.postedDate)) return tx.postedDate;
    if (tx && tx.slipped) return today;
    if (tx && isRealDate(tx.dueDate)) return tx.dueDate;
    return today;
}

/**
 * True when `value` is a real calendar date and, if the row's due date is
 * known, within POSTED_DATE_MAX_DRIFT_DAYS of it (the server's own rule).
 */
export function isAcceptablePostedDate(value, dueISO) {
    if (isRealDate(dueISO)) return isValidPostedDate(value, dueISO);
    return isRealDate(value);
}

/**
 * Opens the prompt for one Ledger row (`tx` as rendered: name, dueDate,
 * slipped, postedDate). `onConfirm(iso)` runs with the accepted date (it may
 * return a promise; the prompt stays busy until it settles); Escape, Cancel or
 * a click on the backdrop call `onCancel()`. `focusAfter()` returns the control
 * to focus on close when the one that opened the prompt was re-rendered away.
 */
export function openPostedDateModal(app, tx, { onConfirm, onCancel, focusAfter } = {}) {
    document.getElementById(MODAL_ID)?.remove();

    const today = todayISO();
    const initial = defaultPostedDate(tx, today);
    const due = isRealDate(tx?.dueDate) ? tx.dueDate : null;
    const name = tx?.name || t('ledger.transactionFallback');
    const range = due
        ? ` min="${shiftISO(due, -POSTED_DATE_MAX_DRIFT_DAYS)}" max="${shiftISO(due, POSTED_DATE_MAX_DRIFT_DAYS)}"`
        : '';

    const modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.className = 'modal-overlay flex-visible';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'ledgerPostedDateTitle');
    modal.setAttribute('aria-describedby', 'ledgerPostedDateDesc');
    modal.setAttribute('tabindex', '-1');
    modal.innerHTML = `<div class="modal-content ledger-posted-modal">
        <h3 class="modal-subtitle" id="ledgerPostedDateTitle">${escapeHtml(t('ledger.postedDateTitle'))}</h3>
        <p class="modal-description" id="ledgerPostedDateDesc">${escapeHtml(due
            ? t('ledger.postedDateDesc', { name, date: formatShortDate(due) })
            : t('ledger.postedDateDescNoDue', { name }))}</p>
        <div class="form-group modal-form-group">
            <label for="ledgerPostedDateInput">${escapeHtml(t('ledger.postedDateLabel'))}</label>
            <input type="date" id="ledgerPostedDateInput" class="form-control" value="${escapeHtml(initial)}"${range} required>
            <p class="ledger-posted-error hidden" id="ledgerPostedDateError" role="alert"></p>
        </div>
        <div class="modal-actions">
            <button type="button" class="btn btn-primary" id="ledgerPostedDateConfirmBtn">${escapeHtml(t('common.save'))}</button>
            <button type="button" class="btn btn-secondary" id="ledgerPostedDateCancelBtn">${escapeHtml(t('common.cancel'))}</button>
        </div>
    </div>`;
    document.body.appendChild(modal);

    const input = modal.querySelector('#ledgerPostedDateInput');
    const errorEl = modal.querySelector('#ledgerPostedDateError');
    const returnTo = rememberFocus(modal);
    const releaseInert = makeBackgroundInert(modal);
    let closed = false;

    const close = () => {
        if (closed) return;
        closed = true;
        releaseInert();
        modal.remove();
        // A confirm re-renders the Ledger, so the control that opened the
        // prompt may be gone: focusAfter() finds its replacement.
        const target = returnTo && returnTo.isConnected
            ? returnTo
            : (typeof focusAfter === 'function' ? focusAfter() : null);
        if (target) restoreFocus(target);
    };
    const cancel = () => {
        if (closed || modal.getAttribute('aria-busy') === 'true') return;
        close();
        if (typeof onCancel === 'function') onCancel();
    };
    const confirm = () => withBusy(modal, async () => {
        const value = input.value;
        if (!isAcceptablePostedDate(value, due)) {
            errorEl.textContent = t('ledger.postedDateInvalid', {
                days: POSTED_DATE_MAX_DRIFT_DAYS, date: formatShortDate(due || today)
            });
            errorEl.classList.remove('hidden');
            markFieldInvalid(input, errorEl);
            return;
        }
        clearFieldInvalid(input, errorEl);
        errorEl.classList.add('hidden');
        try {
            if (typeof onConfirm === 'function') await onConfirm(value);
        } catch (err) {
            // A failed save (or a render that threw) keeps the prompt open and
            // says so, instead of an unhandled rejection and a silent modal.
            console.error('Posted date was not saved', err);
            errorEl.textContent = t('ledger.postedDateSaveFailed');
            errorEl.classList.remove('hidden');
            markFieldInvalid(input, errorEl);
            return;
        }
        close();
    }).then(() => {
        // withBusy restores the controls; put focus back on the field after a refusal.
        if (!closed) input.focus();
    });

    modal.querySelector('#ledgerPostedDateConfirmBtn').onclick = confirm;
    modal.querySelector('#ledgerPostedDateCancelBtn').onclick = cancel;
    modal.onclick = (e) => { if (e.target === modal) cancel(); };
    modal.onkeydown = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); cancel(); return; }
        if (e.key === 'Enter' && e.target === input) { e.preventDefault(); confirm(); return; }
        if (e.key === 'Tab') {
            const focusable = modal.querySelectorAll('button:not([disabled]), input:not([disabled])');
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (!first || !last) return;
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
    };

    input.focus();
}
