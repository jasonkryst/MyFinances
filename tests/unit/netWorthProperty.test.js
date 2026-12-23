// #936: property in the Net Worth trend and projection. A snapshot saved before
// assets existed (propertyAssets null) gets property added when drawn; one that
// stored a number (0 included) is a real record and is never changed.
process.env.TZ = 'UTC';
jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgPatch: jest.fn(), pgDelete: jest.fn(), pgPost: jest.fn(), pgCreate: jest.fn() }));

const { buildNetWorthTrend } = require('../../src/netWorthEstimate.js');
const { computeNetWorthProjection } = require('../../src/reportsNetWorth.js');

const debtEntry = (id, date, balance) => ({ id: id * 1000, debtId: id, accountId: null, date, balance, minimumPayment: 0 });

describe('buildNetWorthTrend property overlay', () => {
    const now = { year: 2026, month: 10 };
    const base = { snapshots: [], entries: [], baselineAssets: 0, now, horizon: 6, live: null };
    const snap = (date, nw, extra = {}) => ({ date, totalAssets: nw, totalLiabilities: 0, netWorth: nw, ...extra });

    test('a snapshot saved before assets existed gets property added', () => {
        const pts = buildNetWorthTrend({ ...base, snapshots: [snap('2026-03-01', 1000)], propertyOn: () => 5000 });
        const p = pts.find(x => x.monthKey === '2026-03');
        expect(p).toMatchObject({ kind: 'snapshot', netWorth: 6000, totalAssets: 6000, propertyAssets: 5000, propertyOverlaid: true });
    });

    test('a snapshot that stored a property total (0 included) is never overlaid', () => {
        const pts = buildNetWorthTrend({ ...base, snapshots: [snap('2026-03-01', 1000, { propertyAssets: 0 }), snap('2026-04-01', 9000, { propertyAssets: 8000 })], propertyOn: () => 5000 });
        expect(pts.find(x => x.monthKey === '2026-03')).toMatchObject({ netWorth: 1000, propertyAssets: 0 });
        expect(pts.find(x => x.monthKey === '2026-03').propertyOverlaid).toBeUndefined();
        expect(pts.find(x => x.monthKey === '2026-04')).toMatchObject({ netWorth: 9000 });
    });

    test('estimated months add the property value of that month', () => {
        const pts = buildNetWorthTrend({ ...base, entries: [debtEntry(1, '2026-08-01', 500)], propertyOn: k => (k >= '2026-09' ? 7000 : 0) });
        expect(pts.find(x => x.monthKey === '2026-08')).toMatchObject({ kind: 'estimated', netWorth: -500 });
        expect(pts.find(x => x.monthKey === '2026-09')).toMatchObject({ kind: 'estimated', netWorth: 6500, propertyAssets: 7000 });
    });

    test('without propertyOn nothing changes', () => {
        const pts = buildNetWorthTrend({ ...base, snapshots: [snap('2026-03-01', 1000)] });
        expect(pts.find(x => x.monthKey === '2026-03').netWorth).toBe(1000);
    });

    test('a snapshot that stored null (explicitly) is overlaid too', () => {
        const pts = buildNetWorthTrend({ ...base, snapshots: [snap('2026-03-01', 1000, { propertyAssets: null })], propertyOn: () => 5000 });
        expect(pts.find(x => x.monthKey === '2026-03')).toMatchObject({ netWorth: 6000, propertyAssets: 5000, propertyOverlaid: true });
    });

    test('without propertyOn no point gains a property field', () => {
        const s = buildNetWorthTrend({ ...base, snapshots: [snap('2026-03-01', 1000, { propertyAssets: null })] }).find(x => x.monthKey === '2026-03');
        const e = buildNetWorthTrend({ ...base, entries: [debtEntry(1, '2026-08-01', 500)] }).find(x => x.monthKey === '2026-08');
        expect(s.propertyOverlaid).toBeUndefined();
        expect(s.propertyAssets).toBeNull();
        expect(e.kind).toBe('estimated');
        expect(e.propertyAssets).toBeUndefined();
    });

    test('estimated months add the property to total assets as well', () => {
        const pts = buildNetWorthTrend({ ...base, entries: [debtEntry(1, '2026-08-01', 500)], propertyOn: () => 7000 });
        const e = pts.find(x => x.monthKey === '2026-08');
        expect(e.totalAssets).toBe(7000);
        expect(e.netWorth).toBe(6500);
    });

    test('a negative or non-finite property value counts as 0', () => {
        for (const bad of [-5000, Infinity, NaN]) {
            const pts = buildNetWorthTrend({ ...base, snapshots: [snap('2026-03-01', 1000)], propertyOn: () => bad });
            expect(pts.find(x => x.monthKey === '2026-03')).toMatchObject({ netWorth: 1000, propertyAssets: 0 });
        }
    });

    test('the live point is left alone (it already counts property)', () => {
        const live = { totalAssets: 10, totalLiabilities: 0, netWorth: 10, propertyAssets: 0 };
        const pts = buildNetWorthTrend({ ...base, live, propertyOn: () => 5000 });
        expect(pts[0]).toMatchObject({ kind: 'live', netWorth: 10 });
    });
});

