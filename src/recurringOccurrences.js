// Pure recurring-template occurrence engine (#579, #526). DOM-free and
// import-safe in Node: the browser (recurring.js re-exports it, so every
// existing import keeps working), the Ledger projection core and the server
// (calendar feed, background jobs) all share this one definition.

import { dateToISO, getIncomePaydaysInMonth, getIncomeEndDate, isIncomeEnded, todayISO } from './utils.js';
import { isRetirementLoan, paychecksPerYear, buildLoanScheduleWithPayment, computeInstallment } from './retirementLoan.js';
import { applyWeekendRule } from './weekendRule.js';


/**
 * A paused template whose auto-resume date (`pauseUntil`) has passed is
 * treated exactly as if it had been manually unpaused (issue #299) — this is
 * computed fresh on every call rather than persisted, so no render path
 * needs to write back to storage just to evaluate occurrences/overdue state.
 */
export function isEffectivelyPaused(template, now = new Date()) {
    if (!template?.paused) return false;
    if (template.pauseUntil && dateToISO(now) >= template.pauseUntil) return false;
    return true;
}

/**
 * Returns an array of Date objects for all occurrences of this template in
 * the given calendar month (year/month where month is 0-indexed).
 */
export function getRecurringOccurrencesInMonth(template, year, month) {
    if (!template || template.archived) return [];
    if (isEffectivelyPaused(template)) return [];

    const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;
    if (Array.isArray(template.skippedMonths) && template.skippedMonths.includes(monthKey)) return [];

    const startDate = template.startDate ? new Date(`${template.startDate}T12:00:00`) : null;
    const endDate = template.endDate ? new Date(`${template.endDate}T12:00:00`) : null;

    const monthStart = new Date(year, month, 1);
    const monthEnd = new Date(year, month + 1, 0, 23, 59, 59);

    if (startDate && startDate > monthEnd) return [];
    if (endDate && endDate < monthStart) return [];

    const freq = template.frequency || 'monthly';
    const dayOfMonth = Math.min(Math.max(Number(template.dayOfMonth) || 1, 1), 31);
    const dates = [];

    if (freq === 'monthly') {
        const daysInMonth = new Date(year, month + 1, 0).getDate();
        const day = Math.min(dayOfMonth, daysInMonth);
        const d = new Date(year, month, day, 12);
        if ((!startDate || d >= startDate) && (!endDate || d <= endDate)) {
            dates.push(d);
        }
    } else if (freq === 'quarterly') {
        if (!startDate) return [];
        const startMonth = startDate.getMonth();
        const startYear = startDate.getFullYear();
        const monthsFromStart = (year - startYear) * 12 + (month - startMonth);
        if (monthsFromStart >= 0 && monthsFromStart % 3 === 0) {
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            const day = Math.min(dayOfMonth, daysInMonth);
            const d = new Date(year, month, day, 12);
            if (!endDate || d <= endDate) dates.push(d);
        }
    } else if (freq === 'yearly') {
        if (!startDate) return [];
        if (startDate.getMonth() === month) {
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            const day = Math.min(dayOfMonth, daysInMonth);
            const d = new Date(year, month, day, 12);
            if (!endDate || d <= endDate) dates.push(d);
        }
    } else if (freq === 'biennial') {
        // Every other year: the start date's month, in the start year and every
        // second year after it. Earlier years are already excluded by the
        // "start date after this month" check above.
        if (!startDate) return [];
        if (startDate.getMonth() === month && (year - startDate.getFullYear()) % 2 === 0) {
            const daysInMonth = new Date(year, month + 1, 0).getDate();
            const day = Math.min(dayOfMonth, daysInMonth);
            const d = new Date(year, month, day, 12);
            if (!endDate || d <= endDate) dates.push(d);
        }
    } else if (freq === 'weekly' || freq === 'biweekly') {
        if (!startDate) return [];
        const interval = freq === 'weekly' ? 7 : 14;
        const MS_PER_DAY = 24 * 60 * 60 * 1000;
        let cur = new Date(startDate);
        cur.setHours(12, 0, 0, 0);

        if (cur < monthStart) {
            const diffDays = Math.ceil((monthStart - cur) / MS_PER_DAY);
            const periods = Math.ceil(diffDays / interval);
            cur = new Date(cur.getTime() + periods * interval * MS_PER_DAY);
        }

        while (cur <= monthEnd) {
            if (!endDate || cur <= endDate) dates.push(new Date(cur));
            cur = new Date(cur.getTime() + interval * MS_PER_DAY);
        }
    }

    // #165: optional weekend shift (stays inside the month).
    const rule = template.weekendRule;
    if (rule === 'before' || rule === 'after') return dates.map(d => applyWeekendRule(d, rule));
    return dates;
}

