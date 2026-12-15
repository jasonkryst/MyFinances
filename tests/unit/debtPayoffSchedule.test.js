// #854: the minimum-payment payoff schedule (pure, shared with the server).
const { buildPayoffSchedule, resolveBalanceAnchor, getPayoffScheduleBuildCount } = require('../../src/debtPayoffSchedule.js');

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

describe('resolveBalanceAnchor rejects malformed dates', () => {
    test.each([
        ['2026-02-30', 'a day the month does not have'],
        ['2026-13-01', 'month 13'],
        ['x2026-12-01', 'leading text'],
        ['2026-12-01x', 'trailing text'],
        [20261201, 'a number'],
    ])('%s (%s) falls back to updatedAt', bad => {
        expect(resolveBalanceAnchor({ balanceAsOf: bad, updatedAt: '2026-11-30' }, TODAY)).toBe('2026-11-30');
    });

    test('a malformed updatedAt falls back to today; a missing debt too', () => {
        expect(resolveBalanceAnchor({ updatedAt: '2026-00-10' }, TODAY)).toBe(TODAY);
        expect(resolveBalanceAnchor(null, TODAY)).toBe(TODAY);
        expect(resolveBalanceAnchor(undefined, TODAY)).toBe(TODAY);
    });
});

describe('buildPayoffSchedule', () => {
    test('$300 at 0%, $75 due the 15th, anchor 2026-12-10', () => {
        const s = buildPayoffSchedule(debt(), TODAY);
        expect(months(s, [[2026, 11], [2027, 0], [2027, 1], [2027, 2], [2027, 3]])).toEqual([75, 75, 75, 75, 0]);
        expect(s.paidOffOn).toBe('2027-03-15');
        expect(s.neverPaysOff).toBe(false);
    });

    test('12% APR worked example', () => {
        const s = buildPayoffSchedule(debt({ interestRate: 12 }), TODAY);
        expect(months(s, [[2026, 11], [2027, 0], [2027, 1], [2027, 2], [2027, 3], [2027, 4]])).toEqual([75, 75, 75, 75, 5.15, 0]);
        expect(s.paidOffOn).toBe('2027-04-15');
    });

    test('due dates on or before the anchor keep the full minimum', () => {
        const s = buildPayoffSchedule(debt({ balanceAsOf: '2026-12-20' }), TODAY);
        expect(s.amountForMonth(2026, 11)).toBe(75);
        expect(s.amountForMonth(2026, 10)).toBe(75);
        expect(s.paidOffOn).toBe('2027-04-15');
        expect(months(s, [[2027, 0], [2027, 1], [2027, 2], [2027, 3], [2027, 4]])).toEqual([75, 75, 75, 75, 0]);
    });

    test('weekend rule date on the anchor is not counted', () => {
        // Sunday 2026-03-15 shifts to Friday 2026-03-13 = the anchor.
        const s = buildPayoffSchedule(debt({ accountBalance: 40, weekendRule: 'before', balanceAsOf: '2026-03-13' }), TODAY);
        expect(s.amountForMonth(2026, 2)).toBe(75); // due on the anchor: full minimum
        expect(s.amountForMonth(2026, 3)).toBe(40); // first countdown payment
    });

    test('balance below one minimum', () => {
        const s = buildPayoffSchedule(debt({ accountBalance: 40 }), TODAY);
        expect(months(s, [[2026, 11], [2027, 0]])).toEqual([40, 0]);
        expect(s.paidOffOn).toBe('2026-12-15');
    });

    test('zero balance', () => {
        const s = buildPayoffSchedule(debt({ accountBalance: 0 }), TODAY);
        expect(months(s, [[2026, 11], [2027, 0], [2027, 5]])).toEqual([0, 0, 0]);
        expect(s.paidOffOn).toBeNull();
        expect(s.neverPaysOff).toBe(false);
    });

    test('minimum not above interest never pays off', () => {
        const s = buildPayoffSchedule(debt({ accountBalance: 10000, minimumPayment: 150, interestRate: 24 }), TODAY);
        expect(s.neverPaysOff).toBe(true);
        expect(s.paidOffOn).toBeNull();
        expect(months(s, [[2026, 11], [2030, 5], [2050, 0]])).toEqual([150, 150, 150]);
        const none = buildPayoffSchedule(debt({ minimumPayment: 0 }), TODAY);
        expect(none.neverPaysOff).toBe(true);
        expect(none.amountForMonth(2027, 0)).toBe(0);
    });

    test('promo rate before promoEndDate', () => {
        const base = { accountBalance: 1000, minimumPayment: 100, interestRate: 24, promoRate: 0, promoEndDate: '2027-02-01' };
        const s = buildPayoffSchedule(debt(base), TODAY);
        const noPromo = buildPayoffSchedule(debt({ ...base, promoRate: 24 }), TODAY);
        // Dec 15 and Jan 15 are inside the promo: no interest, so exactly $800 is left after Jan.
        expect(s.amountForMonth(2026, 11)).toBe(100);
        expect(s.amountForMonth(2027, 0)).toBe(100);
        expect(s.paidOffOn >= '2027-10-15').toBe(true);
        const zeroWalk = buildPayoffSchedule(debt({ accountBalance: 1000, minimumPayment: 100 }), TODAY);
        expect(zeroWalk.paidOffOn).toBe('2027-09-15');
        expect(s.paidOffOn > zeroWalk.paidOffOn).toBe(true);
        expect(noPromo.paidOffOn >= s.paidOffOn).toBe(true);
    });

    test('no interest accrues during the promo', () => {
        // $200 at 24% regular: two $100 payments clear it exactly only if both periods are interest-free.
        const s = buildPayoffSchedule(debt({ accountBalance: 200, minimumPayment: 100, interestRate: 24, promoRate: 0, promoEndDate: '2027-02-01' }), TODAY);
        expect(months(s, [[2026, 11], [2027, 0], [2027, 1]])).toEqual([100, 100, 0]);
        expect(s.paidOffOn).toBe('2027-01-15');
    });

    test('deferred interest is added at promo end when a balance remains', () => {
        const base = { accountBalance: 1000, minimumPayment: 100, interestRate: 24, promoRate: 0, promoEndDate: '2027-03-01' };
        const plain = buildPayoffSchedule(debt({ ...base, deferredInterest: false }), TODAY);
        const deferred = buildPayoffSchedule(debt({ ...base, deferredInterest: true }), TODAY);
        expect(deferred.paidOffOn > plain.paidOffOn).toBe(true);
    });

    test('deferred interest is ignored when the promo ended before the anchor', () => {
        const base = { accountBalance: 1000, minimumPayment: 100, interestRate: 24, promoRate: 0, promoEndDate: '2026-11-01', deferredInterestAccrued: 150 };
        const plain = buildPayoffSchedule(debt({ ...base, deferredInterest: false }), TODAY);
        const deferred = buildPayoffSchedule(debt({ ...base, deferredInterest: true }), TODAY);
        expect(deferred.paidOffOn).toBe(plain.paidOffOn);
        expect(months(deferred, [[2027, 0], [2027, 6], [2027, 11]])).toEqual(months(plain, [[2027, 0], [2027, 6], [2027, 11]]));
    });

    // Exact values below were cross-checked against an independent reference
    // implementation of the same model (daily compounding, promo before
    // promoEndDate, deferred interest added once after it).
    test('a non-zero promo rate compounds daily: $1,000 at 12% promo, $500 minimum', () => {
        const s = buildPayoffSchedule(debt({ accountBalance: 1000, minimumPayment: 500, promoRate: 12, promoEndDate: '2027-06-01' }), TODAY);
        expect(months(s, [[2026, 11], [2027, 0], [2027, 1], [2027, 2]])).toEqual([500, 500, 6.85, 0]);
        expect(s.paidOffOn).toBe('2027-02-15');
    });

    test('the regular rate takes over after promoEndDate', () => {
        const s = buildPayoffSchedule(debt({ accountBalance: 1000, minimumPayment: 100, interestRate: 24, promoRate: 0, promoEndDate: '2027-02-01' }), TODAY);
        expect(months(s, [[2027, 8], [2027, 9], [2027, 10]])).toEqual([100, 70.23, 0]);
        expect(s.paidOffOn).toBe('2027-10-15');
    });

    describe('deferred interest, exact', () => {
        const base = { accountBalance: 1000, minimumPayment: 100, interestRate: 24, promoRate: 0, deferredInterest: true };
        const last = s => months(s, [[2027, 9], [2027, 10], [2027, 11]]);

        test('added once, the month after the promo ends', () => {
            const s = buildPayoffSchedule(debt({ ...base, promoEndDate: '2027-03-01' }), TODAY);
            expect(last(s)).toEqual([100, 5.67, 0]);
            expect(s.paidOffOn).toBe('2027-11-15');
        });

        test('interest accrued before the anchor is carried in', () => {
            const s = buildPayoffSchedule(debt({ ...base, promoEndDate: '2027-03-01', deferredInterestAccrued: 50 }), TODAY);
            expect(last(s)).toEqual([100, 64.42, 0]);
        });

        test('a promo ending on a due date is still running that day', () => {
            const s = buildPayoffSchedule(debt({ ...base, promoEndDate: '2027-03-15' }), TODAY);
            expect(last(s)).toEqual([100, 4.54, 0]);
        });

        test('a promo that ends on the anchor day is already in the balance', () => {
            const ended = buildPayoffSchedule(debt({ ...base, promoEndDate: '2026-12-10', deferredInterestAccrued: 150 }), TODAY);
            const plain = buildPayoffSchedule(debt({ ...base, promoEndDate: '2026-12-10', deferredInterest: false }), TODAY);
            expect(last(ended)).toEqual([100, 7.2, 0]);
            expect(last(plain)).toEqual([100, 7.2, 0]);
        });
    });

    test('a due day before the anchor day in the anchor month is not counted (string dates compare padded)', () => {
        const s = buildPayoffSchedule(debt({ dueDate: 5 }), TODAY);
        expect(months(s, [[2026, 11], [2027, 0], [2027, 3], [2027, 4]])).toEqual([75, 75, 75, 0]);
        expect(s.paidOffOn).toBe('2027-04-05');
    });

    test('600 payments is the cap: exactly 600 pays off, 601 never does', () => {
        const at = buildPayoffSchedule(debt({ accountBalance: 60000, minimumPayment: 100 }), TODAY);
        expect(at.neverPaysOff).toBe(false);
        expect(at.paidOffOn).toBe('2076-11-15');
        expect(at.amountForMonth(2076, 11)).toBe(0);
        const over = buildPayoffSchedule(debt({ accountBalance: 60100, minimumPayment: 100 }), TODAY);
        expect(over.neverPaysOff).toBe(true);
        expect(over.paidOffOn).toBeNull();
        expect(over.amountForMonth(2080, 0)).toBe(100);
    });

    test('without a due day there is no walk: the minimum every month, no payoff date', () => {
        const s = buildPayoffSchedule(debt({ dueDate: null }), TODAY);
        expect(s.paidOffOn).toBeNull();
        expect(s.neverPaysOff).toBe(false);
        expect(months(s, [[2027, 0], [2027, 5], [2030, 0]])).toEqual([75, 75, 75]);
    });

    test('a missing debt is an empty schedule, not a crash', () => {
        for (const d of [null, undefined]) {
            const s = buildPayoffSchedule(d, TODAY);
            expect(s.anchor).toBe(TODAY);
            expect(s.paidOffOn).toBeNull();
            expect(s.amountForMonth(2027, 0)).toBe(0);
        }
    });

    test('build count increments per schedule', () => {
        const before = getPayoffScheduleBuildCount();
        buildPayoffSchedule(debt(), TODAY);
        expect(getPayoffScheduleBuildCount()).toBe(before + 1);
    });
});

