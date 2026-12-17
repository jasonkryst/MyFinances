// #853, #865: everything that looks at future months follows the committed plan.
process.env.TZ = 'UTC';
jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgPatch: jest.fn(), pgDelete: jest.fn(), pgPost: jest.fn(), pgCreate: jest.fn() }));

const DebtCalculator = require('../../src/debtCalculator.js');
const { registerPlanEngine, makeCommittedPlan } = require('../../src/committedPlan.js');
const { buildProjectedAccountTransactions } = require('../../src/projectionCore.js');
const { getEffectiveAmount } = require('../../src/ledgerStateCore.js');
const { computeNotificationEvents, getNotificationPrefs } = require('../../src/notificationsCore.js');
const { buildAutoPostRows } = require('../../src/postedAutoPost.js');
const { computeNetWorthProjection } = require('../../src/reportsNetWorth.js');
const { buildIcs } = require('../../src/calendarCore.js');

const NOW = new Date('2026-12-10T12:00:00');
const A = (o = {}) => ({ id: 1, name: 'A', accountBalance: 1000, minimumPayment: 100, interestRate: 0, dueDate: 15, balanceAsOf: '2026-12-10', accountId: 1, ...o });
const B = (o = {}) => ({ id: 2, name: 'B', accountBalance: 600, minimumPayment: 100, interestRate: 10, dueDate: 20, balanceAsOf: '2026-12-10', accountId: 1, ...o });
const PLAN = { strategy: 'avalanche', monthlyPayment: 500, lumpSums: [], startMonth: '2026-12', committedOn: '2026-12-10' };
const makeApp = (extra = {}) => ({
    accounts: [{ id: 1, name: 'Checking', type: 'Checking', startingBalance: 10000, interestRate: 0 }],
    bills: [], incomes: [], debts: [A(), B()], bonuses: [], expenses: [], transfers: [], manualTransactions: [],
    recurringTemplates: [], emergencyFunds: [], sinkingFunds: [], reconciliations: [], persons: [],
    ledgerAmountOverrides: {}, ledgerClearedTransactions: {}, settings: [], postedTransactions: [], monthlySnapshots: [],
    committedPlan: PLAN, ...extra
});
const iso = d => new Date(d).toISOString().slice(0, 10);
const debtRows = (app, now = NOW, start = [2026, 11], count = 6) =>
    buildProjectedAccountTransactions(app, start[0], start[1], count, now)[1].txs.filter(t => t.type === 'debt');
const rows = (app, ...args) => debtRows(app, ...args).map(t => [iso(t.date), t.sourceId, getEffectiveAmount(app, t)]);

beforeEach(() => registerPlanEngine(DebtCalculator));
afterEach(() => jest.useRealTimers());

describe('the Ledger projection', () => {
    test('pays the plan on each due date, then stops', () => {
        expect(rows(makeApp())).toEqual([
            ['2026-12-15', 1, -100], ['2026-12-20', 2, -400],
            ['2027-01-15', 1, -293.13], ['2027-01-20', 2, -206.87],
            ['2027-02-15', 1, -500], ['2027-03-15', 1, -106.87]
        ]);
    });
    test('only committing changes it', () => {
        const usual = rows(makeApp({ committedPlan: null }));
        expect(usual.slice(0, 4).map(r => r[2])).toEqual([-100, -100, -100, -100]);
        expect(rows(makeApp({ committedPlan: undefined, lastPaymentPlan: [{}], _planInputs: PLAN, _savedStrategy: 'avalanche', _savedMonthlyPayment: 500 }))).toEqual(usual);
    });
    test('a debt with no minimum gets a row in the months the plan pays it', () => {
        expect(rows(makeApp({ debts: [A({ interestRate: 20 }), B({ minimumPayment: 0, interestRate: 0 })] })).filter(r => r[1] === 2).map(r => r[0]))
            .toEqual(['2027-02-20', '2027-03-20']);
    });
    test('an edited, a cleared and a posted row keep their own amounts', () => {
        const key = d => `debt|1|1|${d}`;
        const on = (app, date) => rows(app).filter(r => r[0] === date).map(r => r[2]);
        expect(on(makeApp({ ledgerAmountOverrides: { [key('2027-01-15')]: { overrideKey: key('2027-01-15'), amount: -77, originalAmount: -100 } } }), '2027-01-15')).toEqual([-77]);
        const posted = (makeApp({ postedTransactions: [{
            id: 5, accountId: 1, sourceType: 'debt', sourceId: 1, occurrenceDate: '2027-01-15', postedDate: '2027-01-15', amount: -88, name: 'A', category: 'A', clearedAt: '2027-01-15T10:00:00.000Z'
        }] }));
        expect(on(posted, '2027-01-15')).toEqual([-88]);
    });
    test('one engine run per build', () => {
        const spy = jest.spyOn(DebtCalculator, 'calculatePaymentPlan');
        const debts = Array.from({ length: 10 }, (_, i) => A({ id: i + 1, minimumPayment: 20 }));
        rows(makeApp({ debts }), NOW, [2026, 11], 12);
        expect(spy).toHaveBeenCalledTimes(1);
        spy.mockRestore();
    });
});

