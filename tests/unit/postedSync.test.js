// Client dual-write (#811): marking a row Cleared also stores a posted row,
// un-clearing removes it, and an amount edit keeps the row in step. The pg
// helpers are mocked; the projection is the real one.
process.env.TZ = 'UTC';

let mockNextId;
let mockPostDelay;
jest.mock('../../src/postgresSync.js', () => ({
    pgPut: jest.fn(),
    pgPatch: jest.fn(),
    pgDelete: jest.fn(() => Promise.resolve()),
    pgPost: jest.fn(),
    pgCreate: jest.fn(async (app, collection, path, record) => {
        if (mockPostDelay) await mockPostDelay;
        record.id = mockNextId++;
        app[collection].push(record);
        return record;
    })
}));

const sync = require('../../src/postgresSync.js');
const { syncPostedForKey, syncPostedAmount, whenPostedSettled } = require('../../src/postedSync.js');
const { setLedgerCleared } = require('../../src/ledgerCleared.js');
const { getPostedIndex } = require('../../src/postedTransactions.js');

beforeEach(() => {
    jest.useRealTimers();
    mockNextId = 100;
    mockPostDelay = null;
    jest.clearAllMocks();
});

const makeApp = (extra = {}) => ({
    accounts: [
        { id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000, interestRate: 0 },
        { id: 2, name: 'Savings', type: 'Savings', startingBalance: 5000, interestRate: 0 }
    ],
    bills: [{ id: 20, name: 'Rent', amount: 1200, dueDay: 15, accountId: 1, category: 'Housing' }],
    incomes: [], debts: [], bonuses: [], expenses: [], transfers: [], manualTransactions: [],
    recurringTemplates: [], emergencyFunds: [], sinkingFunds: [], reconciliations: [],
    ledgerAmountOverrides: {}, ledgerClearedTransactions: {}, settings: [], postedTransactions: [],
    syncRecurringPaidFromLedger() {},
    ...extra
});
const KEY = 'bill|20|1|2026-11-15';
const created = () => sync.pgCreate.mock.calls.map(c => c[3]);
// setLedgerCleared also deletes the Cleared entry itself; only posted-row deletes count here.
const postedDeletes = () => sync.pgDelete.mock.calls.filter(c => c[1].startsWith('/api/posted-transactions'));

describe('clearing', () => {
    test('creates one row from the generated occurrence with the snapshot', async () => {
        const app = makeApp();
        setLedgerCleared(app, KEY, true, '2026-11-17');
        await whenPostedSettled(app);
        expect(sync.pgCreate).toHaveBeenCalledTimes(1);
        const [, collection, path, record] = sync.pgCreate.mock.calls[0];
        expect(collection).toBe('postedTransactions');
        expect(path).toBe('/api/posted-transactions');
        expect(record).toMatchObject({
            accountId: 1, sourceType: 'bill', sourceId: 20, occurrenceDate: '2026-11-15', postedDate: '2026-11-17',
            amount: -1200, name: 'Rent', category: 'Housing', transferGroupId: null, counterpartAccountId: null, autoPosted: false
        });
        expect(record.clearedAt).toBe(app.ledgerClearedTransactions[KEY].clearedAt);
        expect(app.postedTransactions).toHaveLength(1);
    });

    test('uses the override-aware amount', async () => {
        const app = makeApp({ ledgerAmountOverrides: { [KEY]: { amount: -1311.25 } } });
        setLedgerCleared(app, KEY, true);
        await whenPostedSettled(app);
        expect(created()[0].amount).toBe(-1311.25);
        expect(created()[0].postedDate).toBe('2026-11-15');
    });

    test('both legs of a transfer get the same group id and each other as counterpart', async () => {
        const app = makeApp({
            bills: [],
            transfers: [{ id: 5, fromAccountId: 1, toAccountId: 2, amount: 100, date: '2026-11-10' }]
        });
        setLedgerCleared(app, 'transfer|5|1|2026-11-10', true);
        setLedgerCleared(app, 'transfer|5|2|2026-11-10', true);
        await whenPostedSettled(app);
        const [out, into] = created();
        expect(out.transferGroupId).toBe('transfer:5:2026-11-10');
        expect(into.transferGroupId).toBe(out.transferGroupId);
        expect(out.counterpartAccountId).toBe(2);
        expect(into.counterpartAccountId).toBe(1);
    });

    test('re-clearing with a new date patches the row and creates nothing', async () => {
        const app = makeApp();
        setLedgerCleared(app, KEY, true, '2026-11-17');
        await whenPostedSettled(app);
        setLedgerCleared(app, KEY, true, '2026-11-20');
        await whenPostedSettled(app);
        expect(sync.pgCreate).toHaveBeenCalledTimes(1);
        expect(sync.pgPatch).toHaveBeenCalledTimes(1);
        const [, path, body] = sync.pgPatch.mock.calls[0];
        expect(path).toBe('/api/posted-transactions/100');
        expect(body).toEqual({ postedDate: '2026-11-20' });
        expect(app.postedTransactions[0].postedDate).toBe('2026-11-20');
    });

    test('re-clearing with the same date sends nothing', async () => {
        const app = makeApp();
        setLedgerCleared(app, KEY, true, '2026-11-17');
        await whenPostedSettled(app);
        setLedgerCleared(app, KEY, true, '2026-11-17');
        await whenPostedSettled(app);
        expect(sync.pgPatch).not.toHaveBeenCalled();
        expect(sync.pgCreate).toHaveBeenCalledTimes(1);
    });

    test('manual, interest and malformed keys do nothing', async () => {
        const app = makeApp();
        for (const key of ['manual|1|1|2026-11-03', 'interest|1|1|2026-11-30', 'nonsense', '']) {
            setLedgerCleared(app, key, true);
        }
        await whenPostedSettled(app);
        expect(sync.pgCreate).not.toHaveBeenCalled();
    });

    test('a key with no generated occurrence does nothing', async () => {
        const app = makeApp();
        setLedgerCleared(app, 'bill|20|1|2026-11-20', true); // the bill is due on the 15th
        await whenPostedSettled(app);
        expect(sync.pgCreate).not.toHaveBeenCalled();
        expect(app.ledgerClearedTransactions['bill|20|1|2026-11-20']).toBeDefined();
    });

    test('a failed create leaves the list alone and never throws', async () => {
        sync.pgCreate.mockImplementationOnce(async () => null);
        const app = makeApp();
        expect(() => setLedgerCleared(app, KEY, true)).not.toThrow();
        await whenPostedSettled(app);
        expect(app.postedTransactions).toEqual([]);
    });

    test('a create that throws is swallowed', async () => {
        sync.pgCreate.mockImplementationOnce(async () => { throw new Error('network'); });
        const app = makeApp();
        setLedgerCleared(app, KEY, true);
        await expect(whenPostedSettled(app)).resolves.toBeUndefined();
        expect(app.postedTransactions).toEqual([]);
    });
});

