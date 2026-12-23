// #938: the monthly review. One pure core shared by the Reports page and the
// server's monthly email, so both say the same about the same month.
import {
    reviewMonthOf, monthSummary, headline, netWorthChange, debtProgress, biggestChanges,
    housekeeping, comingUp, budgetsOver, emailSummary, buildMonthlyReview,
    UNCLEARED_AFTER_DAYS, STALE_ACCOUNT_DAYS, COMING_UP_COUNT
} from '../../src/monthlyReviewCore.js';

const bill = (amount, category, extra = {}) => ({ type: 'bill', amount: -amount, category, ...extra });
const month = (year, m, tx, netIncome, savingsRatePct = 0) => ({ year, month: m, tx, netIncome, savingsRatePct });

describe('reviewMonthOf', () => {
    test('the month before today, across the year', () => {
        expect(reviewMonthOf('2026-12-02')).toEqual({ year: 2026, month: 10 });
        expect(reviewMonthOf('2027-01-15')).toEqual({ year: 2026, month: 11 });
    });
    test('junk falls back to null', () => {
        expect(reviewMonthOf('nope')).toBe(null);
        expect(reviewMonthOf(undefined)).toBe(null);
    });
});

describe('monthSummary', () => {
    test("spending is the Spending report's: transfers skipped, manual outflows and splits counted", () => {
        const s = monthSummary([
            bill(1000, 'Housing'),
            { type: 'manual', amount: -100, category: 'Groceries', splits: [{ category: 'Groceries', amount: -60 }, { category: 'Dining', amount: -40 }] },
            { type: 'manual', amount: 50, category: 'Dining' },
            { type: 'transfer', amount: -500, category: 'Transfer' },
            { type: 'recurring', isTransferLeg: true, amount: -200, category: 'Transfer' },
            { type: 'income', amount: 4000 },
            { type: 'debt', amount: -250 }
        ], 4000);
        expect(s.income).toBe(4000);
        expect(s.spending).toBe(1350);
        expect(s.net).toBe(2650);
        expect(s.byCategory).toEqual({ Housing: 1000, Groceries: 60, Dining: 40, 'Debt Payments': 250 });
    });
    test('no rows and no income', () => {
        expect(monthSummary(null, NaN)).toEqual({ income: 0, spending: 0, net: 0, byCategory: {} });
    });
});

describe('headline', () => {
    const months = [
        month(2026, 10, [bill(3000, 'Housing')], 5000, 20),
        month(2026, 9, [bill(2000, 'Housing')], 4000, 25),
        month(2026, 8, [bill(2500, 'Housing')], 4000, 25),
        month(2026, 7, [bill(1500, 'Housing')], 4600, 21)
    ];
    test('each figure against the average of the three months before', () => {
        expect(headline(months)).toEqual({
            income: { value: 5000, avg: 4200 },
            spending: { value: 3000, avg: 2000 },
            net: { value: 2000, avg: 2200 },
            savingsRate: { value: 20, avg: 23.67 }
        });
    });
    test('no months before: averages are null', () => {
        expect(headline([months[0]]).income).toEqual({ value: 5000, avg: null });
    });
    test('nothing at all', () => {
        expect(headline([])).toBe(null);
        expect(headline(null)).toBe(null);
    });
});

