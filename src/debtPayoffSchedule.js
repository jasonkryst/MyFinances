// How each debt is paid, and the payoff schedule that follows from it (#854).
// Pure: the server's .ics feed imports it by relative path, so it may import
// only promoApr.js, weekendRule.js and retirementLoan.js.
//
// Projections and cash flow read plannedDebtPayment(); debt-to-income and any
// figure labelled "minimum" keep reading debtMinimumPayment().
//
// The schedule walks the debt's due dates after the balance anchor,
// compounding daily like the payoff engine (debtCalculator.js), and says what
// each month's payment is once the balance runs out.

import { hasPromo } from './promoApr.js';
import { getDebtDueDateInMonth } from './weekendRule.js';
import { debtMinimumPayment } from './retirementLoan.js';

// 'minimum': the minimum due. 'fixed': the same amount every month, at or above
// the minimum. 'statement': the whole statement, so the debt is never paid down.
export const PAYMENT_METHODS = Object.freeze(['minimum', 'fixed', 'statement']);

// Only an ordinary debt has a method: a 401(k) loan is a payroll deduction and
// a fixed-amount debt already states its payment.
function methodOf(debt) {
    if (!debt || (debt.debtType && debt.debtType !== 'creditCard')) return 'minimum';
    return debt.paymentMethod || 'minimum';
}

export function isStatementPaid(debt) {
    return methodOf(debt) === 'statement';
}

// What will be paid each month. Never less than the minimum, which a monthly
// update can raise past a fixed amount entered earlier.
export function plannedDebtPayment(debt, incomes) {
    const minimum = debtMinimumPayment(debt, incomes);
    return methodOf(debt) === 'minimum' ? minimum : Math.max(minimum, Number(debt.paymentAmount) || 0);
}

// What it costs from here on (cash flow totals and the plan). A fixed debt with
// nothing left to pay owes only its minimum, as buildPayoffSchedule's months
// after the payoff do; plannedDebtPayment still says what past months cost.
export function currentPlannedPayment(debt, incomes) {
    const paidOff = methodOf(debt) === 'fixed' && !(Number(debt.accountBalance) > PAID_EPSILON);
    return paidOff ? debtMinimumPayment(debt, incomes) : plannedDebtPayment(debt, incomes);
}

export function isFixedBelowMinimum(debt) {
    return methodOf(debt) === 'fixed' && (Number(debt.paymentAmount) || 0) < (Number(debt.minimumPayment) || 0);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PERIODS = 600;
const PAID_EPSILON = 0.005;

// Test-only: how many schedules have been built (a render builds once per debt).
let payoffScheduleBuildCount = 0;
export function getPayoffScheduleBuildCount() {
    return payoffScheduleBuildCount;
}

function round2(x) {
    return Math.round(x * 100) / 100;
}

function dayNumber(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d) / 86400000;
}

