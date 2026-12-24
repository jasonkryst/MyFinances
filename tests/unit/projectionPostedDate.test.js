// The projection places each row on its effective date: the posted date of a
// Cleared row, else today for a late uncleared row (ledgerSlipLateItems on),
// else its scheduled date. transactionId stays on the scheduled date.
process.env.TZ = 'UTC';
jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgPatch: jest.fn(), pgDelete: jest.fn(), pgPost: jest.fn(), pgCreate: jest.fn() }));

const { getLedgerTransactions, getLedgerTransactionsForMonth, buildProjectedAccountTransactions } = require('../../src/ledgerTransactions.js');
const { LEDGER_SLIP_LATE_ITEMS, SETTINGS_EXPORT_SCHEMA } = require('../../src/settingsSchema.js');
const { makePostedDateApp } = require('./fixtures/postedDateApp.js');
const baseline = require('./fixtures/projectionPostedDateBaseline.json');

const NEW_FIELDS = ['dueDate', 'slipped', 'posted', 'postedDate', 'tags']; // tags: #932
const strip = rows => rows.map(r => {
    const copy = { ...r };
    for (const f of NEW_FIELDS) delete copy[f];
    return copy;
});
const slipOn = () => [{ key: 'ledgerSlipLateItems', value: true }];
const byId = (rows, id) => rows.find(r => r.transactionId === id);

beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date('2026-12-10T12:00:00'));
});
afterEach(() => {
    jest.useRealTimers();
});

describe('ledgerSlipLateItems setting', () => {
    test('is a boolean setting in the export schema', () => {
        expect(LEDGER_SLIP_LATE_ITEMS).toBe('ledgerSlipLateItems');
        expect(SETTINGS_EXPORT_SCHEMA[LEDGER_SLIP_LATE_ITEMS](true)).toBe(true);
        expect(SETTINGS_EXPORT_SCHEMA[LEDGER_SLIP_LATE_ITEMS](false)).toBe(true);
        expect(SETTINGS_EXPORT_SCHEMA[LEDGER_SLIP_LATE_ITEMS]('yes')).toBe(false);
    });
});

describe('setting off and no posted date: output unchanged', () => {
    const run = app => ({
        ledger: getLedgerTransactions(app).filter(t => t.date < '2027-01-01'),
        dec: getLedgerTransactionsForMonth(app, 2026, 11),
        nov: getLedgerTransactionsForMonth(app, 2026, 10)
    });

    test.each([
        ['no setting', []],
        ['setting false', [{ key: 'ledgerSlipLateItems', value: false }]]
    ])('%s: deep-equal to the pre-change output', (_label, settings) => {
        const out = run(makePostedDateApp({ settings }));
        expect(strip(out.ledger)).toEqual(baseline.ledger);
        expect(strip(out.dec)).toEqual(baseline.dec);
        expect(strip(out.nov)).toEqual(baseline.nov);
    });

    test('the new fields carry the scheduled date and no flags', () => {
        const out = run(makePostedDateApp());
        for (const row of [...out.ledger, ...out.dec]) {
            expect(row.dueDate).toBe(row.date.slice(0, 10));
            expect(row.slipped).toBe(false);
            expect(row.posted).toBe(false);
            expect(row.postedDate).toBeNull();
        }
    });
});

describe('posted date', () => {
    const POSTED_INCOME = 'income|9|1|2026-12-05';
    const app = () => makePostedDateApp({
        ledgerClearedTransactions: {
            'bill|20|1|2026-12-04': { clearedAt: '2026-12-04T10:00:00.000Z' },
            [POSTED_INCOME]: { clearedAt: '2026-12-04T10:00:00.000Z', postedDate: '2026-12-04' }
        }
    });

    test('a Cleared income posted early sits on its posted date, before the same-day bill', () => {
        const txs = buildProjectedAccountTransactions(app(), 2026, 11, 1)[1].txs;
        const income = txs.findIndex(t => t.transactionId === POSTED_INCOME);
        const bill = txs.findIndex(t => t.transactionId === 'bill|20|1|2026-12-04');
        expect(income).toBeLessThan(bill);
        expect(txs[income].date).toEqual(new Date('2026-12-04T00:00:00'));
        expect(txs[income].scheduledDate).toEqual(new Date('2026-12-05T12:00:00'));
        expect(txs[income].posted).toBe(true);
        expect(txs[income].slipped).toBe(false);
    });

    test('the Ledger running balance includes it on its posted date', () => {
        const rows = getLedgerTransactions(app());
        const income = byId(rows, POSTED_INCOME);
        const bill = byId(rows, 'bill|20|1|2026-12-04');
        expect(income.date).toBe('2026-12-04T00:00:00.000Z');
        expect(income.dueDate).toBe('2026-12-05');
        expect(income.posted).toBe(true);
        expect(income.postedDate).toBe('2026-12-04');
        expect(income.cleared).toBe(true);
        expect(bill.balance).toBeCloseTo(income.balance - 120, 2);
        // Newest first: the bill (later in the running chain) is listed first.
        expect(rows.indexOf(bill)).toBeLessThan(rows.indexOf(income));
    });

    test('getLedgerTransactionsForMonth carries the effective date and the new fields', () => {
        const dec = getLedgerTransactionsForMonth(app(), 2026, 11);
        const income = byId(dec, POSTED_INCOME);
        expect(income.date).toBe('2026-12-04T00:00:00.000Z');
        expect(income).toMatchObject({ dueDate: '2026-12-05', posted: true, slipped: false, postedDate: '2026-12-04' });
        expect(dec.indexOf(income)).toBeLessThan(dec.indexOf(byId(dec, 'bill|20|1|2026-12-04')));
    });

    test('a posted date wins over the slip', () => {
        const a = app();
        a.settings = slipOn();
        a.ledgerClearedTransactions['bill|21|1|2026-12-08'] = { clearedAt: '2026-12-09T10:00:00.000Z', postedDate: '2026-12-07' };
        const water = byId(getLedgerTransactions(a), 'bill|21|1|2026-12-08');
        expect(water).toMatchObject({ date: '2026-12-07T00:00:00.000Z', dueDate: '2026-12-08', posted: true, slipped: false });
    });
});

