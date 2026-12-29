// #942: the figures behind GET /api/summary.
import { SUMMARY_FIELDS, parseSummaryFields, buildSummary } from '../../src/summaryCore.js';
import { computeSnapshotMetrics } from '../../src/netWorthCore.js';
import { makeLedgerTransactionId, buildProjectedAccountTransactions } from '../../src/projectionCore.js';

const NOW = new Date(2026, 11, 15, 12);
beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(NOW); });
afterEach(() => jest.useRealTimers());

const rent = (extra = {}) => ({
    id: 30, name: 'Rent', type: 'subscription', category: 'Housing', amount: 2500, frequency: 'monthly', dayOfMonth: 3, startDate: '2026-01-03', accountId: 1, ...extra
});
const pay = (extra = {}) => ({
    id: 10, name: 'Pay', amount: 4000, frequency: 'monthly', firstPayDate: '2026-01-20', accountId: 1, withholdingPercent: 25, ...extra
});
function makeApp(extra = {}) {
    return {
        accounts: [
            { id: 1, name: 'Checking', type: 'Checking', startingBalance: 3000 },
            { id: 2, name: 'Savings', type: 'Savings', startingBalance: 500 },
            { id: 3, name: 'Old', type: 'Checking', startingBalance: 50, archived: true },
            { id: 4, name: 'Card', type: 'Credit Card', startingBalance: -700 },
            { id: 5, name: '401k', type: 'Retirement', startingBalance: 20000 },
            { id: 6, name: 'Broker', type: 'Investment', startingBalance: 9000 },
            { id: 8, name: 'Car loan', type: 'Loan', startingBalance: -90 }
        ],
        incomes: [pay()], debts: [], recurringTemplates: [rent()],
        manualTransactions: [], bills: [], expenses: [], bonuses: [], transfers: [], emergencyFunds: [], sinkingFunds: [],
        monthlySnapshots: [], balanceHistory: [], assets: [], settings: [], persons: [], reconciliations: [],
        ledgerAmountOverrides: {}, ledgerClearedTransactions: {}, postedTransactions: [], committedPlan: null, ...extra
    };
}
const build = (extra, unread = 0) => buildSummary(makeApp(extra), NOW, { unreadNotifications: unread });

describe('parseSummaryFields', () => {
    test('nothing asked for: every field', () => expect(parseSummaryFields(undefined)).toEqual([...SUMMARY_FIELDS]));
    test('a list, with spaces and repeats', () => expect(parseSummaryFields('netWorth, liquid,netWorth')).toEqual(['netWorth', 'liquid']));
    test.each([['empty', ''], ['unknown', 'netWorth,salary'], ['a gap', 'netWorth,,liquid'], ['repeated parameter', ['netWorth', 'liquid']],
        ['an object', { a: 'netWorth' }], ['a prototype name', 'constructor'], ['wrong case', 'networth']])('%s is rejected', (_, raw) => {
        expect(parseSummaryFields(raw)).toBeNull();
    });
});

test('has exactly the documented fields', () => {
    expect(Object.keys(build())).toEqual([...SUMMARY_FIELDS]);
    expect(SUMMARY_FIELDS).toEqual(['asOf', 'netWorth', 'liquid', 'totalDebt', 'debtFreeDate', 'nextBill', 'nextPayday', 'projectedLowBalance', 'unreadNotifications', 'accounts']);
});

test('no data: zeros and nulls, no error', () => {
    const s = buildSummary({ ...makeApp(), accounts: [], incomes: [], recurringTemplates: [] }, NOW);
    expect(s).toEqual({ asOf: '2026-12-15', netWorth: 0, liquid: 0, totalDebt: 0, debtFreeDate: null, nextBill: null, nextPayday: null, projectedLowBalance: null, unreadNotifications: 0, accounts: [] });
});

test('balances are today\'s, not month-end, and archived accounts are left out', () => {
    // Rent left on Dec 3; the pay on Dec 20 has not arrived.
    const s = build();
    expect(s.accounts.map(a => a.name)).toEqual(['Checking', 'Savings', 'Card', '401k', 'Broker', 'Car loan']);
    expect(s.accounts[0]).toEqual({ id: 1, name: 'Checking', type: 'Checking', balance: 500 });
    expect(s.liquid).toBe(1000);
});

test('net worth is the Net Worth report\'s figure', () => {
    const app = makeApp({ debts: [{ id: 20, name: 'Visa', accountBalance: 1000, interestRate: 0, minimumPayment: 100, dueDate: 10, accountId: 1 }] });
    expect(buildSummary(app, NOW).netWorth).toBe(computeSnapshotMetrics(app, NOW).netWorth);
});

test('total debt: fixed amounts in, archived debts and 401(k) loans out', () => {
    const debts = [
        { id: 20, name: 'Visa', accountBalance: 1000.005, minimumPayment: 100, interestRate: 0, dueDate: 10 },
        { id: 21, name: 'Friend', debtType: 'fixedAmount', fixedAmount: 250, dueDate: 10 },
        { id: 22, name: 'Gone', accountBalance: 999, minimumPayment: 10, interestRate: 0, archived: true },
        { id: 23, name: '401k loan', debtType: 'retirementLoan', accountBalance: 4000, interestRate: 5, incomeId: 10 }
    ];
    expect(build({ debts }).totalDebt).toBeCloseTo(1250, 1);
});

