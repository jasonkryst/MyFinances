// #864: the per-type calendar event descriptions (pure, shared with the server feed).
const {
    formatUsd, formatMonthYear, formatRate, ownerLine, describeDebt, describeRetirementLoan,
} = require('../../src/calendarDetails.js');
const { buildMinimumPayoffSchedule } = require('../../src/debtPayoffSchedule.js');
const { getLoanBalanceOn, getLoanPayoffISO } = require('../../src/recurringOccurrences.js');

const todayISO = '2026-12-14';
const persons = [{ id: 1, name: 'Alex' }, { id: 2, name: 'Sam' }];
const mortgage = {
    id: 5, name: 'Mortgage', accountBalance: 211200, originalBalance: 240000, minimumPayment: 1450,
    dueDate: 15, interestRate: 6.125, balanceAsOf: '2026-12-01', personIds: [1, 2],
    ownershipSplit: { 1: 0.6, 2: 0.4 }, category: 'Mortgage', notes: 'Escrow, taxes; insurance',
};
const ctx = (debt, extra = {}) => ({
    eventISO: '2027-01-15', todayISO, payment: 1450, schedule: buildMinimumPayoffSchedule(debt, todayISO),
    accountName: 'Checking', persons, ...extra,
});
const labels = lines => lines.map(l => l.slice(0, l.indexOf(':')));

describe('formatters', () => {
    test('formatUsd uses separators and a leading minus', () => {
        expect(formatUsd(1450)).toBe('$1,450.00');
        expect(formatUsd(-12.34)).toBe('-$12.34');
        expect(formatUsd(0)).toBe('$0.00');
    });
    test('formatMonthYear', () => {
        expect(formatMonthYear('2051-08-15')).toBe('Aug 2051');
        expect(formatMonthYear('2027-01-01')).toBe('Jan 2027');
    });
    test('formatRate trims trailing zeros', () => {
        expect(formatRate(6.125)).toBe('6.125% APR');
        expect(formatRate(7)).toBe('7% APR');
        expect(formatRate(24.99)).toBe('24.99% APR');
        expect(formatRate(0)).toBe('0% APR');
    });
});

describe('ownerLine', () => {
    test('one owner, a missing person skipped', () => {
        expect(ownerLine([1, 99], null, persons)).toBe('Owner: Alex');
    });
    test('equal or no split shows names only', () => {
        expect(ownerLine([1, 2], { 1: 0.5, 2: 0.5 }, persons)).toBe('Owners: Alex / Sam');
        expect(ownerLine([1, 2], null, persons)).toBe('Owners: Alex / Sam');
    });
    test('unequal split shows percentages', () => {
        expect(ownerLine([1, 2], { 1: 0.6, 2: 0.4 }, persons)).toBe('Owners: Alex 60% / Sam 40%');
    });
    test('nobody left: no line', () => {
        expect(ownerLine([99], null, persons)).toBeNull();
        expect(ownerLine([], null, persons)).toBeNull();
        expect(ownerLine(undefined, null, undefined)).toBeNull();
    });
});

