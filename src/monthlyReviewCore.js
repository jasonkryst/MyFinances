// #938: the monthly review. Pure, like yearReviewCore.js: the Reports page and
// the server's monthly email build the same plain input (each from its own copy
// of the user's data) and get the same figures from here.
//
// Spending is the Spending report's (spendingCore.js: transfer legs skipped,
// manual outflows are expenses, splits read per split). Amounts are rounded to
// the cent. Dates are local YYYY-MM-DD strings (a Date is accepted where
// Ledger rows carry one).
import { spendingPartsForTx } from './spendingCore.js';
import { getSinkingAlertState } from './sinkingFundSchedule.js';

export const REVIEW_AVG_MONTHS = 3;
export const UNCLEARED_AFTER_DAYS = 7;
export const STALE_ACCOUNT_DAYS = 30;
export const COMING_UP_COUNT = 5;
export const CHANGE_MIN_AMOUNT = 100;
export const CHANGE_MIN_PCT = 10;
export const MAX_CHANGES = 3;

const DAY_MS = 86400000;
const cents = n => Math.round(n * 100) / 100;
const pad = n => String(n).padStart(2, '0');
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const list = v => (Array.isArray(v) ? v : []);
const finite = v => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

function isoOf(value) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) {
        return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
    }
    return typeof value === 'string' && ISO_RE.test(value.slice(0, 10)) ? value.slice(0, 10) : null;
}

function dayNumber(iso) {
    const m = ISO_RE.exec(iso);
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / DAY_MS : null;
}