describe('netWorthChange', () => {
    const snaps = [
        { date: '2026-09-30', netWorth: 50000, totalLiabilities: 20000 },
        { date: '2026-10-01', netWorth: 51000, totalLiabilities: 19800 },
        { date: '2026-10-31', netWorth: 53000, totalLiabilities: 19000 },
        { date: '2026-11-30', netWorth: 60000, totalLiabilities: 18000 }
    ];
    test('end of the month against the last snapshot before it, split into its parts', () => {
        expect(netWorthChange({ year: 2026, month: 9, snapshots: snaps, savingsAdded: 400 })).toEqual({
            startDate: '2026-09-30', endDate: '2026-10-31', start: 50000, end: 53000, change: 3000,
            debtPaidDown: 1000, savingsAdded: 400, other: 1600
        });
    });
    test('more debt shows as a negative pay-down', () => {
        const r = netWorthChange({ year: 2026, month: 10, snapshots: [...snaps, { date: '2026-11-15', netWorth: 1, totalLiabilities: 25000 }].slice(2), savingsAdded: 0 });
        expect(r.debtPaidDown).toBe(1000);
        const worse = netWorthChange({ year: 2026, month: 10, snapshots: [snaps[2], { date: '2026-11-30', netWorth: 52000, totalLiabilities: 20000 }], savingsAdded: 0 });
        expect(worse).toMatchObject({ change: -1000, debtPaidDown: -1000, other: 0 });
    });
    test('no snapshot before the month, or none in it: null', () => {
        expect(netWorthChange({ year: 2026, month: 8, snapshots: snaps, savingsAdded: 0 })).toBe(null);
        expect(netWorthChange({ year: 2026, month: 11, snapshots: snaps, savingsAdded: 0 })).toBe(null);
        expect(netWorthChange({ year: 2026, month: 9, snapshots: null })).toBe(null);
    });
    test('snapshots in any order, junk ignored', () => {
        const r = netWorthChange({ year: 2026, month: 9, snapshots: [snaps[2], null, { date: 'x' }, snaps[0], snaps[1]], savingsAdded: 0 });
        expect(r).toMatchObject({ startDate: '2026-09-30', endDate: '2026-10-31' });
    });
});

describe('debtProgress', () => {
    test('payments, the interest estimate and the principal', () => {
        const r = debtProgress({
            tx: [{ type: 'debt', sourceId: 1, amount: -300 }, { type: 'debt', sourceId: 2, amount: -100 }, bill(50, 'Housing')],
            debts: [{ id: 1, balance: 12000, ratePct: 12 }, { id: 2, balance: 1000, ratePct: 0 }]
        });
        expect(r).toEqual({ paid: 400, interest: 120, principal: 280 });
    });
    test('interest above the payments: principal is 0, never negative', () => {
        expect(debtProgress({ tx: [{ type: 'debt', sourceId: 1, amount: -50 }], debts: [{ id: 1, balance: 12000, ratePct: 12 }] }))
            .toEqual({ paid: 50, interest: 120, principal: 0 });
    });
    test('no debts', () => {
        expect(debtProgress({ tx: [], debts: [] })).toEqual({ paid: 0, interest: 0, principal: 0 });
        expect(debtProgress({})).toEqual({ paid: 0, interest: 0, principal: 0 });
    });
});

describe('biggestChanges', () => {
    const months = [
        month(2026, 10, [bill(900, 'Dining'), bill(500, 'Groceries'), bill(1500, 'Housing'), bill(130, 'Travel'), bill(400, 'Gifts')], 0),
        month(2026, 9, [bill(300, 'Dining'), bill(450, 'Groceries'), bill(1500, 'Housing'), bill(20, 'Travel')], 0),
        month(2026, 8, [bill(300, 'Dining'), bill(450, 'Groceries'), bill(1500, 'Housing')], 0),
        month(2026, 7, [bill(300, 'Dining'), bill(600, 'Groceries'), bill(1500, 'Housing'), bill(1200, 'Gifts')], 0)
    ];
    test('the three largest changes against the average, at least $100 and 10%', () => {
        expect(biggestChanges(months)).toEqual([
            { category: 'Dining', value: 900, avg: 300, change: 600 },
            { category: 'Travel', value: 130, avg: 6.67, change: 123.33 }
        ]);
    });
    test('a fall counts too; ranked by size', () => {
        const r = biggestChanges([months[0], months[3], months[3], months[3]]);
        expect(r.map(c => c.category)).toEqual(['Gifts', 'Dining', 'Travel']);
        expect(r[0]).toEqual({ category: 'Gifts', value: 400, avg: 1200, change: -800 });
    });
    test('no months before: nothing to compare', () => {
        expect(biggestChanges([months[0]])).toEqual([]);
    });
});

