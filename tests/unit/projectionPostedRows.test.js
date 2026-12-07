// Posted rows in the Ledger projection (#811): an occurrence with a posted row
// is emitted from the row, so editing the template (amount, day, account, even
// deleting it) never changes what already happened.
process.env.TZ = 'UTC';
jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgPatch: jest.fn(), pgDelete: jest.fn(), pgPost: jest.fn(), pgCreate: jest.fn() }));

const { buildProjectedAccountTransactions, getLedgerTransactionsForMonth } = require('../../src/ledgerTransactions.js');
const { computeAccountBalance } = require('../../src/accounts.js');
const { isTransferLegTx } = require('../../src/utils.js');

beforeEach(() => { jest.useFakeTimers().setSystemTime(new Date('2026-12-10T12:00:00')); });
afterEach(() => { jest.useRealTimers(); });

const makeApp = (extra = {}) => ({
    accounts: [
        { id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000, interestRate: 0 },
        { id: 2, name: 'Savings', type: 'Savings', startingBalance: 5000, interestRate: 0 }
    ],
    bills: [{ id: 20, name: 'Rent', amount: 1200, dueDay: 15, accountId: 1, category: 'Housing' }],
    incomes: [], debts: [], bonuses: [], expenses: [], transfers: [], manualTransactions: [],
    recurringTemplates: [], emergencyFunds: [], sinkingFunds: [], reconciliations: [],
    ledgerAmountOverrides: {}, ledgerClearedTransactions: {}, settings: [], postedTransactions: [],
    ...extra
});

const posted = (o = {}) => ({
    id: 1, accountId: 1, sourceType: 'bill', sourceId: 20, occurrenceDate: '2026-03-15', postedDate: '2026-03-17',
    amount: -1250, name: 'Rent (old name)', category: 'Housing', clearedAt: '2026-03-17T10:00:00.000Z',
    counterpartAccountId: null, ...o
});

const iso = d => d.toISOString().slice(0, 10);
const txs = (app, acct, type, start = [2026, 2, 3]) =>
    buildProjectedAccountTransactions(app, ...start)[acct].txs.filter(t => t.type === type);

describe('exact match', () => {
    test('the posted row replaces the generated occurrence', () => {
        const app = makeApp({ postedTransactions: [posted()] });
        const bills = txs(app, 1, 'bill');
        expect(bills).toHaveLength(3); // March (posted), April, May
        const march = bills[0];
        expect(march).toMatchObject({
            name: 'Rent (old name)', originalAmount: -1250, postedRowId: 1, transactionId: 'bill|20|1|2026-03-15', posted: true
        });
        expect(iso(march.date)).toBe('2026-03-17');
        expect(iso(march.scheduledDate)).toBe('2026-03-15');
        expect(bills[1].postedRowId).toBeUndefined();
        expect(bills[1].originalAmount).toBe(-1200);
    });

    test('a posted row on its scheduled date is not marked posted-elsewhere', () => {
        const app = makeApp({ postedTransactions: [posted({ postedDate: '2026-03-15' })] });
        const march = txs(app, 1, 'bill')[0];
        expect(iso(march.date)).toBe('2026-03-15');
        expect(march.posted).toBe(false);
    });

    test('the month balance uses the posted amount', () => {
        const app = makeApp({ postedTransactions: [posted()] });
        expect(computeAccountBalance(app, 1, 2026, 2)).toBe(1000 - 1250);
        expect(computeAccountBalance(app, 1, 2026, 3)).toBe(1000 - 1200);
    });

    test('the Ledger month rows carry cleared state and the posted date', () => {
        const app = makeApp({ postedTransactions: [posted()] });
        const row = getLedgerTransactionsForMonth(app, 2026, 2, 1).find(r => r.type === 'bill');
        expect(row.cleared).toBe(true);
        expect(row.postedDate).toBe('2026-03-17');
        expect(row.dueDate).toBe('2026-03-15');
        expect(row.amount).toBe(-1250);
    });
});

