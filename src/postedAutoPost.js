// Auto-post builder (#690, #813). Pure: the server job runs it over a user's
// loaded state and stores the rows it returns; nothing here writes, and it
// imports no DOM, network, ui.js, postgresSync.js or settings.js module.
//
// A month counts as closed only once it ended MORE than SLIP_LOOKBACK_DAYS ago,
// whatever the late-item slip setting says, so a bill due on the 31st that is
// paid on the 2nd is never frozen first. The builder produces one month, the
// latest closed one, so switching the setting on never rewrites older history.
// A user with the slip setting on gets nothing: every overdue unposted item is
// "slipping" and stays projected until it is cleared.

import { SLIP_LOOKBACK_DAYS } from './ledgerEffectiveDate.js';
import { parseLedgerKey, getPostedIndex } from './postedTransactions.js';
import { buildProjectedAccountTransactions } from './projectionCore.js';
import { postedRecordFromTx } from './postedBackfill.js';
import { isCleared } from './ledgerStateCore.js';
import { LEDGER_SLIP_LATE_ITEMS } from './settingsSchema.js';

const DAY_MS = 86400000;

function parseISODate(iso) {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    const ms = Date.parse(`${iso}T00:00:00Z`);
    if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== iso) return null;
    return ms;
}

// The latest month that ended more than SLIP_LOOKBACK_DAYS before `todayISO`,
// as { year, month } (month is 0-based), or null for a malformed date. The
// month containing (today - 14 days) is not yet closed, so the one before it is.
export function closedMonthFor(todayISO) {
    const ms = parseISODate(todayISO);
    if (ms === null) return null;
    const cutoff = new Date(ms - SLIP_LOOKBACK_DAYS * DAY_MS);
    const index = cutoff.getUTCFullYear() * 12 + cutoff.getUTCMonth() - 1;
    return { year: Math.floor(index / 12), month: index % 12 };
}

function slipEnabled(app) {
    const entry = (Array.isArray(app?.settings) ? app.settings : []).find(s => s && s.key === LEDGER_SLIP_LATE_ITEMS);
    return entry?.value === true;
}

// Returns { rows, skipped, month }: API-shaped posted-row records
// (`autoPosted: true`, posted on the scheduled date, cleared at `nowISO`) for the
// closed month's unposted, uncleared, postable occurrences; `skipped` counts
// occurrences refused by the row builder (a zero amount, an unlinked source);
// `month` is the month considered (null when `todayISO` is malformed).
export function buildAutoPostRows(app, todayISO, nowISO = new Date().toISOString()) {
    const month = closedMonthFor(todayISO);
    const result = { rows: [], skipped: 0, month };
    if (!month || slipEnabled(app)) return result;

    const prefix = `${month.year}-${String(month.month + 1).padStart(2, '0')}-`;
    // One month before and after: a bill due on the 31st is generated in the
    // shorter month and dated into the next, so its key month can differ from
    // the month it is generated in.
    const start = month.year * 12 + month.month - 1;
    const projection = buildProjectedAccountTransactions(
        app, Math.floor(start / 12), start % 12, 3, new Date(`${todayISO}T12:00:00`));

    const existing = getPostedIndex(app).byKey;
    const built = [];
    for (const acctId in projection) {
        for (const tx of projection[acctId].txs) {
            const key = tx.transactionId;
            if (!key || tx.postedRowId != null) continue; // already a posted row
            const parsed = parseLedgerKey(key);
            if (!parsed || !parsed.date.startsWith(prefix)) continue;
            if (existing.has(key) || isCleared(app, key)) continue;
            const row = postedRecordFromTx(app, tx, parsed, { clearedAt: nowISO, postedDate: null });
            if (row.status !== 'ok') { result.skipped++; continue; }
            built.push({ ...row.row, autoPosted: true });
        }
    }

    // A transfer posts both legs or neither: a lone leg (the other account was
    // deleted, or its leg was refused) would unbalance the pair.
    const perGroup = new Map();
    for (const r of built) if (r.transferGroupId) perGroup.set(r.transferGroupId, (perGroup.get(r.transferGroupId) || 0) + 1);
    for (const r of built) {
        if (r.transferGroupId && perGroup.get(r.transferGroupId) !== 2) { result.skipped++; continue; }
        result.rows.push(r);
    }
    return result;
}
