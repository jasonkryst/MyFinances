// Scenarios sandbox (#930). A scenario is a list of adjustments applied to a
// copy of the state; the result runs the same functions Forecast, Plan and
// Reports use. Nothing here writes: no request, no change to `app` (the copy is
// Object.create(app) with deep copies of every collection an adjustment
// touches). Spec: docs/superpowers/specs/2026-12-23-scenarios-design.md.
import { getAccountForecastSeries } from './ledgerTransactions.js';
import { getForecastAssetAccounts } from './forecast.js';
import { buildDebtSchedules } from './committedPlan.js';
import { plannedDebtPayment, isStatementPaid } from './debtPayoffSchedule.js';
import { getDebtRateOn, hasPromo } from './promoApr.js';
import { isRetirementLoan, getLoanMinimumPayment } from './retirementLoan.js';
import { computeNetWorthProjection } from './reportsNetWorth.js';
import { withProjectionCache } from './projectionCache.js';
import { sanitizeRecurringTemplate, sanitizeManualTransaction } from './sanitizers.js';
import { dateToISO, isIncomeEnded } from './utils.js';

export const ADJUSTMENT_KINDS = ['incomeChange', 'newRecurring', 'oneOff', 'debtExtra', 'refinance'];
export const MAX_ADJUSTMENTS = 20;
export const HORIZONS = [12, 24, 60];
export const NET_WORTH_MONTHS = [12, 60];
// How far a debt or a 401(k) loan is followed to find its payoff (50 years).
export const PAYOFF_SEARCH_MONTHS = 600;
const RUNWAY_MONTHS = 60;
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_AMOUNT = 1e9;

const round2 = n => Math.round(n * 100) / 100;
const isIso = s => typeof s === 'string' && ISO_RE.test(s) && !Number.isNaN(new Date(`${s}T00:00:00Z`).getTime());
const amountOk = n => Number.isFinite(n) && Math.abs(n) <= MAX_AMOUNT;
const sameId = (a, b) => String(a) === String(b);

function dayBefore(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return dateToISO(new Date(y, m - 1, d - 1));
}

function lastDayIso(year, month0) {
    return dateToISO(new Date(year, month0 + 1, 0));
}

// Ids for records a scenario adds: negative, so they can never meet a real one.
function nextId(list) {
    return Math.min(0, ...list.map(r => (Number.isFinite(Number(r?.id)) ? Number(r.id) : 0))) - 1;
}

// One adjustment's problem, or null when it can be applied to `app`.
export function adjustmentError(app, adj) {
    if (!adj || !ADJUSTMENT_KINDS.includes(adj.kind)) return 'kind';
    const income = adj.incomeId !== undefined ? (app.incomes || []).find(i => sameId(i.id, adj.incomeId)) : null;
    const debt = adj.debtId !== undefined ? (app.debts || []).find(d => sameId(d.id, adj.debtId) && !d.archived) : null;
    const account = adj.accountId !== undefined ? (app.accounts || []).find(a => sameId(a.id, adj.accountId) && !a.archived) : null;
    switch (adj.kind) {
    case 'incomeChange':
        if (!income) return 'income';
        if (!isIso(adj.from)) return 'date';
        if (adj.ends !== true && !(amountOk(adj.amount) && adj.amount >= 0)) return 'amount';
        return null;
    case 'newRecurring':
        if (!account) return 'account';
        if (!isIso(adj.start) || (adj.end !== undefined && adj.end !== null && (!isIso(adj.end) || adj.end < adj.start))) return 'date';
        if (!(amountOk(adj.amount) && adj.amount > 0)) return 'amount';
        if (!['weekly', 'biweekly', 'monthly', 'yearly'].includes(adj.frequency)) return 'frequency';
        return null;
    case 'oneOff':
        if (!account) return 'account';
        if (!isIso(adj.date)) return 'date';
        if (!(amountOk(adj.amount) && adj.amount !== 0)) return 'amount';
        return null;
    case 'debtExtra':
        // Only an ordinary debt has a payment to raise: a fixed-amount debt states
        // its own, a 401(k) loan follows payroll, a statement-paid card pays the bill.
        if (!debt || debt.debtType === 'fixedAmount' || isRetirementLoan(debt) || isStatementPaid(debt)) return 'debt';
        if (!(amountOk(adj.amount) && adj.amount > 0)) return 'amount';
        return null;
    case 'refinance':
        if (!debt || debt.debtType === 'fixedAmount' || isRetirementLoan(debt)) return 'debt';
        if (!isIso(adj.from)) return 'date';
        if (!(Number.isFinite(adj.ratePct) && adj.ratePct >= 0 && adj.ratePct <= 100)) return 'rate';
        return null;
    default:
        return 'kind';
    }
}

