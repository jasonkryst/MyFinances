import {
    paychecksPerYear, computeInstallment, monthlyEquivalent, buildLoanSchedule, getRankingRate, isValidLoanTerms,
} from '../../src/retirementLoan.js';

describe('paychecksPerYear', () => {
    test.each([
        ['weekly', 52], ['biweekly', 26], ['bi-weekly', 26], ['twice_monthly', 24], ['monthly', 12],
    ])('%s is %i', (f, n) => expect(paychecksPerYear(f)).toBe(n));

    test.each(['quarterly', 'yearly', '', undefined, null, 12, 'WEEKLY'])('rejects %p', (f) => {
        expect(paychecksPerYear(f)).toBe(0);
    });
});

describe('computeInstallment', () => {
    test('matches the annuity formula within a cent', () => {
        const r = 0.08 / 26;
        const exact = 10000 * r / (1 - Math.pow(1 + r, -130));
        expect(Math.abs(computeInstallment(10000, 8, 130, 26) - exact)).toBeLessThanOrEqual(0.01);
    });
    test('0% divides principal equally', () => {
        expect(computeInstallment(1200, 0, 12, 12)).toBe(100);
        expect(computeInstallment(1000, 0, 3, 12)).toBe(333.33);
    });
    test('one period pays principal plus one period of interest', () => {
        expect(computeInstallment(1200, 12, 1, 12)).toBe(1212);
    });
    test('rounded to cents', () => {
        const v = computeInstallment(7777, 6.5, 77, 24);
        expect(Math.round(v * 100) / 100).toBe(v);
    });
    test('zero principal is 0', () => expect(computeInstallment(0, 8, 10, 12)).toBe(0));
    test.each([
        [-1, 8, 10, 12], [1000, 8, 0, 12], [1000, 8, -5, 12], [1000, 8, 2.5, 12], [1000, 8, 10, 0],
        [NaN, 8, 10, 12], [1000, NaN, 10, 12], [1000, 8, NaN, 12], [1000, 8, 10, NaN], [1000, -1, 10, 12],
        [Infinity, 8, 10, 12],
    ])('invalid input %p %p %p %p returns 0', (p, r, n, y) => {
        expect(computeInstallment(p, r, n, y)).toBe(0);
    });
});

describe('monthlyEquivalent', () => {
    test('scales by paychecks per year over 12', () => {
        expect(monthlyEquivalent(100, 26)).toBeCloseTo(216.6667, 3);
        expect(monthlyEquivalent(100, 12)).toBe(100);
        expect(monthlyEquivalent(100, 52)).toBeCloseTo(433.3333, 3);
    });
    test('invalid is 0', () => {
        expect(monthlyEquivalent(NaN, 12)).toBe(0);
        expect(monthlyEquivalent(100, NaN)).toBe(0);
    });
});

describe('buildLoanSchedule', () => {
    test('ends at exactly 0 and totals reconcile', () => {
        const s = buildLoanSchedule(10000, 8, 130, 26);
        expect(s).toHaveLength(130);
        expect(s[0].n).toBe(1);
        expect(s[129].balance).toBe(0);
        const pay = s.reduce((a, r) => a + r.payment, 0);
        const int = s.reduce((a, r) => a + r.interest, 0);
        const prin = s.reduce((a, r) => a + r.principal, 0);
        expect(Math.abs(prin - 10000)).toBeLessThan(0.005);
        expect(Math.abs(pay - (10000 + int))).toBeLessThan(0.005);
        expect(Math.abs(s[129].payment - s[0].payment)).toBeLessThan(1);
    });
    test('0% schedule is level', () => {
        const s = buildLoanSchedule(1200, 0, 12, 12);
        expect(s.every(r => r.interest === 0 && r.payment === 100)).toBe(true);
        expect(s[11].balance).toBe(0);
    });
    test('rounding remainder lands on the last row', () => {
        const s = buildLoanSchedule(1000, 0, 3, 12);
        expect(s.map(r => r.payment)).toEqual([333.33, 333.33, 333.34]);
        expect(s[2].balance).toBe(0);
    });
    test('one period', () => {
        const s = buildLoanSchedule(1200, 12, 1, 12);
        expect(s).toEqual([{ n: 1, payment: 1212, interest: 12, principal: 1200, balance: 0 }]);
    });
    test('invalid input yields an empty schedule', () => {
        expect(buildLoanSchedule(1000, 8, 0, 12)).toEqual([]);
        expect(buildLoanSchedule(-1000, 8, 10, 12)).toEqual([]);
        expect(buildLoanSchedule(NaN, 8, 10, 12)).toEqual([]);
        expect(buildLoanSchedule(1000, 8, 10, 0)).toEqual([]);
        expect(buildLoanSchedule(1000, 8, 2.5, 12)).toEqual([]);
        expect(buildLoanSchedule(0, 8, 10, 12)).toEqual([]);
    });
});

