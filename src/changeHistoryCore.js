// Change history (#580): pure helpers for the Settings > Change history page.
// No imports and no DOM, so Jest and Stryker can exercise every branch.

// Tables whose entries are identified by a key (setting name, Ledger key or
// snapshot date) rather than a numeric id and a name.
export const KEYED_AUDIT_TABLES = ['settings', 'ledger_amount_overrides', 'ledger_cleared_transactions', 'net_worth_snapshots', 'plan_settings'];

// The record types, in the order the filter lists them.
export const AUDIT_TABLE_ORDER = [
    'accounts', 'debts', 'incomes', 'bonuses', 'recurring_templates', 'expenses', 'bills', 'transfers',
    'manual_transactions', 'posted_transactions', 'emergency_funds', 'sinking_funds', 'reconciliations', 'balance_history',
    'net_worth_snapshots', 'retirement_snapshots', 'plan_history', 'persons', 'ledger_amount_overrides',
    'ledger_cleared_transactions', 'plan_settings', 'settings', 'assets', 'scenarios', 'retirement_incomes', 'attachments'
];

const NAME_FIELDS = ['name', 'description', 'fileName'];

function stable(value) {
    return JSON.stringify(value === undefined ? null : value);
}

// Field names whose values differ between before and after, in a stable
// order. The id never changes and is left out.
export function changedFields(before, after) {
    const b = before && typeof before === 'object' ? before : {};
    const a = after && typeof after === 'object' ? after : {};
    const keys = new Set([...Object.keys(b), ...Object.keys(a)]);
    keys.delete('id');
    return [...keys].filter(k => stable(b[k]) !== stable(a[k])).sort();
}

// The record's own name for display, or null when it has none (keyed rows,
// balance history, snapshots).
export function recordName(entry) {
    if (!entry || KEYED_AUDIT_TABLES.includes(entry.table)) return null;
    for (const source of [entry.after, entry.before]) {
        if (!source || typeof source !== 'object') continue;
        for (const field of NAME_FIELDS) {
            const v = source[field];
            if (typeof v === 'string' && v.trim()) return v.trim();
        }
    }
    return null;
}

// A short, plain-text rendering of one stored value. Never HTML: the caller
// puts it in a text node.
export function formatAuditValue(value, maxLen = 60) {
    if (value === null || value === undefined) return '—';
    let text;
    if (typeof value === 'string') text = value;
    else if (typeof value === 'number' || typeof value === 'boolean') text = String(value);
    else text = JSON.stringify(value);
    return text.length > maxLen ? `${text.slice(0, Math.max(0, maxLen - 1))}…` : text;
}

// Bookkeeping and derived fields: they change on every write or are rebuilt
// from the Ledger, so listing them only buries the change the person made.
export const HIDDEN_AUDIT_FIELDS = ['updatedAt', 'createdAt', 'rowVersion', 'paidMonths'];

// Ledger key `type` -> the app collection holding that source's records.
export const LEDGER_SOURCE_COLLECTIONS = {
    income: 'incomes', bonus: 'bonuses', debt: 'debts', bill: 'bills', expense: 'expenses',
    transfer: 'transfers', manual: 'manualTransactions', recurring: 'recurringTemplates', interest: 'accounts'
};

// `type|sourceId|accountId|date` -> its parts, or null when malformed.
export function parseLedgerKey(key) {
    const parts = String(key ?? '').split('|');
    if (parts.length !== 4 || !parts[0] || !parts[1] || !parts[3]) return null;
    const [type, sourceId, accountId, date] = parts;
    return { type, sourceId, accountId: /^\d+$/.test(accountId) ? accountId : null, date };
}

// "notifyFilterStatus" -> "Notify filter status": the fallback label for a
// setting that has no translation of its own.
export function humanizeKey(key) {
    const words = String(key ?? '').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
    return words ? words.charAt(0).toUpperCase() + words.slice(1) : '';
}

function nonBlank(v) {
    return typeof v === 'string' && v.trim() ? v.trim() : null;
}