/**
 * The state with every valid adjustment applied, and the ones skipped.
 * `app` is never changed: the copy's collections are deep copies.
 * @returns {{ state: object, skipped: Array<{ index: number, reason: string }> }}
 */
export function applyScenario(app, adjustments, todayIso) {
    const state = Object.create(app);
    for (const key of ['incomes', 'debts', 'recurringTemplates', 'manualTransactions']) {
        state[key] = structuredClone(Array.isArray(app[key]) ? app[key] : []);
    }
    state.committedPlan = app.committedPlan ? structuredClone(app.committedPlan) : app.committedPlan ?? null;
    const skipped = [];
    const list = Array.isArray(adjustments) ? adjustments.slice(0, MAX_ADJUSTMENTS) : [];
    list.forEach((adj, index) => {
        const reason = adjustmentError(app, adj);
        if (reason) { skipped.push({ index, reason }); return; }
        applyOne(state, adj, todayIso);
    });
    return { state, skipped };
}

function applyOne(state, adj, todayIso) {
    switch (adj.kind) {
    case 'incomeChange': {
        const income = state.incomes.find(i => sameId(i.id, adj.incomeId));
        if (adj.ends === true) {
            const end = dayBefore(adj.from);
            income.endDate = income.endDate && income.endDate < end ? income.endDate : end;
        } else {
            // An amount from a date, read through getAmountOn (gross, as stored).
            const changes = (Array.isArray(income.amountChanges) ? income.amountChanges : []).filter(c => c?.from !== adj.from);
            income.amountChanges = [...changes, { from: adj.from, amount: round2(adj.amount) }].sort((a, b) => a.from.localeCompare(b.from));
        }
        return;
    }
    case 'newRecurring': {
        const id = nextId(state.recurringTemplates);
        const start = new Date(`${adj.start}T00:00:00`);
        state.recurringTemplates.push(sanitizeRecurringTemplate({
            id, name: adj.name || '', type: adj.isIncome ? 'income' : 'subscription',
            category: adj.isIncome ? 'Income' : (adj.category || 'Other'),
            amount: round2(adj.amount), frequency: adj.frequency, dayOfMonth: start.getDate(),
            startDate: adj.start, endDate: adj.end || null, accountId: Number(adj.accountId)
        }, id));
        return;
    }
    case 'oneOff': {
        const id = nextId(state.manualTransactions);
        state.manualTransactions.push(sanitizeManualTransaction({
            id, accountId: Number(adj.accountId), date: adj.date, amount: round2(adj.amount),
            name: adj.name || '', category: adj.amount > 0 ? 'Income' : (adj.category || 'Other')
        }, id));
        return;
    }
    case 'debtExtra': {
        const debt = state.debts.find(d => sameId(d.id, adj.debtId));
        if (state.committedPlan && Number(state.committedPlan.monthlyPayment) > 0) {
            // The committed plan decides every payment on its debts: the extra
            // joins its monthly payment, placed by its strategy.
            state.committedPlan.monthlyPayment = round2(Number(state.committedPlan.monthlyPayment) + adj.amount);
            return;
        }
        debt.paymentAmount = round2(plannedDebtPayment(debt, state.incomes) + adj.amount);
        debt.paymentMethod = 'fixed';
        return;
    }
    case 'refinance': {
        const debt = state.debts.find(d => sameId(d.id, adj.debtId));
        const before = dayBefore(adj.from);
        if (adj.from <= todayIso) {
            // Already in effect: the new rate from today, any promotion gone.
            Object.assign(debt, { interestRate: adj.ratePct, promoRate: null, promoEndDate: null, deferredInterest: false });
        } else if (hasPromo(debt) && debt.promoEndDate >= before) {
            // A promotion still running then: it ends at the refinance.
            Object.assign(debt, { interestRate: adj.ratePct, promoEndDate: before, deferredInterest: false });
        } else {
            // Today's rate until the day before, then the new one.
            Object.assign(debt, { promoRate: getDebtRateOn(debt, todayIso), promoEndDate: before, interestRate: adj.ratePct, deferredInterest: false });
        }
        return;
    }
    default:
    }
}

