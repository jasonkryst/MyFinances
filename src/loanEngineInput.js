// Browser glue between the app's state and the pure payment rules (401(k) loan
// maths in retirementLoan.js, payment methods in debtPayoffSchedule.js): builds the debt list DebtCalculator receives and the
// short ranking label a loan carries wherever debts are ranked.

import { prepareDebtsForEngine, debtMinimumPayment, getRankingBasis, includedLoanPrincipal, LOAN_BASIS_LABEL_KEYS } from './retirementLoan.js';
import { currentPlannedPayment, isStatementPaid } from './debtPayoffSchedule.js';
import { getRetirementLoanRanking } from './settings.js';
import { getDebtRateOn } from './promoApr.js';
import { todayISO } from './utils.js';
import { t, plural } from './i18n.js';
import { formatCurrency } from './utils.js';

// `debts` with every 401(k) loan carrying its monthly minimum, ranking rate
// and a missing-income flag. A debt paid a fixed amount carries that amount as
// its required payment; one paid by statement balance is a monthly expense, not
// a debt being cleared, so it is left out. Other debts are passed through untouched.
export function engineDebts(app, debts = app.debts) {
    const today = todayISO();
    const planned = (debts || []).filter(d => !isStatementPaid(d)).map(d => {
        const payment = currentPlannedPayment(d, app.incomes);
        return d.debtType === 'retirementLoan' || payment === (Number(d.minimumPayment) || 0) ? d : { ...d, minimumPayment: payment };
    });
    return prepareDebtsForEngine(planned, {
        incomes: app.incomes,
        accounts: app.accounts,
        mode: getRetirementLoanRanking(app),
        statedRateOf: (d) => getDebtRateOn(d, today),
    });
}

// Archiving a debt is how its payment stops.
export function activeDebts(app) {
    return (app.debts || []).filter(d => !d.archived);
}

// The monthly minimum of one debt (derived for a 401(k) loan).
export function minPaymentOf(app, debt) {
    return debtMinimumPayment(debt, app.incomes);
}

// The sum of the monthly minimums of `debts` (default: the active ones).
export function totalMinimumPayment(app, debts = activeDebts(app)) {
    return (debts || []).reduce((s, d) => s + minPaymentOf(app, d), 0);
}

// What will really be paid each month for `debts`: cash flow, never debt-to-income.
export function totalPlannedPayment(app, debts = activeDebts(app)) {
    return (debts || []).reduce((s, d) => s + currentPlannedPayment(d, app.incomes), 0);
}

// The least a payoff plan over `debts` accepts as its monthly payment.
export function engineRequiredPayment(app, debts = app.debts) {
    return engineDebts(app, debts).reduce((s, d) => s + (d.minimumPayment || 0), 0);
}

// What a month's income leaves for the payoff plan: everything the plan does not
// pay itself. The plan's payment covers its own debts, so only the cards paid by
// statement balance, which it leaves out, come off (#876).
export function planBudget(app, monthlyIncome) {
    const bills = (app.bills || []).reduce((s, b) => s + (b.amount || 0), 0);
    const expenses = (app.expenses || []).reduce((s, e) => s + (e.budgetAmount || 0), 0);
    return Math.max(0, monthlyIncome - bills - expenses - totalPlannedPayment(app, activeDebts(app).filter(isStatementPaid)));
}

export function statementPaidCount(app) {
    return activeDebts(app).filter(isStatementPaid).length;
}

// "1 card paid by statement balance is not in this plan.", or '' with none. A card
// switched after the plan was calculated is still in the plan on screen (#876).
export function statementPaidNote(app) {
    const planned = new Set((app.lastWorkingDebts || []).map(d => d.id));
    const count = activeDebts(app).filter(d => isStatementPaid(d) && !planned.has(d.id)).length;
    return count > 0 ? plural('strategy.statementPaidNote', count) : '';
}

// "Includes 401(k) loan: $X" for the plan on screen, or '' when its working
// debts hold no loan (nothing to include).
export function includedLoanNote(app) {
    const { count, amount } = includedLoanPrincipal(app.lastWorkingDebts);
    return count > 0 ? plural('plan.includesRetirementLoan', count, { amount: formatCurrency(amount) }) : '';
}

// Short ranking label for a loan ('' for any other debt).
export function loanRankingLabel(app, debt) {
    const basis = getRankingBasis(debt, app.accounts, getRetirementLoanRanking(app));
    return basis ? t(LOAN_BASIS_LABEL_KEYS[basis]) : '';
}
