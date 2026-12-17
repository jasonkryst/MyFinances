// The payoff plan the user committed to (#853), turned into what each debt is
// paid in each month. Only the plan's inputs are stored; the payments are worked
// out from the current balances, so they follow every balance update.
//
// Pure: the server's calendar feed and jobs run this too, so it must never
// import ui.js, postgresSync.js, settings.js or any DOM or network module. The
// engine is a classic script: the browser's global, or the one the server
// registers (server/src/planEngine.js).

import { buildPayoffSchedule, currentPlannedPayment, isStatementPaid, plannedDebtPayment, resolveBalanceAnchor } from './debtPayoffSchedule.js';
import { MAX_LUMP_SUMS } from './planSettingsDefaults.js';
import { getCachedProjection } from './projectionCache.js';
import { getDebtRateOn, hasPromo } from './promoApr.js';
import { prepareDebtsForEngine } from './retirementLoan.js';
import { RETIREMENT_LOAN_RANKING } from './settingsSchema.js';
import { getDebtDueDateInMonth } from './weekendRule.js';

const PAID_EPSILON = 0.005;

let registeredEngine = null;
export function registerPlanEngine(calculator) {
    registeredEngine = calculator;
}

function engine() {
    // A classic script's class is a global name but not a property of globalThis.
    const calculator = registeredEngine || (typeof DebtCalculator === 'undefined' ? null : DebtCalculator);
    if (!calculator) throw new Error('Payoff engine is not loaded');
    return calculator;
}

const round2 = n => Math.round(n * 100) / 100;
const pad = n => String(n).padStart(2, '0');
// Months are compared as whole numbers: year * 12 + month (0-based).
const monthIndex = iso => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;
const monthISO = index => `${Math.floor(index / 12)}-${pad(index % 12 + 1)}`;
const toISO = date => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const lastDayISO = index => toISO(new Date(Math.floor(index / 12), index % 12 + 1, 0));
const daysBetween = (fromISO, toIso) => Math.round((Date.parse(toIso) - Date.parse(fromISO)) / 86400000);

// When a month's payment is made; a debt with no due date pays by the month's end.
function paymentDateISO(debt, index) {
    return debt.dueDate ? toISO(getDebtDueDateInMonth(debt, Math.floor(index / 12), index % 12)) : lastDayISO(index);
}

// A debt the plan decides the payment of: not a payroll loan, a fixed-amount
// debt or a card paid by statement balance.
const isPlanDebt = debt => (!debt.debtType || debt.debtType === 'creditCard') && !isStatementPaid(debt);
const isPlanPaid = debt => !debt.archived && isPlanDebt(debt);

// The debts as the payoff engine takes them: every 401(k) loan with its monthly
// minimum and ranking rate, a debt paid a fixed amount with that as its required
// payment, and none paid by statement balance (a monthly expense, not a debt being
// cleared). Other debts are passed through untouched.
export function planEngineDebts(debts, { incomes, accounts, mode, today }) {
    const planned = (debts || []).filter(d => !isStatementPaid(d)).map(d => {
        const payment = currentPlannedPayment(d, incomes);
        return d.debtType === 'retirementLoan' || payment === (Number(d.minimumPayment) || 0) ? d : { ...d, minimumPayment: payment };
    });
    return prepareDebtsForEngine(planned, { incomes, accounts, mode, statedRateOf: d => getDebtRateOn(d, today) });
}

// The first month a plan committed today pays: this one, unless a debt it pays
// was already due, so payments that are already past never change.
export function planStartMonth(debts, todayISO) {
    const current = monthIndex(todayISO);
    const alreadyDue = (debts || []).some(d => isPlanPaid(d) && Number(d.accountBalance) > PAID_EPSILON
        && d.dueDate && paymentDateISO(d, current) <= todayISO);
    return monthISO(alreadyDue ? current + 1 : current);
}

// What to store for a plan. `stimulus` is the Plan page's list: its first entry is
// the current month's lump sum. One before the start moves to the start month.
export function makeCommittedPlan(app, { strategy, monthlyPayment, stimulus }, todayISO) {
    const startMonth = planStartMonth(app.debts, todayISO);
    const start = monthIndex(startMonth);
    const byMonth = new Map();
    Array.from(Array.isArray(stimulus) ? stimulus : []).forEach((value, i) => {
        const amount = round2(Number(value));
        if (!(amount > 0)) return;
        const month = Math.max(start, monthIndex(todayISO) + i);
        byMonth.set(month, round2((byMonth.get(month) || 0) + amount));
    });
    const lumpSums = [...byMonth].slice(0, MAX_LUMP_SUMS).map(([month, amount]) => ({ month: monthISO(month), amount }));
    const plan = { strategy, monthlyPayment, lumpSums, startMonth, committedOn: todayISO };
    const previous = planBefore(app, startMonth, todayISO);
    return previous ? { ...plan, previous } : plan;
}