describe('describeDebt', () => {
    test('future event lists every line in order', () => {
        const c = ctx(mortgage);
        const lines = describeDebt(mortgage, c);
        expect(labels(lines)).toEqual(['Minimum due', 'Balance today', 'Balance after this payment', 'Interest rate',
            'Est. payoff (minimums)', 'Paid off so far', 'Owners', 'Paid from', 'Category', 'Notes']);
        expect(lines[0]).toBe('Minimum due: $1,450.00');
        expect(lines[1]).toBe(`Balance today: ${formatUsd(c.schedule.balanceOn(todayISO))}`);
        expect(lines[2]).toBe(`Balance after this payment: ${formatUsd(c.schedule.balanceAfterMonth(2027, 0))}`);
        expect(lines[3]).toBe('Interest rate: 6.125% APR');
        expect(lines[4]).toBe(`Est. payoff (minimums): ${formatMonthYear(c.schedule.paidOffOn)}`);
        expect(lines[5]).toBe('Paid off so far: 12% of $240,000.00');
        expect(lines).toContain('Owners: Alex 60% / Sam 40%');
        expect(lines).toContain('Paid from: Checking');
        expect(lines).toContain('Category: Mortgage');
        expect(lines).toContain('Notes: Escrow, taxes; insurance');
    });

    test('nothing paid yet: no percent line', () => {
        const d = { ...mortgage, accountBalance: 240000 };
        expect(describeDebt(d, ctx(d)).some(l => l.startsWith('Paid off so far'))).toBe(false);
    });

    test('past event keeps only static lines', () => {
        const lines = describeDebt(mortgage, ctx(mortgage, { eventISO: '2026-11-15' }));
        expect(lines.some(l => /^(Balance|Est\. payoff|Paid off)/.test(l))).toBe(false);
        expect(lines).toContain('Minimum due: $1,450.00');
        expect(lines).toContain('Interest rate: 6.125% APR');
    });

    test('today counts as future', () => {
        const lines = describeDebt(mortgage, ctx(mortgage, { eventISO: todayISO }));
        expect(lines.some(l => l.startsWith('Balance today'))).toBe(true);
    });

    test('no minimum and no due date: no minimum, no payoff line, no crash', () => {
        const d = { ...mortgage, minimumPayment: 0, dueDate: null };
        const lines = describeDebt(d, ctx(d, { payment: 0, accountName: null }));
        expect(lines.join('\n')).not.toMatch(/Minimum due|Est\. payoff|never|undefined|NaN|Paid from/);
    });

    test('a minimum below the interest never pays off', () => {
        const d = { ...mortgage, minimumPayment: 10 };
        expect(describeDebt(d, ctx(d, { payment: 10 }))).toContain('Est. payoff (minimums): never at minimums');
    });

    test('promo shows before it ends, regular rate after', () => {
        const p = { ...mortgage, debtType: 'creditCard', interestRate: 24.99, promoRate: 0, promoEndDate: '2027-03-31' };
        const before = describeDebt(p, ctx(p, { eventISO: '2027-02-15' }));
        const after = describeDebt(p, ctx(p, { eventISO: '2027-04-15' }));
        expect(before).toContain('Interest rate: 0% APR');
        expect(before).toContain('Promo rate: 0% until 2027-03-31, then 24.99% APR');
        expect(after).toContain('Interest rate: 24.99% APR');
        expect(after.some(l => l.startsWith('Promo rate'))).toBe(false);
    });

    test('a deferred-interest promo says so', () => {
        const p = { ...mortgage, debtType: 'creditCard', interestRate: 24.99, promoRate: 0, promoEndDate: '2027-03-31', deferredInterest: true };
        expect(describeDebt(p, ctx(p))).toContain('Promo rate: 0% until 2027-03-31, then 24.99% APR, deferred interest');
    });

    test('paid off so far is left out without a usable original balance', () => {
        for (const originalBalance of [0, null, 100000]) {
            const d = { ...mortgage, originalBalance };
            expect(describeDebt(d, ctx(d)).some(l => l.startsWith('Paid off so far'))).toBe(false);
        }
    });

    test('blank notes, no category and no people: no lines for them', () => {
        const d = { ...mortgage, notes: '   ', category: '', personIds: [] };
        const lines = describeDebt(d, ctx(d));
        expect(lines.some(l => /^(Notes|Category|Owner)/.test(l))).toBe(false);
    });
});

describe('describeRetirementLoan', () => {
    const income = { id: 7, name: 'Salary', amount: 2000, frequency: 'biweekly', firstPayDate: '2026-01-02', accountId: 1, personId: 1 };
    const loan = {
        id: 20, name: '401k Loan', debtType: 'retirementLoan', accountBalance: 2600, originalBalance: 2600,
        interestRate: 0, incomeId: 7, retirementAccountId: 2, loanPayments: 26, paycheckPayment: 100,
        debtStartDate: '2026-01-01', minimumPayment: 0, personIds: [1], notes: 'Hardship loan',
    };
    const incomes = [income];
    const lctx = (extra = {}) => ({ eventISO: '2026-12-25', todayISO, payment: 100, persons, incomes, ...extra });

    test('uses the deduction, the loan balance and the income', () => {
        const lines = describeRetirementLoan(loan, lctx());
        expect(labels(lines)).toEqual(['Payment', 'Balance today', 'Balance after this payment', 'Interest rate',
            'Est. payoff', 'Owner', 'Deducted from', 'Notes']);
        expect(lines[0]).toBe('Payment: $100.00');
        expect(lines[1]).toBe(`Balance today: ${formatUsd(getLoanBalanceOn(loan, incomes, todayISO))}`);
        expect(lines[2]).toBe(`Balance after this payment: ${formatUsd(getLoanBalanceOn(loan, incomes, '2026-12-25'))}`);
        expect(lines[4]).toBe(`Est. payoff: ${formatMonthYear(getLoanPayoffISO(loan, incomes))}`);
        expect(lines).toContain('Owner: Alex');
        expect(lines).toContain('Deducted from: Salary');
        expect(lines).toContain('Notes: Hardship loan');
    });

    test('past deduction: static lines only', () => {
        const lines = describeRetirementLoan(loan, lctx({ eventISO: '2026-01-16' }));
        expect(lines.some(l => /^(Balance|Est\. payoff)/.test(l))).toBe(false);
        expect(lines).toContain('Payment: $100.00');
    });

    test('missing income: no balance, payoff or income lines, no crash', () => {
        const lines = describeRetirementLoan(loan, lctx({ incomes: [] }));
        expect(lines.join('\n')).not.toMatch(/Balance|Est\. payoff|Deducted from|undefined|NaN/);
    });
});

describe('getLoanPayoffISO', () => {
    test('the date of the last scheduled deduction', () => {
        const income = { id: 7, frequency: 'biweekly', firstPayDate: '2026-01-02', accountId: 1 };
        const loan = { debtType: 'retirementLoan', accountBalance: 300, originalBalance: 300, interestRate: 0, incomeId: 7, loanPayments: 3, paycheckPayment: 100, debtStartDate: '2026-01-01' };
        expect(getLoanPayoffISO(loan, [income])).toBe('2026-01-30');
        expect(getLoanPayoffISO(loan, [])).toBeNull();
    });
});
