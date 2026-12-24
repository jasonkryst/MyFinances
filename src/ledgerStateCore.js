// Read-only lookups into the Ledger's per-transaction maps (#579): amount
// overrides (`app.ledgerAmountOverrides`) and Cleared state
// (`app.ledgerClearedTransactions`), both keyed `type|sourceId|accountId|date`.
// Pure and DOM-free so the projection core can run on the server too.
// ledgerOverrides.js and ledgerCleared.js re-export these, so existing
// imports keep working; the write paths stay there.

import { parseFiniteOrNull } from './utils.js';
import { getPostedIndex } from './postedTransactions.js';

export function getOverrideAmount(app, txId) {
    if (!txId) return null;
    const map = app.ledgerAmountOverrides || {};
    const entry = map[txId];
    if (!entry) return null;
    return parseFiniteOrNull(entry.amount);
}

// A posted row (#811) holds the actual amount, so its override entry (kept in
// step while both are written) is never applied on top of it.
export function getEffectiveAmount(app, tx) {
    if (tx.postedRowId != null) return tx.originalAmount;
    const overrideAmount = getOverrideAmount(app, tx.transactionId);
    return overrideAmount !== null ? overrideAmount : tx.originalAmount;
}

// Cleared state (#690, #812) lives in three places, read in this order:
//   1. `app._pendingCleared` (key -> { clearedAt, postedDate }): a mark whose
//      posted row is still being saved; in memory only, never persisted;
//   2. `app.ledgerClearedTransactions`: legacy keys with no row (an occurrence
//      that cannot be posted, an orphaned key, a user not yet converted);
//   3. the posted row, the only place a new Cleared mark is stored.
function postedRowFor(app, txId) {
    return getPostedIndex(app).byKey.get(txId) || null;
}

function pendingFor(app, txId) {
    return app?._pendingCleared instanceof Map ? app._pendingCleared.get(txId) || null : null;
}

// #932: a Ledger row's tags are its source record's (a manual transaction,
// recurring template or debt) followed by its posted row's, case-insensitively
// unique. Build the sources once per Ledger build and pass them in; the
// result may be the source's own array, so treat it as read-only.
const TAG_SOURCES = { manual: 'manualTransactions', recurring: 'recurringTemplates', debt: 'debts' };

export function buildTagSources(app) {
    const out = {};
    for (const [type, field] of Object.entries(TAG_SOURCES)) {
        const byId = new Map();
        for (const r of Array.isArray(app?.[field]) ? app[field] : []) {
            if (r && Array.isArray(r.tags) && r.tags.length) byId.set(String(r.id), r.tags);
        }
        out[type] = byId;
    }
    return out;
}

const NO_TAGS = Object.freeze([]);

export function getTransactionTags(app, tx, sources = buildTagSources(app)) {
    if (!tx) return NO_TAGS;
    const own = sources[tx.type]?.get(String(tx.sourceId)) || NO_TAGS;
    const posted = postedRowFor(app, tx.transactionId)?.tags;
    if (!Array.isArray(posted) || !posted.length) return own;
    const seen = new Set(own.map(tag => tag.toLowerCase()));
    return [...own, ...posted.filter(tag => !seen.has(tag.toLowerCase()) && seen.add(tag.toLowerCase()))];
}

// A tag filter matches case-insensitively.
export function transactionHasTag(tags, tag) {
    const want = String(tag || '').toLowerCase();
    return !!want && Array.isArray(tags) && tags.some(t => t.toLowerCase() === want);
}

export function isCleared(app, txId) {
    if (!txId) return false;
    const map = app.ledgerClearedTransactions || {};
    return !!map[txId] || pendingFor(app, txId) !== null || postedRowFor(app, txId) !== null;
}

export function getClearedAt(app, txId) {
    if (!txId) return null;
    const map = app.ledgerClearedTransactions || {};
    return pendingFor(app, txId)?.clearedAt || map[txId]?.clearedAt || postedRowFor(app, txId)?.clearedAt || null;
}

// Merged Cleared view (#812): the three sources above as one map, for code that
// lists or passes the whole set. Not memoized on purpose: the map is mutated in
// place, and callers run once per render.
export function getClearedMap(app) {
    const out = { ...(app?.ledgerClearedTransactions || {}) };
    for (const [key, row] of getPostedIndex(app).byKey) {
        if (out[key]) continue; // the legacy entry wins over its row
        const entry = { clearedAt: row.clearedAt };
        if (row.postedDate && row.postedDate !== row.occurrenceDate) entry.postedDate = row.postedDate;
        out[key] = entry;
    }
    if (app?._pendingCleared instanceof Map) {
        for (const [key, p] of app._pendingCleared) {
            const entry = { clearedAt: p.clearedAt };
            if (p.postedDate) entry.postedDate = p.postedDate;
            out[key] = entry;
        }
    }
    return out;
}

export function getClearedKeys(app) {
    return Object.keys(getClearedMap(app));
}

// The day the row really posted (YYYY-MM-DD), or null when it posted on its
// scheduled date or is not Cleared.
export function getPostedDate(app, txId) {
    if (!txId) return null;
    const pending = pendingFor(app, txId);
    if (pending) return pending.postedDate || null;
    const map = app.ledgerClearedTransactions || {};
    if (map[txId]) return map[txId].postedDate || null;
    const row = postedRowFor(app, txId);
    return row && row.postedDate !== row.occurrenceDate ? row.postedDate : null;
}

// Colour state of a Ledger row's running balance: 'negative' (below zero, wins),
// 'low' (below the account's low balance threshold) or 'ok'. A threshold that is
// blank, zero or not a number means none is set, so a row is never 'low'.
// Surplus Analysis continues from the Ledger instead of computing its own balance:
// `rows` are ONE account's Ledger rows (getLedgerTransactions output, newest first),
// each with a running `balance` that already includes amount overrides, slipped and
// posted dates and reconciliation snaps. Returns
//   currentBalance: the Ledger balance at the end of yesterday (the last row dated
//                   before `today`), or `startingBalance` when no row precedes today;
//   windowTxs:      the rows from `today` to `endDate` (both inclusive) as
//                   { ...row, date: Date, amount }, where amount is the change in the
//                   running balance (so it is the Ledger's real amount, not the planned
//                   one). Rows that change nothing (rollovers, a reconciliation that
//                   does not adjust the balance) are left out.
// Rows come back newest first, so they are put back in the order their balances were
// computed: by date, then by the Ledger's own `_seq` counter for same-day rows.
export function surplusWindowFromLedger(rows, startingBalance, today, endDate) {
    const ordered = (rows || [])
        .map(row => ({ row, time: new Date(row.date).getTime() }))
        .sort((a, b) => (a.time - b.time) || ((a.row._seq ?? 0) - (b.row._seq ?? 0)));
    let previous = Number(startingBalance) || 0;
    let currentBalance = previous;
    const windowTxs = [];
    for (const { row, time } of ordered) {
        const balance = Number(row.balance);
        if (time < today.getTime()) {
            currentBalance = balance;
        } else if (time <= endDate.getTime()) {
            const amount = Math.round((balance - previous) * 100) / 100;
            if (amount !== 0) windowTxs.push({ ...row, date: new Date(time), amount });
        }
        previous = balance;
    }
    return { currentBalance, windowTxs };
}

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
