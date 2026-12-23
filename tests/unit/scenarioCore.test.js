// #930: the Scenarios sandbox core. Every adjustment kind against the real
// cores, the rejections, and the promise that nothing in `app` changes.
import {
    applyScenario, compareScenario, adjustmentError, MAX_ADJUSTMENTS, HORIZONS
} from '../../src/scenarioCore.js';
import { getAccountForecastSeries } from '../../src/ledgerTransactions.js';
import { computeNetWorthProjection } from '../../src/reportsNetWorth.js';
import { withProjectionCache } from '../../src/projectionCache.js';

const NOW = new Date(2026, 11, 15, 12);
const TODAY = '2026-12-15';

beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
});
afterEach(() => jest.useRealTimers());

function makeApp(extra = {}) {
    return {
        accounts: [
            { id: 1, name: 'Checking', type: 'Checking', startingBalance: 3000 },
            { id: 2, name: 'Savings', type: 'Savings', startingBalance: 10000 },
            { id: 3, name: 'Old', type: 'Checking', startingBalance: 50, archived: true }
        ],
        incomes: [{ id: 10, name: 'Pay', amount: 4000, frequency: 'monthly', firstPayDate: '2026-01-01', accountId: 1 }],
        debts: [{ id: 20, name: 'Card', accountBalance: 5000, interestRate: 24, minimumPayment: 150, dueDate: 10, accountId: 1, balanceAsOf: TODAY }],
        recurringTemplates: [{ id: 30, name: 'Rent', type: 'subscription', category: 'Housing', amount: 2500, frequency: 'monthly', dayOfMonth: 3, startDate: '2026-01-03', accountId: 1 }],
        manualTransactions: [], bills: [], expenses: [], bonuses: [], transfers: [], emergencyFunds: [], sinkingFunds: [],
        monthlySnapshots: [], balanceHistory: [], assets: [], settings: [], persons: [], reconciliations: [],
        ledgerAmountOverrides: {}, ledgerClearedTransactions: {}, postedTransactions: [], committedPlan: null,
        ...extra
    };
}

const run = (app, adjustments, horizon = 12) => compareScenario(app, adjustments, { horizon, now: NOW });

describe('nothing in app changes', () => {
    test('every kind applied, app deep-equal to before', () => {
        const app = makeApp();
        const before = structuredClone(app);
        const adjustments = [
            { kind: 'incomeChange', incomeId: 10, from: '2027-03-01', amount: 3000 },
            { kind: 'newRecurring', name: 'Commute', amount: 150, frequency: 'monthly', start: '2027-01-05', accountId: 1 },
            { kind: 'oneOff', name: 'Car repair', date: '2027-02-10', amount: -900, accountId: 1 },
            { kind: 'debtExtra', debtId: 20, amount: 200 },
            { kind: 'refinance', debtId: 20, from: '2027-02-01', ratePct: 9 }
        ];
        const result = run(app, adjustments);
        expect(result.skipped).toEqual([]);
        expect(app).toEqual(before);
    });

    test('no adjustments: the scenario is the baseline', () => {
        const app = makeApp();
        const r = run(app, []);
        expect(r.scenario).toEqual(r.baseline);
        for (const nw of r.netWorth) expect(nw.scenario).toBe(nw.baseline);
    });
});

describe('the baseline is what the app shows', () => {
    test('lowest balance per account equals Forecast\'s series', () => {
        const app = makeApp();
        const r = run(app, []);
        const series = withProjectionCache(app, () => getAccountForecastSeries(app, 1, 12));
        const low = Math.min(...series.slice(1).map(e => Math.min(e.lowBalance, e.balance)));
        expect(r.baseline.lowest.find(l => l.accountId === 1).balance).toBe(Math.min(low, series[0].balance));
        expect(r.baseline.cash[12]).toBeCloseTo(series[12].balance + withProjectionCache(app, () => getAccountForecastSeries(app, 2, 12))[12].balance, 2);
    });

    test('archived accounts are left out', () => {
        expect(run(makeApp(), []).baseline.lowest.map(l => l.accountId)).toEqual([1, 2]);
    });

    test('net worth equals the Reports projection', () => {
        const app = makeApp();
        const points = withProjectionCache(app, () => computeNetWorthProjection(app, 60));
        const r = run(app, []);
        expect(r.netWorth).toEqual([
            { months: 12, baseline: points[11].netWorth, scenario: points[11].netWorth },
            { months: 60, baseline: points[59].netWorth, scenario: points[59].netWorth }
        ]);
    });

    test('the horizon is one of 12, 24 or 60 months', () => {
        expect(HORIZONS).toEqual([12, 24, 60]);
        expect(run(makeApp(), [], 24).baseline.cash).toHaveLength(25);
        expect(compareScenario(makeApp(), [], { horizon: 7, now: NOW }).horizon).toBe(12);
    });
});

