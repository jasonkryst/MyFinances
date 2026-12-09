// Bank CSV import (#269, #814): the import plan. Pure: the server runs it over a
// user's loaded state and stores what it returns (nothing here writes), and it
// imports no DOM, network, ui.js, postgresSync.js or settings.js module. The
// server runs it for the preview and again for the real import, so the browser
// never decides a match.
//
// For one account and a list of bank rows it decides, per row:
//   duplicate  its fingerprint was imported before: skipped, counted
//   excluded   the owner unticked it in the preview
//   matched    exactly one projected, unposted occurrence fits: posted at the
//              bank's date with bankRef set
//   review     needs the owner: more than one fit, another row wants the same
//              occurrence, or the occurrence is one leg of a transfer (posting
//              one leg alone would unbalance the pair). What happens is the
//              owner's decision for that row: 'new' (a new transaction),
//              'dismiss' (never offered again), { link: key } (post that
//              scheduled item, which must be one of the row's own candidates and
//              not a transfer leg), or nothing / 'skip' (left for later)
//   new        fits nothing: a manual transaction with a generic name

import { buildProjectedAccountTransactions } from './projectionCore.js';
import { parseLedgerKey, getPostedIndex } from './postedTransactions.js';
import { postedRecordFromTx } from './postedBackfill.js';
import { isCleared } from './ledgerStateCore.js';
import { matchBankRows } from './bankMatchCore.js';

// A statement longer than this is refused: the projection is built for the
// whole span, and a multi-year file is almost certainly a wrong export.
export const BANK_IMPORT_MAX_SPAN_MONTHS = 24;

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

function monthIndex(iso) {
    const m = ISO.exec(iso);
    return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null;
}

// rows: [{ date, cents, description?, n? }]; fingerprints[i] belongs to rows[i];
// known: a Set (or a Map of fingerprint -> outcome) of fingerprints already stored
// for this account.
// options: { accountId, excluded: [index], decisions: { [index]: 'new' | 'skip' | 'dismiss' | { link: key } },
//   todayISO, nowISO }. Returns { error } for an unusable request, else
//   { results: [{ index, status, reason?, key?, occurrence?, candidates?, linked?, outcome? }],
//     posted: [row], manual: [{ index, date, cents }], dismiss: [index], counts }.
//   { error: 'link', index } when a chosen link is not one the row could take.
export function planBankImport(app, rows, fingerprints, known, options = {}) {
    const { accountId, excluded = [], decisions = {}, todayISO, nowISO = new Date().toISOString() } = options;
    const list = Array.isArray(rows) ? rows : [];
    if (!(app?.accounts || []).some(a => Number(a.id) === Number(accountId))) return { error: 'account' };
    if (!Array.isArray(fingerprints) || fingerprints.length !== list.length) return { error: 'fingerprints' };
    if (list.some(r => monthIndex(r?.date) === null || !Number.isInteger(r?.cents))) return { error: 'rows' };
    if (!ISO.test(String(todayISO))) return { error: 'today' };

    const skipSet = new Set(excluded.map(Number));
    const results = list.map((_, index) => ({ index, status: 'pending' }));
    const seenInRequest = new Set();
    const live = [];
    list.forEach((row, index) => {
        if (skipSet.has(index)) { results[index].status = 'excluded'; return; }
        if (known.has(fingerprints[index]) || seenInRequest.has(fingerprints[index])) {
            results[index].status = 'duplicate';
            const outcome = typeof known.get === 'function' ? known.get(fingerprints[index]) : undefined;
            if (outcome) results[index].outcome = outcome;
            return;
        }
        seenInRequest.add(fingerprints[index]);
        live.push(index);
    });

    const posted = [];
    const manual = [];
    const dismiss = [];
    if (live.length > 0) {
        const months = live.map(i => monthIndex(list[i].date));
        const first = Math.min(...months) - 1;
        if (Math.max(...months) - Math.min(...months) + 1 > BANK_IMPORT_MAX_SPAN_MONTHS) return { error: 'span' };
        const span = Math.max(...months) - first + 2;

        const occurrences = collectOccurrences(app, accountId, first, span, todayISO, nowISO);
        const matches = matchBankRows(
            live.map(i => ({ id: i, date: list[i].date, cents: list[i].cents })),
            occurrences.map(o => ({ key: o.key, date: o.date, cents: o.cents }))
        );
        const byKey = new Map(occurrences.map(o => [o.key, o]));
        for (const m of matches) {
            const i = m.id;
            const row = list[i];
            const result = results[i];
            if (m.status === 'matched') {
                const occ = byKey.get(m.key);
                if (occ.row.transferGroupId) {
                    markReview(result, 'transfer', [m.key], byKey);
                } else {
                    result.status = 'matched';
                    result.key = m.key;
                    result.occurrence = describe(occ);
                    posted.push({ ...occ.row, postedDate: row.date, bankRef: fingerprints[i], autoPosted: false });
                }
            } else if (m.status === 'ambiguous') {
                markReview(result, 'ambiguous', m.candidates, byKey);
            } else {
                result.status = 'new';
                manual.push({ index: i, date: row.date, cents: row.cents });
            }
        }

        // The owner's decisions on the held rows. Automatic matches are settled first,
        // so a link can never take an occurrence another row already matched.
        const used = new Set(results.filter(r => r.status === 'matched').map(r => r.key));
        for (const result of results) {
            if (result.status !== 'review') continue;
            const row = list[result.index];
            const decision = decisions[result.index];
            if (decision === 'new') {
                manual.push({ index: result.index, date: row.date, cents: row.cents });
            } else if (decision === 'dismiss') {
                result.status = 'dismissed';
                dismiss.push(result.index);
            } else if (decision && typeof decision === 'object') {
                const chosen = result.candidates.find(c => c.key === decision.link);
                const occ = chosen && byKey.get(chosen.key);
                if (!occ || occ.row.transferGroupId || used.has(chosen.key)) return { error: 'link', index: result.index };
                used.add(chosen.key);
                result.status = 'matched';
                result.key = chosen.key;
                result.occurrence = chosen;
                result.linked = true;
                posted.push({ ...occ.row, postedDate: row.date, bankRef: fingerprints[result.index], autoPosted: false });
            }
        }
    }

    const counts = { duplicate: 0, excluded: 0, matched: 0, review: 0, new: 0, dismissed: 0 };
    for (const r of results) counts[r.status]++;
    return { results, posted, manual, dismiss, counts };
}