// ---- 401(k) loan deductions (Task 10) ----
// A retirement loan is repaid by a post-tax payroll deduction on EACH payday of
// its income. Every consumer (the Ledger projection, the .ics calendar, the
// warnings) shares these helpers, so the dates and the amounts agree. The
// deductions reuse the Ledger's `debt` key type (`debt|id|account|date`): one
// key per payday date, so cleared/override state needs no new type.

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

function loanPaydaysIn(income, startISO, year, month) {
    return getIncomePaydaysInMonth(income, year, month).filter(d => dateToISO(d) >= startISO);
}

// The first deduction is the first payday on or after the loan's start date
// (debtStartDate; the income's first pay date when the loan has none).
function loanStartISO(debt, income) {
    if (typeof debt.debtStartDate === 'string' && ISO_DATE.test(debt.debtStartDate)) return debt.debtStartDate.slice(0, 10);
    const first = income.firstPayDate || income.firstDate;
    return typeof first === 'string' && ISO_DATE.test(first) ? first.slice(0, 10) : '';
}

function loanPrincipal(debt) {
    const original = Number(debt.originalBalance);
    return original > 0 ? original : Number(debt.accountBalance);
}

// The loan's amortization rows and its income, or null when it has nothing to
// deduct: archived, paid off, income missing/unsupported, or unusable terms.
//
// A loan paid off early (balance 0, not archived) stops only its FUTURE
// deductions: `paidOffISO` is the last day that still carries one, the stored
// payoff date (debt.paidOffOn, set when the balance went from above 0 to 0), so
// past months, their Cleared state and overrides stay as they were and no later
// edit can move it. It is null while a balance is owed and for a legacy or
// imported loan at 0 with no payoff date: that keeps its whole schedule (history
// is never dropped, and the cutoff never follows today's date).
function resolveLoan(debt, incomes) {
    if (!isRetirementLoan(debt) || debt.archived) return null;
    const owed = Number(debt.accountBalance) > 0;
    let paidOffISO = null;
    if (!owed && typeof debt.paidOffOn === 'string' && ISO_DATE.test(debt.paidOffOn)) paidOffISO = debt.paidOffOn.slice(0, 10);
    const income = (Array.isArray(incomes) ? incomes : []).find(i => i && i.id === debt.incomeId);
    if (!income) return null;
    const perYear = paychecksPerYear(income.frequency);
    if (!perYear) return null;
    const startISO = loanStartISO(debt, income);
    if (!startISO) return null;
    const original = buildLoanScheduleWithPayment(loanPrincipal(debt), Number(debt.interestRate) || 0,
        Number(debt.loanPayments), perYear, Number(debt.paycheckPayment));
    if (original.length === 0) return null;
    const { rows, anchored } = owed ? anchorLoanRows(debt, income, startISO, perYear, original) : { rows: original, anchored: 0 };
    return { income, perYear, startISO, rows, paidOffISO, owed, anchored };
}

// #851: a loan whose stored balance is accurate as of debt.balanceAsOf (set
// when the balance is entered or synced) takes every later payday's deduction
// from that balance: the paydays on or before the anchor keep the original
// schedule's rows (history never moves), the rest are re-amortized from the
// stored balance at the same rate and installment over what is left of the
// term, so an extra payment carries forward and ends the loan sooner.
// `anchored` is the number of paydays the stored balance already covers (0
// with no anchor: the original schedule applies, as for a legacy loan).
function anchorLoanRows(debt, income, startISO, perYear, original) {
    const anchor = typeof debt.balanceAsOf === 'string' && ISO_DATE.test(debt.balanceAsOf) ? debt.balanceAsOf.slice(0, 10) : null;
    if (!anchor) return { rows: original, anchored: 0 };
    const covered = Math.min(loanScheduleDates(income, startISO, original.length).filter(d => d <= anchor).length, original.length);
    const left = Number(debt.loanPayments) - covered;
    if (left <= 0) return { rows: original, anchored: 0 };
    const forward = buildLoanScheduleWithPayment(Number(debt.accountBalance), Number(debt.interestRate) || 0,
        left, perYear, Number(debt.paycheckPayment));
    if (forward.length === 0) return { rows: original, anchored: 0 };
    return { rows: original.slice(0, covered).concat(forward.map((r, i) => ({ ...r, n: covered + i + 1 }))), anchored: covered };
}