describe('getRankingRate', () => {
    const loan = { id: 'l', debtType: 'retirementLoan', retirementAccountId: 'a1', interestRate: 8 };
    const accts = [{ id: 'a1', rateOfReturn: 6 }, { id: 'a2', rateOfReturn: 0 }];

    test('effective uses the account rate of return', () => {
        expect(getRankingRate(loan, accts, 'effective')).toBe(6);
    });
    test('stated uses the stated rate', () => {
        expect(getRankingRate(loan, accts, 'stated')).toBe(8);
    });
    test('falls back to stated when account is missing or return is 0/absent', () => {
        expect(getRankingRate(loan, [], 'effective')).toBe(8);
        expect(getRankingRate(loan, undefined, 'effective')).toBe(8);
        expect(getRankingRate({ ...loan, retirementAccountId: 'a2' }, accts, 'effective')).toBe(8);
        expect(getRankingRate(loan, [{ id: 'a1' }], 'effective')).toBe(8);
        expect(getRankingRate(loan, [{ id: 'a1', rateOfReturn: 'x' }], 'effective')).toBe(8);
    });
    test('negative return clamps to 0 (no fallback)', () => {
        expect(getRankingRate(loan, [{ id: 'a1', rateOfReturn: -3 }], 'effective')).toBe(0);
    });
    test('non-loan debts return their current rate in both modes', () => {
        const card = { id: 'c', debtType: 'creditCard', interestRate: 21, retirementAccountId: 'a1' };
        expect(getRankingRate(card, accts, 'effective')).toBe(21);
        expect(getRankingRate(card, accts, 'stated')).toBe(21);
    });
    test('uses the supplied statedRateOf accessor', () => {
        const card = { debtType: 'creditCard', interestRate: 21 };
        expect(getRankingRate(card, accts, 'effective', () => 3)).toBe(3);
        expect(getRankingRate(loan, [], 'effective', () => 5)).toBe(5);
        expect(getRankingRate(loan, accts, 'stated', () => 5)).toBe(5);
    });
    test('null debt is 0', () => expect(getRankingRate(null, accts, 'effective')).toBe(0));
});

describe('isValidLoanTerms', () => {
    test('valid terms, including zero principal, 0% and 100%', () => {
        expect(isValidLoanTerms(10000, 8, 130, 26)).toBe(true);
        expect(isValidLoanTerms(0, 8, 10, 12)).toBe(true);
        expect(isValidLoanTerms(1000, 0, 1, 52)).toBe(true);
        expect(isValidLoanTerms(1000, 100, 10, 24)).toBe(true);
    });
    test.each([
        [NaN, 8, 10, 12], [Infinity, 8, 10, 12], [-1, 8, 10, 12],
        [1000, NaN, 10, 12], [1000, Infinity, 10, 12], [1000, -0.01, 10, 12], [1000, 100.01, 10, 12],
        [1000, 8, NaN, 12], [1000, 8, Infinity, 12], [1000, 8, 0, 12], [1000, 8, 2.5, 12], [1000, 8, -1, 12],
        [1000, 8, 10, 4], [1000, 8, 10, 13], [1000, 8, 10, 0], [1000, 8, 10, NaN],
        ['1000', 8, 10, 12], [1000, 8, '10', 12],
    ])('rejects %p %p %p %p', (p, r, n, y) => {
        expect(isValidLoanTerms(p, r, n, y)).toBe(false);
    });
    test('rate above 100 yields 0 / []', () => {
        expect(computeInstallment(1000, 100.01, 10, 12)).toBe(0);
        expect(buildLoanSchedule(1000, 100.01, 10, 12)).toEqual([]);
    });
    test('unsupported perYear yields 0 / []', () => {
        expect(computeInstallment(1000, 8, 10, 13)).toBe(0);
        expect(buildLoanSchedule(1000, 8, 10, 4)).toEqual([]);
    });
});

describe('tiny rates', () => {
    test('1e-13 percent rate stays finite and near principal/periods', () => {
        const v = computeInstallment(1200, 1e-13, 12, 12);
        expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(v - 100)).toBeLessThanOrEqual(0.01);
        const s = buildLoanSchedule(1200, 1e-13, 12, 12);
        expect(s).toHaveLength(12);
        expect(s[11].balance).toBe(0);
    });
});