// The months ahead of today, as {year, month0} (index 1 = next month).
function monthAhead(now, i) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    return { year: d.getFullYear(), month0: d.getMonth() };
}

function cashFigures(state, now, months) {
    const accounts = getForecastAssetAccounts(state).filter(a => !a.archived);
    const perAccount = accounts.map(a => ({ account: a, series: getAccountForecastSeries(state, a.id, months) }));
    const total = [];
    for (let i = 0; i <= months; i++) total.push(round2(perAccount.reduce((s, p) => s + (p.series[i]?.balance || 0), 0)));
    let runway = null;
    for (let i = 1; i <= months && !runway; i++) {
        for (const { series } of perAccount) {
            const e = series[i];
            if (e && Math.min(e.lowBalance ?? e.balance, e.balance) < 0) {
                runway = { year: e.year, month: e.month, monthsAhead: i };
                break;
            }
        }
    }
    return { perAccount, total, runway };
}

// A 401(k) loan is repaid from payroll: its installment while the linked income
// runs (the income may end in a scenario), at its stated rate.
function loanPayoff(debt, incomes, now) {
    let balance = Number(debt.accountBalance) || 0;
    if (!(balance > 0)) return { paidOffOn: null, neverPaysOff: false };
    const income = (incomes || []).find(i => i && i.id === debt.incomeId);
    const monthly = getLoanMinimumPayment(debt, incomes).amount;
    const rate = (Number(debt.interestRate) || 0) / 1200;
    for (let i = 1; i <= PAYOFF_SEARCH_MONTHS; i++) {
        const { year, month0 } = monthAhead(now, i);
        if (income && isIncomeEnded(income, dateToISO(new Date(year, month0, 1)))) break;
        balance = balance * (1 + rate) - monthly;
        if (balance <= 0.005) return { paidOffOn: lastDayIso(year, month0), neverPaysOff: false };
    }
    return { paidOffOn: null, neverPaysOff: true };
}

