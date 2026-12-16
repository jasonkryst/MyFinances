// How each debt is paid, the payoff schedule that follows from it (#854), and
// what that leaves on a card when its statement closes (#873).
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
import { getDebtDueDateInMonth, getLatestStatementClose, getNextStatementClose, getPreviousStatementClose, getStatementDueDate, getStatementDueInMonth, getStatementToEnter } from './weekendRule.js';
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

// #874, #880: the statements entered on a card paid by statement balance, by the
// due date each is paid on. The card keeps its statements when it is edited, so
// this checks that they still apply.
export function getRecordedStatements(debt) {
    if (!isStatementPaid(debt)) return [];
    return (debt.statements || [])
        .map(({ closedOn, balance }) => ({ closeISO: closedOn, dueISO: getStatementDueDate(debt, closedOn), amount: balance }))
        .filter(s => s.dueISO !== null)
        .sort((a, b) => a.dueISO.localeCompare(b.dueISO));
}

// What the card says about its statements: 'due' for the next one still to be
// paid, 'enter' once a later statement has closed. null in between, or when none
// was ever entered.
export function getStatementStatus(debt, todayISO) {
    const recorded = debt?.archived ? [] : getRecordedStatements(debt);
    if (recorded.length === 0) return null;
    const unpaid = recorded.find(s => s.dueISO >= todayISO);
    if (unpaid) return { status: 'due', ...unpaid };
    // Statements are told apart by due date: a corrected closing day moves the close, not the bill.
    const latestDueISO = getStatementDueDate(debt, getLatestStatementClose(debt, todayISO));
    return latestDueISO > recorded.at(-1).dueISO ? { status: 'enter', ...getStatementToEnter(debt, todayISO) } : null;
}

// The card's statements with one set, or removed when `balance` is null. It
// replaces the entry for the same closing date or the same bill (due date).
export function withStatement(debt, closedOn, balance) {
    const dueISO = getStatementDueDate(debt, closedOn);
    const others = (debt.statements || [])
        .filter(s => s.closedOn !== closedOn && (dueISO === null || getStatementDueDate(debt, s.closedOn) !== dueISO));
    if (balance === null) return others;
    return [...others, { balance, closedOn }].sort((a, b) => a.closedOn.localeCompare(b.closedOn));
}

// #880: the usual amount the real bills suggest: the average of the latest six,
// once there are three. null with fewer, or when nothing was billed.
export function averageStatement(debt) {
    const latest = getRecordedStatements(debt).slice(-6);
    if (latest.length < 3) return null;
    const amount = round2(latest.reduce((sum, s) => sum + s.amount, 0) / latest.length);
    return amount > 0 ? { count: latest.length, amount } : null;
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
 *   balanceOn: (iso: string) => number, balanceAtClose: (iso: string) => number}}
 */
export function buildPayoffSchedule(debt, todayISO) {
    payoffScheduleBuildCount += 1;
    const anchor = resolveBalanceAnchor(debt, todayISO);
    const planned = plannedDebtPayment(debt, []);
    // A statement-paid card: new purchases replace what was paid, so the usual
    // amount repeats every month and the stored balance is never walked down.
    const revolving = isStatementPaid(debt);
    const billed = new Map(getRecordedStatements(debt).map(s => [s.dueISO.slice(0, 7), s.amount]));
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

    // Daily compounding between two days: the promo rate up to its end, then the regular one.
    function growth(fromDay, toDay) {
        const days = toDay - fromDay;
        const promoDays = Math.max(0, Math.min(days, promoEnd - fromDay));
        return Math.pow(1 + promoRate, promoDays) * Math.pow(1 + regularRate, days - promoDays);
    }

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
                const interest = balance * (growth(prevDay, dueDay) - 1);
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
        if (billed.has(monthKey(year, month0))) return billed.get(monthKey(year, month0));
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

    // balanceOn plus the interest added since that payment (or since the anchor):
    // what a statement closing on `iso` would show (#876). Only between two
    // points of the walk: past the last one nothing says what is still owed.
    function balanceAtClose(iso) {
        const next = paidDates.findIndex(([dueISO]) => dueISO > iso);
        if (next === -1) return balanceOn(iso);
        const from = next === 0 ? anchor : paidDates[next - 1][0];
        return round2(balanceOn(iso) * growth(dayNumber(from), dayNumber(iso)));
    }

    return { anchor, paidOffOn, neverPaysOff, revolving, amountForMonth, balanceAfterMonth, balanceOn, balanceAtClose };
}

// #873: issuers usually report a card's balance around its statement close. The
// share of the limit to be at or under by then.
export const STATEMENT_UTILIZATION_TARGET = 0.3;

// The balance expected at the close. Planned payments count, so nobody is asked
// for a payment that is already on its way.
function expectedBalanceAt(debt, closeISO, previousISO, anchor, todayISO) {
    if (!isStatementPaid(debt)) return buildPayoffSchedule(debt, todayISO).balanceAtClose(closeISO);
    // A statement-paid card is not walked down: new purchases replace what was
    // paid, so however old the balance is, only this cycle's payment counts.
    const balance = Number(debt.accountBalance) || 0;
    if (!debt.dueDate) return balance;
    const from = anchor > previousISO ? anchor : previousISO;
    const [y, m] = closeISO.split('-').map(Number);
    const paidOn = [m - 2, m - 1].map(month0 => getStatementDueInMonth(debt, y, month0))
        .find(dueISO => dueISO > from && dueISO <= closeISO);
    if (!paidOn) return balance;
    const payment = getRecordedStatements(debt).find(s => s.dueISO === paidOn)?.amount ?? plannedDebtPayment(debt, []);
    return Math.max(0, balance - payment);
}

/**
 * What to pay before the next statement close to report 30% of the limit or less.
 * null: no closing day or limit, or the card is already there.
 * @returns {{status: 'pay'|'covered', closeISO: string, amount: number, balanceFrom: string|null}|null}
 *   balanceFrom: the stored balance's date when it is older than the last close.
 */
export function computeStatementHint(debt, todayISO) {
    if (!debt || debt.archived || (debt.debtType && debt.debtType !== 'creditCard')) return null;
    const limit = Number(debt.creditLimit) || 0;
    const closeISO = getNextStatementClose(debt, todayISO);
    if (limit <= 0 || closeISO === null) return null;
    const previousISO = getPreviousStatementClose(debt, todayISO);
    const anchor = resolveBalanceAnchor(debt, todayISO);
    const target = limit * STATEMENT_UTILIZATION_TARGET;
    const over = expectedBalanceAt(debt, closeISO, previousISO, anchor, todayISO) - target;
    const amount = over > PAID_EPSILON ? Math.ceil(round2(over * 100)) / 100 : 0;
    if (amount === 0 && !((Number(debt.accountBalance) || 0) - target > PAID_EPSILON)) return null;
    return { status: amount > 0 ? 'pay' : 'covered', closeISO, amount, balanceFrom: anchor < previousISO ? anchor : null };
}