// The plan that pays the months before `startMonth`, or null for the usual payments.
// One is kept: it covers the months between replacing a plan and the new one's start.
function planBefore(app, startMonth, todayISO) {
    const { previous = null, ...current } = app.committedPlan || {};
    if (app.committedPlan && current.startMonth < startMonth) {
        return committedPlanStatus(app, todayISO).status === 'broken' ? null : current;
    }
    return previous && previous.startMonth < startMonth ? previous : null;
}

// A lump sum list saved when `startMonth` was its first month, as of `currentMonth`.
export function alignStimulus(list, startMonth, currentMonth) {
    const values = Array.isArray(list) ? list : [];
    const passed = startMonth ? monthIndex(currentMonth) - monthIndex(startMonth) : 0;
    return passed > 0 ? values.slice(passed) : values;
}

// How many of the plan's first months had their payment date by `iso`.
function monthsPaidBy(debt, start, iso) {
    let count = 0;
    while (monthIndex(iso) >= start + count && paymentDateISO(debt, start + count) <= iso) count += 1;
    return count;
}

// Did the payments before the plan's start already add the interest deferred by a
// promo that ended in that time?
function wasCharged(debt, start, base) {
    for (let index = monthIndex(debt.promoEndDate); index < start; index++) {
        if (!base.fromPlan && paymentDateISO(debt, index) <= debt.promoEndDate) continue;
        if (base.balanceAfterMonth(Math.floor(index / 12), index % 12) !== null) return true;
    }
    return false;
}

const NO_PROMO = { promoRate: null, promoEndDate: null, deferredInterest: false, deferredInterestAccrued: 0 };

// One debt as it stands when the plan starts. `base` is its schedule before that.
// It takes part from the first payment after it was added (`joined` months in) to
// the last one before it was archived (`left` months in), so adding or archiving a
// debt never changes what the others were paid before.
function enterPlan(debt, start, base, todayISO) {
    const anchor = resolveBalanceAnchor(debt, todayISO);
    const by = iso => (iso ? monthsPaidBy(debt, start, iso < todayISO ? iso : todayISO) : 0);
    const joined = by(debt.addedOn);
    const left = debt.archived ? by(debt.archivedOn) : Infinity;
    const settled = Math.max(joined, monthsPaidBy(debt, start, anchor));
    const entry = { source: debt, settled, joined, left, base, debt };
    if (!isPlanDebt(debt)) return entry;
    const changes = {};
    if (hasPromo(debt) && debt.promoEndDate <= anchor) Object.assign(changes, NO_PROMO); // the balance includes it
    if (monthIndex(anchor) < start) {
        // Recorded before the start: the usual payments carry it there.
        const eve = lastDayISO(start - 1);
        changes.accountBalance = base.balanceOn(eve);
        if (debt.deferredInterest === true && hasPromo(debt) && debt.promoEndDate > anchor) {
            // On the recorded balance, so never less than what builds up.
            const ended = debt.promoEndDate <= eve;
            const growth = Math.pow(1 + (Number(debt.interestRate) || 0) / 100 / 365, daysBetween(anchor, ended ? debt.promoEndDate : eve)) - 1;
            const accrued = (Number(debt.deferredInterestAccrued) || 0) + (Number(debt.accountBalance) || 0) * growth;
            if (!ended) changes.deferredInterestAccrued = accrued;
            else {
                if (owes(changes) && !wasCharged(debt, start, base)) changes.accountBalance = round2(changes.accountBalance + accrued);
                Object.assign(changes, NO_PROMO);
            }
        }
    } else if (hasPromo(debt) && debt.promoEndDate > anchor && monthIndex(debt.promoEndDate) < start + settled) {
        // The promo ends in a month the engine skips, but after the balance date:
        // move its end to the next day the engine looks at.
        changes.promoEndDate = `${monthISO(start + settled)}-01`;
    }
    return { ...entry, debt: { ...debt, ...changes } };
}

function rankingMode(app) {
    const entry = (Array.isArray(app.settings) ? app.settings : []).find(s => s && s.key === RETIREMENT_LOAN_RANKING);
    return entry?.value === 'stated' ? 'stated' : 'effective';
}

