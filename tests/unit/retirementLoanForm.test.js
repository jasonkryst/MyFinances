// Task 11: pure helpers behind the 401(k) loan form and card.
const { getLoanPlanSummary } = require('../../src/recurringOccurrences.js');
const { loanFormErrors, loanRaiseAmount, loanOwnerChange } = require('../../src/retirementLoan.js');

const biweekly = (extra = {}) => ({ id: 7, name: 'Pay', amount: 2000, frequency: 'biweekly', firstPayDate: '2026-01-02', accountId: 1, personId: 1, ...extra });
const debt = (extra = {}) => ({
    id: 20, name: 'Loan', debtType: 'retirementLoan', accountBalance: 300, originalBalance: 300,
    interestRate: 0, incomeId: 7, retirementAccountId: 2, loanPayments: 3, paycheckPayment: 100,
    debtStartDate: '2026-01-01', minimumPayment: 0, ...extra,
});

describe('getLoanPlanSummary', () => {
    test('first and last payoff dates are the first and last payday of the schedule', () => {
        const s = getLoanPlanSummary(debt(), [biweekly()], '2026-01-01');
        expect(s.first).toBe('2026-01-02');
        expect(s.last).toBe('2026-01-30');
        expect(s.total).toBe(3);
        expect(s.remaining).toBe(3);
        expect(s.totalInterest).toBe(0);
    });
    test('remaining counts only paydays after today', () => {
        const s = getLoanPlanSummary(debt(), [biweekly()], '2026-01-16');
        expect(s.remaining).toBe(1);
    });
    test('interest is summed from the schedule', () => {
        const s = getLoanPlanSummary(debt({ accountBalance: 10000, originalBalance: 10000, interestRate: 8, loanPayments: 130, paycheckPayment: 85.03 }), [biweekly()], '2026-01-01');
        expect(s.total).toBe(130);
        expect(s.totalInterest).toBeGreaterThan(1000);
    });
    test('an income that ends early leaves the last date null', () => {
        const s = getLoanPlanSummary(debt(), [biweekly({ endDate: '2026-01-20' })], '2026-01-01');
        expect(s.last).toBeNull();
        expect(s.first).toBe('2026-01-02');
    });
    test('null for a missing income, a paid-off loan and a plain debt', () => {
        expect(getLoanPlanSummary(debt({ incomeId: 99 }), [biweekly()], '2026-01-01')).toBeNull();
        expect(getLoanPlanSummary(debt({ accountBalance: 0 }), [biweekly()], '2026-01-01')).toBeNull();
        expect(getLoanPlanSummary({ id: 1, debtType: 'creditCard' }, [biweekly()], '2026-01-01')).toBeNull();
    });
});

describe('loanFormErrors', () => {
    const account = { id: 2, type: 'Retirement', retirementSubtype: '401k', personIds: [1] };
    const ok = { account, income: biweekly(), principal: 10000, ratePct: 8, payments: 130, startDate: '2026-01-01' };
    test('a complete form has no errors', () => {
        expect(loanFormErrors(ok)).toEqual([]);
    });
    test('each missing or bad input names its field', () => {
        const fields = (o) => loanFormErrors({ ...ok, ...o }).map(e => e.field);
        expect(fields({ account: null })).toEqual(['loanAccount']);
        expect(fields({ account: { ...account, retirementSubtype: 'IRA' } })).toEqual(['loanAccount']);
        expect(fields({ income: null })).toEqual(['loanIncome']);
        expect(fields({ income: biweekly({ frequency: 'quarterly' }) })).toEqual(['loanIncome']);
        expect(fields({ principal: NaN })).toEqual(['accountBalance']);
        expect(fields({ principal: 0 })).toEqual(['accountBalance']);
        expect(fields({ ratePct: 101 })).toEqual(['interestRate']);
        expect(fields({ ratePct: NaN })).toEqual(['interestRate']);
        expect(fields({ payments: 0 })).toEqual(['loanPayments']);
        expect(fields({ payments: 1201 })).toEqual(['loanPayments']);
        expect(fields({ payments: 2.5 })).toEqual(['loanPayments']);
        expect(fields({ startDate: null })).toEqual(['debtStartDate']);
    });
    test('an income of another person than the 401(k) owner is rejected with the owner message', () => {
        const errors = loanFormErrors({ ...ok, income: biweekly({ personId: 2 }) });
        expect(errors).toEqual([{ field: 'loanIncome', key: 'debts.loanErrOwner' }]);
    });
    test('an unassigned owner or income accepts any pairing', () => {
        expect(loanFormErrors({ ...ok, account: { ...account, personIds: [] }, income: biweekly({ personId: 2 }) })).toEqual([]);
        expect(loanFormErrors({ ...ok, income: biweekly({ personId: null }) })).toEqual([]);
    });
    test('an override below a cent is rejected', () => {
        expect(loanFormErrors({ ...ok, installment: 0 }).map(e => e.field)).toEqual(['loanInstallment']);
        expect(loanFormErrors({ ...ok, installment: 85.03 })).toEqual([]);
        expect(loanFormErrors({ ...ok, installment: null })).toEqual([]);
    });
});

describe('loanRaiseAmount', () => {
    test('the installment itself with no withholding', () => {
        expect(loanRaiseAmount(100, 0)).toBe(100);
    });
    test('grossed up for withholding so take-home rises by the installment', () => {
        expect(loanRaiseAmount(100, 20)).toBe(125);
    });
    test('bad input gives 0', () => {
        expect(loanRaiseAmount(NaN, 0)).toBe(0);
        expect(loanRaiseAmount(-5, 0)).toBe(0);
        expect(loanRaiseAmount(100, 100)).toBe(0);
    });
});

describe('loanOwnerChange', () => {
    const loan = debt({ personIds: [1], ownershipSplit: null });
    test('returns the loans whose owner no longer matches their 401(k)', () => {
        const account = { id: 2, personIds: [3], ownershipSplit: null };
        const changed = loanOwnerChange([loan, debt({ id: 21, retirementAccountId: 9 }), { id: 5, debtType: 'creditCard' }], account);
        expect(changed.map(d => d.id)).toEqual([20]);
        expect(changed[0].personIds).toEqual([3]);
    });
    test('nothing when the owner is unchanged or the account has no owner', () => {
        expect(loanOwnerChange([loan], { id: 2, personIds: [1] })).toEqual([]);
        expect(loanOwnerChange([loan], { id: 2, personIds: [] })).toEqual([]);
    });
});
