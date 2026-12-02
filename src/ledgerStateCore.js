// Read-only lookups into the Ledger's per-transaction maps (#579): amount
// overrides (`app.ledgerAmountOverrides`) and Cleared state
// (`app.ledgerClearedTransactions`), both keyed `type|sourceId|accountId|date`.
// Pure and DOM-free so the projection core can run on the server too.
// ledgerOverrides.js and ledgerCleared.js re-export these, so existing
// imports keep working; the write paths stay there.

import { parseFiniteOrNull } from './utils.js';

export function getOverrideAmount(app, txId) {
    if (!txId) return null;
    const map = app.ledgerAmountOverrides || {};
    const entry = map[txId];
    if (!entry) return null;
    return parseFiniteOrNull(entry.amount);
}

export function getEffectiveAmount(app, tx) {
    const overrideAmount = getOverrideAmount(app, tx.transactionId);
    return overrideAmount !== null ? overrideAmount : tx.originalAmount;
}

export function isCleared(app, txId) {
    if (!txId) return false;
    const map = app.ledgerClearedTransactions || {};
    return !!map[txId];
}

export function getClearedAt(app, txId) {
    if (!txId) return null;
    const map = app.ledgerClearedTransactions || {};
    return map[txId]?.clearedAt || null;
}

// The day the row really posted (YYYY-MM-DD), or null when it posted on its
// scheduled date or is not Cleared.
export function getPostedDate(app, txId) {
    if (!txId) return null;
    const map = app.ledgerClearedTransactions || {};
    return map[txId]?.postedDate || null;
}

// Colour state of a Ledger row's running balance: 'negative' (below zero, wins),
// 'low' (below the account's low balance threshold) or 'ok'. A threshold that is
// blank, zero or not a number means none is set, so a row is never 'low'.
// Compared on cents so float dust (-1e-12) never turns a row red. A credit card
// or loan balance is normally negative, so those account types are always 'ok'
// (the same liabilities the low-balance notifications skip).
const LIABILITY_ACCOUNT_TYPES = ['Credit Card', 'Loan'];
export function ledgerBalanceState(balance, threshold, accountType) {
    if (LIABILITY_ACCOUNT_TYPES.includes(accountType)) return 'ok';
    const cents = Math.round(Number(balance) * 100) / 100;
    if (cents < 0) return 'negative';
    // Number('') and Number(null) are 0, and 'abc'/undefined are NaN: none of
    // them is above a non-negative balance, so "no threshold" needs no branch.
    return cents < Number(threshold) ? 'low' : 'ok';
}