describe('balances (#864)', () => {
    test('balanceAfterMonth follows the walk at 0%', () => {
        const s = buildPayoffSchedule(debt(), TODAY); // 300 at 75/mo, due 15th, anchor 2026-12-10
        expect(s.balanceAfterMonth(2026, 11)).toBe(225);
        expect(s.balanceAfterMonth(2027, 2)).toBe(0);
        expect(s.balanceAfterMonth(2027, 3)).toBe(0);
        expect(s.balanceAfterMonth(2026, 10)).toBeNull(); // before the anchor
    });

    test('balanceAfterMonth includes interest', () => {
        const s = buildPayoffSchedule(debt({ interestRate: 12, accountBalance: 1000, minimumPayment: 100 }), TODAY);
        const first = s.balanceAfterMonth(2026, 11);
        expect(first).toBe(901.64); // 5 days of 12% interest on 1000 (anchor 12-10, due 12-15), less 100
        expect(s.balanceOn('2026-12-15')).toBe(first);
    });

    test('balanceOn uses payments dated on or before the day', () => {
        const s = buildPayoffSchedule(debt(), TODAY);
        expect(s.balanceOn('2026-12-14')).toBe(300);
        expect(s.balanceOn('2026-12-15')).toBe(225);
        expect(s.balanceOn('2027-01-20')).toBe(150);
        expect(s.balanceOn('2028-01-01')).toBe(0);
    });

    test('no walk: balanceOn is the stored balance, balanceAfterMonth is null', () => {
        const s = buildPayoffSchedule(debt({ minimumPayment: 0 }), TODAY);
        expect(s.balanceOn(TODAY)).toBe(300);
        expect(s.balanceAfterMonth(2027, 0)).toBeNull();
    });

    test('never pays off: balanceAfterMonth is null past the walk', () => {
        const s = buildPayoffSchedule(debt({ interestRate: 400, minimumPayment: 1 }), TODAY);
        expect(s.neverPaysOff).toBe(true);
        expect(s.balanceAfterMonth(2027, 5)).toBeNull();
        expect(s.balanceOn('2027-06-01')).toBe(300);
    });
});

