// #936: what a home, vehicle or other asset is worth on a date, its equity and
// loan-to-value, and how property enters net worth (never cash).
const {
    assetValueOn, assetLinkedBalance, assetEquity, computePropertyAssets, computeLinkedBalanceOfHeld,
    monthValueDate, computeNetWorthAssetsDetail, computeSnapshotMetrics
} = require('../../src/netWorthCore.js');
const { getLedgerTransactionsForMonth, computeAccountBalance } = require('../../src/projectionCore.js');

const home = { id: 1, name: 'Home', subtype: 'home', value: 400000, valueAsOf: '2026-01-01', valueModel: 'appreciate', annualRatePct: 3, linkedDebtIds: [], valueHistory: [] };
const car = { id: 2, name: 'Car', subtype: 'vehicle', value: 20000, valueAsOf: '2026-01-01', valueModel: 'depreciate', annualRatePct: 15, salvageValue: null, linkedDebtIds: [], valueHistory: [] };

describe('assetValueOn', () => {
    test('manual stays flat', () => {
        expect(assetValueOn({ ...home, valueModel: 'manual' }, '2027-01-01')).toBe(400000);
    });

    test('appreciate compounds yearly by days/365', () => {
        expect(assetValueOn(home, '2027-01-01')).toBeCloseTo(412000, 2);
        expect(assetValueOn(home, '2026-01-01')).toBe(400000);
    });

    test('depreciate falls by the rate and never below the salvage value', () => {
        expect(assetValueOn(car, '2027-01-01')).toBeCloseTo(17000, 2);
        expect(assetValueOn({ ...car, salvageValue: 15000 }, '2029-01-01')).toBe(15000);
    });

    test('before the first entered value: the earliest value, held flat', () => {
        expect(assetValueOn(home, '2020-06-01')).toBe(400000);
    });

    test('before the purchase date it is worth nothing to you', () => {
        expect(assetValueOn({ ...home, purchaseDate: '2025-06-01' }, '2025-05-31')).toBe(0);
        expect(assetValueOn({ ...home, purchaseDate: '2025-06-01' }, '2025-06-01')).toBe(400000);
    });

    test('from the sold date on it counts 0; the day before it still counts', () => {
        const sold = { ...home, valueModel: 'manual', soldOn: '2026-06-01' };
        expect(assetValueOn(sold, '2026-06-01')).toBe(0);
        expect(assetValueOn(sold, '2026-05-31')).toBe(400000);
    });

    test('an earlier entered value anchors dates before the latest one', () => {
        const h = { ...home, valueHistory: [{ date: '2025-01-01', value: 380000 }] };
        expect(assetValueOn(h, '2025-01-01')).toBe(380000);
        expect(assetValueOn(h, '2025-06-01')).toBeGreaterThan(380000);
        expect(assetValueOn(h, '2025-06-01')).toBeLessThan(390000);
        expect(assetValueOn(h, '2026-01-01')).toBe(400000);
    });

    test('rounds to cents and never returns NaN for odd input', () => {
        const v = assetValueOn(home, '2026-02-01');
        expect(Math.round(v * 100) / 100).toBe(v);
        expect(assetValueOn(null, '2026-01-01')).toBe(0);
        expect(assetValueOn({ ...home, valueAsOf: null }, '2026-01-01')).toBe(0);
    });
});

describe('equity and loan-to-value', () => {
    const debts = [
        { id: 10, name: 'Mortgage', accountBalance: 300000 },
        { id: 11, name: 'Old loan', accountBalance: 5000, archived: true },
        { id: 12, name: '401k loan', debtType: 'retirementLoan', accountBalance: 8000 },
        { id: 13, name: 'Fixed', debtType: 'fixedAmount', fixedAmount: 1000, accountBalance: 0 },
    ];

    test('value minus the linked balance; LTV is balance / value', () => {
        const app = { debts, assets: [{ ...home, linkedDebtIds: [10] }] };
        const r = assetEquity(app, app.assets[0], '2026-01-01');
        expect(r).toEqual({ value: 400000, linkedBalance: 300000, equity: 100000, ltv: 0.75 });
    });

    test('paying the loan down raises equity', () => {
        const app = { debts: [{ ...debts[0], accountBalance: 250000 }], assets: [{ ...home, linkedDebtIds: [10] }] };
        expect(assetEquity(app, app.assets[0], '2026-01-01').equity).toBe(150000);
    });

    test('a deleted, archived or 401(k) loan link counts nothing; a fixed debt counts its fixed amount', () => {
        const app = { debts, assets: [{ ...home, linkedDebtIds: [99, 11, 12, 13] }] };
        expect(assetLinkedBalance(app, app.assets[0])).toBe(1000);
    });

    test('a written-off asset with a loan: LTV is null, equity negative', () => {
        const app = { debts, assets: [{ ...car, value: 0, linkedDebtIds: [10] }] };
        const r = assetEquity(app, app.assets[0], '2026-01-01');
        expect(r.ltv).toBeNull();
        expect(r.equity).toBe(-300000);
    });

    test('a debt linked to two assets counts only in the lower id', () => {
        const app = { debts, assets: [{ ...car, id: 5, linkedDebtIds: [10] }, { ...home, id: 3, linkedDebtIds: [10] }] };
        expect(assetLinkedBalance(app, app.assets[1])).toBe(300000);
        expect(assetLinkedBalance(app, app.assets[0])).toBe(0);
    });

    test('a sale date in the future: the asset still counts today', () => {
        const app = { debts, assets: [{ ...home, valueModel: 'manual', soldOn: '2027-01-01' }] };
        expect(computePropertyAssets(app, '2026-06-01')).toBe(400000);
    });

    test('linked balances of held assets only (FIRE leaves both out)', () => {
        const app = { debts, assets: [{ ...home, linkedDebtIds: [10] }, { ...car, linkedDebtIds: [13], soldOn: '2026-03-01' }] };
        expect(computeLinkedBalanceOfHeld(app, '2026-06-01')).toBe(300000);
    });
});

