// #854: the minimum-payment payoff schedule (pure, shared with the server).
const { buildMinimumPayoffSchedule, resolveBalanceAnchor, getPayoffScheduleBuildCount } = require('../../src/debtPayoffSchedule.js');

const debt = (fields = {}) => ({
    accountBalance: 300, minimumPayment: 75, dueDate: 15, interestRate: 0,
    balanceAsOf: '2026-12-10', ...fields,
});
const TODAY = '2026-12-13';
const months = (s, list) => list.map(([y, m]) => s.amountForMonth(y, m));

describe('resolveBalanceAnchor', () => {
    test('balanceAsOf, then updatedAt, then today', () => {
        expect(resolveBalanceAnchor({ balanceAsOf: '2026-11-01', updatedAt: '2026-10-01' }, TODAY)).toBe('2026-11-01');
        expect(resolveBalanceAnchor({ updatedAt: '2026-10-01' }, TODAY)).toBe('2026-10-01');
        expect(resolveBalanceAnchor({ balanceAsOf: 'bad' }, TODAY)).toBe(TODAY);
    });
});

describe('buildMinimumPayoffSchedule', () => {
    test('$300 at 0%, $75 due the 15th, anchor 2026-12-10', () => {
        const s = buildMinimumPayoffSchedule(debt(), TODAY);
        expect(months(s, [[2026, 11], [2027, 0], [2027, 1], [2027, 2], [2027, 3]])).toEqual([75, 75, 75, 75, 0]);
        expect(s.paidOffOn).toBe('2027-03-15');
        expect(s.neverPaysOff).toBe(false);
    });

    test('12% APR worked example', () => {
        const s = buildMinimumPayoffSchedule(debt({ interestRate: 12 }), TODAY);
        expect(months(s, [[2026, 11], [2027, 0], [2027, 1], [2027, 2], [2027, 3], [2027, 4]])).toEqual([75, 75, 75, 75, 5.15, 0]);
        expect(s.paidOffOn).toBe('2027-04-15');
    });

    test('due dates on or before the anchor keep the full minimum', () => {
        const s = buildMinimumPayoffSchedule(debt({ balanceAsOf: '2026-12-20' }), TODAY);
        expect(s.amountForMonth(2026, 11)).toBe(75);
        expect(s.amountForMonth(2026, 10)).toBe(75);
        expect(s.paidOffOn).toBe('2027-04-15');
        expect(months(s, [[2027, 0], [2027, 1], [2027, 2], [2027, 3], [2027, 4]])).toEqual([75, 75, 75, 75, 0]);
    });

    test('weekend rule date on the anchor is not counted', () => {
        // Sunday 2026-03-15 shifts to Friday 2026-03-13 = the anchor.
        const s = buildMinimumPayoffSchedule(debt({ accountBalance: 40, weekendRule: 'before', balanceAsOf: '2026-03-13' }), TODAY);
        expect(s.amountForMonth(2026, 2)).toBe(75); // due on the anchor: full minimum
        expect(s.amountForMonth(2026, 3)).toBe(40); // first countdown payment
    });

    test('balance below one minimum', () => {
        const s = buildMinimumPayoffSchedule(debt({ accountBalance: 40 }), TODAY);
        expect(months(s, [[2026, 11], [2027, 0]])).toEqual([40, 0]);
        expect(s.paidOffOn).toBe('2026-12-15');
    });

    test('zero balance', () => {
        const s = buildMinimumPayoffSchedule(debt({ accountBalance: 0 }), TODAY);
        expect(months(s, [[2026, 11], [2027, 0], [2027, 5]])).toEqual([0, 0, 0]);
        expect(s.paidOffOn).toBeNull();
        expect(s.neverPaysOff).toBe(false);
    });

    test('minimum not above interest never pays off', () => {
        const s = buildMinimumPayoffSchedule(debt({ accountBalance: 10000, minimumPayment: 150, interestRate: 24 }), TODAY);
        expect(s.neverPaysOff).toBe(true);
        expect(s.paidOffOn).toBeNull();
        expect(months(s, [[2026, 11], [2030, 5], [2050, 0]])).toEqual([150, 150, 150]);
        const none = buildMinimumPayoffSchedule(debt({ minimumPayment: 0 }), TODAY);
        expect(none.neverPaysOff).toBe(true);
        expect(none.amountForMonth(2027, 0)).toBe(0);
    });

    test('promo rate before promoEndDate', () => {
        const base = { accountBalance: 1000, minimumPayment: 100, interestRate: 24, promoRate: 0, promoEndDate: '2027-02-01' };
        const s = buildMinimumPayoffSchedule(debt(base), TODAY);
        const noPromo = buildMinimumPayoffSchedule(debt({ ...base, promoRate: 24 }), TODAY);
        // Dec 15 and Jan 15 are inside the promo: no interest, so exactly $800 is left after Jan.
        expect(s.amountForMonth(2026, 11)).toBe(100);
        expect(s.amountForMonth(2027, 0)).toBe(100);
        expect(s.paidOffOn >= '2027-10-15').toBe(true);
        const zeroWalk = buildMinimumPayoffSchedule(debt({ accountBalance: 1000, minimumPayment: 100 }), TODAY);
        expect(zeroWalk.paidOffOn).toBe('2027-09-15');
        expect(s.paidOffOn > zeroWalk.paidOffOn).toBe(true);
        expect(noPromo.paidOffOn >= s.paidOffOn).toBe(true);
    });

    test('no interest accrues during the promo', () => {
        // $200 at 24% regular: two $100 payments clear it exactly only if both periods are interest-free.
        const s = buildMinimumPayoffSchedule(debt({ accountBalance: 200, minimumPayment: 100, interestRate: 24, promoRate: 0, promoEndDate: '2027-02-01' }), TODAY);
        expect(months(s, [[2026, 11], [2027, 0], [2027, 1]])).toEqual([100, 100, 0]);
        expect(s.paidOffOn).toBe('2027-01-15');
    });

    test('deferred interest is added at promo end when a balance remains', () => {
        const base = { accountBalance: 1000, minimumPayment: 100, interestRate: 24, promoRate: 0, promoEndDate: '2027-03-01' };
        const plain = buildMinimumPayoffSchedule(debt({ ...base, deferredInterest: false }), TODAY);
        const deferred = buildMinimumPayoffSchedule(debt({ ...base, deferredInterest: true }), TODAY);
        expect(deferred.paidOffOn > plain.paidOffOn).toBe(true);
    });

    test('deferred interest is ignored when the promo ended before the anchor', () => {
        const base = { accountBalance: 1000, minimumPayment: 100, interestRate: 24, promoRate: 0, promoEndDate: '2026-11-01', deferredInterestAccrued: 150 };
        const plain = buildMinimumPayoffSchedule(debt({ ...base, deferredInterest: false }), TODAY);
        const deferred = buildMinimumPayoffSchedule(debt({ ...base, deferredInterest: true }), TODAY);
        expect(deferred.paidOffOn).toBe(plain.paidOffOn);
        expect(months(deferred, [[2027, 0], [2027, 6], [2027, 11]])).toEqual(months(plain, [[2027, 0], [2027, 6], [2027, 11]]));
    });

    test('build count increments per schedule', () => {
        const before = getPayoffScheduleBuildCount();
        buildMinimumPayoffSchedule(debt(), TODAY);
        expect(getPayoffScheduleBuildCount()).toBe(before + 1);
    });
});
