// #853: what a committed payoff plan pays each debt, month by month.
process.env.TZ = 'UTC';
const DebtCalculator = require('../../src/debtCalculator.js');
const {
    registerPlanEngine, planStartMonth, makeCommittedPlan, buildDebtSchedules,
    committedPlanStatus, committedPlanMonths, alignStimulus, planEngineDebts
} = require('../../src/committedPlan.js');
const { buildPayoffSchedule } = require('../../src/debtPayoffSchedule.js');
const { withProjectionCache } = require('../../src/projectionCache.js');

const TODAY = '2026-12-10';
const A = (o = {}) => ({ id: 1, name: 'A', accountBalance: 1000, minimumPayment: 100, interestRate: 0, dueDate: 15, balanceAsOf: TODAY, accountId: 1, ...o });
const B = (o = {}) => ({ id: 2, name: 'B', accountBalance: 600, minimumPayment: 100, interestRate: 10, dueDate: 20, balanceAsOf: TODAY, accountId: 1, ...o });
const plan = (o = {}) => ({ strategy: 'avalanche', monthlyPayment: 500, lumpSums: [], startMonth: '2026-12', committedOn: TODAY, ...o });
const makeApp = (debts, p = plan(), extra = {}) => ({ debts, incomes: [], accounts: [], settings: [], committedPlan: p, ...extra });

const MONTHS = [[2026, 11], [2027, 0], [2027, 1], [2027, 2], [2027, 3]];
const amounts = (app, debt, today = TODAY, months = MONTHS) => {
    const s = buildDebtSchedules(app, today).get(debt);
    return months.map(([y, m]) => s.amountForMonth(y, m));
};
const usual = (debt, today = TODAY, months = MONTHS) => months.map(([y, m]) => buildPayoffSchedule(debt, today).amountForMonth(y, m));

beforeEach(() => registerPlanEngine(DebtCalculator));

describe('payments', () => {
    test('extra goes to the first debt, then rolls over to the next', () => {
        const a = A(), b = B();
        const app = makeApp([a, b]);
        expect(amounts(app, b)).toEqual([400, 206.87, 0, 0, 0]);
        expect(amounts(app, a)).toEqual([100, 293.13, 500, 106.87, 0]);
        const s = buildDebtSchedules(app, TODAY);
        expect(s.get(b)).toMatchObject({ fromPlan: true, paidOffOn: '2027-01-20', neverPaysOff: false, revolving: false });
        expect(s.get(a).paidOffOn).toBe('2027-03-15');
        expect(MONTHS.slice(0, 4).map(([y, m]) => s.get(a).balanceAfterMonth(y, m))).toEqual([900, 606.87, 106.87, 0]);
        expect(s.get(a).balanceAfterMonth(2028, 0)).toBe(0);
    });

    test('balanceOn follows the plan payments', () => {
        const a = A(), b = B();
        const s = buildDebtSchedules(makeApp([a, b]), TODAY).get(a);
        expect(['2026-12-14', '2026-12-15', '2027-01-14', '2027-01-15', '2028-01-01'].map(s.balanceOn)).toEqual([1000, 900, 900, 606.87, 0]);
    });

    test('a lump sum stays in its month whenever the plan is read', () => {
        const p = plan({ lumpSums: [{ month: '2027-02', amount: 50 }] });
        const b = B({ accountBalance: 5000 }), a = A({ accountBalance: 5000 });
        for (const today of [TODAY, '2027-01-10']) {
            expect(amounts(makeApp([a, b], p), b, today).slice(0, 4)).toEqual([400, 400, 450, 400]);
        }
    });

    test('months never add up to more than the plan plus its lump sum', () => {
        const debts = [A(), B(), A({ id: 3, name: 'C', accountBalance: 777.77, interestRate: 23.9, dueDate: 31 })];
        const app = makeApp(debts, plan({ monthlyPayment: 512.34, lumpSums: [{ month: '2027-01', amount: 100 }] }));
        MONTHS.forEach(([y, m], i) => {
            const total = debts.reduce((sum, d) => sum + buildDebtSchedules(app, TODAY).get(d).amountForMonth(y, m), 0);
            expect(total).toBeLessThanOrEqual(512.34 + (i === 1 ? 100 : 0) + 0.02);
        });
    });

    test('two debts with the same name keep their own payments', () => {
        const a = A({ name: 'Card' }), b = B({ name: 'Card' });
        const app = makeApp([a, b]);
        expect(amounts(app, b)[0]).toBe(400);
        expect(amounts(app, a)[0]).toBe(100);
    });

    test('a debt with no minimum still gets the plan money', () => {
        const b = B({ minimumPayment: 0 }), a = A();
        expect(amounts(makeApp([a, b]), b).slice(0, 2)).toEqual([400, 206.87]);
        const last = B({ minimumPayment: 0, interestRate: 0, accountBalance: 600 }), first = A({ interestRate: 10 });
        const s = buildDebtSchedules(makeApp([first, last]), TODAY).get(last);
        expect(s.amountForMonth(2026, 11)).toBe(0);
        expect(s.balanceAfterMonth(2026, 11)).toBe(600);
    });

    test('a fixed payment is the least a debt gets', () => {
        const a = A({ paymentMethod: 'fixed', paymentAmount: 150 });
        expect(amounts(makeApp([a, B()]), a)[0]).toBe(150);
    });
});

