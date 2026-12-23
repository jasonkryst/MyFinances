// Net-worth snapshot metrics (#579). Pure and DOM-free: the browser's
// captureNetWorthSnapshot() (reportsNetWorth.js) and the server's monthly
// snapshot job (server/src/jobs/netWorthSnapshot.js) both call these, so an
// automatic snapshot taken by the server has exactly the values the app
// would have stored for the same data on the same day.

import { isTransferLegTx } from './utils.js';
import { isRetirementLoanTx } from './retirementLoan.js';
import { computeAccountBalance, getLedgerTransactionsForMonth } from './projectionCore.js';

// ── Physical assets (#936) ───────────────────────────────────────────────────
// A home, a vehicle, land or valuables: a collection apart from accounts, so no
// cash figure (Ledger, Forecast, Surplus, transfers) ever reads it. Its value on
// a date starts from the latest value the user entered on or before that date
// (the earliest one, held flat, for an earlier date) and follows the model.

const DAY_MS = 86400000;

function isoDayNumber(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY_MS : null;
}

function cents(n) {
    return Math.round(n * 100) / 100;
}

// The entered values, oldest first: the history plus the current pair.
function assetAnchors(asset) {
    const out = [];
    for (const e of Array.isArray(asset.valueHistory) ? asset.valueHistory : []) {
        const day = isoDayNumber(e?.date);
        const value = Number(e?.value);
        if (day !== null && Number.isFinite(value)) out.push({ day, value });
    }
    const day = isoDayNumber(asset.valueAsOf);
    const value = Number(asset.value);
    if (day !== null && Number.isFinite(value)) out.push({ day, value });
    return out.sort((a, b) => a.day - b.day);
}

export function assetValueOn(asset, isoDate) {
    if (!asset) return 0;
    const day = isoDayNumber(isoDate);
    if (day === null) return 0;
    const sold = isoDayNumber(asset.soldOn);
    if (sold !== null && sold <= day) return 0;
    const bought = isoDayNumber(asset.purchaseDate);
    if (bought !== null && day < bought) return 0;
    const anchors = assetAnchors(asset);
    if (anchors.length === 0) return 0;
    let anchor = anchors[0];
    for (const a of anchors) if (a.day <= day) anchor = a;
    const years = Math.max(0, day - anchor.day) / 365;
    const rate = Math.max(0, Number(asset.annualRatePct) || 0) / 100;
    let value = anchor.value;
    if (asset.valueModel === 'appreciate') value = anchor.value * Math.pow(1 + rate, years);
    else if (asset.valueModel === 'depreciate') {
        const floor = Math.max(0, Number(asset.salvageValue) || 0);
        value = Math.max(Math.min(floor, anchor.value), anchor.value * Math.pow(1 - Math.min(rate, 1), years));
    }
    return Math.max(0, cents(value));
}

// The debt ids each asset may count: a debt linked to more than one asset
// counts only in one, so equity never counts a loan twice: an asset still held
// on `isoDate` before one sold by then (a sale frees its loans for the next
// home or car), then the lowest id.
function linkOwners(assets, isoDate) {
    const owner = new Map();
    const soldBy = a => !!(isoDate && a.soldOn && a.soldOn <= isoDate);
    const byId = [...(assets || [])].filter(Boolean)
        .sort((a, b) => (soldBy(a) - soldBy(b)) || (Number(a.id) - Number(b.id)));
    for (const a of byId) {
        for (const id of Array.isArray(a.linkedDebtIds) ? a.linkedDebtIds : []) {
            if (!owner.has(String(id))) owner.set(String(id), String(a.id));
        }
    }
    return owner;
}

function debtOwedBalance(debt) {
    const bal = debt.debtType === 'fixedAmount' ? Number(debt.fixedAmount) : Number(debt.accountBalance);
    return Math.max(0, Number.isFinite(bal) ? bal : 0);
}

export function assetLinkedBalance(app, asset, isoDate = null) {
    if (!asset) return 0;
    const owner = linkOwners(app.assets, isoDate);
    const debtsById = new Map((app.debts || []).map(d => [String(d.id), d]));
    let total = 0;
    for (const id of Array.isArray(asset.linkedDebtIds) ? asset.linkedDebtIds : []) {
        if (owner.has(String(id)) && owner.get(String(id)) !== String(asset.id)) continue;
        const debt = debtsById.get(String(id));
        if (!debt || debt.archived || debt.debtType === 'retirementLoan') continue;
        total += debtOwedBalance(debt);
    }
    return cents(total);
}

export function assetEquity(app, asset, isoDate) {
    const value = assetValueOn(asset, isoDate);
    const linkedBalance = assetLinkedBalance(app, asset, isoDate);
    return {
        value,
        linkedBalance,
        equity: cents(value - linkedBalance),
        ltv: value > 0 ? linkedBalance / value : null
    };
}

export function computePropertyAssets(app, isoDate) {
    let total = 0;
    for (const asset of app.assets || []) total += assetValueOn(asset, isoDate);
    return cents(total);
}

// The linked loans of the assets held on that date. FIRE progress leaves out
// a held asset and its loan together (a home you live in does not fund
// retirement; its mortgage is not counted against you either).
export function computeLinkedBalanceOfHeld(app, isoDate) {
    let total = 0;
    for (const asset of app.assets || []) {
        if (assetValueOn(asset, isoDate) > 0) total += assetLinkedBalance(app, asset, isoDate);
    }
    return cents(total);
}

