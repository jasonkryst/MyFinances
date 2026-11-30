// 401(k) loan in the payoff engine: a plain interest-bearing debt whose
// avalanche position comes from the caller's `rankingRate`.
const DebtCalculator = require('../../src/debtCalculator.js');

beforeAll(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 0, 10, 12, 0, 0));
});
afterAll(() => jest.useRealTimers());

const loan = (fields = {}) => ({
    name: 'Loan', debtType: 'retirementLoan', accountBalance: 5000, interestRate: 6,
    minimumPayment: 100, ...fields,
});
const card = (fields = {}) => ({
    name: 'Card', debtType: 'creditCard', accountBalance: 5000, interestRate: 22,
    minimumPayment: 100, ...fields,
});

const firstTarget = (debts, strategy) => {
    const { paymentPlan } = DebtCalculator.calculatePaymentPlan(debts, 1000, strategy);
    const first = paymentPlan[0].payments;
    // The debt that received the most in month 1 got the overage.
    return first.slice().sort((a, b) => b.payment - a.payment)[0].debtName
        || first.slice().sort((a, b) => b.payment - a.payment)[0].name;
};

describe('retirementLoan in calculatePaymentPlan', () => {
    test('uses accountBalance and the minimum payment, and gets paid off', () => {
        const { paymentPlan, workingDebts } = DebtCalculator.calculatePaymentPlan([loan()], 500, 'avalanche');
        expect(workingDebts[0].balance).toBe(0);
        expect(workingDebts[0].paidOffMonth).toBeGreaterThan(0);
        expect(workingDebts[0].totalInterest).toBeGreaterThan(0);
        expect(paymentPlan.length).toBe(workingDebts[0].paidOffMonth);
    });

    test('its minimum counts toward the required total', () => {
        expect(() => DebtCalculator.calculatePaymentPlan([loan({ minimumPayment: 300 })], 200, 'avalanche'))
            .toThrow(/less than total minimum/);
    });

    test('avalanche: rankingRate overrides the stated rate (effective 9% beats a 4% card)', () => {
        const debts = [card({ interestRate: 4 }), loan({ interestRate: 3, rankingRate: 9 })];
        expect(firstTarget(debts, 'avalanche')).toBe('Loan');
    });

    test('avalanche: 22% card ranks above a loan with a 9% effective rate', () => {
        const debts = [loan({ interestRate: 30, rankingRate: 9 }), card()];
        expect(firstTarget(debts, 'avalanche')).toBe('Card');
    });

    test('avalanche: stated mode (rankingRate = 6) puts the 22% card first, a 4% card behind', () => {
        expect(firstTarget([loan({ rankingRate: 6 }), card()], 'avalanche')).toBe('Card');
        expect(firstTarget([loan({ rankingRate: 6 }), card({ interestRate: 4 })], 'avalanche')).toBe('Loan');
    });

    test('without a rankingRate the stated rate orders it', () => {
        expect(firstTarget([card({ interestRate: 4 }), loan()], 'avalanche')).toBe('Loan');
    });

    test('rankingRate of 0 is honoured, not replaced by the stated rate', () => {
        expect(firstTarget([card({ interestRate: 4 }), loan({ rankingRate: 0 })], 'avalanche')).toBe('Card');
    });

    test('snowball ignores rankingRate (smallest balance first)', () => {
        const debts = [card({ accountBalance: 9000 }), loan({ accountBalance: 2000, rankingRate: 0 })];
        expect(firstTarget(debts, 'snowball')).toBe('Loan');
        const debts2 = [card({ accountBalance: 1000 }), loan({ accountBalance: 2000, rankingRate: 99 })];
        expect(firstTarget(debts2, 'snowball')).toBe('Card');
    });

    test('interest accrues at the stated rate, not the ranking rate', () => {
        const a = DebtCalculator.calculatePaymentPlan([loan({ rankingRate: 0 })], 500, 'avalanche');
        const b = DebtCalculator.calculatePaymentPlan([loan({ rankingRate: 50 })], 500, 'avalanche');
        expect(a.workingDebts[0].totalInterest).toBeCloseTo(b.workingDebts[0].totalInterest, 6);
    });

    test('promo fields on a loan are ignored', () => {
        const d = loan({ promoRate: 0, promoEndDate: '2030-01-01', deferredInterest: true });
        expect(DebtCalculator.hasPromo(d)).toBe(false);
        const a = DebtCalculator.calculatePaymentPlan([d], 500, 'avalanche');
        const b = DebtCalculator.calculatePaymentPlan([loan()], 500, 'avalanche');
        expect(a.workingDebts[0].totalInterest).toBeCloseTo(b.workingDebts[0].totalInterest, 6);
        expect(a.workingDebts[0].deferredCharged).toBe(0);
    });
});