describe('template edits never change a posted occurrence (acceptance)', () => {
    test('a day edit leaves one March row, unchanged, and moves only the future', () => {
        const app = makeApp({ postedTransactions: [posted()] });
        app.bills[0].dueDay = 25;
        const bills = txs(app, 1, 'bill');
        expect(bills).toHaveLength(3);
        expect(bills[0]).toMatchObject({ postedRowId: 1, originalAmount: -1250, transactionId: 'bill|20|1|2026-03-15' });
        expect(iso(bills[0].date)).toBe('2026-03-17');
        expect(iso(bills[1].date)).toBe('2026-04-25');
        expect(computeAccountBalance(app, 1, 2026, 2)).toBe(1000 - 1250);
    });

    test('an amount edit changes April but not March', () => {
        const app = makeApp({ postedTransactions: [posted()] });
        app.bills[0].amount = 1500;
        const bills = txs(app, 1, 'bill');
        expect(bills[0].originalAmount).toBe(-1250);
        expect(bills[1].originalAmount).toBe(-1500);
    });

    test('an account change leaves March on the old account and does not duplicate it on the new one', () => {
        const app = makeApp({ postedTransactions: [posted()] });
        app.bills[0].accountId = 2;
        expect(txs(app, 1, 'bill').map(t => iso(t.scheduledDate || t.date))).toEqual(['2026-03-15']);
        const onNew = txs(app, 2, 'bill').map(t => iso(t.date));
        expect(onNew).toEqual(['2026-04-15', '2026-05-15']);
    });

    test('a bill due on the 31st: a posted March 31 survives a day change to the 10th', () => {
        const app = makeApp({
            bills: [{ id: 20, name: 'Rent', amount: 1200, dueDay: 31, accountId: 1, category: 'Housing' }],
            postedTransactions: [posted({ occurrenceDate: '2026-03-31', postedDate: '2026-04-02' })]
        });
        app.bills[0].dueDay = 10;
        const bills = txs(app, 1, 'bill');
        const marchRows = bills.filter(t => t.postedRowId);
        expect(marchRows).toHaveLength(1);
        expect(iso(marchRows[0].date)).toBe('2026-04-02');
        expect(bills.filter(t => !t.postedRowId).map(t => iso(t.date))).toEqual(['2026-04-10', '2026-05-10']);
    });

    test('a deleted source keeps its posted row and balance', () => {
        const app = makeApp({ bills: [], postedTransactions: [posted()] });
        const bills = txs(app, 1, 'bill');
        expect(bills).toHaveLength(1);
        expect(bills[0].name).toBe('Rent (old name)');
        expect(computeAccountBalance(app, 1, 2026, 2)).toBe(1000 - 1250);
    });

    test('a biweekly income with two posted paydays in a month survives a schedule change', () => {
        const income = { id: 9, name: 'Pay', amount: 2000, frequency: 'biweekly', firstPayDate: '2026-03-06', accountId: 1, category: 'Income' };
        const base = (o = {}) => posted({ id: 1, sourceType: 'income', sourceId: 9, occurrenceDate: '2026-03-06', postedDate: '2026-03-06', amount: 1900, name: 'Pay', ...o });
        const app = makeApp({
            bills: [], incomes: [income],
            postedTransactions: [base(), base({ id: 2, occurrenceDate: '2026-03-20', postedDate: '2026-03-20', amount: 1950 })]
        });
        app.incomes[0].firstPayDate = '2026-03-07';
        const march = txs(app, 1, 'income', [2026, 2, 1]);
        expect(march).toHaveLength(2);
        expect(march.map(t => t.postedRowId)).toEqual([1, 2]);
        expect(march.map(t => t.originalAmount)).toEqual([1900, 1950]);
        const april = txs(app, 1, 'income', [2026, 3, 1]).map(t => iso(t.date));
        expect(april).toEqual(['2026-04-04', '2026-04-18']);
    });

    test('one posted payday of two keeps the other generated', () => {
        const income = { id: 9, name: 'Pay', amount: 2000, frequency: 'biweekly', firstPayDate: '2026-03-06', accountId: 1, category: 'Income' };
        const app = makeApp({
            bills: [], incomes: [income],
            postedTransactions: [posted({ sourceType: 'income', sourceId: 9, occurrenceDate: '2026-03-06', postedDate: '2026-03-06', amount: 1900, name: 'Pay' })]
        });
        app.incomes[0].firstPayDate = '2026-03-07';
        const march = txs(app, 1, 'income', [2026, 2, 1]);
        expect(march).toHaveLength(2);
        expect(march[0].postedRowId).toBe(1);
        expect(march[1].postedRowId).toBeUndefined();
        expect(iso(march[1].date)).toBe('2026-03-21');
    });
});

