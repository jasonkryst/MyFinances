// The figures behind GET /api/summary (#942), for dashboards beside the app.
// Pure and DOM-free (the server runs it): never import ui.js, settings.js,
// storage.js or any other DOM/network module from here. Every figure comes from
// the function the app itself uses; docs/integrations.md says what each means.
import { buildProjectedAccountTransactions } from './projectionCore.js';
import { getEffectiveAmount, isCleared } from './ledgerStateCore.js';
import { computeSnapshotMetrics } from './netWorthCore.js';
import { computeBalanceToday, isBillTransaction } from './notificationsCore.js';
import { computeDebtFree } from './debtFreeDate.js';
import { withProjectionCache } from './projectionCache.js';
import { computeNetIncomeAmount, dateToISO, getNextIncomePayDates } from './utils.js';

export const SUMMARY_FIELDS = Object.freeze(['asOf', 'netWorth', 'liquid', 'totalDebt', 'debtFreeDate', 'nextBill',
    'nextPayday', 'projectedLowBalance', 'unreadNotifications', 'accounts']);
export const LOW_BALANCE_DAYS = 30;
// A year and a month, so the next yearly bill is always found.
const BILL_MONTHS = 13;
const NOT_LIQUID_TYPES = ['Credit Card', 'Loan', 'Retirement', 'Investment'];

const round2 = n => Math.round(n * 100) / 100;

// The fields named by ?fields=, every field when it is absent, or null when it
// is not a comma-separated list of known names.
export function parseSummaryFields(raw) {
    if (raw === undefined) return [...SUMMARY_FIELDS];
    if (typeof raw !== 'string') return null;
    const names = raw.split(',').map(s => s.trim());
    return names.every(n => SUMMARY_FIELDS.includes(n)) ? [...new Set(names)] : null;
}

// Health's total: a 401(k) loan is owed to yourself, so it is not debt.
function totalDebt(app) {
    return round2((app.debts || []).filter(d => !d.archived && d.debtType !== 'retirementLoan')
        .reduce((sum, d) => sum + (Number(d.debtType === 'fixedAmount' ? d.fixedAmount : d.accountBalance) || 0), 0));
}

// The next bill due today or later that is not Cleared. A $0 one is nothing to pay.
function nextBill(app, accountMap, todayIso) {
    let next = null;
    for (const { txs } of Object.values(accountMap)) {
        for (const tx of txs) {
            const date = dateToISO(tx.scheduledDate || tx.date);
            if (date < todayIso || (next && date >= next.date)) continue;
            if (!isBillTransaction(app, tx) || isCleared(app, tx.transactionId)) continue;
            const amount = round2(Math.abs(getEffectiveAmount(app, tx)));
            if (amount > 0) next = { name: tx.name, date, amount };
        }
    }
    return next;
}

// The next pay date, with the take-home pay of every income paid on it.
function nextPayday(app, now) {
    let next = null;
    for (const income of app.incomes || []) {
        const [payDate] = getNextIncomePayDates(income, 1, now);
        if (!payDate) continue;
        const date = dateToISO(payDate);
        const amount = computeNetIncomeAmount(income, date);
        if (!next || date < next.date) next = { date, amount };
        else if (date === next.date) next.amount += amount;
    }
    return next && { ...next, amount: round2(next.amount) };
}

// The lowest balance any one account reaches from today through LOW_BALANCE_DAYS
// days ahead. An account with no activity in that time is left out: one kept at
// $0 would always be the lowest.
function projectedLow(app, accounts, accountMap, now) {
    const todayIso = dateToISO(now);
    const lastIso = dateToISO(new Date(now.getFullYear(), now.getMonth(), now.getDate() + LOW_BALANCE_DAYS));
    let low = null;
    for (const account of accounts) {
        const txs = accountMap[account.id]?.txs || [];
        const ahead = txs.filter(tx => dateToISO(tx.date) > todayIso && dateToISO(tx.date) <= lastIso);
        if (!ahead.some(tx => getEffectiveAmount(app, tx) !== 0)) continue;
        let balance = computeBalanceToday(app, account, txs, now);
        const consider = date => {
            const amount = round2(balance);
            if (!low || amount < low.amount) low = { account: account.name, date, amount };
        };
        consider(todayIso);
        for (const tx of ahead) {
            balance += getEffectiveAmount(app, tx);
            consider(dateToISO(tx.date));
        }
    }
    return low;
}

/**
 * Every summary figure for `app` (the shape loadUserState builds) at `now`.
 * A figure with nothing to show is null.
 */
export function buildSummary(app, now = new Date(), { unreadNotifications = 0 } = {}) {
    return withProjectionCache(app, () => {
        const accountMap = buildProjectedAccountTransactions(app, now.getFullYear(), now.getMonth(), BILL_MONTHS, now);
        const live = (app.accounts || []).filter(a => !a.archived);
        const balances = new Map(live.map(a => [a.id, computeBalanceToday(app, a, accountMap[a.id]?.txs || [], now)]));
        const liquid = live.filter(a => !NOT_LIQUID_TYPES.includes(a.type));
        const { debtFree } = computeDebtFree(app, now);
        return {
            asOf: dateToISO(now),
            netWorth: computeSnapshotMetrics(app, now).netWorth,
            liquid: round2(liquid.reduce((sum, a) => sum + balances.get(a.id), 0)),
            totalDebt: totalDebt(app),
            debtFreeDate: debtFree && debtFree.slice(0, 7),
            nextBill: nextBill(app, accountMap, dateToISO(now)),
            nextPayday: nextPayday(app, now),
            projectedLowBalance: projectedLow(app, liquid, accountMap, now),
            unreadNotifications,
            accounts: live.map(a => ({ id: a.id, name: a.name, type: a.type, balance: balances.get(a.id) }))
        };
    });
}