function isoMinusDays(iso, days) {
    const d = new Date((dayNumber(iso) - days) * DAY_MS);
    return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function monthBounds(year, month) {
    const last = new Date(year, month + 1, 0).getDate();
    return { startIso: `${year}-${pad(month + 1)}-01`, endIso: `${year}-${pad(month + 1)}-${pad(last)}` };
}

// The month a review on `todayIso` looks back at: the one before.
export function reviewMonthOf(todayIso) {
    const m = typeof todayIso === 'string' ? ISO_RE.exec(todayIso) : null;
    if (!m) return null;
    const index = Number(m[1]) * 12 + Number(m[2]) - 2;
    return { year: Math.floor(index / 12), month: index % 12 };
}

// Income (net, from computeMonthlyIncomeForMonth), spending and its categories.
export function monthSummary(tx, netIncome) {
    const income = finite(netIncome) > 0 ? cents(netIncome) : 0;
    const byCategory = {};
    let spending = 0;
    for (const row of list(tx)) {
        if (!row) continue;
        for (const { category, total } of spendingPartsForTx(row)) {
            byCategory[category] = cents((byCategory[category] || 0) + total);
            spending += total;
        }
    }
    spending = cents(spending);
    return { income, spending, net: cents(income - spending), byCategory };
}

// months: [{ year, month, tx, netIncome, savingsRatePct }], the reviewed month
// first, then up to REVIEW_AVG_MONTHS before it (newest first).
export function headline(months) {
    const all = list(months).filter(Boolean);
    if (!all.length) return null;
    const summaries = all.map(m => ({ ...monthSummary(m.tx, m.netIncome), rate: finite(m.savingsRatePct) }));
    const [cur, ...prior] = summaries;
    const before = prior.slice(0, REVIEW_AVG_MONTHS);
    const avg = pick => (before.length ? cents(before.reduce((s, m) => s + pick(m), 0) / before.length) : null);
    return {
        income: { value: cur.income, avg: avg(m => m.income) },
        spending: { value: cur.spending, avg: avg(m => m.spending) },
        net: { value: cur.net, avg: avg(m => m.net) },
        savingsRate: { value: cents(cur.rate), avg: avg(m => m.rate) }
    };
}

// The change over the month from net-worth snapshots: the newest snapshot in
// the month against the newest before it. Split into debt paid down (fall in
// liabilities), savings added (from the spending rule's Savings & debt group,
// debt payments excluded) and the rest (market and value changes). null
// without a snapshot on both sides.
export function netWorthChange({ year, month, snapshots, savingsAdded } = {}) {
    const { startIso, endIso } = monthBounds(year, month);
    let start = null;
    let end = null;
    for (const s of list(snapshots)) {
        const date = s && isoOf(s.date);
        if (!date) continue;
        if (date < startIso) { if (!start || date > start.date) start = { ...s, date }; }
        else if (date <= endIso) { if (!end || date > end.date) end = { ...s, date }; }
    }
    if (!start || !end) return null;
    const change = cents(finite(end.netWorth) - finite(start.netWorth));
    const debtPaidDown = cents(finite(start.totalLiabilities) - finite(end.totalLiabilities));
    const saved = cents(finite(savingsAdded));
    return {
        startDate: start.date, endDate: end.date, start: finite(start.netWorth), end: finite(end.netWorth),
        change, debtPaidDown, savingsAdded: saved, other: cents(change - debtPaidDown - saved)
    };
}

// Debt payments in the month, the interest they covered (estimated as one
// month at each debt's current rate: debts [{ id, balance, ratePct }]) and the
// principal (never below 0).
export function debtProgress({ tx, debts } = {}) {
    let paid = 0;
    for (const row of list(tx)) {
        if (row && row.type === 'debt' && finite(row.amount) < 0) paid -= row.amount; // amount-read-ok: a Ledger row (already dated)
    }
    let interest = 0;
    for (const d of list(debts)) {
        if (d) interest += Math.max(0, finite(d.balance)) * Math.max(0, finite(d.ratePct)) / 1200;
    }
    paid = cents(paid);
    interest = cents(interest);
    return { paid, interest, principal: cents(Math.max(0, paid - interest)) };
}

// The categories that moved most against their average over the months before
// (at least CHANGE_MIN_AMOUNT and CHANGE_MIN_PCT of the average), largest first.
export function biggestChanges(months) {
    const all = list(months).filter(Boolean);
    const before = all.slice(1, 1 + REVIEW_AVG_MONTHS);
    if (!all.length || !before.length) return [];
    const cur = monthSummary(all[0].tx, 0).byCategory;
    const prior = before.map(m => monthSummary(m.tx, 0).byCategory);
    const names = new Set([Object.keys(cur), ...prior.map(Object.keys)].flat());
    const out = [];
    for (const category of names) {
        const value = cur[category] || 0;
        const avg = cents(prior.reduce((s, p) => s + (p[category] || 0), 0) / prior.length);
        const change = cents(value - avg);
        if (Math.abs(change) < CHANGE_MIN_AMOUNT) continue;
        if (avg > 0 && (Math.abs(change) * 100) / avg < CHANGE_MIN_PCT) continue;
        out.push({ category, value, avg, change });
    }
    out.sort((a, b) => (Math.abs(b.change) - Math.abs(a.change)) || a.category.localeCompare(b.category));
    return out.slice(0, MAX_CHANGES);
}

// What needs tidying: rows still uncleared UNCLEARED_AFTER_DAYS after their
// date (rows: [{ id, name, date, amount, cleared }]), accounts whose balance
// has not been updated for STALE_ACCOUNT_DAYS (accounts: [{ id, name,
// lastUpdated, archived }]) and sinking funds behind schedule.
export function housekeeping({ todayIso, rows, accounts, sinkingFunds } = {}) {
    const today = isoOf(todayIso);
    if (!today) return { uncleared: [], staleAccounts: [], behindFunds: [], count: 0 };
    const cutoff = isoMinusDays(today, UNCLEARED_AFTER_DAYS);
    const uncleared = list(rows)
        .map(r => (r ? { ...r, date: isoOf(r.date) } : null))
        .filter(r => r && r.date && !r.cleared && r.date <= cutoff)
        .sort((a, b) => a.date.localeCompare(b.date) || String(a.id).localeCompare(String(b.id)));
    const staleAccounts = [];
    for (const a of list(accounts)) {
        if (!a || a.archived) continue;
        const last = isoOf(a.lastUpdated);
        const days = last ? dayNumber(today) - dayNumber(last) : null;
        if (days === null || days >= STALE_ACCOUNT_DAYS) staleAccounts.push({ id: a.id, name: a.name, lastUpdated: last, days });
    }
    staleAccounts.sort((a, b) => (a.days === null ? -1 : b.days === null ? 1 : b.days - a.days));
    const behindFunds = [];
    for (const f of list(sinkingFunds)) {
        const state = getSinkingAlertState(f, today);
        if (state) behindFunds.push({ id: f.id, name: f.name, kind: state.kind, targetDate: state.targetDate });
    }
    return { uncleared, staleAccounts, behindFunds, count: uncleared.length + staleAccounts.length + behindFunds.length };
}

// Next month's largest outflows (transfers between your accounts left out).
export function comingUp(tx) {
    return list(tx)
        .filter(r => r && finite(r.amount) < 0 && r.type !== 'transfer' && r.isTransferLeg !== true)
        .map(r => ({ name: r.name, date: isoOf(r.date), amount: cents(-r.amount), type: r.type }))
        .sort((a, b) => (b.amount - a.amount) || String(a.date).localeCompare(String(b.date)))
        .slice(0, COMING_UP_COUNT);
}

// Category budget rows (computeCategoryBudgets) that went over, worst first.
export function budgetsOver(rows) {
    return list(rows)
        .filter(r => r && r.over)
        .map(r => ({ category: r.category, budget: finite(r.available), actual: finite(r.actual), over: cents(finite(r.actual) - finite(r.available)) }))
        .sort((a, b) => b.over - a.over);
}

// The whole review from one plain input (see the page and the email job).
export function buildMonthlyReview(input = {}) {
    const { year, month, todayIso } = input;
    return {
        year, month,
        headline: headline(input.months),
        netWorth: netWorthChange({ year, month, snapshots: input.snapshots, savingsAdded: input.savingsAdded }),
        debt: debtProgress({ tx: list(input.months)[0]?.tx, debts: input.debts }),
        changes: biggestChanges(input.months),
        budgetsOver: budgetsOver(input.budgetRows),
        housekeeping: housekeeping({ todayIso, rows: input.rows, accounts: input.accounts, sinkingFunds: input.sinkingFunds }),
        comingUp: comingUp(input.nextTx)
    };
}

// What the monthly email carries (owner decision, #938): the headline figures
// and counts only; never a name or a per-account balance.
export function emailSummary(review) {
    const h = review?.headline;
    return {
        year: review?.year, month: review?.month,
        income: h ? h.income.value : 0,
        spending: h ? h.spending.value : 0,
        net: h ? h.net.value : 0,
        savingsRatePct: h ? h.savingsRate.value : 0,
        netWorthChange: review?.netWorth ? review.netWorth.change : null,
        housekeepingCount: review?.housekeeping ? review.housekeeping.count : 0
    };
}