describe('alerts and automatic posting', () => {
    test('a projected shortfall the plan causes is flagged', () => {
        const prefs = getNotificationPrefs([]);
        const account = [{ id: 1, name: 'Checking', type: 'Checking', startingBalance: 350, lowBalanceThreshold: null }];
        const types = p => computeNotificationEvents(makeApp({ accounts: account, committedPlan: p }), new Date('2026-12-18T12:00:00'), prefs).events.map(e => e.type);
        expect(types(null)).not.toContain('projectedLow');
        expect(types(PLAN)).toContain('projectedLow');
    });
    test('a closed month is posted at the amounts the plan showed', () => {
        const app = makeApp({ debts: [A({ balanceAsOf: '2026-12-10' }), B()] });
        const { rows: posted } = buildAutoPostRows(app, '2027-01-20');
        expect(posted.map(r => [r.occurrenceDate, r.amount])).toEqual([['2026-12-15', -100], ['2026-12-20', -400]]);
    });
});

describe('net worth projection', () => {
    test('follows the committed plan, not the plan on screen', () => {
        jest.useFakeTimers().setSystemTime(NOW);
        const screen = { lastPaymentPlan: [{ payments: [{ debtIndex: 0, payment: 1, balance: 999 }] }], lastWorkingDebts: [{ id: 1 }] };
        expect(computeNetWorthProjection(makeApp(screen), 4).map(p => p.liabilities)).toEqual([1105.12, 606.87, 106.87, 0]);
        expect(computeNetWorthProjection(makeApp({ ...screen, committedPlan: null }), 1)[0].liabilities).toBe(999);
    });
});

describe('the calendar feed', () => {
    const event = (app, date, name, detailed = true) => {
        const text = buildIcs({ ...app, state: app, detailed, now: NOW }).replace(/\r\n /g, '');
        return text.split('BEGIN:VEVENT').find(e => e.includes(`SUMMARY:Debt - ${name}`) && e.includes(`DTSTART;VALUE=DATE:${date}`));
    };
    test('shows the planned payment, the minimum and the plan\'s payoff', () => {
        const e = event(makeApp(), '20261220', 'B');
        for (const line of ['Planned payment: $400.00', 'Minimum due: $100.00', 'Balance after this payment: $205.12', 'Est. payoff (your plan): Jan 2027']) expect(e).toContain(line);
        expect(e).not.toContain('minimums');
    });
    test('a payment equal to the minimum is only a minimum', () => {
        const e = event(makeApp(), '20261215', 'A');
        expect(e).toContain('Minimum due: $100.00');
        expect(e).not.toContain('Planned payment');
        expect(e).toContain('Est. payoff (your plan): Mar 2027');
    });
    test('the last payment is never more than is owed', () => {
        const e = event(makeApp({ debts: [A({ accountBalance: 530 })] }), '20270115', 'A');
        expect(e).toContain('Minimum due: $30.00');
        expect(e).not.toContain('Planned payment');
    });
    test('the short text follows the plan, and events stop at its payoff', () => {
        expect(event(makeApp(), '20261220', 'B', false)).toContain('$400.00');
        expect(event(makeApp(), '20270220', 'B')).toBeUndefined();
        expect(event(makeApp({ committedPlan: null }), '20270220', 'B')).toContain('Est. payoff (minimums)');
    });
    test('works without the app state', () => {
        expect(buildIcs({ debts: [A()], now: NOW })).toContain('SUMMARY:Debt - A');
    });
});

test('a plan made from the Plan page drives the projection', () => {
    const app = makeApp({ committedPlan: null });
    app.committedPlan = makeCommittedPlan(app, { strategy: 'avalanche', monthlyPayment: 500, stimulus: [0, 100] }, '2026-12-10');
    expect(rows(app).filter(r => r[0].startsWith('2027-01')).reduce((s, r) => s + r[2], 0)).toBeCloseTo(-600, 2);
});