function toISO(date) {
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${m}-${d}`;
}

function monthKey(year, month0) {
    return `${year}-${String(month0 + 1).padStart(2, '0')}`;
}

function isValidISODate(value) {
    if (typeof value !== 'string' || !ISO_DATE.test(value)) return false;
    const [y, m, d] = value.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

// The date the stored balance is true as of: balanceAsOf, else updatedAt, else today.
export function resolveBalanceAnchor(debt, todayISO) {
    if (isValidISODate(debt?.balanceAsOf)) return debt.balanceAsOf;
    if (isValidISODate(debt?.updatedAt)) return debt.updatedAt;
    return todayISO;
}

/**
 * @param {object} debt
 * @param {string} todayISO YYYY-MM-DD
 * @returns {{anchor: string, paidOffOn: string|null, neverPaysOff: boolean,
 *   revolving: boolean, amountForMonth: (year: number, month0: number) => number,
 *   balanceAfterMonth: (year: number, month0: number) => number|null,
 *   balanceOn: (iso: string) => number}}
 */
export function buildPayoffSchedule(debt, todayISO) {
    payoffScheduleBuildCount += 1;
    const anchor = resolveBalanceAnchor(debt, todayISO);
    const planned = plannedDebtPayment(debt, []);
    // A statement-paid card: new purchases replace what was paid, so the usual
    // amount repeats every month and the stored balance is never walked down.
    const revolving = isStatementPaid(debt);
    const amounts = new Map();
    // #864: the balance after each scheduled payment, by month and in date order.
    const balances = new Map();
    const paidDates = [];
    let paidOffOn = null;
    let neverPaysOff = !revolving && planned <= 0;

    const regularRate = (Number(debt?.interestRate) || 0) / 100 / 365;
    const promo = hasPromo(debt);
    const promoRate = promo ? debt.promoRate / 100 / 365 : 0;
    const promoEnd = promo ? dayNumber(debt.promoEndDate) : -Infinity;
    // A promo that ended on or before the anchor is already reflected in the stored balance.
    const deferred = promo && debt.deferredInterest === true && promoEnd > dayNumber(anchor);

    let balance = round2(Number(debt?.accountBalance) || 0);
    const walkable = !revolving && Boolean(debt?.dueDate) && planned > 0;

    if (walkable && balance > PAID_EPSILON) {
        let deferredAccrued = deferred ? (Number(debt.deferredInterestAccrued) || 0) : 0;
        let deferredAdded = false;
        let prevDay = dayNumber(anchor);
        const [ay, am] = anchor.split('-').map(Number);
        let year = ay;
        let month0 = am - 1;
        let periods = 0;
        while (balance > PAID_EPSILON) {
            const dueISO = toISO(getDebtDueDateInMonth(debt, year, month0));
            if (dueISO > anchor) {
                if (++periods > MAX_PERIODS) { neverPaysOff = true; break; }
                const dueDay = dayNumber(dueISO);
                const days = dueDay - prevDay;
                const promoDays = promo ? Math.max(0, Math.min(days, promoEnd - prevDay)) : 0;
                const factor = Math.pow(1 + promoRate, promoDays) * Math.pow(1 + regularRate, days - promoDays);
                const interest = balance * (factor - 1);
                // Deferred interest accrues at the regular rate while the promo runs.
                if (deferred && promoDays > 0) {
                    deferredAccrued += balance * (Math.pow(1 + regularRate, promoDays) - 1);
                }
                if (planned <= interest) { neverPaysOff = true; break; }
                const payment = Math.min(planned, balance + interest);
                balance = round2(balance + interest - payment);
                if (deferred && !deferredAdded && dueDay > promoEnd && balance > PAID_EPSILON) {
                    balance = round2(balance + deferredAccrued);
                    deferredAdded = true;
                }
                amounts.set(monthKey(year, month0), round2(payment));
                balances.set(monthKey(year, month0), balance);
                paidDates.push([dueISO, balance]);
                prevDay = dueDay;
                if (balance <= PAID_EPSILON) paidOffOn = dueISO;
            }
            month0 += 1;
            if (month0 > 11) { month0 = 0; year += 1; }
        }
    }

    function amountForMonth(year, month0) {
        if (!debt?.dueDate || planned <= 0) return planned;
        if (revolving || neverPaysOff) return planned;
        const dueISO = toISO(getDebtDueDateInMonth(debt, year, month0));
        if (dueISO <= anchor) return planned;
        return amounts.get(monthKey(year, month0)) ?? 0;
    }

    // The balance after that month's payment: null at or before the anchor or
    // where the walk did not reach (no payment, never pays off, statement-paid); 0 once paid off.
    function balanceAfterMonth(year, month0) {
        const key = monthKey(year, month0);
        if (balances.has(key)) return balances.get(key);
        if (paidOffOn !== null && toISO(getDebtDueDateInMonth(debt, year, month0)) > paidOffOn) return 0;
        return null;
    }

    // The balance after the last scheduled payment dated on or before `iso`;
    // the stored balance before the first one.
    function balanceOn(iso) {
        let result = round2(Number(debt?.accountBalance) || 0);
        for (const [dueISO, after] of paidDates) {
            if (dueISO > iso) break;
            result = after;
        }
        return result;
    }

    return { anchor, paidOffOn, neverPaysOff, revolving, amountForMonth, balanceAfterMonth, balanceOn };
}
