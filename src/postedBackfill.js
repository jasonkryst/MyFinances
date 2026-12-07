// Cleared-to-posted converter (#690, #811). Pure: the server job and the import
// hook run it over a user's loaded state and store the rows it returns; nothing
// here writes, and it imports no DOM, network, ui.js, postgresSync.js or
// settings.js module.
//
// Every Cleared key (`type|sourceId|accountId|date`) that matches an occurrence
// the templates generate becomes a posted row holding what that occurrence was
// (snapshot name and category, the override-aware amount, the posted date and
// cleared time). A key that matches nothing (its template was deleted or its day
// changed, the known limit of #434) is reported and left in place: it is never
// converted, guessed or deleted.

import { parseLedgerKey, postedKey, getPostedIndex, transferGroupIdFor } from './postedTransactions.js';
import { buildProjectedAccountTransactions } from './projectionCore.js';
import { getEffectiveAmount } from './ledgerStateCore.js';

// The projection window never spans more than this many months from the
// earliest key; a later key is reported as unresolved.
export const BACKFILL_MAX_MONTHS = 240;

const monthIndex = iso => Number(iso.slice(0, 4)) * 12 + (Number(iso.slice(5, 7)) - 1);

// Returns { rows, unresolved, skipped }:
//   rows       API-shaped records for the keys that resolved and have no row yet;
//   unresolved keys of a postable type that matched no generated occurrence;
//   skipped    keys that are not postable (manual, interest, malformed), already
//              have a row, or resolve to a zero amount (the route refuses it).
export function buildPostedRowsFromCleared(app) {
    const entries = Object.entries(app?.ledgerClearedTransactions || {});
    const result = { rows: [], unresolved: [], skipped: 0 };
    if (entries.length === 0) return result;

    const existing = getPostedIndex(app).byKey;
    const todo = [];
    for (const [key, entry] of entries) {
        const parsed = parseLedgerKey(key);
        if (!parsed || existing.has(key)) { result.skipped++; continue; }
        todo.push({ key, entry, parsed });
    }
    if (todo.length === 0) return result;

    // The window starts a month early (a bill due on the 31st is generated in
    // the shorter month and dated into the next) and is capped.
    const first = Math.min(...todo.map(k => monthIndex(k.parsed.date)));
    const start = first - 1;
    const inWindow = [];
    for (const k of todo) {
        if (monthIndex(k.parsed.date) - start + 1 > BACKFILL_MAX_MONTHS) result.unresolved.push(k.key);
        else inWindow.push(k);
    }
    if (inWindow.length === 0) return result;
    const last = Math.max(...inWindow.map(k => monthIndex(k.parsed.date)));

    // What the templates generate, ignoring any posted rows.
    const legacy = { ...app, postedTransactions: [] };
    const projection = buildProjectedAccountTransactions(legacy, Math.floor(start / 12), start % 12, last - start + 2);
    const generated = new Map();
    for (const acctId in projection) {
        for (const tx of projection[acctId].txs) {
            if (tx.transactionId) generated.set(tx.transactionId, tx);
        }
    }

    for (const { key, entry, parsed } of inWindow) {
        const tx = generated.get(key);
        if (!tx) { result.unresolved.push(key); continue; }
        const built = postedRecordFromTx(legacy, tx, parsed, { clearedAt: entry?.clearedAt, postedDate: entry?.postedDate });
        if (built.status === 'skipped') result.skipped++;
        else if (built.status === 'unresolved') result.unresolved.push(key);
        else result.rows.push(built.row);
    }
    return result;
}

// The API record for one generated occurrence (`tx`, from a projection built
// WITHOUT posted rows) and its parsed Ledger key. Shared with the client's
// dual-write (postedSync.js) so both store exactly the same thing. `app`
// supplies the override-aware amount. Returns { status, row }: 'ok' with the
// row, 'skipped' for a zero or non-finite amount (the route refuses it), or
// 'unresolved' for an account or source id that is not a number (an unlinked
// transaction).
export function postedRecordFromTx(app, tx, parsed, { clearedAt, postedDate } = {}) {
    const sourceId = Number(parsed.sourceId);
    const accountId = Number(parsed.accountId);
    if (!Number.isInteger(sourceId) || !Number.isInteger(accountId)) return { status: 'unresolved', row: null };
    const amount = Number(getEffectiveAmount(app, tx));
    if (!Number.isFinite(amount) || amount === 0) return { status: 'skipped', row: null };
    const row = {
        accountId,
        sourceType: parsed.type,
        sourceId,
        occurrenceDate: parsed.date,
        postedDate: postedDate || parsed.date,
        amount,
        name: tx.name || '',
        category: tx.category || 'Other',
        memo: '',
        clearedAt,
        transferGroupId: transferGroupIdFor(tx),
        autoPosted: false,
        counterpartAccountId: tx.counterpartAccountId ?? null
    };
    if (postedKey(row) !== `${parsed.type}|${parsed.sourceId}|${parsed.accountId}|${parsed.date}`) return { status: 'unresolved', row: null };
    return { status: 'ok', row };
}