describe('a bill due on the 31st that overflowed into the next month (review finding)', () => {
    // February's pass dates "Feb 31" as Mar 3, so a row cleared for it carries
    // the key date 2026-03-03 but belongs to February's generation pass.
    const overflowApp = () => makeApp({
        bills: [{ id: 20, name: 'Rent', amount: 1200, dueDay: 31, accountId: 1, category: 'Housing' }],
        postedTransactions: [posted({ occurrenceDate: '2026-03-03', postedDate: '2026-03-05' })]
    });

    test('a window that starts in March keeps the real March 31 bill and does not emit the February one', () => {
        const bills = txs(overflowApp(), 1, 'bill', [2026, 2, 1]);
        expect(bills).toHaveLength(1);
        expect(bills[0].postedRowId).toBeUndefined();
        expect(iso(bills[0].date)).toBe('2026-03-31');
    });

    test('a window that includes February emits the posted row and still has the March 31 bill', () => {
        const bills = txs(overflowApp(), 1, 'bill', [2026, 1, 2]);
        expect(bills.filter(b => b.postedRowId).map(b => iso(b.date))).toEqual(['2026-03-05']);
        expect(bills.some(b => !b.postedRowId && iso(b.date) === '2026-03-31')).toBe(true);
        expect(bills).toHaveLength(2);
    });

    test('the output without posted rows is unchanged for a window starting in March', () => {
        const withRows = txs(overflowApp(), 1, 'bill', [2026, 2, 3]).filter(b => !b.postedRowId).map(b => iso(b.date));
        const none = makeApp({ bills: [{ id: 20, name: 'Rent', amount: 1200, dueDay: 31, accountId: 1, category: 'Housing' }] });
        expect(withRows).toEqual(txs(none, 1, 'bill', [2026, 2, 3]).map(b => iso(b.date)));
    });
});

describe('transfers', () => {
    const template = {
        id: 30, name: 'To savings', type: 'transfer', amount: 200, frequency: 'monthly', dayOfMonth: 7,
        accountId: 1, targetAccountId: 2, startDate: '2026-01-01', skippedMonths: [], paidMonths: [], category: 'Transfer'
    };

    test('posted recurring transfer legs stay transfer legs and replace both generated legs', () => {
        const app = makeApp({
            bills: [], recurringTemplates: [template],
            postedTransactions: [
                posted({ id: 1, sourceType: 'recurring', sourceId: 30, occurrenceDate: '2026-03-07', postedDate: '2026-03-07', amount: -200, name: 'To savings', category: 'Transfer', counterpartAccountId: 2 }),
                posted({ id: 2, accountId: 2, sourceType: 'recurring', sourceId: 30, occurrenceDate: '2026-03-07', postedDate: '2026-03-08', amount: 200, name: 'To savings', category: 'Transfer', counterpartAccountId: 1 })
            ]
        });
        const out = txs(app, 1, 'recurring', [2026, 2, 1]);
        const into = txs(app, 2, 'recurring', [2026, 2, 1]);
        expect(out).toHaveLength(1);
        expect(into).toHaveLength(1);
        expect(out[0].postedRowId).toBe(1);
        expect(isTransferLegTx(out[0])).toBe(true);
        expect(into[0].counterpartAccountId).toBe(1);
        expect(iso(into[0].date)).toBe('2026-03-08');
    });

    test('a posted one-off transfer leg is a transfer by type', () => {
        const app = makeApp({
            bills: [],
            transfers: [{ id: 5, fromAccountId: 1, toAccountId: 2, amount: 100, date: '2026-03-10' }],
            postedTransactions: [
                posted({ id: 1, sourceType: 'transfer', sourceId: 5, occurrenceDate: '2026-03-10', postedDate: '2026-03-10', amount: -100, name: 'Transfer', category: 'Transfer', counterpartAccountId: 2 })
            ]
        });
        const out = txs(app, 1, 'transfer', [2026, 2, 1]);
        expect(out).toHaveLength(1);
        expect(out[0].postedRowId).toBe(1);
        expect(isTransferLegTx(out[0])).toBe(true);
        // the other leg is still generated
        expect(txs(app, 2, 'transfer', [2026, 2, 1])).toHaveLength(1);
    });

    test('a template moved to another target does not steal the other account\'s leg', () => {
        const app = makeApp({
            bills: [], recurringTemplates: [{ ...template, accountId: 2, targetAccountId: 1 }],
            postedTransactions: [
                posted({ id: 1, sourceType: 'recurring', sourceId: 30, occurrenceDate: '2026-03-07', postedDate: '2026-03-07', amount: -200, name: 'To savings', category: 'Transfer', counterpartAccountId: 2 })
            ]
        });
        // Account 1's posted leg is emitted; the generated legs of the reversed template are all kept (no cross-account match for a transfer).
        const onOne = txs(app, 1, 'recurring', [2026, 2, 1]);
        expect(onOne.some(t => t.postedRowId === 1)).toBe(true);
        expect(txs(app, 2, 'recurring', [2026, 2, 1])).toHaveLength(1);
    });
});