describe('income change', () => {
    test('a lower amount from a date lowers cash from then on', () => {
        const app = makeApp();
        const { state } = applyScenario(app, [{ kind: 'incomeChange', incomeId: 10, from: '2027-03-01', amount: 3000 }], TODAY);
        expect(state.incomes[0].amountChanges).toEqual([{ from: '2027-03-01', amount: 3000 }]);
        expect(app.incomes[0].amountChanges).toBeUndefined();
        const r = run(app, [{ kind: 'incomeChange', incomeId: 10, from: '2027-03-01', amount: 3000 }]);
        // January and February unchanged; from March 1,000 a month less.
        expect(r.scenario.cash[2]).toBeCloseTo(r.baseline.cash[2], 2);
        expect(r.scenario.cash[3]).toBeCloseTo(r.baseline.cash[3] - 1000, 2);
        expect(r.scenario.cash[12]).toBeCloseTo(r.baseline.cash[12] - 10000, 2);
    });

    test('a job loss: the income ends, and the runway shows the month cash goes below zero', () => {
        const r = run(makeApp(), [{ kind: 'incomeChange', incomeId: 10, from: '2027-03-01', ends: true }]);
        expect(r.baseline.runway).toBeNull();
        expect(r.scenario.runway).not.toBeNull();
        expect(r.scenario.runway.year * 12 + r.scenario.runway.month).toBeGreaterThanOrEqual(2027 * 12 + 2);
        const { state } = applyScenario(makeApp(), [{ kind: 'incomeChange', incomeId: 10, from: '2027-03-01', ends: true }], TODAY);
        expect(state.incomes[0].endDate).toBe('2027-02-28');
    });

    test('an earlier end date already stored is kept', () => {
        const app = makeApp({ incomes: [{ ...makeApp().incomes[0], endDate: '2027-01-31' }] });
        const { state } = applyScenario(app, [{ kind: 'incomeChange', incomeId: 10, from: '2027-06-01', ends: true }], TODAY);
        expect(state.incomes[0].endDate).toBe('2027-01-31');
    });
});

describe('new recurring', () => {
    test('a monthly cost takes its amount every month from its start', () => {
        const r = run(makeApp(), [{ kind: 'newRecurring', name: 'Childcare', amount: 1200, frequency: 'monthly', start: '2027-02-05', accountId: 1 }]);
        expect(r.scenario.cash[1]).toBeCloseTo(r.baseline.cash[1], 2);
        expect(r.scenario.cash[2]).toBeCloseTo(r.baseline.cash[2] - 1200, 2);
        expect(r.scenario.cash[4]).toBeCloseTo(r.baseline.cash[4] - 3600, 2);
    });

    test('an income adds, and an end date stops it', () => {
        const r = run(makeApp(), [{ kind: 'newRecurring', name: 'Side gig', isIncome: true, amount: 500, frequency: 'monthly', start: '2027-01-10', end: '2027-03-31', accountId: 1 }]);
        expect(r.scenario.cash[3]).toBeCloseTo(r.baseline.cash[3] + 1500, 2);
        expect(r.scenario.cash[6]).toBeCloseTo(r.baseline.cash[6] + 1500, 2);
    });

    test('the copy holds a sanitized template with a negative id', () => {
        const { state } = applyScenario(makeApp(), [{ kind: 'newRecurring', name: 'Gym', amount: 40, frequency: 'monthly', start: '2027-01-20', accountId: 1 }], TODAY);
        const added = state.recurringTemplates.at(-1);
        expect(added).toMatchObject({ id: -1, name: 'Gym', type: 'subscription', amount: 40, dayOfMonth: 20, accountId: 1, startDate: '2027-01-20' });
    });
});

