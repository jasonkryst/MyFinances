// Ledger key remapping on import (issue #520). Pure and DOM-free (Jest +
// Stryker scope), like concurrency.js.
//
// Ledger amount overrides and cleared flags are keyed
// `type|sourceId|accountId|date` (makeLedgerTransactionId in
// ledgerTransactions.js). An import gives every record a new server id, so the
// keys must be rewritten through the same id maps the records went through, or
// they silently stop matching any ledger row.

// Account segment for transactions with no linked account (UNLINKED_KEY in
// ledgerTransactions.js). It has no id to remap.
export const UNLINKED_ACCOUNT_KEY = '__unlinked__';

// Which id map resolves the sourceId segment of each keyed transaction type.
// `interest` rows use the account's own id as their source. `savings` is
// resolved separately (two collections share it). Reconciliation and rollover
// rows have no transactionId, so they never appear in a key.
const SOURCE_MAP_BY_TYPE = new Map([
    ['income', 'incomes'],
    ['bonus', 'bonuses'],
    ['debt', 'debts'],
    ['bill', 'bills'],
    ['expense', 'expenses'],
    ['transfer', 'transfers'],
    ['manual', 'manualTransactions'],
    ['recurring', 'recurringTemplates'],
    ['interest', 'accounts'],
]);

// undefined/null both mean "not mapped"; callers test with `== null`.
function lookup(map, id) {
    return map instanceof Map ? map.get(String(id)) : null;
}

// Emergency and sinking funds both post `savings` rows and have independent id
// sequences, so an old id can match one fund of each kind. The key's account
// segment (the fund's own account at export time) breaks the tie; a tie it
// can't break resolves to null rather than guessing. A fund that failed to
// post (newId null) still claims its key, so the key is dropped instead of
// sliding onto the other fund.
function resolveSavings(funds, sourceId, accountSegment) {
    if (!Array.isArray(funds)) return null;
    const candidates = funds.filter(f => f && String(f.oldId) === sourceId);
    const match = candidates.length === 1
        ? candidates
        : candidates.filter(f => (f.oldAccountId == null ? UNLINKED_ACCOUNT_KEY : String(f.oldAccountId)) === accountSegment);
    return match.length === 1 ? match[0].newId : null;
}

// Rewrite one key. `idMaps` holds one Map(String(oldId) -> newId) per
// collection field (accounts, incomes, bonuses, debts, bills, expenses,
// transfers, recurringTemplates) plus `savings`: [{ oldId, newId, oldAccountId }].
// Returns the new key, or null when the key is malformed, its type is unknown,
// or its source record or account isn't in the maps.
export function remapLedgerKey(key, idMaps) {
    if (typeof key !== 'string' || !idMaps) return null;
    const parts = key.split('|');
    if (parts.length !== 4) return null;
    const [type, sourceId, accountSegment, date] = parts;
    // An empty type, source or account segment can't match any map below.
    if (!date) return null;

    let newAccount;
    if (accountSegment === UNLINKED_ACCOUNT_KEY) {
        newAccount = UNLINKED_ACCOUNT_KEY;
    } else {
        newAccount = lookup(idMaps.accounts, accountSegment);
        if (newAccount == null) return null;
    }

    let newSource;
    if (type === 'savings') {
        newSource = resolveSavings(idMaps.savings, sourceId, accountSegment);
    } else {
        // An unknown type has no map, so lookup() resolves it to null.
        newSource = lookup(idMaps[SOURCE_MAP_BY_TYPE.get(type)], sourceId);
    }
    if (newSource == null) return null;

    return `${type}|${newSource}|${newAccount}|${date}`;
}

// Rewrite every [key, value] entry. Unresolvable entries are dropped (never
// stored as orphans) and counted so the caller can report one summary warning.
export function remapLedgerEntries(entries, idMaps) {
    const out = [];
    let dropped = 0;
    for (const [key, value] of entries || []) {
        const newKey = remapLedgerKey(key, idMaps);
        if (newKey == null) { dropped++; continue; }
        out.push([newKey, value]);
    }
    return { entries: out, dropped };
}

// #876: until then a debt due on the 29th to 31st, with no weekend rule, slipped
// into the next month when its month was shorter (due day 31: April's payment on
// May 1). Given such a date, the last day of the month it belongs to; else null.
// Keep in step with migration 1755600000068.
export function slippedDueDateTarget(dueDay, iso) {
    const match = /^(\d{4})-(0[1-9]|1[0-2])-(\d{2})$/.exec(iso);
    if (!match) return null;
    const monthEnd = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 0));
    return dueDay - monthEnd.getUTCDate() === Number(match[3]) ? monthEnd.toISOString().slice(0, 10) : null;
}

// Move what an older backup saved against a slipped date to the corrected one:
// edited amounts, Cleared marks and posted rows. An entry already on the
// corrected date is kept and the old one stays. A Cleared mark with no posted
// date was posted on its due date, so the old date becomes its posted date.
export function moveSlippedDebtDates(data) {
    const dueDays = new Map();
    for (const d of data.debts || []) {
        if (d.debtType !== 'retirementLoan' && d.weekendRule !== 'before' && d.weekendRule !== 'after') dueDays.set(String(d.id), d.dueDate);
    }
    const target = (type, sourceId, iso) => (type === 'debt' && dueDays.has(String(sourceId))
        ? slippedDueDateTarget(dueDays.get(String(sourceId)), iso) : null);

    const moveEntries = (entries, moved) => Object.fromEntries(Object.entries(entries || {}).map(([key, value]) => {
        const parts = key.split('|');
        const to = parts.length === 4 ? target(parts[0], parts[1], parts[3]) : null;
        const newKey = `${parts.slice(0, 3).join('|')}|${to}`;
        return to === null || Object.hasOwn(entries, newKey) ? [key, value] : [newKey, moved(value, parts[3], to)];
    }));

    const posted = data.postedTransactions || [];
    const rowKey = (r, iso) => `${r.sourceType}|${r.sourceId}|${r.accountId}|${iso}`;
    const taken = new Set(posted.map(r => rowKey(r, r.occurrenceDate)));
    return {
        ...data,
        ledgerAmountOverrides: moveEntries(data.ledgerAmountOverrides, (v, from, to) => ({ ...v, date: v.date ? to : v.date })),
        ledgerClearedTransactions: moveEntries(data.ledgerClearedTransactions, (v, from) => ({ ...v, postedDate: v.postedDate || from })),
        postedTransactions: posted.map(r => {
            const to = target(r.sourceType, r.sourceId, r.occurrenceDate);
            return to === null || taken.has(rowKey(r, to)) ? r : { ...r, occurrenceDate: to };
        }),
    };
}

// One import warning (sanitizeParsedState's shape) summarizing dropped keys,
// or null when nothing was dropped.
export function ledgerKeyDropWarning(recordType, dropped) {
    if (!(dropped > 0)) return null;
    return {
        recordType,
        recordName: `${dropped} ${dropped === 1 ? 'entry' : 'entries'}`,
        kind: 'rejected',
        reason: 'Referenced a record or account that is not in this file — not imported.'
    };
}