// What to show for a keyed row (Ledger mark or override, setting, snapshot)
// instead of its raw key; null when nothing readable can be built.
// `ctx`: { sourceName(type, id), accountName(id), formatDate(iso), settingLabel(key) },
// every member optional.
export function keyedEntryLabel(entry, ctx = {}) {
    if (!entry) return null;
    const { table, rowId } = entry;
    if (table === 'settings') return nonBlank(ctx.settingLabel ? ctx.settingLabel(rowId) : humanizeKey(rowId));
    if (table === 'net_worth_snapshots') {
        return nonBlank(ctx.formatDate ? ctx.formatDate(rowId) : String(rowId ?? ''));
    }
    if (table !== 'ledger_amount_overrides' && table !== 'ledger_cleared_transactions') return null;
    const key = parseLedgerKey(rowId);
    if (!key) return null;
    const snap = (entry.after && typeof entry.after === 'object' ? entry.after : null)
        || (entry.before && typeof entry.before === 'object' ? entry.before : {});
    const name = nonBlank(snap.transactionName) || nonBlank(ctx.sourceName && ctx.sourceName(key.type, key.sourceId));
    const account = key.accountId && ctx.accountName ? nonBlank(ctx.accountName(key.accountId)) : null;
    const date = ctx.formatDate ? nonBlank(ctx.formatDate(key.date)) : key.date;
    const parts = [name, date, account].filter(Boolean);
    return name ? parts.join(' · ') : null;
}

function isPrimitiveList(v) {
    return Array.isArray(v) && v.every(x => x === null || ['string', 'number', 'boolean'].includes(typeof x));
}

// The list of { field, from, to } rows an update shows. A list of plain values
// (paid months, hidden columns) also carries `added`/`removed` so the page can
// say what changed instead of printing both whole lists.
export function describeChanges(entry) {
    if (!entry || entry.op !== 'update') return [];
    return changedFields(entry.before, entry.after)
        .filter(field => !HIDDEN_AUDIT_FIELDS.includes(field))
        .map(field => {
            const b = entry.before ? entry.before[field] : null;
            const a = entry.after ? entry.after[field] : null;
            const row = { field, from: formatAuditValue(b), to: formatAuditValue(a) };
            if (isPrimitiveList(b ?? []) && isPrimitiveList(a ?? []) && (Array.isArray(b) || Array.isArray(a))) {
                const bl = (b ?? []).map(String);
                const al = (a ?? []).map(String);
                row.added = al.filter(x => !bl.includes(x));
                row.removed = bl.filter(x => !al.includes(x));
            }
            return row;
        });
}

// Query string for GET /api/audit-log.
export function auditQuery({ limit = 50, before = null, table = 'all' } = {}) {
    const params = [`limit=${encodeURIComponent(limit)}`];
    if (before !== null && before !== undefined) params.push(`before=${encodeURIComponent(before)}`);
    if (table && table !== 'all') params.push(`table=${encodeURIComponent(table)}`);
    return params.join('&');
}

// Restore from an audit entry (#685). The record types a change can be undone
// for: the audit table -> the app collection, the REST path and, for a
// re-create, the Ledger key type whose marks move to the new id (null when the
// type has none). Accounts, people, snapshots, posted rows and balance history
// are left out: an account delete cascades, and the rest are history or
// derived data that a plain PATCH or POST would not rebuild correctly.
export const RESTORABLE_TABLES = {
    accounts: { collection: 'accounts', path: '/api/accounts', recreate: false },
    persons: { collection: 'persons', path: '/api/persons', recreate: false },
    debts: { collection: 'debts', path: '/api/debts', recreate: true, ledgerType: 'debt' },
    incomes: { collection: 'incomes', path: '/api/incomes', recreate: true, ledgerType: 'income' },
    bonuses: { collection: 'bonuses', path: '/api/bonuses', recreate: true, ledgerType: 'bonus' },
    recurring_templates: { collection: 'recurringTemplates', path: '/api/recurring-templates', recreate: true, ledgerType: 'recurring' },
    bills: { collection: 'bills', path: '/api/bills', recreate: true, ledgerType: 'bill' },
    expenses: { collection: 'expenses', path: '/api/expenses', recreate: true, ledgerType: 'expense' },
    transfers: { collection: 'transfers', path: '/api/transfers', recreate: true, ledgerType: 'transfer' },
    manual_transactions: { collection: 'manualTransactions', path: '/api/manual-transactions', recreate: true, ledgerType: 'manual' },
    emergency_funds: { collection: 'emergencyFunds', path: '/api/emergency-funds', recreate: true, ledgerType: null },
    sinking_funds: { collection: 'sinkingFunds', path: '/api/sinking-funds', recreate: true, ledgerType: null },
    assets: { collection: 'assets', path: '/api/assets', recreate: true, ledgerType: null },
    scenarios: { collection: 'scenarios', path: '/api/scenarios', recreate: true, ledgerType: null },
    retirement_incomes: { collection: 'retirementIncomes', path: '/api/retirement-incomes', recreate: true, ledgerType: null }
};