// The day a month's property value is taken on: its last day, or today for
// the current month.
export function monthValueDate(year, month, now = new Date()) {
    const pad = n => String(n).padStart(2, '0');
    if (year === now.getFullYear() && month === now.getMonth()) {
        return `${year}-${pad(month + 1)}-${pad(now.getDate())}`;
    }
    const last = new Date(year, month + 1, 0).getDate();
    return `${year}-${pad(month + 1)}-${pad(last)}`;
}

// The one asset total behind net worth (Reports' snapshot and Health's live net
// worth and debt-to-asset ratio): every account whose projected balance for the
// month is above zero, plus the 401(k) loan payroll deductions that left a
// COUNTED account that month. A 401(k) loan is owed to yourself, so its
// deductions restore your own plan balance and net worth is the same with and
// without the loan; a deduction posted to an unlinked account, or to one not
// counted (balance <= 0), never reduced assets, so it is not added back.
// `balanceOf(accountId)` defaults to the pure projection (Health passes the
// app's cached one); `txs` are the month's Ledger rows when the caller already
// has them. Property (#936) is valued on the month's value date (`now` for
// the current month) and included. Returns { totalAssets (unrounded),
// countedAccountIds, propertyAssets }.
export function computeNetWorthAssetsDetail(app, year, month, { balanceOf, txs, now } = {}) {
    const balance = balanceOf || ((id) => computeAccountBalance(app, id, year, month));
    let totalAssets = 0;
    const countedAccountIds = new Set();
    for (const account of app.accounts || []) {
        const projected = balance(account.id);
        if (projected > 0) {
            totalAssets += projected;
            countedAccountIds.add(String(account.id));
        }
    }
    const propertyAssets = computePropertyAssets(app, monthValueDate(year, month, now || new Date()));
    totalAssets += propertyAssets;
    // The ledger is only needed for the loan add-back: skip it when there is no loan.
    if (!(app.debts || []).some(d => d && d.debtType === 'retirementLoan')) return { totalAssets, countedAccountIds, propertyAssets };
    const rows = txs || getLedgerTransactionsForMonth(app, year, month);
    for (const tx of rows) {
        if (isRetirementLoanTx(app, tx) && tx.accountId !== null && countedAccountIds.has(String(tx.accountId))) {
            totalAssets += Math.abs(tx.amount || 0);
        }
    }
    return { totalAssets, countedAccountIds, propertyAssets };
}

export function computeNetWorthAssets(app, year, month, options) {
    return computeNetWorthAssetsDetail(app, year, month, options).totalAssets;
}

export function computeSnapshotMetrics(app, snapshotDate = new Date()) {
    const year = snapshotDate.getFullYear();
    const month = snapshotDate.getMonth();

    const txs = getLedgerTransactionsForMonth(app, year, month);
    // Assets include the loan add-back (see computeNetWorthAssetsDetail).
    const { totalAssets, propertyAssets } = computeNetWorthAssetsDetail(app, year, month, { txs, now: snapshotDate });

    let totalLiabilities = 0;
    for (const debt of app.debts || []) {
        // A 401(k) loan is owed to yourself: the liability cancels against the
        // plan balance (entered as the statement balance, which excludes it).
        if (debt.debtType === 'retirementLoan') continue;
        if (debt.debtType === 'fixedAmount') {
            totalLiabilities += Math.max(0, Number(debt.fixedAmount) || 0);
            continue;
        }
        totalLiabilities += Math.max(0, Number(debt.accountBalance) || 0);
    }

    let debtPaymentMade = 0;
    let incomeReceived = 0;
    for (const tx of txs) {
        if (tx.type === 'debt') {
            debtPaymentMade += Math.abs(tx.amount || 0);
            continue;
        }
        if (isTransferLegTx(tx)) continue; // #566
        if (tx.type === 'income' || tx.type === 'bonus' || tx.type === 'interest' || (tx.type === 'recurring' && tx.amount > 0) || (tx.type === 'manual' && tx.amount > 0)) {
            incomeReceived += Math.abs(tx.amount || 0);
        }
    }

    return {
        totalAssets: parseFloat(totalAssets.toFixed(2)),
        totalLiabilities: parseFloat(totalLiabilities.toFixed(2)),
        netWorth: parseFloat((totalAssets - totalLiabilities).toFixed(2)),
        debtPaymentMade: parseFloat(debtPaymentMade.toFixed(2)),
        incomeReceived: parseFloat(incomeReceived.toFixed(2)),
        // null until the user has any property: "not tracked yet", so a home
        // added later is overlaid on it for display (withSnapshotProperty).
        propertyAssets: (app.assets || []).length ? parseFloat(propertyAssets.toFixed(2)) : null
    };
}

// The snapshot record stored for `now`: metrics for now's (local) month, the
// date as the app has always written it (the ISO calendar date), and the source.
export function buildNetWorthSnapshot(app, now = new Date(), source = 'auto') {
    return {
        date: now.toISOString().slice(0, 10),
        ...computeSnapshotMetrics(app, now),
        source: source === 'manual' ? 'manual' : 'auto'
    };
}

// 'YYYY-MM' of a Date in local time.
export function snapshotMonthKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

// True when `snapshots` already holds one dated in `now`'s local month. The
// automatic captures (the app on load, the server job) skip such a month.
export function hasSnapshotInMonth(snapshots, now = new Date()) {
    const monthKey = snapshotMonthKey(now);
    return (Array.isArray(snapshots) ? snapshots : []).some(s => String(s?.date || '').slice(0, 7) === monthKey);
}
