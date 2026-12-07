// Ledger cleared-transaction subsystem: tracks whether a transaction has
// posted/cleared the account, plus when it cleared. Keyed the same way as
// ledgerAmountOverrides (see makeLedgerTransactionId) so state survives
// ledger re-sorts and regeneration. Presence of a key means cleared;
// removing the key means uncleared -- there is no separate boolean field.

import { pgPut, pgDelete } from './postgresSync.js';
import { syncPostedForKey } from './postedSync.js';

// Pure read-side lookups live in ledgerStateCore.js (shared with the server,
// #579); re-exported so existing imports keep working.
export { isCleared, getClearedAt, getPostedDate } from './ledgerStateCore.js';

// Re-posting an already-Cleared row keeps its clearedAt; `postedDate`
// (YYYY-MM-DD) moves it in the running balance and is omitted when null.
export function setLedgerCleared(app, transactionId, cleared, postedDate = null) {
    if (!transactionId) return;
    if (!app.ledgerClearedTransactions) app.ledgerClearedTransactions = {};

    if (cleared) {
        const existing = app.ledgerClearedTransactions[transactionId];
        const entry = { clearedAt: existing?.clearedAt || new Date().toISOString() };
        if (postedDate) entry.postedDate = postedDate;
        app.ledgerClearedTransactions[transactionId] = entry;
        pgPut(app, `/api/ledger-cleared/${transactionId}`, entry);
    } else {
        delete app.ledgerClearedTransactions[transactionId];
        pgDelete(app, `/api/ledger-cleared/${transactionId}`);
    }
    // #811: the posted row follows the Cleared entry (dual-write).
    syncPostedForKey(app, transactionId, cleared, postedDate);
}
