// Net-worth snapshot metrics (#579). Pure and DOM-free: the browser's
// captureNetWorthSnapshot() (reportsNetWorth.js) and the server's monthly
// snapshot job (server/src/jobs/netWorthSnapshot.js) both call these, so an
// automatic snapshot taken by the server has exactly the values the app
// would have stored for the same data on the same day.

import { isTransferLegTx } from './utils.js';
import { isRetirementLoanTx } from './retirementLoan.js';
import { computeAccountBalance, getLedgerTransactionsForMonth } from './projectionCore.js';

export function computeSnapshotMetrics(app, snapshotDate = new Date()) {
    const year = snapshotDate.getFullYear();
    const month = snapshotDate.getMonth();

    let totalAssets = 0;
    const countedAccountIds = new Set();
    for (const account of app.accounts || []) {
        const projected = computeAccountBalance(app, account.id, year, month);
        if (projected > 0) {
            totalAssets += projected;
            countedAccountIds.add(String(account.id));
        }
    }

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

    const txs = getLedgerTransactionsForMonth(app, year, month);
    let debtPaymentMade = 0;
    let incomeReceived = 0;
    let loanDeductions = 0;
    for (const tx of txs) {
        if (tx.type === 'debt') {
            // Only cash that left an account counted in assets can be added back.
            if (isRetirementLoanTx(app, tx) && tx.accountId !== null && countedAccountIds.has(String(tx.accountId))) {
                loanDeductions += Math.abs(tx.amount || 0);
            }
            debtPaymentMade += Math.abs(tx.amount || 0);
            continue;
        }
        if (isTransferLegTx(tx)) continue; // #566
        if (tx.type === 'income' || tx.type === 'bonus' || tx.type === 'interest' || (tx.type === 'recurring' && tx.amount > 0) || (tx.type === 'manual' && tx.amount > 0)) {
            incomeReceived += Math.abs(tx.amount || 0);
        }
    }

    // A 401(k) loan is owed to yourself: its payroll deductions restore your own
    // plan balance, so the cash they took out of the account is added back and
    // net worth is the same with and without the loan. A deduction posted to an
    // unlinked account, or to one not counted in assets (balance <= 0), never
    // reduced assets, so it is not added back.
    totalAssets += loanDeductions;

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