describe('computeNetWorthProjection with property', () => {
    const NOW = new Date('2026-12-10T12:00:00');
    const makeApp = (extra = {}) => ({
        accounts: [{ id: 1, name: 'Checking', type: 'Checking', startingBalance: 10000, interestRate: 0 }],
        bills: [], incomes: [], debts: [], bonuses: [], expenses: [], transfers: [], manualTransactions: [],
        recurringTemplates: [], emergencyFunds: [], sinkingFunds: [], reconciliations: [], persons: [],
        ledgerAmountOverrides: {}, ledgerClearedTransactions: {}, settings: [], postedTransactions: [], monthlySnapshots: [],
        assets: [], ...extra
    });
    const home = { id: 1, name: 'Home', subtype: 'home', value: 400000, valueAsOf: '2026-12-10', valueModel: 'appreciate', annualRatePct: 3, linkedDebtIds: [], valueHistory: [] };

    beforeEach(() => { jest.useFakeTimers(); jest.setSystemTime(NOW); });
    afterEach(() => jest.useRealTimers());

    test('an appreciating home adds its start value plus its growth', () => {
        const plain = computeNetWorthProjection(makeApp(), 12);
        const withHome = computeNetWorthProjection(makeApp({ assets: [home] }), 12);
        const diff = withHome[11].netWorth - plain[11].netWorth;
        expect(diff).toBeGreaterThan(400000 * 1.03 * 0.99);
        expect(diff).toBeLessThan(400000 * 1.03 * 1.01);
        expect(withHome[11].netWorth - withHome[0].netWorth).toBeGreaterThan(plain[11].netWorth - plain[0].netWorth);
    });

    test('a manual asset adds a flat amount', () => {
        const plain = computeNetWorthProjection(makeApp(), 6);
        const flat = computeNetWorthProjection(makeApp({ assets: [{ ...home, valueModel: 'manual' }] }), 6);
        for (let i = 0; i < 6; i++) expect(flat[i].netWorth - plain[i].netWorth).toBeCloseTo(400000, 0);
    });

    test('a latest snapshot saved before assets existed starts with property added', () => {
        const snapApp = extra => makeApp({ monthlySnapshots: [{ date: '2026-12-01', totalAssets: 10000, totalLiabilities: 0, netWorth: 10000 }], ...extra });
        const plain = computeNetWorthProjection(snapApp(), 3);
        const flat = computeNetWorthProjection(snapApp({ assets: [{ ...home, valueModel: 'manual', valueAsOf: '2026-11-01' }] }), 3);
        expect(flat[0].netWorth - plain[0].netWorth).toBeCloseTo(400000, 0);
    });
});

describe('getSnapshotSeries property overlay', () => {
    const { getSnapshotSeries } = require('../../src/reportsNetWorth.js');
    const home = { id: 1, name: 'Home', subtype: 'home', value: 400000, valueAsOf: '2026-01-01', valueModel: 'manual', annualRatePct: 0, linkedDebtIds: [], valueHistory: [] };

    test('old snapshots get property, stored ones keep theirs, and nothing in app changes', () => {
        const snaps = [
            { date: '2026-02-01', totalAssets: 1000, totalLiabilities: 0, netWorth: 1000 },
            { date: '2026-03-01', totalAssets: 401000, totalLiabilities: 0, netWorth: 401000, propertyAssets: 400000 },
        ];
        const app = { assets: [home], monthlySnapshots: snaps.map(s => ({ ...s })) };
        const series = getSnapshotSeries(app, 12);
        expect(series.map(s => s.netWorth)).toEqual([401000, 401000]);
        expect(app.monthlySnapshots[0].netWorth).toBe(1000);
        expect(app.monthlySnapshots[0].propertyAssets).toBeUndefined();
    });

    test('a home bought after the snapshot adds nothing to it', () => {
        const app = { assets: [{ ...home, purchaseDate: '2026-06-01' }], monthlySnapshots: [{ date: '2026-02-01', totalAssets: 1000, totalLiabilities: 0, netWorth: 1000 }] };
        expect(getSnapshotSeries(app, 12)[0].netWorth).toBe(1000);
    });
});
