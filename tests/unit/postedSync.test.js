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
const { syncPostedForKey, syncPostedAmount, confirmAutoPosted, whenPostedSettled } = require('../../src/postedSync.js');
const { setLedgerCleared } = require('../../src/ledgerCleared.js');
const { getPostedIndex } = require('../../src/postedTransactions.js');
const { isCleared, getPostedDate, getClearedAt, getClearedMap } = require('../../src/ledgerStateCore.js');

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
        expect(typeof record.clearedAt).toBe('string');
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

describe('confirming an auto-posted row (#813)', () => {
    const autoRow = (over = {}) => ({
        id: 7, accountId: 1, sourceType: 'bill', sourceId: 20, occurrenceDate: '2026-11-15', postedDate: '2026-11-15',
        amount: -1200, name: 'Rent', category: 'Housing', clearedAt: '2026-12-20T09:00:00.000Z', autoPosted: true, ...over
    });

    test('Confirm clears the flag and sends one PATCH; the row stays posted', async () => {
        sync.pgPatch.mockResolvedValue({ id: 7 });
        const app = makeApp({ postedTransactions: [autoRow()] });
        confirmAutoPosted(app, KEY);
        expect(getPostedIndex(app).byKey.get(KEY).autoPosted).toBe(false); // at once
        await whenPostedSettled(app);
        expect(sync.pgPatch).toHaveBeenCalledTimes(1);
        expect(sync.pgPatch).toHaveBeenCalledWith(app, '/api/posted-transactions/7', { autoPosted: false });
        expect(isCleared(app, KEY)).toBe(true);
    });

    test('a failed PATCH puts the flag back and refreshes the page (negative)', async () => {
        sync.pgPatch.mockResolvedValue(null);
        const app = makeApp({ postedTransactions: [autoRow()], refreshCurrentPageData: jest.fn() });
        confirmAutoPosted(app, KEY);
        await whenPostedSettled(app);
        expect(getPostedIndex(app).byKey.get(KEY).autoPosted).toBe(true);
        expect(app.refreshCurrentPageData).toHaveBeenCalledTimes(1);
    });

    test('a row that is not auto-posted, or no row at all, sends nothing (negative)', async () => {
        const app = makeApp({ postedTransactions: [autoRow({ autoPosted: false })] });
        confirmAutoPosted(app, KEY);
        confirmAutoPosted(app, 'bill|20|1|2026-10-15');
        confirmAutoPosted(app, 'garbage');
        await whenPostedSettled(app);
        expect(sync.pgPatch).not.toHaveBeenCalled();
    });

    test('un-clearing an auto-posted row deletes it like any other', async () => {
        const app = makeApp({ postedTransactions: [autoRow()] });
        setLedgerCleared(app, KEY, false);
        await whenPostedSettled(app);
        expect(postedDeletes()).toHaveLength(1);
        expect(isCleared(app, KEY)).toBe(false);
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

// ─── #812: a Cleared write that can be posted goes to the row only ────────────
const clearedPuts = () => sync.pgPut.mock.calls.filter(c => c[1].startsWith('/api/ledger-cleared'));
const clearedDeletes = () => sync.pgDelete.mock.calls.filter(c => c[1].startsWith('/api/ledger-cleared'));

describe('cutover: rows are the only write', () => {
    test('a postable clear writes the row and never the legacy key, and reads Cleared at once', async () => {
        let release;
        mockPostDelay = new Promise(r => { release = r; });
        const app = makeApp();
        setLedgerCleared(app, KEY, true, '2026-11-17');
        expect(isCleared(app, KEY)).toBe(true); // before the POST returns
        expect(getPostedDate(app, KEY)).toBe('2026-11-17');
        expect(app.ledgerClearedTransactions[KEY]).toBeUndefined();
        release();
        await whenPostedSettled(app);
        expect(clearedPuts()).toHaveLength(0);
        expect(app.ledgerClearedTransactions).toEqual({});
        expect(app._pendingCleared.size).toBe(0);
        expect(isCleared(app, KEY)).toBe(true); // now from the row
        expect(getPostedDate(app, KEY)).toBe('2026-11-17');
    });

    test('a key that cannot be posted still persists as a legacy Cleared key', async () => {
        const app = makeApp();
        setLedgerCleared(app, 'manual|1|1|2026-11-03', true);
        setLedgerCleared(app, 'bill|20|1|2026-11-20', true); // no occurrence that day
        await whenPostedSettled(app);
        expect(clearedPuts().map(c => c[1])).toEqual([
            '/api/ledger-cleared/manual|1|1|2026-11-03', '/api/ledger-cleared/bill|20|1|2026-11-20'
        ]);
        expect(isCleared(app, 'manual|1|1|2026-11-03')).toBe(true);
    });

    test('a failed create leaves the occurrence uncleared and nothing pending (negative)', async () => {
        sync.pgCreate.mockImplementationOnce(async () => null);
        const app = makeApp({ refreshCurrentPageData: jest.fn() });
        setLedgerCleared(app, KEY, true);
        await whenPostedSettled(app);
        expect(isCleared(app, KEY)).toBe(false);
        expect(app._pendingCleared.size).toBe(0);
        expect(clearedPuts()).toHaveLength(0);
        expect(app.refreshCurrentPageData).toHaveBeenCalled(); // the ticked box must not stay ticked
    });

    test('a key that keeps failing re-renders once, not in a loop (a render can re-clear it)', async () => {
        sync.pgCreate.mockImplementation(async () => null);
        const app = makeApp({ refreshCurrentPageData: jest.fn() });
        for (let i = 0; i < 3; i++) {
            setLedgerCleared(app, KEY, true);
            await whenPostedSettled(app);
        }
        expect(app.refreshCurrentPageData).toHaveBeenCalledTimes(1);
        sync.pgCreate.mockReset();
        sync.pgCreate.mockImplementation(async (a, collection, path, record) => {
            record.id = mockNextId++;
            a[collection].push(record);
            return record;
        });
    });

    test('a successful create does not re-render the page', async () => {
        const app = makeApp({ refreshCurrentPageData: jest.fn() });
        setLedgerCleared(app, KEY, true);
        await whenPostedSettled(app);
        expect(app.refreshCurrentPageData).not.toHaveBeenCalled();
    });

    test('a persisted legacy key is replaced by the row and deleted', async () => {
        const app = makeApp({ ledgerClearedTransactions: { [KEY]: { clearedAt: '2026-11-16T00:00:00.000Z' } } });
        setLedgerCleared(app, KEY, true, '2026-11-17');
        expect(getPostedDate(app, KEY)).toBe('2026-11-17'); // pending beats the stale legacy entry
        expect(getClearedAt(app, KEY)).toBe('2026-11-16T00:00:00.000Z');
        await whenPostedSettled(app);
        expect(app.postedTransactions).toHaveLength(1);
        expect(app.postedTransactions[0].clearedAt).toBe('2026-11-16T00:00:00.000Z');
        expect(app.ledgerClearedTransactions[KEY]).toBeUndefined();
        expect(clearedDeletes().map(c => c[1])).toEqual([`/api/ledger-cleared/${KEY}`]);
    });

    test('re-posting on another day patches the row and keeps its clearedAt', async () => {
        const app = makeApp();
        setLedgerCleared(app, KEY, true);
        await whenPostedSettled(app);
        const clearedAt = app.postedTransactions[0].clearedAt;
        setLedgerCleared(app, KEY, true, '2026-11-20');
        expect(getPostedDate(app, KEY)).toBe('2026-11-20');
        await whenPostedSettled(app);
        expect(app.postedTransactions).toHaveLength(1);
        expect(app.postedTransactions[0].postedDate).toBe('2026-11-20');
        expect(getClearedAt(app, KEY)).toBe(clearedAt);
        expect(clearedPuts()).toHaveLength(0);
    });

    test('un-clearing a row sends no legacy delete; un-clearing a legacy key does', async () => {
        const app = makeApp();
        setLedgerCleared(app, KEY, true);
        await whenPostedSettled(app);
        setLedgerCleared(app, KEY, false);
        await whenPostedSettled(app);
        expect(clearedDeletes()).toHaveLength(0);
        expect(postedDeletes()).toHaveLength(1);
        const legacy = makeApp({ ledgerClearedTransactions: { 'manual|1|1|2026-11-03': { clearedAt: 'x' } } });
        setLedgerCleared(legacy, 'manual|1|1|2026-11-03', false);
        expect(clearedDeletes().map(c => c[1])).toEqual(['/api/ledger-cleared/manual|1|1|2026-11-03']);
    });

    test('clear then un-clear before the POST returns leaves nothing, not even a pending mark', async () => {
        let release;
        mockPostDelay = new Promise(r => { release = r; });
        const app = makeApp();
        setLedgerCleared(app, KEY, true);
        setLedgerCleared(app, KEY, false);
        expect(isCleared(app, KEY)).toBe(false);
        release();
        await whenPostedSettled(app);
        expect(isCleared(app, KEY)).toBe(false);
        expect(app.postedTransactions).toEqual([]);
        expect(app._pendingCleared.size).toBe(0);
    });

    test('the merged map includes a pending mark', () => {
        const app = makeApp();
        app._pendingCleared = new Map([[KEY, { clearedAt: 'z', postedDate: null }]]);
        expect(getClearedMap(app)[KEY]).toEqual({ clearedAt: 'z' });
    });
});
