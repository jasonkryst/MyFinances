// Browser glue between the app's state and the pure 401(k) loan maths
// (retirementLoan.js): builds the debt list DebtCalculator receives and the
// short ranking label a loan carries wherever debts are ranked.

import { prepareDebtsForEngine, debtMinimumPayment, getRankingBasis, includedLoanPrincipal, LOAN_BASIS_LABEL_KEYS } from './retirementLoan.js';
import { getRetirementLoanRanking } from './settings.js';
import { getDebtRateOn } from './promoApr.js';
import { todayISO } from './utils.js';
import { t, plural } from './i18n.js';
import { formatCurrency } from './utils.js';

// `debts` with every 401(k) loan carrying its monthly minimum, ranking rate
// and a missing-income flag. Other debts are passed through untouched.
export function engineDebts(app, debts = app.debts) {
    const today = todayISO();
    return prepareDebtsForEngine(debts, {
        incomes: app.incomes,
        accounts: app.accounts,
        mode: getRetirementLoanRanking(app),
        statedRateOf: (d) => getDebtRateOn(d, today),
    });
}

// The monthly minimum of one debt (derived for a 401(k) loan).
export function minPaymentOf(app, debt) {
    return debtMinimumPayment(debt, app.incomes);
}

// The sum of the monthly minimums of `debts` (default: all of them).
export function totalMinimumPayment(app, debts = app.debts) {
    return (debts || []).reduce((s, d) => s + minPaymentOf(app, d), 0);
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