describe('monthValueDate', () => {
    test('a past month uses its last day; the current month uses today', () => {
        const now = new Date(2026, 11, 23);
        expect(monthValueDate(2026, 1, now)).toBe('2026-02-28');
        expect(monthValueDate(2026, 11, now)).toBe('2026-12-23');
    });
});

describe('property in net worth', () => {
    function baseApp(extra = {}) {
        return {
            accounts: [{ id: 1, name: 'Checking', startingBalance: 1000, interestRate: 0 }],
            incomes: [{ id: 7, name: 'Pay', amount: 2000, frequency: 'monthly', firstPayDate: '2026-01-05', accountId: 1 }],
            debts: [{ id: 3, name: 'Mortgage', accountBalance: 300000, minimumPayment: 2000, dueDate: 10, accountId: 1 }],
            recurringTemplates: [{ id: 4, name: 'Gym', type: 'subscription', amount: 15, frequency: 'monthly', dayOfMonth: 3, accountId: 1 }],
            ...extra,
        };
    }

    test('the asset total includes property and reports it apart', () => {
        const app = baseApp({ assets: [{ ...home, valueModel: 'manual', linkedDebtIds: [3] }] });
        const without = computeNetWorthAssetsDetail(baseApp(), 2026, 0);
        const withHome = computeNetWorthAssetsDetail(app, 2026, 0);
        expect(withHome.propertyAssets).toBe(400000);
        expect(withHome.totalAssets - without.totalAssets).toBeCloseTo(400000, 2);
        expect(without.propertyAssets).toBe(0);
    });

    test('the snapshot stores the property total', () => {
        const app = baseApp({ assets: [home] });
        const m = computeSnapshotMetrics(app, new Date(2026, 0, 15));
        expect(m.propertyAssets).toBeGreaterThan(400000);
        expect(m.propertyAssets).toBeLessThan(401000);
        const plain = computeSnapshotMetrics(baseApp(), new Date(2026, 0, 15));
        expect(m.netWorth - plain.netWorth).toBeCloseTo(m.propertyAssets, 2);
        expect(plain.propertyAssets).toBeNull(); // no property tracked yet
    });

    test('no cash figure changes: account balances and Ledger rows are the same with an asset', () => {
        const plain = baseApp();
        const withHome = baseApp({ assets: [{ ...home, linkedDebtIds: [3] }] });
        for (const [y, m] of [[2026, 0], [2026, 5], [2027, 2]]) {
            expect(computeAccountBalance(withHome, 1, y, m)).toBe(computeAccountBalance(plain, 1, y, m));
            expect(getLedgerTransactionsForMonth(withHome, y, m)).toEqual(getLedgerTransactionsForMonth(plain, y, m));
        }
    });
});

// Final review (#936): a loan freed by a sale and linked to a new asset counts there.
describe('a loan relinked after a sale', () => {
    const loan = { id: 7, name: 'Car loan', debtType: 'loan', accountBalance: 8000 };
    const sold = { ...car, id: 5, soldOn: '2026-06-01', linkedDebtIds: [7] };
    const next = { ...car, id: 9, name: 'New car', linkedDebtIds: [7] };
    const app = { assets: [sold, next], debts: [loan] };

    test('counts in the asset still held, not the sold one', () => {
        expect(assetEquity(app, next, '2026-12-15').linkedBalance).toBe(8000);
        expect(assetEquity(app, sold, '2026-12-15').linkedBalance).toBe(0);
    });

    test('before the sale the lower id still owns it', () => {
        expect(assetEquity(app, sold, '2026-03-01').linkedBalance).toBe(8000);
        expect(assetEquity(app, next, '2026-03-01').linkedBalance).toBe(0);
    });
});

// Final review (#936): a snapshot taken before the user has any property says
// "not tracked" (null), so a home added later is overlaid on it like the
// snapshots saved before 8.37.0 instead of leaving a dip in the trend.
describe('snapshot property before any asset exists', () => {
    const now = new Date(2026, 11, 15, 12);
    const base = { accounts: [{ id: 1, name: 'C', type: 'Checking', startingBalance: 100 }], debts: [], incomes: [], bills: [], expenses: [], recurringTemplates: [] };

    test('is null with no assets', () => {
        expect(computeSnapshotMetrics({ ...base, assets: [] }, now).propertyAssets).toBeNull();
        expect(computeSnapshotMetrics({ ...base }, now).propertyAssets).toBeNull();
    });

    test('is a number, even 0, once an asset exists', () => {
        expect(computeSnapshotMetrics({ ...base, assets: [{ ...home, soldOn: '2026-01-02' }] }, now).propertyAssets).toBe(0);
    });
});
