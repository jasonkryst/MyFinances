// #853: past months use the debts and the plan of the time. Adding, archiving or
// replacing something today must not change what earlier months paid.
process.env.TZ = 'UTC';
jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgPatch: jest.fn(), pgDelete: jest.fn(), pgPost: jest.fn(), pgCreate: jest.fn() }));

const DebtCalculator = require('../../src/debtCalculator.js');
const { registerPlanEngine, buildDebtSchedules, makeCommittedPlan, committedPlanStatus } = require('../../src/committedPlan.js');
const { buildPayoffSchedule } = require('../../src/debtPayoffSchedule.js');
const { sanitizeDebt, sanitizeCommittedPlan } = require('../../src/sanitizers.js');
const { computeNetWorthProjection } = require('../../src/reportsNetWorth.js');
const { buildIcs } = require('../../src/calendarCore.js');

const debt = (id, balance, rate, min, due, o = {}) => ({ id, name: `D${id}`, accountBalance: balance, interestRate: rate, minimumPayment: min, dueDate: due, balanceAsOf: '2026-12-10', ...o });
const plan = (monthlyPayment, startMonth, o = {}) => ({ strategy: 'avalanche', monthlyPayment, lumpSums: [], startMonth, committedOn: `${startMonth}-01`, ...o });
const app = (debts, committedPlan, o = {}) => ({ debts, incomes: [], accounts: [], settings: [], committedPlan, ...o });
const schedule = (a, d, today) => buildDebtSchedules(a, today).get(d);
const months = (s, year, list) => list.map(m => s.amountForMonth(year, m - 1));

beforeEach(() => registerPlanEngine(DebtCalculator));
afterEach(() => jest.useRealTimers());

describe('debts that come and go', () => {
    const today = '2027-05-20';
    const A = (o = {}) => debt(1, 0, 25, 50, 1, { balanceAsOf: '2027-04-06', ...o });
    const B = () => debt(2, 5000, 15, 100, 1);
    const P = plan(600, '2027-01');

    test('archiving a paid-off debt changes nothing for the others', () => {
        const before = B(); const after = B();
        const was = schedule(app([A(), before], P), before, today);
        const is = schedule(app([A({ archived: true, archivedOn: today }), after], P), after, today);
        expect(months(was, 2027, [1, 2, 3, 4, 5])).toEqual([100, 100, 100, 100, 600]);
        expect(months(is, 2027, [1, 2, 3, 4, 5, 6])).toEqual(months(was, 2027, [1, 2, 3, 4, 5, 6]));
        expect(is.paidOffOn).toBe(was.paidOffOn);
        expect(is.balanceOn(today)).toBe(was.balanceOn(today));
    });
    test('an archived debt takes no money after the day it was archived', () => {
        const b = B();
        const owing = debt(1, 9000, 25, 50, 1, { archived: true, archivedOn: '2027-03-10' });
        expect(months(schedule(app([owing, b], P), b, today), 2027, [1, 2, 3, 4, 5])).toEqual([100, 100, 100, 600, 600]);
    });
    test('one archived before the plan, or on an unknown day, takes none', () => {
        for (const archivedOn of ['2026-12-20', null]) {
            const b = B();
            expect(months(schedule(app([A({ archived: true, archivedOn }), b], P), b, today), 2027, [1, 4])).toEqual([600, 600]);
        }
    });
    test('a debt added later takes money only from then on', () => {
        const alone = B(); const b = B();
        const C = debt(3, 4000, 30, 80, 1, { balanceAsOf: today, addedOn: today });
        const was = schedule(app([alone], P), alone, today);
        const both = app([b, C], P);
        const is = schedule(both, b, today); const c = schedule(both, C, today);
        expect(months(is, 2027, [1, 2, 3, 4, 5])).toEqual([600, 600, 600, 600, 600]);
        expect(is.balanceOn(today)).toBe(was.balanceOn(today));
        expect(months(c, 2027, [4, 5])).toEqual([80, 80]);
        expect(months(c, 2027, [6])).toEqual([500]);
        expect(months(is, 2027, [6])).toEqual([100]);
        expect(c.balanceOn(today)).toBe(4000);
    });
    test('minimums of debts that never overlapped may add up to more than the plan', () => {
        const b = B();
        const C = debt(3, 4000, 30, 450, 1, { balanceAsOf: today, addedOn: today });
        const a = app([A({ minimumPayment: 450, archived: true, archivedOn: '2027-04-20' }), b, C], P);
        expect(committedPlanStatus(a, today).status).toBe('active');
        expect(months(schedule(a, b, today), 2027, [1, 5, 6])).toEqual([100, 600, 100]);
    });
    test('the plan still reaches a new debt when every older one is paid off', () => {
        const C = debt(3, 1000, 0, 80, 1, { balanceAsOf: today, addedOn: today });
        expect(months(schedule(app([A(), C], P), C, today), 2027, [6, 7, 8])).toEqual([600, 400, 0]);
    });
    test('a wrong future date counts as today', () => {
        const C = debt(3, 1000, 0, 80, 1, { balanceAsOf: today, addedOn: '2199-01-01' });
        expect(months(schedule(app([C], P), C, today), 2027, [6, 7])).toEqual([600, 400]);
    });
});

