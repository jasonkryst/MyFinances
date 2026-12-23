// #938: the monthly review's input, built from a user's state. Pure and
// server-safe (the same contract as projectionCore.js: never import ui.js,
// postgresSync.js, settings.js, storage.js or any DOM/network module), so the
// Reports page and the server's monthly email compute the same review from
// the same data. The page adds what only the browser has (budget rows and
// the forecast's lowest balance) through `extras`.
import { getLedgerTransactionsForMonth, makeLedgerTransactionId } from './projectionCore.js';
import { isCleared } from './ledgerStateCore.js';
import { getDebtRateOn } from './promoApr.js';
import { computeMonthlyIncomeForMonth, computeSavingsRate, dateToISO } from './utils.js';
import { classifySpending } from './spendingRuleCore.js';
import { groupsFromSettings } from './settingsSchema.js';
import { REVIEW_AVG_MONTHS, reviewMonthOf, buildMonthlyReview, emailSummary } from './monthlyReviewCore.js';

export const HOUSEKEEPING_MONTHS = 3;
// The notification goes out from the 2nd (the 1st's rows have posted) to the
// 7th: a server that was down on the 2nd still sends it, and one that comes
// back mid-month does not send a stale review.
export const REVIEW_SEND_FIRST_DAY = 2;
export const REVIEW_SEND_LAST_DAY = 7;

const monthKey = (y, m) => y * 12 + m;

// The newest of the account's own update time and its balance history.
export function accountLastUpdated(account, balanceHistory) {
    let last = typeof account?.updatedAt === 'string' ? account.updatedAt.slice(0, 10) : null;
    for (const e of Array.isArray(balanceHistory) ? balanceHistory : []) {
        if (e && e.accountId === account.id && typeof e.date === 'string' && (!last || e.date.slice(0, 10) > last)) last = e.date.slice(0, 10);
    }
    return last;
}

// Savings & debt that is not a debt payment (#940's classifier): money that
// went into savings, a sinking fund or a savings account.
export function savingsAddedIn(app, tx) {
    return classifySpending(tx, {
        accounts: app.accounts, debts: app.debts, incomes: app.incomes, categoryGroups: groupsFromSettings(app.settings)
    })
        .filter(r => r.group === 'savings' && r.category !== 'Debt Payments')
        .reduce((s, r) => s + r.amount, 0);
}

export function buildReviewInputFromState(app, year, month, today = new Date(), extras = {}) {
    const todayIso = dateToISO(today);
    const months = [];
    for (let i = 0; i <= REVIEW_AVG_MONTHS; i++) {
        const d = new Date(year, month - i, 1);
        const y = d.getFullYear();
        const m = d.getMonth();
        months.push({
            year: y, month: m,
            tx: getLedgerTransactionsForMonth(app, y, m),
            netIncome: computeMonthlyIncomeForMonth(app.incomes, app.bonuses, y, m).monthlyTotal,
            savingsRatePct: computeSavingsRate(app, y, m).pct
        });
    }
    // Rows to clear: the reviewed month through today, but never more than
    // the last HOUSEKEEPING_MONTHS (housekeeping is about now; an old month
    // would otherwise rebuild every Ledger month since).
    const rows = [];
    const nowKey = monthKey(today.getFullYear(), today.getMonth());
    for (let k = Math.max(monthKey(year, month), nowKey - (HOUSEKEEPING_MONTHS - 1)); k <= nowKey; k++) {
        const y = Math.floor(k / 12);
        const m = k % 12;
        const tx = k === monthKey(year, month) ? months[0].tx : getLedgerTransactionsForMonth(app, y, m);
        for (const row of tx) {
            const id = makeLedgerTransactionId(row);
            rows.push({ id, name: row.name, date: row.date, amount: row.amount, type: row.type, accountId: row.accountId, cleared: isCleared(app, id) }); // amount-read-ok: a Ledger row (already dated)
        }
    }
    const next = new Date(year, month + 1, 1);
    return {
        year, month, todayIso, months,
        snapshots: app.monthlySnapshots || [],
        savingsAdded: savingsAddedIn(app, months[0].tx),
        debts: (app.debts || []).filter(d => d && !d.archived)
            .map(d => ({ id: d.id, balance: Number(d.accountBalance) || 0, ratePct: getDebtRateOn(d, todayIso) })),
        budgetRows: extras.budgetRows || [],
        rows,
        accounts: (app.accounts || []).map(a => ({ id: a.id, name: a.name, archived: !!a.archived, lastUpdated: accountLastUpdated(a, app.balanceHistory) })),
        sinkingFunds: app.sinkingFunds || [],
        nextTx: getLedgerTransactionsForMonth(app, next.getFullYear(), next.getMonth()),
        lowestNext: extras.lowestNext ?? null
    };
}

// The dedupe key of the review due at `now`, or null outside the send window.
export function monthlyReviewKeyFor(now = new Date()) {
    const day = now instanceof Date ? now.getDate() : NaN;
    if (!(day >= REVIEW_SEND_FIRST_DAY && day <= REVIEW_SEND_LAST_DAY)) return null;
    const { year, month } = reviewMonthOf(dateToISO(now));
    return `monthlyReview|${year}-${String(month + 1).padStart(2, '0')}`;
}

// The monthlyReview notification (#938): one per user and month, keyed
// monthlyReview|YYYY-MM (the server's unique dedupe key), carrying only
// emailSummary's figures: never a name or a per-account balance. A month with
// no income, no spending and no net worth figure sends nothing.
export function monthlyReviewEvents(app, now = new Date()) {
    const dedupeKey = monthlyReviewKeyFor(now);
    if (!dedupeKey) return [];
    const { year, month } = reviewMonthOf(dateToISO(now));
    const summary = emailSummary(buildMonthlyReview(buildReviewInputFromState(app, year, month, now)));
    if (!summary.income && !summary.spending && summary.netWorthChange === null) return [];
    return [{
        type: 'monthlyReview',
        dedupeKey,
        episodeKey: null,
        params: summary
    }];
}