describe('one-off', () => {
    test('a dated amount moves cash once', () => {
        const r = run(makeApp(), [{ kind: 'oneOff', name: 'Bonus', date: '2027-04-15', amount: 2000, accountId: 2 }]);
        expect(r.scenario.cash[3]).toBeCloseTo(r.baseline.cash[3], 2);
        expect(r.scenario.cash[4]).toBeCloseTo(r.baseline.cash[4] + 2000, 2);
        expect(r.scenario.cash[12]).toBeCloseTo(r.baseline.cash[12] + 2000, 2);
        const low = r.scenario.lowest.find(l => l.accountId === 2);
        expect(low.balance).toBe(r.baseline.lowest.find(l => l.accountId === 2).balance);
    });

    test('a big cost shows as the account\'s lowest point, on its date', () => {
        const r = run(makeApp(), [{ kind: 'oneOff', name: 'Roof', date: '2027-01-20', amount: -9000, accountId: 1 }]);
        const low = r.scenario.lowest.find(l => l.accountId === 1);
        expect(low.balance).toBeLessThan(0);
        expect(low.date).toBe('2027-01-20');
        expect(r.scenario.runway).toEqual({ year: 2027, month: 0, monthsAhead: 1 });
    });
});

describe('debt changes', () => {
    test('an extra payment pays the debt off sooner, with less interest; net worth gains about the interest saved', () => {
        const r = run(makeApp(), [{ kind: 'debtExtra', debtId: 20, amount: 350 }]);
        expect(r.baseline.debtFree).not.toBeNull();
        expect(r.scenario.debtFree < r.baseline.debtFree).toBe(true);
        expect(r.scenario.interest).toBeLessThan(r.baseline.interest);
        // At 12 months both are still paying: the extra left cash and came off
        // the debt, so net worth moved only by the interest saved so far.
        const nw12 = r.netWorth.find(n => n.months === 12);
        expect(nw12.scenario).toBeGreaterThan(nw12.baseline);
        // At most a year's interest on all twelve extra payments: 12 x 350 x 24%.
        expect(nw12.scenario - nw12.baseline).toBeLessThan(12 * 350 * 0.24);
        expect(r.scenario.cash[12]).toBeLessThan(r.baseline.cash[12] - 3000);
        const nw60 = r.netWorth.find(n => n.months === 60);
        expect(nw60.scenario).toBeGreaterThan(nw60.baseline);
        expect(nw60.scenario - nw60.baseline).toBeLessThanOrEqual(r.baseline.interest - r.scenario.interest + 1);
    });

    test('with a committed plan the extra joins the plan\'s monthly payment', () => {
        const plan = { strategy: 'avalanche', monthlyPayment: 300, lumpSums: [], startMonth: '2026-12', committedOn: '2026-12-01' };
        const app = makeApp({ committedPlan: plan });
        const { state } = applyScenario(app, [{ kind: 'debtExtra', debtId: 20, amount: 100 }], TODAY);
        expect(state.committedPlan.monthlyPayment).toBe(400);
        expect(state.debts[0].paymentMethod).toBeUndefined();
        expect(app.committedPlan.monthlyPayment).toBe(300);
    });

    test('a lower rate from a future date: today\'s rate until then, less interest', () => {
        const { state } = applyScenario(makeApp(), [{ kind: 'refinance', debtId: 20, from: '2027-03-01', ratePct: 6 }], TODAY);
        expect(state.debts[0]).toMatchObject({ promoRate: 24, promoEndDate: '2027-02-28', interestRate: 6, deferredInterest: false });
        const r = run(makeApp(), [{ kind: 'refinance', debtId: 20, from: '2027-03-01', ratePct: 6 }]);
        expect(r.scenario.interest).toBeLessThan(r.baseline.interest);
    });

    test('a refinance from today or earlier replaces the rate and any promotion', () => {
        const app = makeApp({ debts: [{ ...makeApp().debts[0], promoRate: 0, promoEndDate: '2027-06-30' }] });
        const { state } = applyScenario(app, [{ kind: 'refinance', debtId: 20, from: TODAY, ratePct: 7 }], TODAY);
        expect(state.debts[0]).toMatchObject({ interestRate: 7, promoRate: null, promoEndDate: null });
    });

    test('a refinance during a promotion ends the promotion at that date', () => {
        const app = makeApp({ debts: [{ ...makeApp().debts[0], promoRate: 0, promoEndDate: '2027-06-30' }] });
        const { state } = applyScenario(app, [{ kind: 'refinance', debtId: 20, from: '2027-03-01', ratePct: 7 }], TODAY);
        expect(state.debts[0]).toMatchObject({ interestRate: 7, promoRate: 0, promoEndDate: '2027-02-28' });
    });

    test('no debts: no debt-free date, no interest', () => {
        const r = run(makeApp({ debts: [] }), []);
        expect(r.baseline).toMatchObject({ debtFree: null, interest: 0, hasDebts: false, neverPaysOff: false });
    });

    test('a 401(k) loan counts toward the debt-free date and stops when its income ends', () => {
        const loan = { id: 21, name: '401k loan', debtType: 'retirementLoan', accountBalance: 1200, interestRate: 5, paycheckPayment: 100, incomeId: 10, accountId: 2 };
        const app = makeApp({ debts: [loan] });
        const r = run(app, [{ kind: 'incomeChange', incomeId: 10, from: '2027-03-01', ends: true }]);
        expect(r.baseline.debtFree).toMatch(/^2028-01/);
        expect(r.baseline.hasDebts).toBe(true);
        expect(r.scenario.debtFree).toBeNull();
        expect(r.scenario.neverPaysOff).toBe(true);
    });
});