describe('payment methods', () => {
    test('a fixed amount pays the debt down faster, the last payment is the rest', () => {
        const s = buildPayoffSchedule(debt({ paymentMethod: 'fixed', paymentAmount: 200 }), TODAY);
        expect(months(s, [[2026, 11], [2027, 0], [2027, 1]])).toEqual([200, 100, 0]);
        expect(s).toMatchObject({ paidOffOn: '2027-01-15', neverPaysOff: false, revolving: false });
        expect(s.amountForMonth(2026, 10)).toBe(200); // before the anchor: the full planned payment
    });

    test('a fixed amount can clear a debt its minimum never would', () => {
        const s = buildPayoffSchedule(debt({ accountBalance: 10000, minimumPayment: 150, interestRate: 24, paymentMethod: 'fixed', paymentAmount: 600 }), TODAY);
        expect(s.neverPaysOff).toBe(false);
        expect(s.paidOffOn).not.toBeNull();
    });

    test('a fixed amount works with no minimum, and the minimum wins when it is higher', () => {
        expect(buildPayoffSchedule(debt({ minimumPayment: 0, paymentMethod: 'fixed', paymentAmount: 150 }), TODAY).paidOffOn).toBe('2027-01-15');
        expect(buildPayoffSchedule(debt({ paymentMethod: 'fixed', paymentAmount: 20 }), TODAY).amountForMonth(2026, 11)).toBe(75);
    });

    test('a statement payment repeats forever, even with no balance or minimum', () => {
        const s = buildPayoffSchedule(debt({ paymentMethod: 'statement', paymentAmount: 800, accountBalance: 0, minimumPayment: 0 }), TODAY);
        expect(s).toMatchObject({ revolving: true, paidOffOn: null, neverPaysOff: false });
        expect(months(s, [[2026, 10], [2026, 11], [2030, 5]])).toEqual([800, 800, 800]);
        expect(s.balanceAfterMonth(2030, 5)).toBeNull();
        expect(s.balanceOn('2030-06-20')).toBe(0);
    });

    test('a statement debt keeps its stored balance and is never walked down', () => {
        const s = buildPayoffSchedule(debt({ paymentMethod: 'statement', paymentAmount: 800 }), TODAY);
        expect(s.amountForMonth(2030, 5)).toBe(800);
        expect(s.balanceOn('2030-06-20')).toBe(300);
        expect(buildPayoffSchedule(debt(), TODAY).revolving).toBe(false);
    });
});
