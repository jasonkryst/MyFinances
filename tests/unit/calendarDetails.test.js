// #864: the per-type calendar event descriptions (pure, shared with the server feed).
const {
    formatUsd, formatMonthYear, formatRate, ownerLine, describeDebt, describeRetirementLoan,
} = require('../../src/calendarDetails.js');
const { buildPayoffSchedule } = require('../../src/debtPayoffSchedule.js');
const { getLoanBalanceOn, getLoanPayoffISO } = require('../../src/recurringOccurrences.js');

const todayISO = '2026-12-14';
const persons = [{ id: 1, name: 'Alex' }, { id: 2, name: 'Sam' }];
const mortgage = {
    id: 5, name: 'Mortgage', accountBalance: 211200, originalBalance: 240000, minimumPayment: 1450,
    dueDate: 15, interestRate: 6.125, balanceAsOf: '2026-12-01', personIds: [1, 2],
    ownershipSplit: { 1: 0.6, 2: 0.4 }, category: 'Mortgage', notes: 'Escrow, taxes; insurance',
};
const ctx = (debt, extra = {}) => ({
    eventISO: '2027-01-15', todayISO, payment: 1450, schedule: buildPayoffSchedule(debt, todayISO),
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

    describe('on the due date', () => {
        const card = {
            id: 6, name: 'Card', accountBalance: 1000, originalBalance: 2000, minimumPayment: 100,
            dueDate: 15, interestRate: 0, balanceAsOf: '2026-12-01',
        };
        const on = (debt, today, eventISO) => describeDebt(debt, ctx(debt, {
            eventISO, todayISO: today, payment: 100, schedule: buildPayoffSchedule(debt, today),
        }));

        test("today's payment is not taken off the balance today", () => {
            const lines = on(card, '2026-12-15', '2026-12-15');
            expect(lines).toContain('Balance today: $1,000.00');
            expect(lines).toContain('Balance after this payment: $900.00');
            expect(lines).toContain('Paid off so far: 50% of $2,000.00');
        });
        test('a later event shows the same balance today', () => {
            const lines = on(card, '2026-12-15', '2027-01-15');
            expect(lines).toContain('Balance today: $1,000.00');
            expect(lines).toContain('Balance after this payment: $800.00');
        });
        test('the day after, the payment is counted', () => {
            expect(on(card, '2026-12-16', '2027-01-15')).toContain('Balance today: $900.00');
        });
        test('a payment due on the last day of a month is counted on the 1st', () => {
            const d = { ...card, dueDate: 31 };
            expect(on(d, '2027-01-01', '2027-01-31')).toContain('Balance today: $900.00');
        });
        test('a balance updated today already includes the payment: no after line', () => {
            const lines = on({ ...card, balanceAsOf: '2026-12-15' }, '2026-12-15', '2026-12-15');
            expect(lines).toContain('Balance today: $1,000.00');
            expect(lines.some(l => l.startsWith('Balance after'))).toBe(false);
        });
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

    test("on a payday, today's deduction is not taken off the balance today", () => {
        const lines = describeRetirementLoan(loan, lctx({ eventISO: '2026-01-16', todayISO: '2026-01-16' }));
        expect(lines).toContain('Balance today: $2,500.00');
        expect(lines).toContain('Balance after this payment: $2,400.00');
    });

    test('an extra payment: balance today is the stored balance, not the original schedule', () => {
        const extra = { ...loan, accountBalance: 1000, balanceAsOf: '2026-01-20' };
        const lines = describeRetirementLoan(extra, lctx({ eventISO: '2026-01-30', todayISO: '2026-01-30' }));
        expect(lines).toContain('Balance today: $1,000.00');
        expect(lines).toContain('Balance after this payment: $900.00');
    });

    test('a loan synced today already includes the deduction: no after line', () => {
        const synced = { ...loan, accountBalance: 900, balanceAsOf: '2026-01-30' };
        const at = eventISO => describeRetirementLoan(synced, lctx({ eventISO, todayISO: '2026-01-30' }));
        expect(at('2026-01-30')).toContain('Balance today: $900.00');
        expect(at('2026-01-30').some(l => l.startsWith('Balance after'))).toBe(false);
        expect(at('2026-02-13')).toContain('Balance after this payment: $800.00');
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

    test('null when the income ends before the loan is repaid', () => {
        const income = { id: 7, frequency: 'biweekly', firstPayDate: '2026-01-02', endDate: '2026-01-20', accountId: 1 };
        const loan = { debtType: 'retirementLoan', accountBalance: 300, originalBalance: 300, interestRate: 0, incomeId: 7, loanPayments: 3, paycheckPayment: 100, debtStartDate: '2026-01-01' };
        expect(getLoanPayoffISO(loan, [income])).toBeNull();
    });
});

describe('bill, recurring, income and expense (#864 task 3)', () => {
    const {
        describeBill, describeRecurring, describeIncome, describeExpense, buildAccountDayBalances, balanceAfterDay,
        recurringTypeLabel,
    } = require('../../src/calendarDetails.js');
    const { computeBalanceToday } = require('../../src/notificationsCore.js');
    const { buildProjectedAccountTransactions } = require('../../src/projectionCore.js');

    const accountsById = new Map([[9, { id: 9, name: 'Checking' }], [10, { id: 10, name: 'Savings' }]]);
    const base = (extra = {}) => ({ eventISO: '2027-01-15', todayISO, accountsById, persons, dayBalances: new Map(), ...extra });

    test('bill lines and balance after', () => {
        const lines = describeBill({ id: 1, name: 'Power', amount: 80, dueDay: 15, category: 'Utilities', accountId: 9 },
            base({ amount: 80, dayBalances: new Map([[9, [['0000-00-00', 1000], ['2027-01-15', 920]]]]) }));
        expect(lines).toEqual(['Amount due: $80.00', 'Due: day 15 of each month', 'Paid from: Checking',
            'Category: Utilities', 'Checking after this bill: $920.00']);
    });

    test('deleted account: no account or balance lines', () => {
        const lines = describeBill({ id: 1, name: 'Power', amount: 80, dueDay: 15, accountId: 404 }, base({ amount: 80 }));
        expect(lines.join('\n')).not.toMatch(/Paid from|after this|undefined/);
    });

    test('past bill: no balance line', () => {
        const lines = describeBill({ id: 1, amount: 80, dueDay: 15, accountId: 9 },
            base({ eventISO: '2026-11-15', amount: 80, dayBalances: new Map([[9, [['0000-00-00', 1000]]]]) }));
        expect(lines.some(l => l.includes('after this'))).toBe(false);
    });

    test('recurring transfer names both accounts and the next change', () => {
        const t = { id: 3, name: 'Save', type: 'transfer', amount: 15, frequency: 'monthly', accountId: 9, targetAccountId: 10,
            category: 'Savings', endDate: '2028-01-05', amountChanges: [{ from: '2026-06-01', amount: 12 }, { from: '2027-03-01', amount: 18 }] };
        const lines = describeRecurring(t, base({ eventISO: '2027-01-05', amount: 15, dayBalances: new Map([[9, [['0000-00-00', 500]]]]) }));
        expect(lines).toEqual(['Amount: $15.00', 'Type: Transfer', 'Frequency: Monthly', 'From: Checking', 'To: Savings',
            'Category: Savings', 'Ends: 2028-01-05', 'Changes to: $18.00 from 2027-03-01', 'Checking after this: $500.00']);
    });

    test('recurring subscription: one account line, no change line when none is ahead', () => {
        const t = { id: 4, name: 'Stream', type: 'subscription', amount: 15, frequency: 'yearly', accountId: 9, amountChanges: [{ from: '2026-01-01', amount: 15 }] };
        const lines = describeRecurring(t, base({ amount: 15 }));
        expect(lines).toEqual(['Amount: $15.00', 'Type: Subscription', 'Frequency: Yearly', 'Account: Checking']);
    });

    test('frequency labels', () => {
        const freq = f => describeRecurring({ id: 1, type: 'subscription', frequency: f }, base({ amount: 1 })).find(l => l.startsWith('Frequency'));
        expect(freq('biweekly')).toBe('Frequency: Every 2 weeks');
        expect(freq('biennial')).toBe('Frequency: Every 2 years');
        expect(freq('quarterly')).toBe('Frequency: Quarterly');
        expect(recurringTypeLabel('reimbursement')).toBe('Reimbursement');
    });

    test('income shows net and gross with withholding, and the next payday', () => {
        const inc = { id: 7, name: 'Salary', amount: 1000, frequency: 'monthly', firstPayDate: '2026-01-15', accountId: 9, personId: 2, withholdingPercent: 20 };
        const lines = describeIncome(inc, base({ amount: 1000, dayBalances: new Map([[9, [['0000-00-00', 100], ['2027-01-15', 900]]]]) }));
        expect(lines).toEqual(['Net pay: $800.00', 'Gross pay: $1,000.00', 'Frequency: Monthly', 'Deposited to: Checking',
            'Owner: Sam', 'Next payday: 2027-02-15', 'Checking after this deposit: $900.00']);
    });

    test('income without withholding shows one amount; twice monthly label', () => {
        const inc = { id: 8, name: 'Side', amount: 300, frequency: 'twice_monthly', firstPayDate: '2026-01-01', accountId: 9 };
        const lines = describeIncome(inc, base({ eventISO: '2027-01-01', amount: 300 }));
        expect(lines[0]).toBe('Amount: $300.00');
        expect(lines).toContain('Frequency: Twice a month');
        expect(lines.some(l => l.startsWith('Gross'))).toBe(false);
    });

    test('expense lines', () => {
        const lines = describeExpense({ id: 2, name: 'Gift', budgetAmount: 250, date: '2027-02-10', category: 'Gifts', accountId: 9 },
            base({ eventISO: '2027-02-10', amount: 250, dayBalances: new Map([[9, [['0000-00-00', 1000], ['2027-02-10', 750]]]]) }));
        expect(lines).toEqual(['Budget: $250.00', 'Date: 2027-02-10', 'Paid from: Checking', 'Category: Gifts', 'Checking after this expense: $750.00']);
    });

    test('balanceAfterDay: last entry on or before the day, null for unknown or past', () => {
        const map = new Map([[9, [['0000-00-00', 1000], ['2027-01-10', 900], ['2027-01-20', 800]]]]);
        expect(balanceAfterDay(map, 9, '2027-01-09', todayISO)).toBe(1000);
        expect(balanceAfterDay(map, 9, '2027-01-10', todayISO)).toBe(900);
        expect(balanceAfterDay(map, 9, '2027-01-25', todayISO)).toBe(800);
        expect(balanceAfterDay(map, 404, '2027-01-25', todayISO)).toBeNull();
        expect(balanceAfterDay(map, 9, '2026-12-01', todayISO)).toBeNull();
    });

});

// Final review fix: "<account> after this" is the Ledger's running balance.
describe('buildAccountDayBalances matches the Ledger (#864 review)', () => {
    const { buildAccountDayBalances, balanceAfterDay } = require('../../src/calendarDetails.js');
    const { getLedgerTransactions } = require('../../src/ledgerTransactions.js');
    const { dateToISO } = require('../../src/utils.js');

    const appWith = (extra = {}) => ({
        accounts: [{ id: 9, name: 'Checking', type: 'Checking', startingBalance: 1000 }],
        recurringTemplates: [{ id: 3, name: 'Gym', type: 'subscription', amount: 100, frequency: 'monthly', dayOfMonth: 5, accountId: 9, startDate: '2025-01-01' }],
        debts: [], incomes: [], bills: [], expenses: [], transfers: [], manualTransactions: [], postedTransactions: [],
        reconciliations: [], settings: [], ledgerAmountOverrides: {}, ledgerClearedTransactions: {},
        ...extra,
    });

    test('startingBalance seeds last month, as in the Ledger', () => {
        const now = new Date(2026, 11, 14, 12);
        const day = buildAccountDayBalances(appWith(), now);
        // Nov 5 -> 900, Dec 5 -> 800, Jan 5 -> 700.
        expect(balanceAfterDay(day, 9, '2027-01-05', '2026-12-14')).toBe(700);
        expect(balanceAfterDay(day, 9, '2026-12-14', '2026-12-14')).toBe(800);
    });

    test('the window still reaches twelve months ahead', () => {
        const now = new Date(2026, 11, 14, 12);
        const day = buildAccountDayBalances(appWith(), now);
        expect(balanceAfterDay(day, 9, '2027-12-05', '2026-12-14')).toBe(-400);
    });

    test('a reconciliation snaps to the statement balance when the setting is on', () => {
        const now = new Date(2026, 11, 14, 12);
        const recon = { id: 1, accountId: 9, date: '2026-12-10', previousBalance: 800, statementBalance: 5000, difference: 4200 };
        const on = buildAccountDayBalances(appWith({ reconciliations: [recon], settings: [{ key: 'reconciliationAdjustsBalance', value: true }] }), now);
        const off = buildAccountDayBalances(appWith({ reconciliations: [recon] }), now);
        expect(balanceAfterDay(on, 9, '2027-01-05', '2026-12-14')).toBe(4900);
        expect(balanceAfterDay(off, 9, '2027-01-05', '2026-12-14')).toBe(700);
    });

    test('every future Ledger row has the same end-of-day balance', () => {
        const now = new Date();
        const todayISO = dateToISO(now);
        const app = appWith({
            incomes: [{ id: 7, name: 'Pay', amount: 1500, frequency: 'biweekly', firstPayDate: '2025-01-03', accountId: 9 }],
            bills: [{ id: 11, name: 'Power', amount: 80, dueDay: 20, accountId: 9 }],
        });
        const day = buildAccountDayBalances(app, now);
        // End of day = the day's last row in computation order (_seq), not display order.
        const endOfDay = new Map();
        const lastSeq = new Map();
        for (const row of getLedgerTransactions(app)) {
            if (row.type === 'rollover' || String(row.accountId) !== '9') continue;
            const iso = row.date instanceof Date ? dateToISO(row.date) : String(row.date).slice(0, 10);
            if (lastSeq.has(iso) && lastSeq.get(iso) > row._seq) continue;
            lastSeq.set(iso, row._seq);
            endOfDay.set(iso, row.balance);
        }
        const future = [...endOfDay].filter(([iso]) => iso >= todayISO);
        expect(future.length).toBeGreaterThan(10);
        for (const [iso, balance] of future) {
            expect([iso, balanceAfterDay(day, 9, iso, todayISO)]).toEqual([iso, Math.round(balance * 100) / 100]);
        }
    });
});

describe('describeDebt: how the debt is paid', () => {
    const card = (o) => ({
        id: 6, name: 'Card', accountBalance: 1000, originalBalance: 2000, minimumPayment: 35, dueDate: 15,
        interestRate: 0, balanceAsOf: '2026-12-10', ...o,
    });
    const describeOn = (debt, eventISO) => {
        const schedule = buildPayoffSchedule(debt, todayISO);
        const [y, m] = eventISO.split('-').map(Number);
        return describeDebt(debt, { eventISO, todayISO, payment: schedule.amountForMonth(y, m - 1), schedule, persons });
    };

    test('a fixed amount shows the planned payment, the minimum and its own payoff', () => {
        const lines = describeOn(card({ paymentMethod: 'fixed', paymentAmount: 150 }), '2027-01-15');
        expect(lines.slice(0, 2)).toEqual(['Planned payment: $150.00', 'Minimum due: $35.00']);
        expect(lines).toContain('Balance after this payment: $700.00');
        expect(lines).toContain('Est. payoff: Jun 2027');
    });

    test('the last, partial fixed payment caps the minimum too', () => {
        const lines = describeOn(card({ accountBalance: 170, paymentMethod: 'fixed', paymentAmount: 150 }), '2027-01-15');
        expect(lines.slice(0, 2)).toEqual(['Planned payment: $20.00', 'Minimum due: $20.00']);
    });

    test('a fixed amount that never clears the interest says so', () => {
        const lines = describeOn(card({ accountBalance: 100000, interestRate: 24, paymentMethod: 'fixed', paymentAmount: 150 }), '2027-01-15');
        expect(lines).toContain('Est. payoff: never at this payment');
    });

    test('a statement payment is an estimate with no payoff or balance after', () => {
        const lines = describeOn(card({ paymentMethod: 'statement', paymentAmount: 800 }), '2027-01-15');
        expect(lines.slice(0, 3)).toEqual(['Planned payment: $800.00 (estimate)', 'Minimum due: $35.00', 'Balance today: $1,000.00']);
        expect(lines.filter(l => /^(Balance after|Est\. payoff|Paid off so far)/.test(l))).toEqual([]);
    });

    test('the month a recorded statement is paid names the statement balance (#874)', () => {
        const recorded = card({ paymentMethod: 'statement', paymentAmount: 800, statementDay: 20,
            statements: [{ closedOn: '2026-11-20', balance: 70 }, { closedOn: '2026-12-20', balance: 812.4 }] });
        expect(describeOn(recorded, '2027-01-15').slice(0, 2)).toEqual(['Statement balance: $812.40', 'Minimum due: $35.00']);
        expect(describeOn(recorded, '2027-02-15').slice(0, 2)).toEqual(['Planned payment: $800.00 (estimate)', 'Minimum due: $35.00']);
        expect(describeOn(recorded, '2026-12-15')[0]).toBe('Statement balance: $70.00'); // an earlier one (#880)
        // A usual amount under the minimum does not turn the bill into "Minimum due".
        expect(describeOn({ ...recorded, paymentAmount: 20 }, '2027-01-15')[0]).toBe('Statement balance: $812.40');
    });

    test('no minimum: no minimum line', () => {
        const lines = describeOn(card({ minimumPayment: 0, paymentMethod: 'statement', paymentAmount: 800 }), '2027-01-15');
        expect(lines.some(l => l.startsWith('Minimum due'))).toBe(false);
    });

    test('a fixed amount at or below the minimum reads like the minimum', () => {
        const plain = describeOn(card(), '2027-01-15');
        expect(describeOn(card({ paymentMethod: 'fixed', paymentAmount: 35 }), '2027-01-15')).toEqual(plain);
        expect(describeOn(card({ paymentMethod: 'fixed', paymentAmount: 20 }), '2027-01-15')).toEqual(plain);
    });
});