describe('adjustments that cannot apply are skipped', () => {
    const app = makeApp({
        debts: [
            ...makeApp().debts,
            { id: 22, name: 'Solar', debtType: 'fixedAmount', fixedAmount: 100, fixedEndDate: '2029-01-01', accountBalance: 0, interestRate: 0, minimumPayment: 0, dueDate: 3 },
            { id: 23, name: '401k', debtType: 'retirementLoan', accountBalance: 500, interestRate: 5, paycheckPayment: 50, incomeId: 10 },
            { id: 24, name: 'Closed', accountBalance: 0, interestRate: 10, minimumPayment: 0, dueDate: 3, archived: true }
        ]
    });
    test.each([
        [{ kind: 'nope' }, 'kind'],
        [null, 'kind'],
        [{ kind: 'incomeChange', incomeId: 99, from: '2027-01-01', amount: 1 }, 'income'],
        [{ kind: 'incomeChange', incomeId: 10, from: '2027-13-01', amount: 1 }, 'date'],
        [{ kind: 'incomeChange', incomeId: 10, from: '2027-01-01', amount: -1 }, 'amount'],
        [{ kind: 'incomeChange', incomeId: 10, from: '2027-01-01' }, 'amount'],
        [{ kind: 'newRecurring', amount: 10, frequency: 'monthly', start: '2027-01-01', accountId: 3 }, 'account'],
        [{ kind: 'newRecurring', amount: 10, frequency: 'monthly', start: '2027-01-01', accountId: 99 }, 'account'],
        [{ kind: 'newRecurring', amount: 10, frequency: 'monthly', start: '2027-02-01', end: '2027-01-01', accountId: 1 }, 'date'],
        [{ kind: 'newRecurring', amount: 0, frequency: 'monthly', start: '2027-01-01', accountId: 1 }, 'amount'],
        [{ kind: 'newRecurring', amount: 2e9, frequency: 'monthly', start: '2027-01-01', accountId: 1 }, 'amount'],
        [{ kind: 'newRecurring', amount: 10, frequency: 'daily', start: '2027-01-01', accountId: 1 }, 'frequency'],
        [{ kind: 'oneOff', date: '2027-01-01', amount: 0, accountId: 1 }, 'amount'],
        [{ kind: 'oneOff', date: 'soon', amount: 5, accountId: 1 }, 'date'],
        [{ kind: 'debtExtra', debtId: 22, amount: 50 }, 'debt'],
        [{ kind: 'debtExtra', debtId: 23, amount: 50 }, 'debt'],
        [{ kind: 'debtExtra', debtId: 24, amount: 50 }, 'debt'],
        [{ kind: 'debtExtra', debtId: 20, amount: NaN }, 'amount'],
        [{ kind: 'refinance', debtId: 22, from: '2027-01-01', ratePct: 5 }, 'debt'],
        [{ kind: 'refinance', debtId: 20, from: '2027-01-01', ratePct: 101 }, 'rate'],
        [{ kind: 'refinance', debtId: 20, from: '', ratePct: 5 }, 'date'],
    ])('%j -> %s', (adj, reason) => expect(adjustmentError(app, adj)).toBe(reason));

    test('the skipped ones are reported, the rest still apply', () => {
        const r = run(makeApp(), [{ kind: 'oneOff', date: 'x', amount: 5, accountId: 1 }, { kind: 'oneOff', date: '2027-02-01', amount: -100, accountId: 1 }]);
        expect(r.skipped).toEqual([{ index: 0, reason: 'date' }]);
        expect(r.scenario.cash[2]).toBeCloseTo(r.baseline.cash[2] - 100, 2);
    });

    test(`at most ${MAX_ADJUSTMENTS} adjustments`, () => {
        const many = Array.from({ length: MAX_ADJUSTMENTS + 5 }, () => ({ kind: 'oneOff', date: '2027-02-01', amount: -10, accountId: 1 }));
        const { state } = applyScenario(makeApp(), many, TODAY);
        expect(state.manualTransactions).toHaveLength(MAX_ADJUSTMENTS);
    });
});