describe('start month', () => {
    test.each([
        ['2026-12-14', '2026-12'], ['2026-12-15', '2027-01'], ['2026-12-16', '2027-01']
    ])('committing on %s starts in %s', (today, expected) => {
        expect(planStartMonth([A(), B()], today)).toBe(expected);
    });
    test('only debts the plan pays count', () => {
        const ignored = [A({ archived: true }), A({ paymentMethod: 'statement', paymentAmount: 50 }), A({ accountBalance: 0 }),
            A({ dueDate: null }), { id: 9, debtType: 'retirementLoan', accountBalance: 5, dueDate: 1 }, { id: 8, debtType: 'fixedAmount', dueDate: 1, accountBalance: 5 }];
        expect(planStartMonth([...ignored, B()], '2026-12-16')).toBe('2026-12');
    });
    test('months before the start keep the usual payment', () => {
        const a = A({ balanceAsOf: '2026-10-01' }), b = B({ balanceAsOf: '2026-10-01' });
        const app = makeApp([a, b], plan({ startMonth: '2027-01' }));
        const before = [[2026, 8], [2026, 9], [2026, 11]];
        expect(amounts(app, a, '2026-12-16', before)).toEqual(usual(a, '2026-12-16', before));
        expect(buildDebtSchedules(app, '2026-12-16').get(a).balanceAfterMonth(2026, 11)).toBe(700);
    });
    test('an older balance is carried to the start with the usual payments', () => {
        const a = A({ balanceAsOf: '2026-10-01' });
        const s = buildDebtSchedules(makeApp([a], plan({ startMonth: '2027-01' })), '2026-12-16').get(a);
        expect([s.amountForMonth(2027, 0), s.amountForMonth(2027, 1)]).toEqual([500, 200]);
        expect(s.balanceOn('2026-12-31')).toBe(700);
    });
    test('a debt its usual payments clear before the start is left out', () => {
        const a = A({ accountBalance: 150, balanceAsOf: '2026-10-01' }), b = B();
        const app = makeApp([a, b], plan({ startMonth: '2027-01' }));
        expect(amounts(app, a, TODAY)).toEqual([0, 0, 0, 0, 0]);
        expect(amounts(app, b, TODAY)[1]).toBe(500);
    });
    test('deferred interest keeps building up to the start', () => {
        const d = A({ interestRate: 24, promoRate: 0, promoEndDate: '2027-01-31', deferredInterest: true, deferredInterestAccrued: 10, balanceAsOf: '2026-10-01', accountBalance: 5000 });
        const s = buildDebtSchedules(makeApp([d], plan({ startMonth: '2027-01' })), TODAY).get(d);
        // 4700 carried, 500 paid, then the charge: 10 + interest on 5000 since October + January's.
        expect(s.balanceAfterMonth(2027, 0)).toBeGreaterThan(4200 + 10 + 300);
    });
});

