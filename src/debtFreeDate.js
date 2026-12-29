// The debt-free date (#942): the day the last debt is paid off. One rule for
// Scenarios (scenarioCore.js) and GET /api/summary (summaryCore.js, on the
// server). Pure: never import ui.js, settings.js, storage.js or any other
// DOM/network module from here.
import { buildDebtSchedules } from './committedPlan.js';
import { isStatementPaid } from './debtPayoffSchedule.js';
import { isRetirementLoan, getLoanMinimumPayment } from './retirementLoan.js';
import { dateToISO, isIncomeEnded } from './utils.js';

// How far a debt or a 401(k) loan is followed to find its payoff (50 years).
export const PAYOFF_SEARCH_MONTHS = 600;

// A 401(k) loan is repaid from payroll: its installment while the linked income
// runs (the income may end in a scenario), at its stated rate.
export function loanPayoff(debt, incomes, now) {
    let balance = Number(debt.accountBalance) || 0;
    if (!(balance > 0)) return { paidOffOn: null, neverPaysOff: false };
    const income = (incomes || []).find(i => i && i.id === debt.incomeId);
    const monthly = getLoanMinimumPayment(debt, incomes).amount;
    const rate = (Number(debt.interestRate) || 0) / 1200;
    for (let i = 1; i <= PAYOFF_SEARCH_MONTHS; i++) {
        const first = new Date(now.getFullYear(), now.getMonth() + i, 1);
        if (income && isIncomeEnded(income, dateToISO(first))) break;
        balance = balance * (1 + rate) - monthly;
        if (balance <= 0.005) {
            return { paidOffOn: dateToISO(new Date(first.getFullYear(), first.getMonth() + 1, 0)), neverPaysOff: false };
        }
    }
    return { paidOffOn: null, neverPaysOff: true };
}

/**
 * When the last debt ends, under the committed plan or each debt's planned payment.
 * Archived debts and cards paid by statement balance are left out; 401(k) loans
 * count (never toward net worth).
 * @param {Map} [schedules] buildDebtSchedules' result, when the caller has it
 * @returns {{ debtFree: string|null, neverPaysOff: boolean }} debtFree is an ISO date
 */
export function computeDebtFree(state, now, schedules = buildDebtSchedules(state, dateToISO(now))) {
    const payoffs = [];
    for (const [debt, schedule] of schedules) {
        if (!debt.archived && !isStatementPaid(debt)) payoffs.push(schedule);
    }
    for (const debt of state.debts || []) {
        if (!debt.archived && isRetirementLoan(debt)) payoffs.push(loanPayoff(debt, state.incomes, now));
    }
    if (payoffs.some(p => p.neverPaysOff)) return { debtFree: null, neverPaysOff: true };
    const dates = payoffs.map(p => p.paidOffOn).filter(Boolean).sort();
    return { debtFree: dates.length ? dates[dates.length - 1] : null, neverPaysOff: false };
}
