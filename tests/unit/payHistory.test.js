const { buildPayHistory } = require('../../src/payHistory.js');

const income = (extra = {}) => ({
    id: 1, name: 'Salary', amount: 2000, frequency: 'biweekly', firstPayDate: '2025-01-02',
    amountChanges: [{ from: '2025-07-01', amount: 2200 }, { from: '2026-07-01', amount: 2400 }],
    ...extra
});
const TODAY = '2026-12-03';

describe('buildPayHistory', () => {
    test('is null for an income with no amount changes', () => {
        expect(buildPayHistory(income({ amountChanges: [] }), TODAY)).toBeNull();
        expect(buildPayHistory({ id: 2, amount: 100, firstPayDate: '2025-01-01' }, TODAY)).toBeNull();
    });

    test('lists the starting amount, each past change and a closing point today', () => {
        const h = buildPayHistory(income(), TODAY);
        expect(h.points).toEqual([
            { date: '2025-01-02', amount: 2000 },
            { date: '2025-07-01', amount: 2200 },
            { date: '2026-07-01', amount: 2400 },
            { date: TODAY, amount: 2400 }
        ]);
        expect(h).toMatchObject({ first: 2000, current: 2400, change: 400, pct: 20 });
    });

    test('a scheduled (future) change is not part of the history', () => {
        const h = buildPayHistory(income({ amountChanges: [{ from: '2025-07-01', amount: 2200 }, { from: '2027-01-01', amount: 3000 }] }), TODAY);
        expect(h.points.map(p => p.amount)).toEqual([2000, 2200, 2200]);
        expect(h.current).toBe(2200);
        expect(buildPayHistory(income({ amountChanges: [{ from: '2027-01-01', amount: 3000 }] }), TODAY)).toBeNull();
    });

    test('an ended income closes on its end date, not today', () => {
        const h = buildPayHistory(income({ endDate: '2026-03-31' }), TODAY);
        expect(h.points[h.points.length - 1]).toEqual({ date: '2026-03-31', amount: 2200 });
        expect(h.points.map(p => p.date)).toEqual(['2025-01-02', '2025-07-01', '2026-03-31']);
    });

    test('a change dated today leaves no duplicate closing point', () => {
        const h = buildPayHistory(income({ amountChanges: [{ from: TODAY, amount: 2500 }] }), TODAY);
        expect(h.points).toEqual([{ date: '2025-01-02', amount: 2000 }, { date: TODAY, amount: 2500 }]);
    });

    test('a pay cut is a negative change; a zero starting amount has no percentage', () => {
        const cut = buildPayHistory(income({ amountChanges: [{ from: '2025-07-01', amount: 1500 }] }), TODAY);
        expect(cut).toMatchObject({ change: -500, pct: -25 });
        const zero = buildPayHistory(income({ amount: 0 }), TODAY);
        expect(zero.pct).toBeNull();
    });

    test('starts at the earliest of the first pay date and the first change', () => {
        const h = buildPayHistory(income({ firstPayDate: '2025-09-01' }), TODAY);
        expect(h.points[0]).toEqual({ date: '2025-07-01', amount: 2000 });
        const none = buildPayHistory(income({ firstPayDate: undefined }), TODAY);
        expect(none.points[0]).toEqual({ date: '2025-07-01', amount: 2000 });
    });
});