describe('un-clearing', () => {
    test('removes the row from the app first, then deletes it on the server', async () => {
        const app = makeApp();
        setLedgerCleared(app, KEY, true);
        await whenPostedSettled(app);
        expect(getPostedIndex(app).byKey.has(KEY)).toBe(true);
        setLedgerCleared(app, KEY, false);
        expect(app.postedTransactions).toEqual([]); // synchronously
        await whenPostedSettled(app);
        expect(postedDeletes()).toHaveLength(1);
        expect(postedDeletes()[0][1]).toBe('/api/posted-transactions/100');
    });

    test('clear then un-clear before the POST returns leaves no row and queues the delete after it', async () => {
        let release;
        mockPostDelay = new Promise(r => { release = r; });
        const app = makeApp();
        setLedgerCleared(app, KEY, true);
        setLedgerCleared(app, KEY, false);
        expect(app.ledgerClearedTransactions[KEY]).toBeUndefined();
        release();
        await whenPostedSettled(app);
        expect(app.postedTransactions).toEqual([]);
        expect(sync.pgCreate).toHaveBeenCalledTimes(1);
        expect(postedDeletes()).toHaveLength(1);
        expect(postedDeletes()[0][1]).toBe('/api/posted-transactions/100');
    });

    test('un-clearing a key that never had a row sends nothing', async () => {
        const app = makeApp();
        setLedgerCleared(app, 'manual|1|1|2026-11-03', false);
        setLedgerCleared(app, KEY, false);
        await whenPostedSettled(app);
        expect(postedDeletes()).toHaveLength(0);
    });

    test('clear, un-clear, clear again ends with exactly one row', async () => {
        let release;
        mockPostDelay = new Promise(r => { release = r; });
        const app = makeApp();
        setLedgerCleared(app, KEY, true);
        setLedgerCleared(app, KEY, false);
        setLedgerCleared(app, KEY, true);
        release();
        mockPostDelay = null;
        await whenPostedSettled(app);
        expect(app.postedTransactions).toHaveLength(1);
        expect(getPostedIndex(app).byKey.has(KEY)).toBe(true);
    });
});

describe('amount edits', () => {
    test('patches the amount of an existing row', async () => {
        const app = makeApp();
        setLedgerCleared(app, KEY, true);
        await whenPostedSettled(app);
        syncPostedAmount(app, KEY, -1400);
        await whenPostedSettled(app);
        expect(app.postedTransactions[0].amount).toBe(-1400);
        expect(sync.pgPatch.mock.calls[0][2]).toEqual({ amount: -1400 });
    });

    test('sends nothing for an unposted key or an unchanged amount, and refuses zero or junk', async () => {
        const app = makeApp();
        syncPostedAmount(app, KEY, -1400);
        setLedgerCleared(app, KEY, true);
        await whenPostedSettled(app);
        sync.pgPatch.mockClear();
        syncPostedAmount(app, KEY, -1200);
        syncPostedAmount(app, KEY, 0);
        syncPostedAmount(app, KEY, 'abc');
        await whenPostedSettled(app);
        expect(sync.pgPatch).not.toHaveBeenCalled();
    });
});

describe('direct API', () => {
    test('syncPostedForKey is safe on an app with no list and returns nothing', async () => {
        const app = makeApp();
        delete app.postedTransactions;
        expect(syncPostedForKey(app, 'nonsense', true)).toBeUndefined();
        await whenPostedSettled(app);
    });
});