describe('a balance recorded after the start', () => {
    test('recording the expected balance after a payment changes nothing ahead', () => {
        const a = A(), b = B({ accountBalance: 205.12, balanceAsOf: '2026-12-21' });
        const app = makeApp([a, b]);
        expect(amounts(app, b, '2026-12-21')).toEqual([400, 206.87, 0, 0, 0]);
        expect(amounts(app, a, '2026-12-21')).toEqual([100, 293.13, 500, 106.87, 0]);
        expect(buildDebtSchedules(app, '2026-12-21').get(b).balanceAfterMonth(2026, 11)).toBeNull();
    });
    test('recorded on the due date counts as paid; the day before does not', () => {
        const on = B({ balanceAsOf: '2026-12-20' }), before = B({ balanceAsOf: '2026-12-19' });
        expect(amounts(makeApp([A(), on]), on, '2026-12-20')[1]).toBe(400);
        expect(amounts(makeApp([A(), before]), before, '2026-12-20')[1]).toBe(206.87);
    });
    test('a debt recorded as $0 stops, and its money rolls over from then on', () => {
        const a = A(), b = B({ accountBalance: 0, balanceAsOf: '2026-12-21' });
        const app = makeApp([a, b]);
        expect(amounts(app, b, '2026-12-21')).toEqual([400, 0, 0, 0, 0]);
        expect(amounts(app, a, '2026-12-21').slice(0, 3)).toEqual([100, 500, 400]);
    });
    test('a paid-off debt no longer counts towards the required payment', () => {
        const a = A({ minimumPayment: 450 }), b = B({ accountBalance: 0, balanceAsOf: '2026-12-21' });
        expect(committedPlanStatus(makeApp([a, b]), '2026-12-21')).toMatchObject({ status: 'active', required: 450 });
    });
    test('a settled month shows at least the usual payment', () => {
        const a = A({ minimumPayment: 0, balanceAsOf: '2026-12-16' }), b = B();
        expect(amounts(makeApp([a, b]), a, '2026-12-16')[0]).toBe(0);
        const fixed = A({ balanceAsOf: '2026-12-16' });
        expect(amounts(makeApp([fixed, b]), fixed, '2026-12-16')[0]).toBe(100);
    });
    test('a deferred promo ending after the balance date in a settled month is still charged', () => {
        const d = A({ accountBalance: 3000, interestRate: 24, promoRate: 0, promoEndDate: '2026-12-28', deferredInterest: true, deferredInterestAccrued: 200, balanceAsOf: '2026-12-16' });
        const s = buildDebtSchedules(makeApp([d]), '2026-12-16').get(d);
        expect(s.balanceAfterMonth(2027, 0)).toBeGreaterThan(2690);
        const ended = { ...d, promoEndDate: '2026-12-14' };
        expect(buildDebtSchedules(makeApp([ended]), '2026-12-16').get(ended).balanceAfterMonth(2027, 0)).toBeLessThan(2600);
    });
    test('a debt with no due date settles month by month', () => {
        const d = A({ dueDate: null, balanceAsOf: '2026-12-31' });
        expect(committedPlanStatus(makeApp([d]), '2026-12-31')).toMatchObject({ debtFreeMonth: '2027-02', noDueDateCount: 1 });
        const s = buildDebtSchedules(makeApp([d]), '2026-12-31').get(d);
        expect(s.paidOffOn).toBe('2027-02-28');
    });
});