describe('replacing a plan', () => {
    const A = () => debt(1, 9000, 20, 100, 25);
    const B = () => debt(2, 3000, 5, 100, 5);
    const today = '2027-03-10';
    const replaced = (debts, old) => {
        const a = app(debts, old);
        a.committedPlan = makeCommittedPlan(a, { strategy: 'avalanche', monthlyPayment: 1300, stimulus: [] }, today);
        return a;
    };
    test('the old plan keeps the months before the new one starts', () => {
        const a = A(); const next = A();
        const was = schedule(app([a, B()], plan(1000, '2027-01')), a, today);
        const now = replaced([next, B()], plan(1000, '2027-01'));
        const is = schedule(now, next, today);
        expect(now.committedPlan.startMonth).toBe('2027-04');
        expect(months(is, 2027, [1, 2, 3, 4])).toEqual([900, 900, 900, 1200]);
        expect(is.balanceOn(today)).toBe(was.balanceOn(today));
        expect(sanitizeCommittedPlan(now.committedPlan)).toEqual(now.committedPlan);
    });
    test('only one earlier plan is kept, and only when it paid something', () => {
        const old = plan(1000, '2027-01', { previous: plan(900, '2026-12') });
        expect(replaced([A(), B()], old).committedPlan.previous).toEqual(plan(1000, '2027-01'));
        const sameStart = plan(1000, '2027-04', { committedOn: '2027-03-09', previous: plan(900, '2026-12') });
        expect(replaced([A(), B()], sameStart).committedPlan.previous).toEqual(plan(900, '2026-12'));
        expect(replaced([A(), B()], plan(150, '2027-01')).committedPlan).not.toHaveProperty('previous');
        expect(replaced([A(), B()], null).committedPlan).not.toHaveProperty('previous');
    });
    test('the sanitizer drops an earlier plan that is not earlier, broken or nested', () => {
        const nested = plan(900, '2026-12', { previous: plan(800, '2026-11') });
        expect(sanitizeCommittedPlan(plan(1000, '2027-01', { previous: nested })).previous).toEqual(plan(900, '2026-12'));
        for (const previous of [plan(900, '2027-01'), { strategy: 'x' }, 'x', []]) {
            expect(sanitizeCommittedPlan(plan(1000, '2027-01', { previous }))).toEqual(plan(1000, '2027-01'));
        }
    });
});

describe('deferred interest around the start', () => {
    const promo = o => debt(1, 3000, 25, 100, 5, { promoRate: 0, deferredInterest: true, deferredInterestAccrued: 800, ...o });
    test('a promo that ends before the start, with no payment after it, is charged once', () => {
        const d = promo({ balanceAsOf: '2026-12-17', promoEndDate: '2026-12-20' });
        const after = schedule(app([d], plan(100, '2027-01')), d, '2026-12-17').balanceAfterMonth(2027, 0);
        expect(Math.abs(after - buildPayoffSchedule(d, '2026-12-17').balanceAfterMonth(2027, 0))).toBeLessThan(70);
        expect(after).toBeGreaterThan(3700);
    });
    test('a promo that ended before the balance was entered is not charged again', () => {
        const d = promo({ accountBalance: 3800, dueDate: 20, balanceAsOf: '2027-01-10', promoEndDate: '2027-01-08' });
        const after = schedule(app([d], plan(160, '2027-01')), d, '2027-01-10').balanceAfterMonth(2027, 0);
        expect(after).toBeLessThan(3760);
    });
    test('a charge the payments before the start already added is not added twice', () => {
        const d = promo({ balanceAsOf: '2026-11-01', promoEndDate: '2026-11-10', dueDate: 15 });
        const eve = buildPayoffSchedule(d, '2026-12-17').balanceOn('2026-12-31');
        expect(schedule(app([d], plan(100, '2027-01')), d, '2026-12-17').balanceOn('2027-01-01')).toBe(eve);
    });
});