describe('housekeeping', () => {
    const today = '2026-12-02';
    test('uncleared rows older than 7 days, oldest first; cleared, recent and future rows are fine', () => {
        const r = housekeeping({
            todayIso: today,
            rows: [
                { id: 'a', name: 'Rent', date: '2026-11-20', amount: -1500, cleared: false },
                { id: 'b', name: 'Gym', date: '2026-11-25', amount: -40, cleared: false },
                { id: 'c', name: 'Phone', date: '2026-11-10', amount: -60, cleared: false },
                { id: 'd', name: 'Card', date: '2026-11-01', amount: -60, cleared: true },
                { id: 'e', name: 'Soon', date: '2026-11-26', amount: -60, cleared: false },
                { id: 'f', name: 'Later', date: '2026-12-20', amount: -60, cleared: false }
            ],
            accounts: [], sinkingFunds: []
        });
        expect(UNCLEARED_AFTER_DAYS).toBe(7);
        expect(r.uncleared.map(x => x.id)).toEqual(['c', 'a', 'b']);
    });
    test('accounts with no balance update in 30 days or more, archived ones skipped', () => {
        const r = housekeeping({
            todayIso: today,
            rows: [],
            accounts: [
                { id: 1, name: 'Old', lastUpdated: '2026-11-01' },
                { id: 2, name: 'Fresh', lastUpdated: '2026-11-20' },
                { id: 3, name: 'Never', lastUpdated: null },
                { id: 4, name: 'Gone', lastUpdated: '2026-01-01', archived: true },
                { id: 5, name: 'Edge', lastUpdated: '2026-11-02' }
            ],
            sinkingFunds: []
        });
        expect(STALE_ACCOUNT_DAYS).toBe(30);
        expect(r.staleAccounts).toEqual([
            { id: 3, name: 'Never', lastUpdated: null, days: null },
            { id: 1, name: 'Old', lastUpdated: '2026-11-01', days: 31 },
            { id: 5, name: 'Edge', lastUpdated: '2026-11-02', days: 30 }
        ]);
    });
    test('sinking funds behind schedule', () => {
        const r = housekeeping({
            todayIso: today, rows: [], accounts: [],
            sinkingFunds: [
                { id: 7, name: 'Car', targetAmount: 1200, currentAmount: 0, targetDate: '2026-12-10', monthlyAllocation: 10, allocationMethod: 'target_date' },
                { id: 8, name: 'Done', targetAmount: 100, currentAmount: 100, targetDate: '2026-12-10', monthlyAllocation: 10, allocationMethod: 'target_date' }
            ]
        });
        expect(r.behindFunds.map(f => f.id)).toEqual([7]);
        expect(r.count).toBe(1);
    });
    test('the count adds every item up', () => {
        const r = housekeeping({
            todayIso: today,
            rows: [{ id: 'a', name: 'Rent', date: '2026-11-01', amount: -1, cleared: false }],
            accounts: [{ id: 1, name: 'Old', lastUpdated: '2026-01-01' }],
            sinkingFunds: []
        });
        expect(r.count).toBe(2);
        expect(housekeeping({ todayIso: today }).count).toBe(0);
    });
});

describe('comingUp', () => {
    test("next month's five largest outflows, transfers and inflows left out", () => {
        const tx = [
            ...[100, 900, 300, 50, 700, 200, 400].map((a, i) => ({ name: `B${i}`, date: `2026-12-0${i + 1}`, amount: -a, type: 'bill' })),
            { name: 'Move', date: '2026-12-05', amount: -5000, type: 'transfer' },
            { name: 'Leg', date: '2026-12-05', amount: -4000, type: 'recurring', isTransferLeg: true },
            { name: 'Pay', date: '2026-12-01', amount: 6000, type: 'income' }
        ];
        const r = comingUp(tx);
        expect(COMING_UP_COUNT).toBe(5);
        expect(r.map(x => x.amount)).toEqual([900, 700, 400, 300, 200]);
        expect(r[0]).toEqual({ name: 'B1', date: '2026-12-02', amount: 900, type: 'bill' });
    });
    test('nothing coming', () => {
        expect(comingUp(undefined)).toEqual([]);
    });
});