describe('debts the plan does not pay', () => {
    const loan = (o = {}) => ({ id: 7, name: 'Loan', debtType: 'retirementLoan', accountBalance: 2000, interestRate: 12, incomeId: 5, paycheckPayment: 100, ...o });
    const income = { id: 5, name: 'Job', amount: 2000, frequency: 'biweekly' };
    test('a 401(k) loan uses its share but gets no extra', () => {
        const l = loan(), a = A(), b = B();
        const app = makeApp([l, a, b], plan({ monthlyPayment: 700 }), { incomes: [income] });
        const [prepared] = planEngineDebts([l], { incomes: [income], accounts: [], mode: 'stated', today: TODAY });
        expect(prepared.minimumPayment).toBeGreaterThan(0);
        expect(amounts(app, b)[0]).toBeCloseTo(700 - 100 - prepared.minimumPayment, 2);
        expect(buildDebtSchedules(app, TODAY).has(l)).toBe(false);
        expect(committedPlanStatus(app, TODAY).loanCount).toBe(1);
    });
    test('a loan whose income is gone does not break the plan', () => {
        const a = A(), b = B();
        const app = makeApp([loan({ incomeId: 99 }), a, b]);
        expect(committedPlanStatus(app, TODAY)).toMatchObject({ status: 'active', debtFreeMonth: '2027-03' });
        expect(amounts(app, b)[0]).toBe(400);
    });
    test('statement, fixed-amount and archived debts keep their own payment', () => {
        const st = A({ id: 3, paymentMethod: 'statement', paymentAmount: 250 });
        const fx = A({ id: 4, debtType: 'fixedAmount', fixedAmount: 40, minimumPayment: 40, fixedStartDate: '2026-01-01', fixedEndDate: '2030-01-01' });
        const ar = A({ id: 5, archived: true });
        const app = makeApp([st, fx, ar, A()]);
        for (const d of [st, fx, ar]) {
            expect(amounts(app, d)).toEqual(usual(d));
            expect(buildDebtSchedules(app, TODAY).get(d).fromPlan).toBe(false);
        }
    });
});

describe('status', () => {
    const at = (debts, p) => committedPlanStatus(makeApp(debts, p), TODAY);
    test('active', () => {
        expect(at([A(), B(), A({ id: 3, dueDate: null, accountBalance: 10 })])).toEqual({ status: 'active', reason: null, required: 300, debtFreeMonth: '2027-03', noDueDateCount: 1, loanCount: 0 });
    });
    test('none without a plan', () => expect(at([A()], null).status).toBe('none'));
    test('finished with nothing left to pay', () => {
        expect(at([A({ accountBalance: 0 })]).status).toBe('finished');
        expect(at([]).status).toBe('finished');
    });
    test('broken when the required payments exceed it', () => {
        expect(at([A(), B()], plan({ monthlyPayment: 199.99 }))).toMatchObject({ status: 'broken', reason: 'belowRequired', required: 200, debtFreeMonth: null });
        expect(at([A(), B()], plan({ monthlyPayment: 200 })).status).toBe('active');
    });
    test('cents that do not add up exactly in binary do not break it', () => {
        const debts = [A({ minimumPayment: 0.1 }), B({ minimumPayment: 0.2 }), A({ id: 3, minimumPayment: 100 })];
        expect(at(debts, plan({ monthlyPayment: 100.3 })).status).toBe('active');
    });
    test('broken when it would take over 50 years', () => {
        expect(at([A({ accountBalance: 100000, interestRate: 30 })], plan({ monthlyPayment: 100 }))).toMatchObject({ status: 'broken', reason: 'tooLong' });
    });
    test('only an active plan changes a payment', () => {
        const a = A(), b = B();
        for (const p of [null, undefined, plan({ monthlyPayment: 1 })]) {
            const s = buildDebtSchedules(makeApp([a, b], p === undefined ? null : p), TODAY);
            expect(s.get(a).fromPlan).toBe(false);
            expect(MONTHS.map(([y, m]) => s.get(a).amountForMonth(y, m))).toEqual(usual(a));
        }
    });
    test('checks a plan that is not committed yet', () => {
        expect(committedPlanStatus(makeApp([A()], null), TODAY, plan()).debtFreeMonth).toBe('2027-01');
    });
});

