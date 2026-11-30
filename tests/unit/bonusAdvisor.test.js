// Bonus Advisor with a 401(k) loan: candidates and the leftover target use the
// ranking rate, and the loan's label travels with the advice.
jest.mock('../../src/ui.js', () => ({ showAlertModal: jest.fn() }));
global.DebtCalculator = require('../../src/debtCalculator.js');

const { calculateBonusAdvice } = require('../../src/bonusAdvisor.js');

beforeAll(() => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date(2026, 0, 10, 12, 0, 0));
});
afterAll(() => jest.useRealTimers());

const loan = (f = {}) => ({
    id: 1, name: 'Loan', debtType: 'retirementLoan', accountBalance: 5000, interestRate: 6,
    minimumPayment: 100, rankingRate: 9, rankingBasis: 'effective', ...f,
});
const card = (f = {}) => ({
    id: 2, name: 'Card', debtType: 'creditCard', accountBalance: 6000, interestRate: 22, minimumPayment: 100, ...f,
});
const advice = (debts, extra = {}) => calculateBonusAdvice({
    bonusAmount: 1000, debts, monthlyPayment: 600, strategy: 'avalanche', accountRate: 0, ...extra,
}).cashFlow;

describe('Bonus Advisor with a retirement loan', () => {
    test('the loan is a candidate: a bonus that covers it eliminates it', () => {
        const a = advice([loan({ accountBalance: 800 }), card()]);
        expect(a.applicable).toBe(true);
        expect(a.eliminationPlan.eliminatedDebts.map(d => d.name)).toEqual(['Loan']);
    });

    test('leftover goes to the highest ranking rate, which can be the loan (effective 9% over a 4% card)', () => {
        const a = advice([card({ interestRate: 4 }), loan({ interestRate: 3 })]);
        expect(a.eliminationPlan.remainderTargetName).toBe('Loan');
        expect(a.eliminationPlan.remainderTargetBasis).toBe('effective');
    });

    test('leftover goes to the 22% card over a loan ranked 9%', () => {
        const a = advice([loan({ interestRate: 30 }), card()]);
        expect(a.eliminationPlan.remainderTargetName).toBe('Card');
        expect(a.eliminationPlan.remainderTargetBasis).toBeNull();
    });

    test('monthly interest reduction uses the stated rate (real cash flow), not the ranking rate', () => {
        const a = advice([loan({ interestRate: 6, rankingRate: 9 })]);
        expect(a.eliminationPlan.remainderTargetName).toBe('Loan');
        expect(a.eliminationPlan.monthlyInterestReduction).toBeCloseTo(1000 * 0.06 / 12, 2);
    });

    test('the interest filter classifies a loan by its ranking rate', () => {
        const zeroRanked = loan({ rankingRate: 0, interestRate: 6, rankingBasis: 'effective' });
        const bearing = advice([zeroRanked, card()], { eliminationFilter: 'interestBearing' });
        expect(bearing.eliminationPlan.eliminatedDebts.map(d => d.name)).not.toContain('Loan');
        const none = advice([zeroRanked, card()], { eliminationFilter: 'noInterest' });
        expect(none.eliminationPlan.remainderTargetName).toBe('Loan');
    });

    test('the cash-flow plan puts the stimulus on the loan when it ranks first', () => {
        // Same stated rates; only the ranking differs. Ranked first, the 900
        // loan is cleared by the 1000 bonus and its minimum is freed.
        const first = advice([card({ interestRate: 4 }), loan({ interestRate: 3, rankingRate: 9, accountBalance: 900 })]);
        const last = advice([card({ interestRate: 4 }), loan({ interestRate: 3, rankingRate: 1, accountBalance: 900 })]);
        expect(first.freedMonthly).toBeGreaterThan(last.freedMonthly);
    });

    test('without loans the advice is unchanged (no basis)', () => {
        const a = advice([card(), card({ id: 3, name: 'Card2', interestRate: 15 })]);
        expect(a.eliminationPlan.remainderTargetBasis).toBeNull();
    });
});
