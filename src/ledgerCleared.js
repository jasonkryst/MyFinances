// Ledger cleared-transaction subsystem: tracks whether a transaction has
// posted/cleared the account, plus when it cleared. Keyed the same way as
// ledgerAmountOverrides (see makeLedgerTransactionId) so state survives
// ledger re-sorts and regeneration. Presence of a key means cleared;
// removing the key means uncleared -- there is no separate boolean field.

import { pgPut, pgDelete } from './postgresSync.js';
import { syncPostedForKey, postedKeyIsPostable } from './postedSync.js';
import { getPostedIndex } from './postedTransactions.js';

// Pure read-side lookups live in ledgerStateCore.js (shared with the server,
// #579); re-exported so existing imports keep working.
export { isCleared, getClearedAt, getPostedDate } from './ledgerStateCore.js';

// Re-posting an already-Cleared row keeps its clearedAt; `postedDate`
// (YYYY-MM-DD) moves it in the running balance and is omitted when null.
//
// #812: an occurrence that can be posted is stored as a posted row only. The
// mark shows at once from `app._pendingCleared` (memory, never persisted)
// until the row is saved; a legacy key for it is dropped then. An occurrence
// that cannot be posted (manual, interest, no generated occurrence) keeps the
// legacy key, so no mark is ever lost.
export function setLedgerCleared(app, transactionId, cleared, postedDate = null) {
    if (!transactionId) return;
    if (!cleared) {
        // #814: a row a bank import matched is un-posted only once the match is
        // removed (the server refuses the delete otherwise). Ask first; the
        // prompt re-runs this un-clear when the owner agrees.
        const matched = getPostedIndex(app).byKey.get(transactionId);
        if (matched && matched.bankRef) {
            if (typeof app.confirmRemoveBankMatch === 'function') app.confirmRemoveBankMatch(transactionId, matched);
            return;
        }
    }
    if (!app.ledgerClearedTransactions) app.ledgerClearedTransactions = {};
    const pending = app._pendingCleared || (app._pendingCleared = new Map());
    const existing = app.ledgerClearedTransactions[transactionId];

    if (cleared && postedKeyIsPostable(app, transactionId)) {
        const prior = pending.get(transactionId) || existing || getPostedIndex(app).byKey.get(transactionId);
        const mine = { clearedAt: prior?.clearedAt || new Date().toISOString(), postedDate: postedDate || null };
        pending.set(transactionId, mine);
        syncPostedForKey(app, transactionId, true, postedDate, { pending: mine, legacy: !!existing });
        return;
    }

    pending.delete(transactionId);
    if (cleared) {
        const entry = { clearedAt: existing?.clearedAt || new Date().toISOString() };
        if (postedDate) entry.postedDate = postedDate;
        app.ledgerClearedTransactions[transactionId] = entry;
        pgPut(app, `/api/ledger-cleared/${transactionId}`, entry);
    } else if (existing) {
        delete app.ledgerClearedTransactions[transactionId];
        pgDelete(app, `/api/ledger-cleared/${transactionId}`);
    }
    // The posted row follows an un-clear (and a clear that could not be posted
    // has no row to follow).
    if (!cleared) syncPostedForKey(app, transactionId, false);
}