function debtFigures(state, now, horizon) {
    const todayIso = dateToISO(now);
    const schedules = buildDebtSchedules(state, todayIso);
    const thisMonthEnd = lastDayIso(now.getFullYear(), now.getMonth());
    let interest = 0;
    let debtFree = null;
    let neverPaysOff = false;
    const liabilities = [];
    const live = [...schedules].filter(([debt]) => !debt.archived && !isStatementPaid(debt));
    for (const [, schedule] of live) {
        if (schedule.neverPaysOff) neverPaysOff = true;
        else if (schedule.paidOffOn && (!debtFree || schedule.paidOffOn > debtFree)) debtFree = schedule.paidOffOn;
        // Interest from next month on: payments minus the fall in balance.
        let paid = 0;
        let endIso = thisMonthEnd;
        for (let i = 1; i <= PAYOFF_SEARCH_MONTHS; i++) {
            const { year, month0 } = monthAhead(now, i);
            paid += Number(schedule.amountForMonth(year, month0)) || 0;
            endIso = lastDayIso(year, month0);
            if (schedule.paidOffOn && schedule.paidOffOn <= endIso) break;
        }
        const fall = (Number(schedule.balanceOn(thisMonthEnd)) || 0) - (Number(schedule.balanceOn(endIso)) || 0);
        interest += Math.max(0, paid - fall);
    }
    for (let i = 0; i <= horizon; i++) {
        const { year, month0 } = monthAhead(now, i);
        const iso = i === 0 ? todayIso : lastDayIso(year, month0);
        liabilities.push(round2(live.reduce((s, [, schedule]) => s + Math.max(0, Number(schedule.balanceOn(iso)) || 0), 0)));
    }
    // 401(k) loans count toward the debt-free date (never toward net worth).
    for (const debt of state.debts || []) {
        if (debt.archived || !isRetirementLoan(debt)) continue;
        const r = loanPayoff(debt, state.incomes, now);
        if (r.neverPaysOff) neverPaysOff = true;
        else if (r.paidOffOn && (!debtFree || r.paidOffOn > debtFree)) debtFree = r.paidOffOn;
    }
    return { debtFree: neverPaysOff ? null : debtFree, neverPaysOff, interest: round2(interest), liabilities, hasDebts: live.length > 0 || (state.debts || []).some(d => !d.archived && isRetirementLoan(d)) };
}

function figuresFor(state, now, horizon) {
    const months = Math.max(horizon, RUNWAY_MONTHS, ...NET_WORTH_MONTHS);
    return withProjectionCache(state, () => {
        const cash = cashFigures(state, now, months);
        const debt = debtFigures(state, now, months);
        const lowest = cash.perAccount.map(({ account, series }) => {
            let low = { balance: series[0].balance, date: null, year: null, month: null };
            for (let i = 1; i <= horizon; i++) {
                const e = series[i];
                const b = Math.min(e.lowBalance ?? e.balance, e.balance);
                if (b < low.balance - 1e-9) low = { balance: round2(b), date: e.lowDate ? dateToISO(new Date(e.lowDate)) : null, year: e.year, month: e.month };
            }
            return { accountId: account.id, name: account.name, ...low };
        });
        return { cash, debt, lowest };
    });
}

/**
 * Baseline beside Scenario. The baseline runs on `app` itself, so it equals
 * Forecast, Plan and Reports; the scenario's net worth is the baseline
 * projection plus its difference in cash, minus its difference in debt.
 */
export function compareScenario(app, adjustments, { horizon = 12, now = new Date() } = {}) {
    const h = HORIZONS.includes(horizon) ? horizon : 12;
    const todayIso = dateToISO(now);
    const { state, skipped } = applyScenario(app, adjustments, todayIso);
    const base = figuresFor(app, now, h);
    const scen = figuresFor(state, now, h);
    const nwPoints = withProjectionCache(app, () => computeNetWorthProjection(app, Math.max(...NET_WORTH_MONTHS)));
    const netWorth = NET_WORTH_MONTHS.map(m => {
        const baseline = nwPoints[m - 1] ? nwPoints[m - 1].netWorth : null;
        const delta = (scen.cash.total[m] - base.cash.total[m]) - (scen.debt.liabilities[m] - base.debt.liabilities[m]);
        return { months: m, baseline, scenario: baseline === null ? null : round2(baseline + delta) };
    });
    const side = f => ({
        lowest: f.lowest,
        runway: f.cash.runway,
        debtFree: f.debt.debtFree,
        neverPaysOff: f.debt.neverPaysOff,
        interest: f.debt.interest,
        hasDebts: f.debt.hasDebts,
        cash: f.cash.total.slice(0, h + 1)
    });
    return {
        horizon: h,
        labels: Array.from({ length: h + 1 }, (_, i) => monthAhead(now, i)),
        baseline: side(base),
        scenario: side(scen),
        netWorth,
        skipped
    };
}