describe('net worth', () => {
    const run = (o, horizon = 8) => {
        jest.useFakeTimers().setSystemTime(new Date('2026-12-17T12:00:00'));
        return computeNetWorthProjection({
            accounts: [{ id: 1, name: 'C', type: 'Checking', startingBalance: 5000, interestRate: 0 }], incomes: [], bonuses: [], bills: [], expenses: [],
            transfers: [], manualTransactions: [], recurringTemplates: [], emergencyFunds: [], sinkingFunds: [], reconciliations: [], persons: [], settings: [],
            ledgerAmountOverrides: {}, ledgerClearedTransactions: {}, postedTransactions: [],
            monthlySnapshots: [{ date: '2026-12-17', totalAssets: 5000, totalLiabilities: 3000, netWorth: 2000 }], ...o
        }, horizon).map(p => p.netWorth);
    };
    const D = () => debt(1, 3000, 0, 100, 5, { balanceAsOf: '2026-12-17', accountId: 1 });
    test('a payment the balance already includes is not subtracted again', () => {
        expect(run({ debts: [D()], committedPlan: plan(1000, '2026-12') }, 3)).toEqual([2000, 2000, 2000]);
        expect(run({ debts: [D()], committedPlan: plan(1000, '2027-01', { committedOn: '2026-12-17' }) }, 3)).toEqual([2000, 2000, 2000]);
    });
    test('it goes on from the last plan month, without the plan\'s payments', () => {
        expect(run({ debts: [D()], committedPlan: plan(1000, '2026-12') })).toEqual(Array(8).fill(2000));
    });
    test('a card paid by statement stays owed and goes on being paid', () => {
        const card = debt(2, 300, 0, 25, 20, { balanceAsOf: '2026-12-17', accountId: 1, paymentMethod: 'statement', paymentAmount: 200 });
        const points = run({ debts: [D(), card], committedPlan: plan(1000, '2026-12') }, 6);
        expect(points).toEqual([1500, 1300, 1100, 900, 700, 500]);
    });
    test('a debt with no payment this month is still owed', () => {
        const idle = debt(2, 700, 0, 0, 20, { balanceAsOf: '2026-12-17', accountId: 1 });
        const first = debt(1, 3000, 9, 100, 25, { balanceAsOf: '2026-12-17', accountId: 1 });
        expect(run({ debts: [first, idle], committedPlan: plan(1000, '2026-12') }, 1)[0]).toBeLessThan(1301);
    });
});

describe('the end of a plan', () => {
    test('a debt with no minimum has no calendar event after it is paid off', () => {
        const d = debt(1, 500, 0, 0, 15);
        const a = app([d], plan(300, '2027-01'));
        const text = buildIcs({ ...a, state: a, now: new Date('2026-12-20T12:00:00') });
        expect(text).toContain('DTSTART;VALUE=DATE:20270215');
        expect(text).not.toContain('DTSTART;VALUE=DATE:20270315');
    });
    test('recording the last balance as 0 keeps what past months paid', () => {
        const d = debt(1, 0, 10, 50, 10, { balanceAsOf: '2027-03-12' });
        const a = app([d], plan(1000, '2027-01'));
        expect(committedPlanStatus(a, '2027-03-12').status).toBe('finished');
        expect(months(schedule(a, d, '2027-03-12'), 2027, [1, 2, 3])).toEqual([1000, 1000, 1000]);
        expect(months(schedule(a, d, '2027-03-12'), 2027, [4])).toEqual([0]);
    });
    test('a cent left is finished, not a plan with no end', () => {
        expect(committedPlanStatus(app([debt(1, 0.01, 0, 50, 10)], plan(100, '2027-01')), '2026-12-17').status).toBe('finished');
    });
});

test('the days a debt was added and archived are kept', () => {
    const d = { name: 'D', accountBalance: 1, addedOn: '2027-01-02', archivedOn: '2027-02-03' };
    expect(sanitizeDebt({ ...d, archived: true })).toMatchObject({ addedOn: '2027-01-02', archivedOn: '2027-02-03' });
    expect(sanitizeDebt(d)).toMatchObject({ addedOn: '2027-01-02', archivedOn: null });
    expect(sanitizeDebt({ name: 'D', addedOn: '<b>' })).toMatchObject({ addedOn: null, archivedOn: null });
});
