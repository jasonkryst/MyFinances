// Posted transactions (#690, #811): pure helpers shared by the projection, the
// Cleared lookups, the converter and the client sync. No imports on purpose
// (ledgerStateCore.js and projectionCore.js import this, and both also run on
// the server): no DOM, network, ui.js, postgresSync.js or settings.js.
//
// A posted row's identity is the legacy Ledger key,
// `sourceType|sourceId|accountId|occurrenceDate`.

// Ledger row types that become posted rows. A test pins this to
// POSTED_SOURCE_TYPES in sanitizers.js (this module must not import it).
export const POSTED_ROW_TYPES = new Set(['income', 'bonus', 'debt', 'bill', 'expense', 'transfer', 'recurring', 'savings']);

export function postedKey(row) {
    return `${row.sourceType}|${row.sourceId}|${row.accountId}|${row.occurrenceDate}`;
}

// YYYY-MM-DD naming a real calendar day (a key's date feeds month arithmetic,
// so a malformed one must never get through).
function isRealDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    const d = new Date(`${s}T12:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

// A Ledger key (`type|sourceId|accountId|date`) as parts, or null when it is
// malformed or its type never produces a posted row (manual, interest, ...).
export function parseLedgerKey(key) {
    if (typeof key !== 'string') return null;
    const parts = key.split('|');
    if (parts.length !== 4) return null;
    const [type, sourceId, accountId, date] = parts;
    if (!POSTED_ROW_TYPES.has(type) || !sourceId || !accountId || !isRealDate(date)) return null;
    return { type, sourceId, accountId, date };
}

// The Ledger key of the other leg of a one-off transfer (#816 "Mark both"),
// from one leg's key and the id of the account on its other side. Null for any
// other type (a recurring transfer's legs are two generated rows of one
// template), a malformed key, or a counterpart that is missing, equal to this
// leg's account or not a plain id.
export function otherTransferLegKey(key, counterpartAccountId) {
    const parsed = parseLedgerKey(key);
    if (!parsed || parsed.type !== 'transfer') return null;
    const other = String(counterpartAccountId ?? '');
    if (!/^\d+$/.test(other) || other === parsed.accountId) return null;
    return `transfer|${parsed.sourceId}|${other}|${parsed.date}`;
}

function slotKey(row) {
    return `${row.sourceType}|${row.sourceId}|${row.accountId}|${String(row.occurrenceDate).slice(0, 7)}`;
}

// Index of app.postedTransactions: byKey for an exact occurrence, bySlot (same
// source, account and month, sorted by occurrence date) for the template-edit
// match. Memoized per array; rebuilt when the array object or its length
// or its first or last row changes (rows are only added or removed, never
// re-keyed in place).
const indexCache = new WeakMap();

export function getPostedIndex(app) {
    const rows = Array.isArray(app?.postedTransactions) ? app.postedTransactions : null;
    if (!rows) return { byKey: new Map(), bySlot: new Map() };
    // Length plus the first and last row: a remove followed by a push in the
    // same tick (an un-clear while another row's create lands) keeps the length
    // but always changes the last row.
    const cached = indexCache.get(rows);
    if (cached && cached.length === rows.length && cached.first === rows[0] && cached.last === rows[rows.length - 1]) {
        return cached.index;
    }
    const byKey = new Map();
    const bySlot = new Map();
    for (const row of rows) {
        if (!row || row.sourceId == null) continue; // a null source has no identity
        byKey.set(postedKey(row), row);
        const slot = slotKey(row);
        if (!bySlot.has(slot)) bySlot.set(slot, []);
        bySlot.get(slot).push(row);
    }
    for (const list of bySlot.values()) list.sort((a, b) => String(a.occurrenceDate).localeCompare(String(b.occurrenceDate)));
    const index = { byKey, bySlot };
    indexCache.set(rows, { length: rows.length, first: rows[0], last: rows[rows.length - 1], index });
    return index;
}

// Local noon, like a recurring occurrence: unlike local midnight, its ISO
// string stays on the same calendar day east of UTC.
function localNoon(iso) {
    return new Date(`${String(iso).slice(0, 10)}T12:00:00`);
}

// The projection row for a posted occurrence. `date` is the occurrence date;
// the projection moves it to the posted date.
export function postedRowToTx(row) {
    const tx = {
        date: localNoon(row.occurrenceDate),
        name: row.name,
        originalAmount: Number(row.amount), // amount-read-ok: a posted row's actual amount, not an effective-dated template
        type: row.sourceType,
        sourceId: row.sourceId,
        category: row.category,
        transactionId: postedKey(row),
        postedRowId: row.id
    };
    if (row.autoPosted === true) tx.autoPosted = true; // #813: shown with a Confirm action
    if (row.counterpartAccountId != null) {
        tx.counterpartAccountId = row.counterpartAccountId;
        if (row.sourceType === 'recurring') tx.isTransferLeg = true;
    }
    return tx;
}

// Both legs of one transfer share this id (no coordination needed between the
// two rows). Null for anything that is not a transfer leg.
export function transferGroupIdFor(tx) {
    if (!tx || !(tx.type === 'transfer' || tx.isTransferLeg === true)) return null;
    const date = tx.scheduledDate || tx.date;
    const iso = typeof date === 'string' ? date.slice(0, 10) : isoOf(date);
    return `${tx.type}:${tx.sourceId}:${iso}`;
}

function isoOf(date) {
    const d = new Date(date);
    const p = n => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