describe('makeCommittedPlan', () => {
    const make = (today, stimulus, debts = [A(), B()]) => makeCommittedPlan(makeApp(debts, null), { strategy: 'snowball', monthlyPayment: 500, stimulus }, today);
    test('records the plan with real months', () => {
        expect(make(TODAY, [0, 0, 250.004])).toEqual({ strategy: 'snowball', monthlyPayment: 500, lumpSums: [{ month: '2027-02', amount: 250 }], startMonth: '2026-12', committedOn: TODAY });
    });
    test('moves a lump sum from before the start into the start month', () => {
        expect(make('2026-12-16', [100, 50, 25]).lumpSums).toEqual([{ month: '2027-01', amount: 150 }, { month: '2027-02', amount: 25 }]);
    });
    test('accepts no lump sums and holes', () => {
        expect(make(TODAY, 0).lumpSums).toEqual([]);
        expect(make(TODAY, undefined).lumpSums).toEqual([]);
        // eslint-disable-next-line no-sparse-arrays
        expect(make(TODAY, [, NaN, -5, 10]).lumpSums).toEqual([{ month: '2027-03', amount: 10 }]);
    });
    test('keeps at most 600 lump sums', () => expect(make(TODAY, Array(700).fill(1)).lumpSums).toHaveLength(600));
});

describe('committedPlanMonths', () => {
    test('starts with the current month', () => {
        const r = committedPlanMonths(makeApp([A(), B()]), '2027-01-10');
        expect(r.months[0].date).toEqual(new Date(2027, 0, 1));
        expect(r.months[0].payments.map(p => p.payment)).toEqual([293.13, 206.87]);
        expect(r.debts.map(d => d.name)).toEqual(['A', 'B']);
    });
    test('fills the months before the start with the usual payments', () => {
        const r = committedPlanMonths(makeApp([A(), B({ interestRate: 0 })], plan({ startMonth: '2027-01' })), TODAY);
        expect(r.months[0].date).toEqual(new Date(2026, 11, 1));
        expect(r.months[0].payments).toMatchObject([{ debtIndex: 0, payment: 100, balance: 900 }, { debtIndex: 1, payment: 100, balance: 500 }]);
        expect(r.months[1].date).toEqual(new Date(2027, 0, 1));
    });
    test('null unless the plan is active', () => {
        expect(committedPlanMonths(makeApp([A()], null), TODAY)).toBeNull();
        expect(committedPlanMonths(makeApp([]), TODAY)).toBeNull();
    });
});

describe('alignStimulus', () => {
    test.each([
        [[5, 0, 9], '2026-12', '2027-02', [9]],
        [[5, 0, 9], '2026-12', '2026-12', [5, 0, 9]],
        [[5], '2026-12', '2028-01', []],
        [[5], '2027-02', '2026-12', [5]],
        [[5], null, '2026-12', [5]],
        [null, '2026-12', '2027-01', []]
    ])('%j from %s read in %s', (list, from, now, expected) => expect(alignStimulus(list, from, now)).toEqual(expected));
});

describe('the engine', () => {
    test('runs once per cached render', () => {
        const spy = jest.spyOn(DebtCalculator, 'calculatePaymentPlan');
        const app = makeApp([A(), B()]);
        withProjectionCache(app, () => { buildDebtSchedules(app, TODAY); buildDebtSchedules(app, TODAY); committedPlanStatus(app, TODAY); });
        expect(spy).toHaveBeenCalledTimes(1);
        spy.mockRestore();
    });
    test('falls back to the page global, and fails loudly with neither', () => {
        registerPlanEngine(null);
        expect(() => committedPlanStatus(makeApp([A()]), TODAY)).toThrow('Payoff engine is not loaded');
        expect(committedPlanStatus(makeApp([A()], null), TODAY).status).toBe('none');
        globalThis.DebtCalculator = DebtCalculator;
        try { expect(committedPlanStatus(makeApp([A()]), TODAY).status).toBe('active'); } finally { delete globalThis.DebtCalculator; }
    });
});