// Paydays of `income` from startISO through the end of month (year, month),
// exclusive of that month; stops counting once `limit` is reached.
function countLoanPaydaysBefore(income, startISO, year, month, limit) {
    let count = 0;
    let y = Number(startISO.slice(0, 4));
    let m = Number(startISO.slice(5, 7)) - 1;
    while (y * 12 + m < year * 12 + month && count < limit) {
        count += loanPaydaysIn(income, startISO, y, m).length;
        m++;
        if (m > 11) { m = 0; y++; }
    }
    return count;
}

/**
 * The deductions of a 401(k) loan in a calendar month (month is 0-indexed):
 * [{ date, amount, accountId, n }], one per payday of its income (honouring the
 * income's first pay date and end date) from the first payday on or after the
 * loan's start date. `amount` is the loan's level installment, the last one
 * the remainder so the balance ends at exactly 0; nothing follows once
 * `loanPayments` deductions are made or the balance is 0. `n` is the payment
 * number. Deducted from the account the income deposits to.
 */
export function getLoanDeductionsInMonth(debt, incomes, year, month) {
    const loan = resolveLoan(debt, incomes);
    if (!loan) return [];
    const { income, startISO, rows, paidOffISO } = loan;
    const before = countLoanPaydaysBefore(income, startISO, year, month, rows.length);
    if (before >= rows.length) return [];
    const out = [];
    loanPaydaysIn(income, startISO, year, month).forEach((date, i) => {
        const row = rows[before + i];
        if (row && !(paidOffISO && dateToISO(date) > paidOffISO)) out.push({ date, amount: row.payment, accountId: income.accountId ?? null, n: row.n });
    });
    return out;
}

/**
 * Warning keys for a 401(k) loan card (the text is the UI's job): the income is
 * gone or has an unsupported frequency ('incomeMissing'), has ended with a
 * balance still owed ('incomeEnded'), ends before the term does
 * ('termOutlivesIncome'), or its frequency no longer matches the stored
 * installment ('installmentMismatch'). The stored installment is never
 * recomputed silently.
 */
export function loanWarnings(debt, incomes, iso = todayISO()) {
    if (!isRetirementLoan(debt) || debt.archived) return [];
    if (!(Number(debt.accountBalance) > 0)) return [];
    const income = (Array.isArray(incomes) ? incomes : []).find(i => i && i.id === debt.incomeId);
    const perYear = income ? paychecksPerYear(income.frequency) : 0;
    if (!perYear) return ['incomeMissing'];
    const warnings = [];
    const loan = resolveLoan(debt, incomes);
    const endISO = getIncomeEndDate(income);
    if (loan && endISO) {
        // Months through the end month (the end date itself trims the last one).
        const last = countLoanPaydaysBefore(income, loan.startISO, Number(endISO.slice(0, 4)), Number(endISO.slice(5, 7)), loan.rows.length);
        if (last < loan.rows.length) warnings.push(isIncomeEnded(income, iso) ? 'incomeEnded' : 'termOutlivesIncome');
    } else if (isIncomeEnded(income, iso)) {
        warnings.push('incomeEnded');
    }
    const expected = computeInstallment(loanPrincipal(debt), Number(debt.interestRate) || 0, Number(debt.loanPayments), perYear);
    if (expected > 0 && Math.abs(expected - (Number(debt.paycheckPayment) || 0)) > 0.011) warnings.push('installmentMismatch');
    return warnings;
}

/**
 * What a 401(k) loan's schedule looks like against its income's paydays, for
 * the form and the card: { first, last, total, remaining, totalInterest }.
 * `first` and `last` are the first and last payday that carries a deduction
 * (`last` is null when the income ends before the schedule does), `total` the
 * number of deductions in the schedule, `remaining` those after `iso`.
 * null when there is nothing to deduct (see resolveLoan).
 */