describe('late items slip (setting on, today 12/10)', () => {
    const run = () => getLedgerTransactions(makePostedDateApp({ settings: slipOn() }));

    test('an uncleared 12/8 bill moves to today and keeps its key', () => {
        const water = byId(run(), 'bill|21|1|2026-12-08');
        expect(water.date).toBe('2026-12-10T00:00:00.000Z');
        expect(water.dueDate).toBe('2026-12-08');
        expect(water.slipped).toBe(true);
        expect(water.posted).toBe(false);
        expect(water.transactionId.endsWith('|2026-12-08')).toBe(true);
    });

    test('a Cleared row without a posted date keeps its scheduled date', () => {
        const power = byId(run(), 'bill|20|1|2026-12-04');
        expect(power).toMatchObject({ date: '2026-12-04T00:00:00.000Z', slipped: false, posted: false, cleared: true });
    });

    test('both uncleared transfer legs slip identically', () => {
        const rows = run();
        const out = byId(rows, 'recurring|30|1|2026-12-07');
        const into = byId(rows, 'recurring|30|2|2026-12-07');
        for (const leg of [out, into]) {
            expect(leg).toMatchObject({ date: '2026-12-10T00:00:00.000Z', dueDate: '2026-12-07', slipped: true });
        }
    });

    test('a 401(k) loan row slips like a normal debt row', () => {
        const rows = run();
        expect(byId(rows, 'debt|41|1|2026-12-08')).toMatchObject({ date: '2026-12-10T00:00:00.000Z', dueDate: '2026-12-08', slipped: true });
        expect(byId(rows, 'debt|40|1|2026-12-06')).toMatchObject({ date: '2026-12-10T00:00:00.000Z', dueDate: '2026-12-06', slipped: true });
    });

    test('rows older than 14 days, future rows, interest and reconciliation stay put', () => {
        const rows = run();
        expect(byId(rows, 'income|10|1|2026-11-24')).toMatchObject({ date: '2026-11-24T12:00:00.000Z', slipped: false });
        expect(byId(rows, 'income|10|1|2026-12-22')).toMatchObject({ date: '2026-12-22T12:00:00.000Z', slipped: false });
        expect(byId(rows, 'interest|1|1|2026-12-31')).toMatchObject({ date: '2026-12-31T00:00:00.000Z', slipped: false });
        const recon = rows.find(r => r.type === 'reconciliation' && r.date.startsWith('2026-12'));
        expect(recon).toMatchObject({ date: '2026-12-03T00:00:00.000Z', slipped: false });
    });

    test('the running balance on today includes every slipped row', () => {
        const rows = run();
        const dec9 = rows.filter(r => r.accountId === '1' && r.date < '2026-12-10' && r.type !== 'rollover');
        const before = dec9[0].balance; // newest row before today
        const slipped = rows.filter(r => r.accountId === '1' && r.slipped);
        const sum = slipped.reduce((s, r) => s + r.amount, 0);
        const lastSlipped = slipped[0]; // newest first: last in the chain
        expect(lastSlipped.balance).toBeCloseTo(before + sum, 2);
    });

    test('month membership stays by scheduled month', () => {
        const dec = getLedgerTransactionsForMonth(makePostedDateApp({ settings: slipOn() }), 2026, 11);
        const baseIds = baseline.dec.map(r => r.transactionId).sort();
        expect(dec.map(r => r.transactionId).sort()).toEqual(baseIds);
        expect(byId(dec, 'bill|21|1|2026-12-08')).toMatchObject({ date: '2026-12-10T00:00:00.000Z', slipped: true });
    });
});