// What the preview shows for an occurrence: the app's own name for it, never bank text.
function describe(occ) {
    return { key: occ.key, name: occ.row.name, date: occ.date, amount: occ.row.amount }; // amount-read-ok: a posted row, resolved by postedRecordFromTx
}

// A held row waits for the owner's decision (settled after every automatic match).
function markReview(result, reason, candidates, byKey) {
    result.status = 'review';
    result.reason = reason;
    result.candidates = candidates.map(key => describe(byKey.get(key)));
}

// The account's projected occurrences that could still be posted: not already a
// posted row, not Cleared the old way, and buildable as a posted row.
function collectOccurrences(app, accountId, firstMonthIndex, span, todayISO, nowISO) {
    const projection = buildProjectedAccountTransactions(
        app, Math.floor(firstMonthIndex / 12), ((firstMonthIndex % 12) + 12) % 12, span,
        new Date(`${todayISO}T12:00:00`));
    const existing = getPostedIndex(app).byKey;
    const out = [];
    const account = projection[accountId] || projection[String(accountId)];
    for (const tx of account ? account.txs : []) {
        const key = tx.transactionId;
        if (!key || tx.postedRowId != null) continue;
        const parsed = parseLedgerKey(key);
        if (!parsed || Number(parsed.accountId) !== Number(accountId)) continue;
        if (existing.has(key) || isCleared(app, key)) continue;
        const built = postedRecordFromTx(app, tx, parsed, { clearedAt: nowISO, postedDate: null });
        if (built.status !== 'ok') continue;
        out.push({ key, date: parsed.date, cents: Math.round(built.row.amount * 100), row: built.row }); // amount-read-ok: a posted row, resolved by postedRecordFromTx
    }
    return out;
}
