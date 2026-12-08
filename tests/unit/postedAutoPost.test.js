// Auto-post builder (#813): the unposted occurrences of the latest closed month,
// as posted-row records with autoPosted = true. Pure; the server job stores them.
process.env.TZ = 'UTC';
jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgPatch: jest.fn(), pgDelete: jest.fn(), pgPost: jest.fn(), pgCreate: jest.fn() }));

const { closedMonthFor, buildAutoPostRows } = require('../../src/postedAutoPost.js');
const { isValidPostedTransaction, sanitizePostedTransaction } = require('../../src/sanitizers.js');

const NOW = '2026-12-20T09:00:00.000Z';

beforeEach(() => { jest.useFakeTimers().setSystemTime(new Date('2026-12-20T09:00:00')); });
afterEach(() => { jest.useRealTimers(); });

const makeApp = (extra = {}) => ({
    accounts: [
        { id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000, interestRate: 0 },
        { id: 2, name: 'Savings', type: 'Savings', startingBalance: 5000, interestRate: 0 }
    ],
    bills: [{ id: 20, name: 'Rent', amount: 1200, dueDay: 15, accountId: 1, category: 'Housing' }],
    incomes: [{ id: 9, name: 'Pay', amount: 2000, frequency: 'monthly', firstPayDate: '2026-01-05', accountId: 1, category: 'Income', withholdingPercent: 20 }],
    debts: [], bonuses: [], expenses: [], transfers: [], manualTransactions: [],
    recurringTemplates: [], emergencyFunds: [], sinkingFunds: [], reconciliations: [],
    ledgerAmountOverrides: {}, ledgerClearedTransactions: {}, settings: [], postedTransactions: [],
    ...extra
});
const keys = rows => rows.map(r => `${r.sourceType}|${r.sourceId}|${r.accountId}|${r.occurrenceDate}`).sort();
const run = (app, today = '2026-12-20') => buildAutoPostRows(app, today, NOW);

describe('closedMonthFor', () => {
    test.each([
        ['2026-12-14', { year: 2026, month: 9 }],  // November ended exactly 14 days ago: not yet closed, October is
        ['2026-12-15', { year: 2026, month: 10 }], // 15 days after November 30
        ['2026-12-20', { year: 2026, month: 10 }],
        ['2027-01-14', { year: 2026, month: 10 }], // December ended 14 days ago: not yet
        ['2027-01-15', { year: 2026, month: 11 }], // year rollover: December 2026
        ['2028-03-14', { year: 2028, month: 0 }],  // Feb 29 2028 + 14 = Mar 14: not yet
        ['2028-03-15', { year: 2028, month: 1 }]   // leap February
    ])('on %s the latest closed month is %j', (today, expected) => {
        expect(closedMonthFor(today)).toEqual(expected);
    });
    test('a malformed date gives no month (negative)', () => {
        expect(closedMonthFor('nope')).toBeNull();
        expect(closedMonthFor(null)).toBeNull();
        expect(closedMonthFor('2026-13-40')).toBeNull();
    });
});

