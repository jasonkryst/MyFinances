// Ledger amount-override subsystem: per-transaction manual amount overrides.

import { formatCurrency, parseFiniteOrNull, formatShortDate } from './utils.js';
import { pgPut, pgDelete } from './postgresSync.js';
import { syncPostedAmount } from './postedSync.js';
import { showAlertModal, confirmZeroAmountAllowed } from './ui.js';
import { t } from './i18n.js';

// Pure read-side lookups live in ledgerStateCore.js (shared with the server,
// #579); re-exported so existing imports keep working.
export { getOverrideAmount, getEffectiveAmount } from './ledgerStateCore.js';

export function setLedgerAmountOverride(app, transactionId, amount, metadata = {}) {
    if (!transactionId) return;
    const parsed = parseFiniteOrNull(amount);
    if (parsed === null) return;
    if (!app.ledgerAmountOverrides) app.ledgerAmountOverrides = {};

    const entry = {
        amount: parsed,
        originalAmount: parseFiniteOrNull(metadata.originalAmount),
        transactionName: metadata.transactionName || null,
        accountId: metadata.accountId || null,
        date: metadata.date || null,
        updatedAt: new Date().toISOString(),
        memo: metadata.memo || ''
    };
    app.ledgerAmountOverrides[transactionId] = entry;
    pgPut(app, `/api/ledger-overrides/${encodeURIComponent(transactionId)}`, { ...entry, overrideKey: transactionId });
    // #811: a posted row holds the actual amount, so it follows the edit.
    syncPostedAmount(app, transactionId, parsed);
}

export function clearLedgerAmountOverride(app, transactionId) {
    if (!transactionId || !app.ledgerAmountOverrides) return;
    const previous = app.ledgerAmountOverrides[transactionId];
    delete app.ledgerAmountOverrides[transactionId];
    pgDelete(app, `/api/ledger-overrides/${encodeURIComponent(transactionId)}`);
    // Back to the amount the row had before it was edited.
    if (previous && previous.originalAmount != null) syncPostedAmount(app, transactionId, previous.originalAmount);
}

export function openLedgerOverrideModal(app, tx, onApplied) {
    const modal = document.getElementById('ledgerOverrideModal');
    if (!modal || !tx || tx.isRollover || !tx.transactionId) return;

    const nameEl = document.getElementById('ledgerOverrideTxName');
    const accountEl = document.getElementById('ledgerOverrideAccount');
    const dateEl = document.getElementById('ledgerOverrideDate');
    const originalEl = document.getElementById('ledgerOverrideOriginal');
    const input = document.getElementById('ledgerOverrideAmountInput');
    const memoInput = document.getElementById('ledgerOverrideMemoInput');
    const confirmBtn = document.getElementById('ledgerOverrideConfirmBtn');
    const cancelBtn = document.getElementById('ledgerOverrideCancelBtn');
    const closeBtn = document.getElementById('ledgerOverrideCloseBtn');

    if (!nameEl || !accountEl || !dateEl || !originalEl || !input || !confirmBtn || !cancelBtn || !closeBtn) {
        return;
    }

    nameEl.textContent = tx.name || '';
    accountEl.textContent = tx.account || '';
    dateEl.textContent = tx.date ? formatShortDate(tx.date) : '';
    originalEl.textContent = formatCurrency(tx.originalAmount);
    input.value = Number(tx.amount || 0).toFixed(2);
    if (memoInput) {
        const existingMemo = (tx.transactionId && (app.ledgerAmountOverrides || {})[tx.transactionId]?.memo) || '';
        memoInput.value = existingMemo;
    }

    const close = () => {
        modal.classList.add('hidden'); modal.classList.remove('flex-visible');
        modal.onkeydown = null;
    };

    confirmBtn.onclick = async () => {
        const rawValue = String(input.value ?? '').trim();
        const parsed = rawValue === '' ? null : parseFiniteOrNull(rawValue);
        if (parsed === null) {
            await showAlertModal(t('ledger.errInvalidNumber'));
            return;
        }
        if (parsed === 0 && !(await confirmZeroAmountAllowed(app, tx.name))) return;
        setLedgerAmountOverride(app, tx.transactionId, parsed, {
            originalAmount: tx.originalAmount,
            transactionName: tx.name,
            accountId: tx.accountId,
            date: tx.date,
            memo: memoInput ? memoInput.value : ''
        });
        close();
        if (typeof onApplied === 'function') onApplied();
        if (typeof app.renderReportsPage === 'function') app.renderReportsPage();
        if (typeof app.renderAccountsList === 'function') app.renderAccountsList();
    };

    cancelBtn.onclick = close;
    closeBtn.onclick = close;
    modal.onclick = (event) => {
        if (event.target === modal) close();
    };
    modal.onkeydown = (event) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            close();
            return;
        }
        if (event.key === 'Enter') {
            event.preventDefault();
            confirmBtn.click();
        }
    };

    modal.classList.add('flex-visible'); modal.classList.remove('hidden');
    setTimeout(() => input.focus(), 30);
}