test('the debt-free month', () => {
    const debts = [{ id: 20, name: 'Visa', accountBalance: 1000, interestRate: 0, minimumPayment: 100, dueDate: 20, accountId: 1, balanceAsOf: '2026-12-15' }];
    expect(build({ debts }).debtFreeDate).toBe('2027-09');
    expect(build({ debts: [{ ...debts[0], interestRate: 40, accountBalance: 10000 }] }).debtFreeDate).toBeNull();
});

describe('nextBill', () => {
    test('the next one due, with its amount as a positive number', () => {
        expect(build().nextBill).toEqual({ name: 'Rent', date: '2027-01-03', amount: 2500 });
    });
    test('one due today counts', () => {
        expect(build({ recurringTemplates: [rent({ dayOfMonth: 15, startDate: '2026-01-15' })] }).nextBill.date).toBe('2026-12-15');
    });
    test('a Cleared one is skipped', () => {
        const app = makeApp({ recurringTemplates: [rent({ dayOfMonth: 15, startDate: '2026-01-15' })] });
        const row = buildProjectedAccountTransactions(app, 2026, 11, 1, NOW)[1].txs.find(t => t.type === 'recurring');
        const id = row.transactionId || makeLedgerTransactionId(row);
        app.ledgerClearedTransactions = { [id]: { clearedAt: '2026-12-15T10:00:00.000Z' } };
        expect(buildSummary(app, NOW).nextBill.date).toBe('2027-01-15');
    });
    test('the earliest across accounts, and a bill months away is still found', () => {
        const yearly = rent({ id: 31, name: 'Insurance', amount: 600, frequency: 'yearly', startDate: '2026-10-05', dayOfMonth: 5 });
        expect(build({ recurringTemplates: [rent(), rent({ id: 32, name: 'Phone', amount: 40, dayOfMonth: 28, startDate: '2026-01-28', accountId: 2 })] }).nextBill.name).toBe('Phone');
        expect(build({ recurringTemplates: [yearly] }).nextBill).toEqual({ name: 'Insurance', date: '2027-10-05', amount: 600 });
    });
    test('a debt payment changed to $0 in the Ledger is not shown', () => {
        const debts = [{ id: 20, name: 'Visa', accountBalance: 1000, interestRate: 0, minimumPayment: 100, dueDate: 20, accountId: 1, balanceAsOf: '2026-12-15' }];
        const app = makeApp({ debts });
        expect(buildSummary(app, NOW).nextBill).toEqual({ name: 'Visa', date: '2026-12-20', amount: 100 });
        const row = buildProjectedAccountTransactions(app, 2026, 11, 1, NOW)[1].txs.find(t => t.type === 'debt');
        app.ledgerAmountOverrides = { [row.transactionId]: { overrideKey: row.transactionId, amount: 0 } };
        expect(buildSummary(app, NOW).nextBill.name).toBe('Rent');
    });
    test('a $0 bill is not shown', () => {
        expect(build({ recurringTemplates: [rent({ amount: 0, dayOfMonth: 16, startDate: '2026-01-16' }), rent({ id: 33 })] }).nextBill.date).toBe('2027-01-03');
    });
});

describe('nextPayday', () => {
    test('take-home pay on the next pay date', () => {
        expect(build().nextPayday).toEqual({ date: '2026-12-20', amount: 3000 });
    });
    test('incomes paid the same day add up; later ones do not', () => {
        const incomes = [pay(), pay({ id: 11, amount: 100, withholdingPercent: 0 }), pay({ id: 12, amount: 999, firstPayDate: '2026-01-25' })];
        expect(build({ incomes }).nextPayday).toEqual({ date: '2026-12-20', amount: 3100 });
        expect(build({ incomes: [...incomes].reverse() }).nextPayday).toEqual({ date: '2026-12-20', amount: 3100 });
    });
    test('the amount in force on that date, and none once the income ended', () => {
        expect(build({ incomes: [pay({ amountChanges: [{ from: '2026-12-18', amount: 5000 }], withholdingPercent: 0 })] }).nextPayday.amount).toBe(5000);
        expect(build({ incomes: [pay({ endDate: '2026-12-01' })] }).nextPayday).toBeNull();
    });
});

describe('projectedLowBalance', () => {
    test('the lowest balance within 30 days, with its date', () => {
        // 500 today, +3000 on Dec 20, -2500 on Jan 3: today is the low.
        expect(build().projectedLowBalance).toEqual({ account: 'Checking', date: '2026-12-15', amount: 500 });
        const dip = [rent(), rent({ id: 34, amount: 450, dayOfMonth: 18, startDate: '2026-01-18' })];
        expect(build({ recurringTemplates: dip }).projectedLowBalance).toMatchObject({ account: 'Checking' });
    });
    test('day 30 is in, day 31 is out', () => {
        const at = date => ({ manualTransactions: [{ id: 1, accountId: 1, date, amount: -5000, name: 'Roof', category: 'Other' }] });
        expect(build(at('2027-01-14')).projectedLowBalance).toEqual({ account: 'Checking', date: '2027-01-14', amount: -4000 });
        expect(build(at('2027-01-15')).projectedLowBalance.date).toBe('2026-12-15');
    });
    test('an account with no activity never wins; retirement and cards never count', () => {
        const app = makeApp();
        app.accounts[1].startingBalance = 0;
        app.recurringTemplates.push(rent({ id: 35, amount: 30, accountId: 4, dayOfMonth: 20, startDate: '2026-01-20' }));
        expect(buildSummary(app, NOW).projectedLowBalance.account).toBe('Checking');
        expect(build({ incomes: [], recurringTemplates: [] }).projectedLowBalance).toBeNull();
    });
});

test('the unread count is passed through', () => expect(build({}, 4).unreadNotifications).toBe(4));