// Equal for restore purposes: null and undefined match, a number matches its
// string form (the audit snapshot and the API can differ in how a numeric
// column is typed), anything else is compared by value.
export function sameAuditValue(a, b) {
    const x = a === undefined ? null : a;
    const y = b === undefined ? null : b;
    if (x === null || y === null) return x === y;
    if (typeof x !== 'object' && typeof y !== 'object') return String(x) === String(y);
    return stable(x) === stable(y);
}

function isRecord(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
}

// What the Restore button on an audit entry does, given the record as it is
// now (`current`, or null/undefined when it no longer exists):
//   { kind: 'update', ... patch, changedSince, name }   put the old values back
//   { kind: 'recreate', ... record, ledgerType, name }   POST the deleted row again
//   { kind: 'none', reason }   nothing to offer: 'unsupported', 'missing' (the
//     record is gone), 'unchanged' (it already has the old values) or 'no-data'
// `changedSince` is true when the record no longer matches what this change
// produced, so restoring would also overwrite a later edit.
// #949: a property's links to debts deleted since (its linkedDebtIds and the
// loans a sale settled) are left out of what is restored: the server refuses
// a debt id the user no longer has. Returns the cleaned copy and how many
// links were dropped. Without `debtIds` nothing is filtered.
function withoutStaleDebtLinks(table, record, debtIds) {
    if (table !== 'assets' || !debtIds || !isRecord(record)) return { record, dropped: 0 };
    const known = new Set([...debtIds].map(String));
    const out = { ...record };
    let dropped = 0;
    if (Array.isArray(record.linkedDebtIds)) {
        out.linkedDebtIds = record.linkedDebtIds.filter(id => known.has(String(id)));
        dropped += record.linkedDebtIds.length - out.linkedDebtIds.length;
    }
    if (Array.isArray(record.settledLoans)) {
        out.settledLoans = record.settledLoans.filter(e => known.has(String(e?.debtId)));
        dropped += record.settledLoans.length - out.settledLoans.length;
    }
    return { record: out, dropped };
}

export function planRestore(entry, current, { debtIds = null } = {}) {
    const target = entry ? RESTORABLE_TABLES[entry.table] : null;
    if (!target) return { kind: 'none', reason: 'unsupported' };
    const name = recordName(entry);
    if (entry.op === 'delete') {
        if (!target.recreate) return { kind: 'none', reason: 'unsupported' };
        if (!isRecord(entry.before)) return { kind: 'none', reason: 'no-data' };
        const { record, dropped } = withoutStaleDebtLinks(entry.table, entry.before, debtIds);
        return {
            kind: 'recreate', collection: target.collection, path: target.path,
            ledgerType: target.ledgerType, record, name, droppedLinks: dropped
        };
    }
    if (entry.op !== 'update') return { kind: 'none', reason: 'unsupported' };
    if (!isRecord(entry.before) || !isRecord(entry.after)) return { kind: 'none', reason: 'no-data' };
    if (!isRecord(current)) return { kind: 'none', reason: 'missing' };
    const fields = changedFields(entry.before, entry.after).filter(f => !HIDDEN_AUDIT_FIELDS.includes(f));
    if (fields.length === 0) return { kind: 'none', reason: 'no-data' };
    if (fields.every(f => sameAuditValue(current[f], entry.before[f]))) return { kind: 'none', reason: 'unchanged' };
    const raw = {};
    for (const f of fields) raw[f] = entry.before[f] === undefined ? null : entry.before[f];
    const { record: patch, dropped } = withoutStaleDebtLinks(entry.table, raw, debtIds);
    return {
        kind: 'update', collection: target.collection, path: target.path, patch, name, droppedLinks: dropped,
        changedSince: fields.some(f => !sameAuditValue(current[f], entry.after[f]))
    };
}