const requiredOf = debts => round2(debts.reduce((sum, d) => sum + (Number(d.minimumPayment) || 0), 0));
// The engine's own limit: a cent or less is paid off.
const owes = debt => Number(debt.accountBalance) > 0.01;

function runPlan(app, plan, todayISO) {
    const start = monthIndex(plan.startMonth);
    const before = plan.previous ? runPlan(app, plan.previous, todayISO) : null;
    const entries = new Map();
    for (const debt of app.debts || []) {
        const entry = enterPlan(debt, start, scheduleOf(before, debt, todayISO), todayISO);
        if (entry.left > entry.joined) entries.set(debt.id, entry);
    }
    const prepared = planEngineDebts([...entries.values()].map(e => e.debt),
        { incomes: app.incomes, accounts: app.accounts, mode: rankingMode(app), today: todayISO })
        // Payroll repays a 401(k) loan, so the plan cannot add to it. One with no
        // income has no payroll payment at all.
        .filter(d => d.debtType !== 'retirementLoan' || (owes(d) && !d.loanIncomeMissing))
        .map(d => (d.debtType === 'retirementLoan' ? { ...d, noExtra: true } : d));
    const current = prepared.filter(d => !d.archived && (d.debtType === 'fixedAmount' || owes(d)));
    const base = {
        start, entries, required: requiredOf(current),
        loanCount: current.filter(d => d.noExtra).length,
        noDueDateCount: current.filter(d => isPlanPaid(d) && !d.dueDate).length,
    };
    const finished = !current.some(isPlanPaid);
    if (!finished && plan.monthlyPayment < base.required - PAID_EPSILON) return { ...base, status: 'broken', reason: 'belowRequired' };

    // A debt paid off or archived since the start still takes the money of the
    // months it was paid in.
    const debts = prepared.filter(d => d.archived || current.includes(d) || entries.get(d.id).settled > 0);
    const stimulus = [];
    for (const { month, amount } of plan.lumpSums || []) {
        const i = monthIndex(month) - start;
        stimulus[i] = (stimulus[i] || 0) + amount;
    }
    const calculator = engine();
    try {
        // The sum can exceed the payment by a fraction of a cent.
        const payment = finished ? plan.monthlyPayment : Math.max(plan.monthlyPayment, current.reduce((sum, d) => sum + (d.minimumPayment || 0), 0));
        const months = debts.length === 0 ? [] : calculator.calculatePaymentPlan(debts, payment, plan.strategy, stimulus, {
            startMonth: plan.startMonth,
            settledMonths: debts.map(d => entries.get(d.id).settled),
            windows: debts.map(d => ({ from: entries.get(d.id).joined + 1, to: entries.get(d.id).left })),
        }).paymentPlan;
        return { ...base, status: finished ? 'finished' : 'active', reason: null, debts, months };
    } catch {
        return { ...base, status: 'broken', reason: 'tooLong' };
    }
}

// One run per render scope; null without a committed plan.
function currentRun(app, todayISO) {
    if (!app.committedPlan) return null;
    return getCachedProjection(app, `committedPlan|${todayISO}`, () => runPlan(app, app.committedPlan, todayISO));
}

// One debt's schedule under the plan, with buildPayoffSchedule's interface.
function planSchedule(entry, debtIndex, run) {
    const { source, settled, joined, base } = entry;
    const { start, months } = run;
    const planned = plannedDebtPayment(source, []);
    const paid = [];
    let balance = Number(entry.debt.accountBalance) || 0;
    let paidOffOn = null;
    months.forEach((month, i) => {
        const payment = month.payments.find(p => p.debtIndex === debtIndex);
        if (payment && i >= settled) balance = payment.balance;
        const dateISO = paymentDateISO(source, start + i);
        paid.push({ dateISO, balance, amount: round2(payment?.payment || 0) });
        if (paidOffOn === null && i >= settled && payment?.payment > 0 && balance <= PAID_EPSILON) paidOffOn = dateISO;
    });

    function amountForMonth(year, month0) {
        const i = year * 12 + month0 - start;
        if (i < joined) return base.amountForMonth(year, month0);
        const amount = paid[i]?.amount || 0;
        if (i < settled) return Math.max(planned, amount);
        return run.status === 'finished' ? base.amountForMonth(year, month0) : amount;
    }

    function balanceAfterMonth(year, month0) {
        const i = year * 12 + month0 - start;
        if (i < 0) return base.balanceAfterMonth(year, month0);
        if (i < settled) return null;
        return paid[i] ? paid[i].balance : 0;
    }

    function balanceOn(iso) {
        if (monthIndex(iso) < start) return base.balanceOn(iso);
        let result = round2(Number(entry.debt.accountBalance) || 0);
        for (const { dateISO, balance: after } of paid.slice(settled)) {
            if (dateISO > iso) break;
            result = after;
        }
        return result;
    }

    if (run.status === 'finished') return { ...base, fromPlan: false, amountForMonth };
    return { ...base, fromPlan: true, paidOffOn, neverPaysOff: false, amountForMonth, balanceAfterMonth, balanceOn };
}