describe('budgetsOver', () => {
    test('budget rows over, largest overspend first', () => {
        expect(budgetsOver([
            { category: 'Dining', available: 300, actual: 450, over: true },
            { category: 'Housing', available: 1500, actual: 1500, over: false },
            { category: 'Gifts', available: 100, actual: 400, over: true }
        ])).toEqual([
            { category: 'Gifts', budget: 100, actual: 400, over: 300 },
            { category: 'Dining', budget: 300, actual: 450, over: 150 }
        ]);
        expect(budgetsOver(null)).toEqual([]);
    });
});

describe('emailSummary', () => {
    test('the headline figures and the counts: no names, no per-account balances', () => {
        const review = {
            year: 2026, month: 10,
            headline: { income: { value: 5000, avg: 4200 }, spending: { value: 3000, avg: 2000 },
                net: { value: 2000, avg: 2200 }, savingsRate: { value: 20, avg: 23.67 } },
            netWorth: { change: 3000 },
            housekeeping: { count: 4, uncleared: [{ name: 'Secret' }], staleAccounts: [], behindFunds: [] }
        };
        const s = emailSummary(review);
        expect(s).toEqual({ year: 2026, month: 10, income: 5000, spending: 3000, net: 2000, savingsRatePct: 20, netWorthChange: 3000, housekeepingCount: 4 });
        expect(JSON.stringify(s)).not.toContain('Secret');
    });
    test('no net worth figure: null, not 0', () => {
        expect(emailSummary({ year: 2026, month: 10, headline: null, netWorth: null, housekeeping: null })).toEqual({
            year: 2026, month: 10, income: 0, spending: 0, net: 0, savingsRatePct: 0, netWorthChange: null, housekeepingCount: 0
        });
    });
});

describe('buildMonthlyReview', () => {
    test('one input, every section', () => {
        const r = buildMonthlyReview({
            year: 2026, month: 10, todayIso: '2026-12-02',
            months: [
                { year: 2026, month: 10, tx: [bill(1000, 'Housing'), { type: 'debt', sourceId: 1, amount: -200 }], netIncome: 4000, savingsRatePct: 10 },
                { year: 2026, month: 9, tx: [bill(1000, 'Housing')], netIncome: 4000, savingsRatePct: 10 }
            ],
            snapshots: [{ date: '2026-10-31', netWorth: 1000, totalLiabilities: 500 }, { date: '2026-11-30', netWorth: 1500, totalLiabilities: 400 }],
            savingsAdded: 100,
            debts: [{ id: 1, balance: 1200, ratePct: 10 }],
            budgetRows: [{ category: 'Housing', available: 900, actual: 1000, over: true }],
            rows: [], accounts: [], sinkingFunds: [],
            nextTx: [{ name: 'Rent', date: '2026-12-01', amount: -1000, type: 'bill' }]
        });
        expect(r.year).toBe(2026);
        expect(r.headline.spending).toEqual({ value: 1200, avg: 1000 });
        expect(r.netWorth).toMatchObject({ change: 500, debtPaidDown: 100, savingsAdded: 100, other: 300 });
        expect(r.debt).toEqual({ paid: 200, interest: 10, principal: 190 });
        expect(r.changes).toEqual([{ category: 'Debt Payments', value: 200, avg: 0, change: 200 }]);
        expect(r.budgetsOver).toEqual([{ category: 'Housing', budget: 900, actual: 1000, over: 100 }]);
        expect(r.housekeeping.count).toBe(0);
        expect(r.comingUp).toEqual([{ name: 'Rent', date: '2026-12-01', amount: 1000, type: 'bill' }]);
    });
    test('an empty input does not throw', () => {
        const r = buildMonthlyReview({ year: 2026, month: 10 });
        expect(r.headline).toBe(null);
        expect(r.netWorth).toBe(null);
        expect(r.comingUp).toEqual([]);
    });
});