describe('buildAutoPostRows', () => {
    test('an uncleared bill and income of the closed month become auto-posted rows', () => {
        const { rows } = run(makeApp());
        expect(keys(rows)).toEqual(['bill|20|1|2026-11-15', 'income|9|1|2026-11-05']);
        const rent = rows.find(r => r.sourceType === 'bill');
        expect(rent).toEqual(expect.objectContaining({
            amount: -1200, name: 'Rent', category: 'Housing', occurrenceDate: '2026-11-15', postedDate: '2026-11-15',
            clearedAt: NOW, autoPosted: true, transferGroupId: null
        }));
        expect(rows.find(r => r.sourceType === 'income').amount).toBe(1600);
        rows.forEach(r => expect(isValidPostedTransaction(sanitizePostedTransaction(r, 1))).toBe(true));
    });

    test('an override amount wins over the template amount', () => {
        const app = makeApp({ ledgerAmountOverrides: { 'bill|20|1|2026-11-15': { amount: -1311.25 } } });
        expect(run(app).rows.find(r => r.sourceType === 'bill').amount).toBe(-1311.25);
    });

    test('only the latest closed month is built, never an older or newer one (negative)', () => {
        const app = makeApp({ expenses: [
            { id: 30, name: 'Oct', category: 'Food', budgetAmount: 10, date: '2026-10-10', accountId: 1 },
            { id: 31, name: 'Dec', category: 'Food', budgetAmount: 10, date: '2026-12-05', accountId: 1 }
        ] });
        const dates = run(app).rows.map(r => r.occurrenceDate);
        expect(dates.every(d => d.startsWith('2026-11-'))).toBe(true);
        expect(dates.length).toBe(2);
    });

    test('a cleared occurrence (legacy key) is not built (negative)', () => {
        const app = makeApp({ ledgerClearedTransactions: { 'bill|20|1|2026-11-15': { clearedAt: NOW } } });
        expect(keys(run(app).rows)).toEqual(['income|9|1|2026-11-05']);
    });

    test('an occurrence that already has a posted row is not built, even after a template day edit (negative)', () => {
        const row = (id, over) => ({ id, accountId: 1, sourceType: 'bill', sourceId: 20, occurrenceDate: '2026-11-12', postedDate: '2026-11-12', amount: -1200, name: 'Rent', category: 'Housing', clearedAt: NOW, ...over });
        // The bill was posted on the 12th, then its day moved to the 15th: the row claims the month's occurrence.
        const app = makeApp({ postedTransactions: [row(1)] });
        expect(keys(run(app).rows)).toEqual(['income|9|1|2026-11-05']);
        const exact = makeApp({ postedTransactions: [row(2, { occurrenceDate: '2026-11-15', postedDate: '2026-11-15' })] });
        expect(keys(run(exact).rows)).toEqual(['income|9|1|2026-11-05']);
    });

    test('a manual transaction and a zero amount are never built (negative)', () => {
        const app = makeApp({
            manualTransactions: [{ id: 5, accountId: 1, date: '2026-11-03', amount: -20, name: 'Coffee', category: 'Food' }],
            bills: [{ id: 21, name: 'Free', amount: 0, dueDay: 10, accountId: 1, category: 'Other' }]
        });
        const built = keys(run(app).rows);
        expect(built.some(k => k.startsWith('manual') || k.startsWith('bill|21'))).toBe(false);
    });

    test('with the late-item slip on nothing is built (negative)', () => {
        const app = makeApp({ settings: [{ key: 'ledgerSlipLateItems', value: true }] });
        expect(run(app).rows).toEqual([]);
    });

    test('a bill due the 31st keeps the 31st as its occurrence date', () => {
        const app = makeApp({ bills: [{ id: 22, name: 'Utilities', amount: 90, dueDay: 31, accountId: 1, category: 'Housing' }], incomes: [] });
        const { rows } = run(app, '2026-11-20'); // October closed
        // September has 30 days, so its 31st bill is dated Oct 1 (an October key); October's own stays on the 31st.
        expect(rows.map(r => r.occurrenceDate).sort()).toEqual(['2026-10-01', '2026-10-31']);
        const last = rows.find(r => r.occurrenceDate === '2026-10-31');
        expect(last).toEqual(expect.objectContaining({ postedDate: '2026-10-31', amount: -90, autoPosted: true }));
    });

    test('both legs of a transfer are built with one group, or neither (negative)', () => {
        const base = { bills: [], incomes: [], transfers: [{ id: 7, fromAccountId: 1, toAccountId: 2, amount: 250, date: '2026-11-10' }] };
        const { rows } = run(makeApp(base));
        expect(rows).toHaveLength(2);
        expect(rows[0].transferGroupId).toBe('transfer:7:2026-11-10');
        expect(rows[0].transferGroupId).toBe(rows[1].transferGroupId);
        expect(rows.map(r => r.amount).sort((a, b) => a - b)).toEqual([-250, 250]);
        // The destination account was deleted: only one leg is generated, so it is not posted alone.
        const orphan = makeApp({ ...base, transfers: [{ id: 8, fromAccountId: 1, toAccountId: 999, amount: 250, date: '2026-11-10' }] });
        expect(run(orphan).rows).toEqual([]);
    });

    test('building again after the rows are stored creates nothing (idempotent)', () => {
        const app = makeApp();
        const first = run(app).rows;
        expect(first).toHaveLength(2);
        app.postedTransactions = first.map((r, i) => ({ id: i + 1, ...r }));
        expect(run(app).rows).toEqual([]);
    });

    test('a malformed today builds nothing (negative)', () => {
        expect(buildAutoPostRows(makeApp(), 'garbage', NOW)).toEqual({ rows: [], skipped: 0, month: null });
    });
});