export function getLoanPlanSummary(debt, incomes, iso = todayISO()) {
    const loan = resolveLoan(debt, incomes);
    if (!loan || !loan.owed) return null;
    const { income, startISO, rows } = loan;
    const dates = loanScheduleDates(income, startISO, rows.length);
    const totalInterest = Math.round(rows.reduce((s, r) => s + r.interest, 0) * 100) / 100;
    return {
        first: dates[0] ?? null,
        last: dates.length === rows.length ? dates[dates.length - 1] : null,
        total: rows.length,
        remaining: dates.filter(d => d > iso).length,
        totalInterest,
    };
}

// The first `count` payday dates (ISO) of `income` from startISO on.
function loanScheduleDates(income, startISO, count) {
    const dates = [];
    let y = Number(startISO.slice(0, 4));
    let m = Number(startISO.slice(5, 7)) - 1;
    for (let guard = 0; dates.length < count && guard < 1200; guard++) {
        for (const d of loanPaydaysIn(income, startISO, y, m)) {
            if (dates.length < count) dates.push(dateToISO(d));
        }
        m++;
        if (m > 11) { m = 0; y++; }
    }
    return dates;
}

// #864: the date of a 401(k) loan's last scheduled deduction (its payoff date),
// or the stored payoff date for a loan already paid off early. null without a
// schedule (see resolveLoan) or when the income ends before the last deduction
// (the loan is not repaid by payroll; as in getLoanPlanSummary).
export function getLoanPayoffISO(debt, incomes) {
    const loan = resolveLoan(debt, incomes);
    if (!loan) return null;
    if (loan.paidOffISO) return loan.paidOffISO;
    const dates = loanScheduleDates(loan.income, loan.startISO, loan.rows.length);
    return dates.length === loan.rows.length && dates.length > 0 ? dates[dates.length - 1] : null;
}

/**
 * The balance a 401(k) loan's schedule leaves after the deductions dated on or
 * before `iso`: the full principal before the first one, 0 after the last. A
 * loan entered after its start date (back-dated) starts from this, not from the
 * principal. null when there is no schedule (see resolveLoan). A schedule the
 * income ends before it completes counts only the paydays that exist.
 */
export function getLoanBalanceOn(debt, incomes, iso = todayISO()) {
    const loan = resolveLoan(debt, incomes);
    if (!loan) return null;
    const { income, startISO, rows } = loan;
    const done = loanScheduleDates(income, startISO, rows.length).filter(d => d <= iso).length;
    return done === 0 ? Math.round((loanPrincipal(debt) + Number.EPSILON) * 100) / 100 : rows[done - 1].balance;
}

/**
 * The change the server's daily loan sync (#851) makes to a 401(k) loan as its
 * paydays pass: { accountBalance, paidOffOn, balanceAsOf }, where
 * accountBalance is the balance after the deductions dated on or before `iso`,
 * balanceAsOf the last of those paydays (the new anchor) and paidOffOn that
 * payday once the balance reaches 0 (else null). With an anchor (balanceAsOf)
 * only the paydays after it count, deducted from the stored balance, so an
 * extra payment carries forward; without one (a legacy loan) the original
 * schedule applies and a stored balance at or below it is left alone. null
 * when there is nothing to change: no new payday, no schedule (see
 * resolveLoan) or already paid off. It never raises a balance.
 */
export function getLoanSyncUpdate(debt, incomes, iso = todayISO()) {
    if (typeof iso !== 'string' || !ISO_DATE.test(iso)) return null;
    const loan = resolveLoan(debt, incomes);
    if (!loan || !loan.owed) return null;
    const { income, startISO, rows, anchored } = loan;
    const past = loanScheduleDates(income, startISO, rows.length).filter(d => d <= iso);
    if (past.length <= anchored) return null;
    const scheduled = rows[past.length - 1].balance;
    if (!(scheduled < Number(debt.accountBalance) - 0.005)) return null;
    const asOf = past[past.length - 1];
    return { accountBalance: scheduled, paidOffOn: scheduled <= 0 ? asOf : null, balanceAsOf: asOf };
}
