// Net-worth snapshot metrics (#579). Pure and DOM-free: the browser's
// captureNetWorthSnapshot() (reportsNetWorth.js) and the server's monthly
// snapshot job (server/src/jobs/netWorthSnapshot.js) both call these, so an
// automatic snapshot taken by the server has exactly the values the app
// would have stored for the same data on the same day.

import { isTransferLegTx } from './utils.js';
import { isRetirementLoanTx } from './retirementLoan.js';
import { computeAccountBalance, getLedgerTransactionsForMonth } from './projectionCore.js';

// The one asset total behind net worth (Reports' snapshot and Health's live net
// worth and debt-to-asset ratio): every account whose projected balance for the
// month is above zero, plus the 401(k) loan payroll deductions that left a
// COUNTED account that month. A 401(k) loan is owed to yourself, so its
// deductions restore your own plan balance and net worth is the same with and
// without the loan; a deduction posted to an unlinked account, or to one not
// counted (balance <= 0), never reduced assets, so it is not added back.
// `balanceOf(accountId)` defaults to the pure projection (Health passes the
// app's cached one); `txs` are the month's Ledger rows when the caller already
// has them. Returns { totalAssets (unrounded), countedAccountIds }.
export function computeNetWorthAssetsDetail(app, year, month, { balanceOf, txs } = {}) {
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
    // The ledger is only needed for the loan add-back: skip it when there is no loan.
    if (!(app.debts || []).some(d => d && d.debtType === 'retirementLoan')) return { totalAssets, countedAccountIds };
    const rows = txs || getLedgerTransactionsForMonth(app, year, month);
    for (const tx of rows) {
        if (isRetirementLoanTx(app, tx) && tx.accountId !== null && countedAccountIds.has(String(tx.accountId))) {
            totalAssets += Math.abs(tx.amount || 0);
        }
    }
    return { totalAssets, countedAccountIds };
}

export function computeNetWorthAssets(app, year, month, options) {
    return computeNetWorthAssetsDetail(app, year, month, options).totalAssets;
}

export function computeSnapshotMetrics(app, snapshotDate = new Date()) {
    const year = snapshotDate.getFullYear();
    const month = snapshotDate.getMonth();

    const txs = getLedgerTransactionsForMonth(app, year, month);
    // Assets include the loan add-back (see computeNetWorthAssetsDetail).
    const { totalAssets } = computeNetWorthAssetsDetail(app, year, month, { txs });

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
        incomeReceived: parseFloat(incomeReceived.toFixed(2))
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