// ---- Task 9: engine input helpers ------------------------------------------
describe('engine input helpers', () => {
    const { isRetirementLoan, getLoanMinimumPayment, debtMinimumPayment, getRankingBasis, prepareDebtsForEngine }
        = require('../../src/retirementLoan.js');
    const incomes = [{ id: 7, frequency: 'biweekly' }, { id: 8, frequency: 'weekly' }];
    const accounts = [{ id: 3, type: 'retirement', rateOfReturn: 9 }, { id: 4, type: 'retirement', rateOfReturn: 0 }];
    const loan = (f = {}) => ({
        id: 1, name: 'L', debtType: 'retirementLoan', accountBalance: 5000, interestRate: 6, minimumPayment: 0,
        retirementAccountId: 3, incomeId: 7, paycheckPayment: 120, loanPayments: 50, ...f,
    });
    const card = { id: 2, name: 'C', debtType: 'creditCard', accountBalance: 1000, interestRate: 22, minimumPayment: 40 };

    test('isRetirementLoan', () => {
        expect(isRetirementLoan(loan())).toBe(true);
        expect(isRetirementLoan(card)).toBe(false);
        expect(isRetirementLoan(null)).toBe(false);
    });

    test('loan minimum is the installment times paychecks per year over 12', () => {
        expect(getLoanMinimumPayment(loan(), incomes)).toEqual({ amount: 120 * 26 / 12, missingIncome: false });
        expect(getLoanMinimumPayment(loan({ incomeId: 8 }), incomes).amount).toBe(120 * 52 / 12);
    });

    test('a missing income falls back to the stored payment at 12 per year and is flagged', () => {
        expect(getLoanMinimumPayment(loan({ incomeId: 99 }), incomes)).toEqual({ amount: 120, missingIncome: true });
        expect(getLoanMinimumPayment(loan({ incomeId: null }), incomes)).toEqual({ amount: 120, missingIncome: true });
        expect(getLoanMinimumPayment(loan({ incomeId: 7 }), undefined).missingIncome).toBe(true);
    });

    test('an unsupported income frequency counts as missing', () => {
        expect(getLoanMinimumPayment(loan(), [{ id: 7, frequency: 'yearly' }]).missingIncome).toBe(true);
    });

    test('a missing paycheck payment is 0', () => {
        expect(getLoanMinimumPayment(loan({ paycheckPayment: null }), incomes).amount).toBe(0);
    });

    test('a paid-off loan (balance 0 or missing) has no minimum and never flags a missing income', () => {
        expect(getLoanMinimumPayment(loan({ accountBalance: 0 }), incomes)).toEqual({ amount: 0, missingIncome: false });
        expect(getLoanMinimumPayment(loan({ accountBalance: 0, incomeId: 99 }), incomes)).toEqual({ amount: 0, missingIncome: false });
        expect(getLoanMinimumPayment(loan({ accountBalance: null }), incomes).amount).toBe(0);
        expect(debtMinimumPayment(loan({ accountBalance: 0 }), incomes)).toBe(0);
        expect(prepareDebtsForEngine([loan({ accountBalance: 0 })], { incomes })[0].minimumPayment).toBe(0);
        // a positive balance keeps its installment
        expect(getLoanMinimumPayment(loan({ accountBalance: 0.01 }), incomes).amount).toBe(120 * 26 / 12);
    });

    test('nextPaidOffOn: set on above 0 -> 0, cleared above 0, otherwise untouched', () => {
        const { nextPaidOffOn } = require('../../src/retirementLoan.js');
        expect(nextPaidOffOn(loan({ accountBalance: 0 }), 500, '2026-03-01')).toBe('2026-03-01');
        expect(nextPaidOffOn(loan({ accountBalance: 10, paidOffOn: '2026-01-01' }), 0, '2026-03-01')).toBeNull();
        expect(nextPaidOffOn(loan({ accountBalance: 0, paidOffOn: '2026-01-01' }), 0, '2026-03-01')).toBe('2026-01-01');
        expect(nextPaidOffOn(loan({ accountBalance: 0 }), 0, '2026-03-01')).toBeNull();
        expect(nextPaidOffOn(loan({ accountBalance: 500, paidOffOn: '2026-01-01' }), 500, '2026-03-01')).toBeNull();
        expect(nextPaidOffOn({ ...card, accountBalance: 0, paidOffOn: '2026-01-01' }, 500, '2026-03-01')).toBeNull();
        expect(nextPaidOffOn(null, 5, '2026-03-01')).toBeNull();
    });

    test('nextBalanceAsOf (#851): a changed or confirmed balance is dated today, otherwise the old date stays', () => {
        const { nextBalanceAsOf } = require('../../src/retirementLoan.js');
        expect(nextBalanceAsOf(loan({ accountBalance: 400, balanceAsOf: '2026-01-01' }), 500, '2026-03-01')).toBe('2026-03-01');
        expect(nextBalanceAsOf(loan({ accountBalance: 500, balanceAsOf: '2026-01-01' }), 500, '2026-03-01')).toBe('2026-01-01');
        expect(nextBalanceAsOf(loan({ accountBalance: 500.004, balanceAsOf: '2026-01-01' }), 500, '2026-03-01')).toBe('2026-01-01');
        expect(nextBalanceAsOf(loan({ accountBalance: 500 }), 500, '2026-03-01')).toBeNull();
        expect(nextBalanceAsOf(loan({ accountBalance: 500, balanceAsOf: '2026-01-01' }), 500, '2026-03-01', true)).toBe('2026-03-01');
        // every debt type (#854), not only a loan
        expect(nextBalanceAsOf({ ...card, accountBalance: 1, balanceAsOf: '2026-01-01' }, 500, '2026-03-01')).toBe('2026-03-01');
        expect(nextBalanceAsOf({ ...card, accountBalance: 500, balanceAsOf: '2026-01-01' }, 500, '2026-03-01')).toBe('2026-01-01');
        expect(nextBalanceAsOf({ ...card, accountBalance: 500, balanceAsOf: '2026-01-01' }, 500, '2026-03-01', true)).toBe('2026-03-01');
        expect(nextBalanceAsOf(null, 5, '2026-03-01')).toBeNull();
        // #873: with no date yet, an ordinary debt's balance is as old as its last
        // update, which the edit is about to overwrite. A loan keeps its own schedule.
        expect(nextBalanceAsOf({ ...card, accountBalance: 500, updatedAt: '2026-01-05' }, 500, '2026-03-01')).toBe('2026-01-05');
        expect(nextBalanceAsOf(loan({ accountBalance: 500, updatedAt: '2026-01-05' }), 500, '2026-03-01')).toBeNull();
    });

    test('debtMinimumPayment: loans derived, other debts stored', () => {
        expect(debtMinimumPayment(loan(), incomes)).toBe(120 * 26 / 12);
        expect(debtMinimumPayment(card, incomes)).toBe(40);
        expect(debtMinimumPayment({ debtType: 'creditCard' }, incomes)).toBe(0);
    });

    test('getRankingBasis names how the loan is ranked', () => {
        expect(getRankingBasis(loan(), accounts, 'effective')).toBe('effective');
        expect(getRankingBasis(loan(), accounts, 'stated')).toBe('stated');
        expect(getRankingBasis(loan({ retirementAccountId: 4 }), accounts, 'effective')).toBe('fallback');
        expect(getRankingBasis(loan({ retirementAccountId: 99 }), accounts, 'effective')).toBe('fallback');
        expect(getRankingBasis(card, accounts, 'effective')).toBe(null);
    });

    test('prepareDebtsForEngine: loans get minimumPayment and rankingRate, others untouched, inputs not mutated', () => {
        const l = loan();
        const out = prepareDebtsForEngine([card, l], { incomes, accounts, mode: 'effective' });
        expect(out[0]).toBe(card);
        expect(out[1].minimumPayment).toBe(120 * 26 / 12);
        expect(out[1].rankingRate).toBe(9);
        expect(out[1].loanIncomeMissing).toBe(false);
        expect(out[1].rankingBasis).toBe('effective');
        expect(l.minimumPayment).toBe(0);
        expect(l.rankingRate).toBeUndefined();
        const stated = prepareDebtsForEngine([l], { incomes, accounts, mode: 'stated' });
        expect(stated[0].rankingRate).toBe(6);
    });

    test('prepareDebtsForEngine honours statedRateOf and flags a missing income', () => {
        const out = prepareDebtsForEngine([loan({ incomeId: 99 })], { incomes, accounts, mode: 'stated', statedRateOf: () => 4.5 });
        expect(out[0].rankingRate).toBe(4.5);
        expect(out[0].loanIncomeMissing).toBe(true);
        expect(out[0].minimumPayment).toBe(120);
    });
});

describe('includedLoanPrincipal', () => {
    const { includedLoanPrincipal } = require('../../src/retirementLoan.js');
    const loanD = (b) => ({ debtType: 'retirementLoan', accountBalance: b });
    test('sums the principal and counts the loans', () => {
        expect(includedLoanPrincipal([{ debtType: 'creditCard', accountBalance: 900 }, loanD(5000.105), loanD(250)]))
            .toEqual({ count: 2, amount: 5250.11 });
    });
    test('none without a loan, for junk input or a zero balance loan', () => {
        expect(includedLoanPrincipal([{ debtType: 'creditCard', accountBalance: 900 }])).toEqual({ count: 0, amount: 0 });
        expect(includedLoanPrincipal(null)).toEqual({ count: 0, amount: 0 });
        expect(includedLoanPrincipal([loanD(0), loanD(-5), loanD('x')])).toEqual({ count: 0, amount: 0 });
    });
});
