// Client dual-write for posted transactions (#690, #811). While the Cleared and
// override maps remain the source for every existing consumer, marking a Ledger
// row Cleared also stores a posted row for that occurrence, un-clearing removes
// it, and an amount edit keeps it in step. Fire-and-forget from the callers'
// view: nothing here throws or rejects, and each key's operations run one after
// another so a quick clear then un-clear cannot leave an orphan row.
//
// A new row is added to app.postedTransactions only after its POST succeeds
// (pgCreate). A delete removes the row from the app first so the Ledger never
// shows an un-cleared row as Cleared while the DELETE is in flight.

import { pgCreate, pgPatch, pgDelete } from './postgresSync.js';
import { parseLedgerKey, getPostedIndex } from './postedTransactions.js';
import { postedRecordFromTx } from './postedBackfill.js';
import { buildProjectedAccountTransactions } from './projectionCore.js';

const COLLECTION = 'postedTransactions';
const BASE_PATH = '/api/posted-transactions';

function enqueue(app, key, task) {
    const ops = app._postedOps || (app._postedOps = new Map());
    const next = (ops.get(key) || Promise.resolve()).then(task).catch(() => {});
    ops.set(key, next);
    next.then(() => { if (ops.get(key) === next) ops.delete(key); });
}

// Resolves when every queued posted-row write has finished (tests, and any
// caller that must read the server afterwards).
export async function whenPostedSettled(app) {
    while (app._postedOps && app._postedOps.size > 0) {
        await Promise.all([...app._postedOps.values()]);
    }
}

function removeFromApp(app, row) {
    const list = app[COLLECTION];
    const i = Array.isArray(list) ? list.indexOf(row) : -1;
    if (i >= 0) list.splice(i, 1);
}

// The occurrence the templates generate for `parsed`, ignoring posted rows. The
// window starts a month early: a bill due on the 31st is generated in the
// shorter month and dated into the next.
function findGenerated(app, parsed, key) {
    const legacy = { ...app, [COLLECTION]: [] };
    const [y, m] = parsed.date.split('-').map(Number);
    const start = y * 12 + (m - 1) - 1;
    const projection = buildProjectedAccountTransactions(legacy, Math.floor(start / 12), start % 12, 3);
    for (const acctId in projection) {
        const tx = projection[acctId].txs.find(t => t.transactionId === key);
        if (tx) return { legacy, tx };
    }
    return null;
}

async function postOrUpdate(app, key, parsed, postedDate) {
    const existing = getPostedIndex(app).byKey.get(key);
    if (existing) {
        const next = postedDate || parsed.date;
        if (existing.postedDate !== next) {
            existing.postedDate = next;
            await pgPatch(app, `${BASE_PATH}/${existing.id}`, { postedDate: next });
        }
        return;
    }
    // Still cleared by the time this runs? (A later un-clear is queued behind
    // this task and removes the row it creates.)
    const found = findGenerated(app, parsed, key);
    if (!found) return;
    const entry = (app.ledgerClearedTransactions || {})[key];
    const built = postedRecordFromTx(found.legacy, found.tx, parsed, {
        clearedAt: entry?.clearedAt || new Date().toISOString(),
        postedDate: postedDate || entry?.postedDate || null
    });
    if (built.status !== 'ok') return;
    await pgCreate(app, COLLECTION, BASE_PATH, built.row);
}

// Call after the Cleared map changed for `key`. `postedDate` (YYYY-MM-DD) is
// the day the row really posted, or null for its scheduled date.
export function syncPostedForKey(app, key, cleared, postedDate = null) {
    const parsed = parseLedgerKey(key);
    if (!parsed) return;
    if (cleared) {
        enqueue(app, key, () => postOrUpdate(app, key, parsed, postedDate));
        return;
    }
    const row = getPostedIndex(app).byKey.get(key);
    if (row) removeFromApp(app, row); // synchronously: isCleared must turn false now
    enqueue(app, key, async () => {
        if (row) {
            await pgDelete(app, `${BASE_PATH}/${row.id}`);
            return;
        }
        // The create was still in flight when the row was un-cleared: it has
        // landed by now, so remove it unless the key was cleared again meanwhile.
        const late = getPostedIndex(app).byKey.get(key);
        if (late && !(app.ledgerClearedTransactions || {})[key]) {
            removeFromApp(app, late);
            await pgDelete(app, `${BASE_PATH}/${late.id}`);
        }
    });
}

// Call after an amount override was set (or cleared back to `amount`) for `key`:
// the posted row holds the actual amount, so it follows.
export function syncPostedAmount(app, key, amount) {
    const parsed = parseLedgerKey(key);
    const next = Number(amount);
    if (!parsed || !Number.isFinite(next) || next === 0) return;
    enqueue(app, key, async () => {
        const row = getPostedIndex(app).byKey.get(key);
        if (!row || row.amount === next) return; // amount-read-ok: a posted row's actual amount, not a template
        row.amount = next; // amount-read-ok: writes the posted row's actual amount
        await pgPatch(app, `${BASE_PATH}/${row.id}`, { amount: next });
    });
}
