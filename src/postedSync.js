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

import { pgCreate, pgPatch, pgPut, pgDelete } from './postgresSync.js';
import { parseLedgerKey, getPostedIndex } from './postedTransactions.js';
import { sanitizeTags } from './sanitizers.js';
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

// Whether a Cleared mark for `key` can be stored as a posted row right now.
export function postedKeyIsPostable(app, key) {
    const parsed = parseLedgerKey(key);
    if (!parsed) return false;
    if (getPostedIndex(app).byKey.has(key)) return true;
    const found = findGenerated(app, parsed, key);
    return !!found && postedRecordFromTx(found.legacy, found.tx, parsed, { clearedAt: '', postedDate: null }).status === 'ok';
}

// Saves the posted row for a Cleared mark, then drops the legacy key it
// replaces. The in-memory pending mark is released either way; if the
// occurrence turned out not to be postable after all, the mark is kept as a
// legacy key instead of being lost.
async function postOrUpdate(app, key, parsed, postedDate, opts) {
    const pending = app._pendingCleared;
    let ok = false;
    try {
        const existing = getPostedIndex(app).byKey.get(key);
        if (existing) {
            const next = postedDate || parsed.date;
            if (existing.postedDate !== next) {
                existing.postedDate = next;
                await pgPatch(app, `${BASE_PATH}/${existing.id}`, { postedDate: next });
            }
        } else {
            const found = findGenerated(app, parsed, key);
            const built = found && postedRecordFromTx(found.legacy, found.tx, parsed, {
                clearedAt: opts.pending?.clearedAt || new Date().toISOString(),
                postedDate: postedDate || null
            });
            if (!built || built.status !== 'ok') {
                if (pending?.get(key) === opts.pending) {
                    const entry = { clearedAt: opts.pending.clearedAt };
                    if (postedDate) entry.postedDate = postedDate;
                    app.ledgerClearedTransactions[key] = entry;
                    pgPut(app, `/api/ledger-cleared/${key}`, entry);
                }
                ok = true; // kept as a legacy key (or superseded by a newer call)
                return;
            }
            if (!(await pgCreate(app, COLLECTION, BASE_PATH, built.row))) return;
        }
        ok = true;
        if (opts.legacy && getPostedIndex(app).byKey.has(key) && (app.ledgerClearedTransactions || {})[key]) {
            delete app.ledgerClearedTransactions[key];
            await pgDelete(app, `/api/ledger-cleared/${key}`);
        }
    } finally {
        if (pending && opts.pending && pending.get(key) === opts.pending) pending.delete(key);
        // The create failed (pgCreate already showed the sync banner): the box
        // the user just ticked must go back to unticked.
        // At most once per key per 30 s: a render can re-clear the same key (the
        // legacy paid-month migration), and a server that keeps refusing it must
        // not turn that into a render loop.
        if (!ok) {
            const last = app._postedFailRefresh || (app._postedFailRefresh = new Map());
            const now = Date.now();
            if (now - (last.get(key) || 0) > 30000) {
                last.set(key, now);
                app.refreshCurrentPageData?.();
            }
        }
    }
}

// Call after a Cleared mark changed for `key`. `postedDate` (YYYY-MM-DD) is
// the day the row really posted, or null for its scheduled date. `opts` (a
// clear only): `pending` is the in-memory mark to release once the row is
// saved, `legacy` says a persisted legacy key exists to drop.
export function syncPostedForKey(app, key, cleared, postedDate = null, opts = {}) {
    const parsed = parseLedgerKey(key);
    if (!parsed) return;
    if (cleared) {
        enqueue(app, key, () => postOrUpdate(app, key, parsed, postedDate, opts));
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
        const again = (app._pendingCleared instanceof Map && app._pendingCleared.has(key)) || (app.ledgerClearedTransactions || {})[key];
        if (late && !again) {
            removeFromApp(app, late);
            await pgDelete(app, `${BASE_PATH}/${late.id}`);
        }
    });
}

// #813: the user confirmed an auto-posted row. The flag clears at once and one
// PATCH follows; if the save fails the flag goes back and the page re-renders
// (pgPatch has already shown the sync banner). A row that is not auto-posted,
// or no row at all, does nothing.
export function confirmAutoPosted(app, key) {
    if (!parseLedgerKey(key)) return;
    const row = getPostedIndex(app).byKey.get(key);
    if (!row || row.autoPosted !== true) return;
    row.autoPosted = false;
    enqueue(app, key, async () => {
        const saved = await pgPatch(app, `${BASE_PATH}/${row.id}`, { autoPosted: false });
        if (!saved) {
            row.autoPosted = true;
            app.refreshCurrentPageData?.();
        }
    });
}

// Call after an amount override was set (or cleared back to `amount`) for `key`:
// the posted row holds the actual amount, so it follows.
// #932: a posted row's own tags, so a cleared bank row can be tagged. Set in
// memory at once (the Ledger redraws from it) and written in key order.
export function syncPostedTags(app, key, tags) {
    const row = getPostedIndex(app).byKey.get(key);
    if (!row) return false;
    const next = sanitizeTags(tags);
    const before = Array.isArray(row.tags) ? row.tags : [];
    if (before.length === next.length && before.every((tag, i) => tag === next[i])) return false;
    row.tags = next;
    enqueue(app, key, async () => {
        const current = getPostedIndex(app).byKey.get(key);
        if (current) await pgPatch(app, `${BASE_PATH}/${current.id}`, { tags: current.tags || [] });
    });
    return true;
}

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
