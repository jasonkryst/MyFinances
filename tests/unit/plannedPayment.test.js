// How each debt is paid: the one rule behind every projected debt payment.
const { PAYMENT_METHODS, isStatementPaid, plannedDebtPayment, isFixedBelowMinimum } = require('../../src/debtPayoffSchedule.js');
const { debtMinimumPayment } = require('../../src/retirementLoan.js');
const { sanitizeDebt } = require('../../src/sanitizers.js');

const card = (o) => ({ debtType: 'creditCard', minimumPayment: 35, ...o });

describe('plannedDebtPayment', () => {
    test('is the minimum by default and for the minimum method', () => {
        expect(plannedDebtPayment(card(), [])).toBe(35);
        expect(plannedDebtPayment(card({ paymentMethod: 'minimum', paymentAmount: 150 }), [])).toBe(35);
        expect(plannedDebtPayment(null, [])).toBe(0);
    });

    test('is the larger of the amount and the minimum for fixed and statement', () => {
        expect(plannedDebtPayment(card({ paymentMethod: 'fixed', paymentAmount: 150 }), [])).toBe(150);
        expect(plannedDebtPayment(card({ paymentMethod: 'fixed', paymentAmount: 20 }), [])).toBe(35);
        expect(plannedDebtPayment(card({ paymentMethod: 'statement', paymentAmount: 800 }), [])).toBe(800);
        expect(plannedDebtPayment(card({ paymentMethod: 'statement', paymentAmount: 20 }), [])).toBe(35);
        expect(plannedDebtPayment(card({ paymentMethod: 'fixed', paymentAmount: null }), [])).toBe(35);
    });

    test('ignores the method on a fixed-amount debt and a 401(k) loan', () => {
        expect(plannedDebtPayment(card({ debtType: 'fixedAmount', paymentMethod: 'fixed', paymentAmount: 150 }), [])).toBe(35);
        const incomes = [{ id: 1, amount: 2000, frequency: 'monthly', nextPayDate: '2026-01-15', startDate: '2026-01-15' }];
        const loan = { debtType: 'retirementLoan', incomeId: 1, paycheckPayment: 100, loanPayments: 60, accountBalance: 5000, minimumPayment: 0, debtStartDate: '2026-01-01', paymentMethod: 'fixed', paymentAmount: 999 };
        const derived = debtMinimumPayment(loan, incomes);
        expect(derived).toBeGreaterThan(0);
        expect(plannedDebtPayment(loan, incomes)).toBe(derived);
    });
});

test('isStatementPaid is true only for an ordinary debt with the statement method', () => {
    expect(isStatementPaid(card({ paymentMethod: 'statement' }))).toBe(true);
    expect(isStatementPaid({ paymentMethod: 'statement' })).toBe(true);
    expect(isStatementPaid(card({ paymentMethod: 'fixed' }))).toBe(false);
    expect(isStatementPaid(card({ debtType: 'fixedAmount', paymentMethod: 'statement' }))).toBe(false);
    expect(isStatementPaid(card({ debtType: 'retirementLoan', paymentMethod: 'statement' }))).toBe(false);
    expect(isStatementPaid(null)).toBe(false);
});

test('isFixedBelowMinimum flags only a fixed amount under the minimum', () => {
    expect(isFixedBelowMinimum(card({ paymentMethod: 'fixed', paymentAmount: 20 }))).toBe(true);
    expect(isFixedBelowMinimum(card({ paymentMethod: 'fixed', paymentAmount: 35 }))).toBe(false);
    expect(isFixedBelowMinimum(card({ paymentMethod: 'statement', paymentAmount: 20 }))).toBe(false);
    expect(isFixedBelowMinimum(card({ debtType: 'fixedAmount', paymentMethod: 'fixed', paymentAmount: 20 }))).toBe(false);
    expect(isFixedBelowMinimum(card())).toBe(false);
});

describe('sanitizeDebt: payment method', () => {
    const pair = (o) => { const d = sanitizeDebt(card(o), 1); return [d.paymentMethod, d.paymentAmount]; };

    test('keeps a valid pair, rounded to cents', () => {
        expect(pair({ paymentMethod: 'fixed', paymentAmount: 150 })).toEqual(['fixed', 150]);
        expect(pair({ paymentMethod: 'statement', paymentAmount: '812.404' })).toEqual(['statement', 812.4]);
    });

    test('a fixed amount below the minimum is kept (a later minimum can rise past it)', () => {
        expect(pair({ paymentMethod: 'fixed', paymentAmount: 20 })).toEqual(['fixed', 20]);
    });

    test.each([null, undefined, 0, 0.001, -5, 'abc'])('an amount of %p falls back to the minimum', (paymentAmount) => {
        expect(pair({ paymentMethod: 'fixed', paymentAmount })).toEqual(['minimum', null]);
        expect(pair({ paymentMethod: 'statement', paymentAmount })).toEqual(['minimum', null]);
    });

    test('an unknown or missing method is the minimum, which carries no amount', () => {
        expect(pair({})).toEqual(['minimum', null]);
        expect(pair({ paymentMethod: 'bogus', paymentAmount: 100 })).toEqual(['minimum', null]);
        expect(pair({ paymentMethod: 'minimum', paymentAmount: 100 })).toEqual(['minimum', null]);
    });

    test('loans and fixed-amount debts are always the minimum', () => {
        expect(pair({ debtType: 'fixedAmount', paymentMethod: 'fixed', paymentAmount: 100 })).toEqual(['minimum', null]);
        expect(pair({ debtType: 'retirementLoan', paymentMethod: 'statement', paymentAmount: 100 })).toEqual(['minimum', null]);
    });

    test('lists the three methods', () => {
        expect(PAYMENT_METHODS).toEqual(['minimum', 'fixed', 'statement']);
    });
});