describe('late-item slip', () => {
    test('a posted row never slips, an unposted past row does', () => {
        const app = makeApp({
            bills: [{ id: 20, name: 'Rent', amount: 1200, dueDay: 4, accountId: 1, category: 'Housing' }],
            settings: [{ key: 'ledgerSlipLateItems', value: true }],
            postedTransactions: [posted({ occurrenceDate: '2026-11-04', postedDate: '2026-11-06' })]
        });
        const bills = txs(app, 1, 'bill', [2026, 10, 2]);
        expect(iso(bills[0].date)).toBe('2026-11-06');
        expect(bills[0].slipped).toBe(false);
        expect(iso(bills[1].date)).toBe('2026-12-10'); // today
        expect(bills[1].slipped).toBe(true);
    });
});

describe('window and safety', () => {
    test('a row outside the projected months is not emitted', () => {
        const app = makeApp({ postedTransactions: [posted({ occurrenceDate: '2025-01-15', postedDate: '2025-01-15' })] });
        expect(txs(app, 1, 'bill').every(t => t.postedRowId === undefined)).toBe(true);
    });

    test('a row for an account that does not exist is skipped without error', () => {
        const app = makeApp({ postedTransactions: [posted({ accountId: 99 })] });
        const bills = txs(app, 1, 'bill');
        expect(bills).toHaveLength(3);
        expect(bills.every(t => t.postedRowId === undefined)).toBe(true);
    });

    test('with no posted rows the output equals the output with the field missing', () => {
        const withList = makeApp();
        const without = makeApp();
        delete without.postedTransactions;
        const a = JSON.stringify(buildProjectedAccountTransactions(withList, 2026, 2, 6));
        const b = JSON.stringify(buildProjectedAccountTransactions(without, 2026, 2, 6));
        expect(a).toBe(b);
    });

    test('an override entry for a posted key does not change its amount', () => {
        const app = makeApp({
            postedTransactions: [posted()],
            ledgerAmountOverrides: { 'bill|20|1|2026-03-15': { amount: -999 } }
        });
        expect(computeAccountBalance(app, 1, 2026, 2)).toBe(1000 - 1250);
        const row = getLedgerTransactionsForMonth(app, 2026, 2, 1).find(r => r.type === 'bill');
        expect(row.amount).toBe(-1250);
    });

    test('an unposted occurrence still honours its override', () => {
        const app = makeApp({ ledgerAmountOverrides: { 'bill|20|1|2026-04-15': { amount: -999 } } });
        expect(computeAccountBalance(app, 1, 2026, 3)).toBe(1000 - 999);
    });

    test('a row with a null source is emitted as a stored row without suppressing a generated one', () => {
        const app = makeApp({ postedTransactions: [posted({ sourceId: null })] });
        const bills = txs(app, 1, 'bill');
        // Null-source rows are not indexed: the generated March bill stays.
        expect(bills).toHaveLength(3);
    });

    test('many posted rows build in linear time (no per-occurrence scan of the list)', () => {
        const rows = [];
        for (let i = 0; i < 3000; i++) {
            rows.push(posted({ id: i + 1, sourceId: 1000 + i, occurrenceDate: '2026-03-15', postedDate: '2026-03-15', name: `Old ${i}` }));
        }
        const app = makeApp({ postedTransactions: rows });
        const start = Date.now();
        buildProjectedAccountTransactions(app, 2026, 2, 12);
        expect(Date.now() - start).toBeLessThan(2000);
        expect(txs(app, 1, 'bill', [2026, 2, 1]).filter(t => t.postedRowId).length).toBe(3000);
    });
});