// A debt's schedule under `run`, or its usual one when the run does not pay it.
function scheduleOf(run, debt, todayISO) {
    const debtIndex = run?.months && isPlanDebt(debt) ? run.debts.findIndex(d => d.id === debt.id) : -1;
    return debtIndex === -1 ? { ...buildPayoffSchedule(debt, todayISO), fromPlan: false }
        : planSchedule(run.entries.get(debt.id), debtIndex, run);
}

/**
 * What each debt is paid, month by month: the committed plan's payments for the
 * debts it pays, the usual ones otherwise. The one source for future debt payments.
 * Keyed by the debt record; a 401(k) loan is left out (it follows payroll).
 * @returns {Map<object, object>} buildPayoffSchedule's result plus `fromPlan`
 */
export function buildDebtSchedules(app, todayISO) {
    const run = currentRun(app, todayISO);
    const schedules = new Map();
    for (const debt of app.debts || []) {
        if (debt.debtType !== 'retirementLoan') schedules.set(debt, scheduleOf(debt.archived ? null : run, debt, todayISO));
    }
    return schedules;
}

// The last month with a payment on a debt that is paid down.
function debtFreeMonthOf(run) {
    for (let i = run.months.length - 1; i >= 0; i--) {
        if (run.months[i].payments.some(p => p.payment > 0 && !run.debts[p.debtIndex].archived && run.debts[p.debtIndex].debtType !== 'fixedAmount')) return monthISO(run.start + i);
    }
    return null;
}

// How the plan stands: 'none', 'active', 'finished' (nothing left to pay) or
// 'broken' (it no longer works, so the usual payments are used). `plan` can be one
// that is not committed yet.
export function committedPlanStatus(app, todayISO, plan = app.committedPlan) {
    if (!plan) return { status: 'none', reason: null, required: 0, debtFreeMonth: null, noDueDateCount: 0, loanCount: 0 };
    const run = plan === app.committedPlan ? currentRun(app, todayISO) : runPlan(app, plan, todayISO);
    const { status, reason, required, noDueDateCount, loanCount } = run;
    return { status, reason, required, debtFreeMonth: status === 'active' ? debtFreeMonthOf(run) : null, noDueDateCount, loanCount };
}

// The plan's months from the current one, in the engine's shape, or null when it is
// not active (for the net worth projection). A payment the balance already includes
// is 0: that money has left the account too.
export function committedPlanMonths(app, todayISO) {
    const run = currentRun(app, todayISO);
    if (run?.status !== 'active') return null;
    const live = run.debts.map((debt, debtIndex) => ({ debt, debtIndex })).filter(({ debt }) => !debt.archived)
        .map(entry => {
            const { source } = run.entries.get(entry.debt.id);
            const schedule = isPlanDebt(source) ? scheduleOf(run, source, todayISO) : null;
            return { ...entry, source, schedule, anchor: resolveBalanceAnchor(source, todayISO) };
        });
    const months = [];
    for (let index = monthIndex(todayISO); index < run.start + run.months.length; index++) {
        const year = Math.floor(index / 12);
        const month0 = index % 12;
        const payments = live.map(({ debt, debtIndex, source, schedule, anchor }) => {
            const row = { debtIndex, debtName: debt.name };
            if (schedule) {
                const included = paymentDateISO(source, index) <= anchor;
                return {
                    ...row, payment: included ? 0 : schedule.amountForMonth(year, month0),
                    balance: schedule.balanceAfterMonth(year, month0) ?? schedule.balanceOn(lastDayISO(index)),
                };
            }
            if (index < run.start) return { ...row, payment: Number(debt.minimumPayment) || 0, balance: Number(debt.accountBalance) || 0 };
            return run.months[index - run.start].payments.find(p => p.debtIndex === debtIndex) || { ...row, payment: 0, balance: 0 };
        });
        months.push({ date: new Date(year, month0, 1), payments });
    }
    return { months, debts: run.debts };
}
