// #942: the debt-free date, one rule for Scenarios and GET /api/summary.
import { computeDebtFree, loanPayoff } from '../../src/debtFreeDate.js';

const NOW = new Date(2026, 11, 15, 12);
const debt = (extra = {}) => ({
    id: 1, name: 'Card', accountBalance: 1000, interestRate: 0, minimumPayment: 100, dueDate: 20, balanceAsOf: '2026-12-15', ...extra
});
const INCOME = { id: 7, amount: 3000, frequency: 'monthly', firstPayDate: '2026-01-05' };
const loan = (extra = {}) => ({ id: 9, debtType: 'retirementLoan', accountBalance: 1200, interestRate: 0, paycheckPayment: 100, incomeId: 7, ...extra });

beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(NOW); });
afterEach(() => jest.useRealTimers());

const free = (debts, extra = {}) => computeDebtFree({ debts, incomes: [INCOME], accounts: [], committedPlan: null, ...extra }, NOW);

test('no debts: no date, and not "never"', () => {
    expect(free([])).toEqual({ debtFree: null, neverPaysOff: false });
    expect(computeDebtFree({}, NOW)).toEqual({ debtFree: null, neverPaysOff: false });
});

test('the date is the last payoff of all the debts', () => {
    const short = free([debt()]).debtFree;
    const long = free([debt({ id: 2, accountBalance: 3000 })]).debtFree;
    // $1000 at $100 from Dec 20: the tenth payment is Sep 2027.
    expect(short).toMatch(/^2027-09/);
    expect(long > short).toBe(true);
    expect(free([debt(), debt({ id: 2, accountBalance: 3000 })]).debtFree).toBe(long);
    expect(free([debt({ id: 2, accountBalance: 3000 }), debt()]).debtFree).toBe(long);
});

test('one debt that never pays off removes the date', () => {
    const r = free([debt(), debt({ id: 2, interestRate: 30, accountBalance: 10000, minimumPayment: 20 })]);
    expect(r).toEqual({ debtFree: null, neverPaysOff: true });
});

test('archived debts and cards paid by statement do not count', () => {
    const stuck = { id: 2, interestRate: 30, accountBalance: 10000, minimumPayment: 20 };
    expect(free([debt(), debt({ ...stuck, archived: true })]).neverPaysOff).toBe(false);
    expect(free([debt({ ...stuck, debtType: 'creditCard', paymentMethod: 'statement' })])).toEqual({ debtFree: null, neverPaysOff: false });
});

test('a 401(k) loan counts, and never ends when its income ends first', () => {
    expect(free([loan()]).debtFree).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(free([loan()], { incomes: [{ ...INCOME, endDate: '2027-01-31' }] })).toEqual({ debtFree: null, neverPaysOff: true });
    expect(free([loan({ archived: true })])).toEqual({ debtFree: null, neverPaysOff: false });
});

test('a repaid 401(k) loan has no payoff ahead', () => {
    expect(loanPayoff(loan({ accountBalance: 0 }), [INCOME], NOW)).toEqual({ paidOffOn: null, neverPaysOff: false });
});
