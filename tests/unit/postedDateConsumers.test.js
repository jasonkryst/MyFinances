// Consumers of the effective date (posted date / late-item slip): bill-due
// alerts and by-month report views use the scheduled (due) date, while the
// balance walks keep the effective date.
process.env.TZ = 'UTC';
jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgPatch: jest.fn(), pgDelete: jest.fn(), pgPost: jest.fn(), pgCreate: jest.fn() }));

const { computeNotificationEvents, getNotificationPrefs } = require('../../src/notificationsCore.js');
const { getLedgerTransactionsForMonth, dueDayOfMonth } = require('../../src/ledgerTransactions.js');
const { renderReportsCalendar } = require('../../src/reportsCalendar.js');
const { getAccountForecastSeries, buildProjectedAccountTransactions } = require('../../src/ledgerTransactions.js');
const { findProjectedBreach } = require('../../src/notificationsCore.js');

const slipOn = [{ key: 'ledgerSlipLateItems', value: true }];

function makeApp(overrides = {}) {
    return {
        accounts: [{ id: 1, name: 'Checking', type: 'Checking', startingBalance: 5000, lowBalanceThreshold: null }],
        debts: [], incomes: [], bonuses: [], bills: [], expenses: [], transfers: [], manualTransactions: [],
        recurringTemplates: [], emergencyFunds: [], sinkingFunds: [], reconciliations: [],
        settings: slipOn, ledgerAmountOverrides: {}, ledgerClearedTransactions: {},
        ...overrides
    };
}
const debt = (id, dueDate) => ({ id, name: `Card ${id}`, accountId: 1, dueDate, minimumPayment: 50, accountBalance: 900 });

afterEach(() => {
    jest.useRealTimers();
});

describe('bill-due alerts use the scheduled date (setting on)', () => {
    const NOW = new Date('2026-12-10T12:00:00');
    const run = app => {
        jest.useFakeTimers().setSystemTime(NOW);
        const prefs = { ...getNotificationPrefs(app.settings), daysAhead: 3 };
        return computeNotificationEvents(app, NOW, prefs).events.filter(e => e.type === 'billDueToday' || e.type === 'billDueSoon');
    };

    test('an uncleared bill slipped to today is not "due today"', () => {
        const app = makeApp({ debts: [debt(10, 8)] });
        expect(run(app)).toEqual([]);
    });

    test('a bill genuinely due today still alerts, and one due soon keeps its due date', () => {
        const app = makeApp({ debts: [debt(10, 10), debt(11, 12)] });
        const list = run(app);
        expect(list.map(e => [e.type, e.params.dueDate, e.params.daysUntil])).toEqual([
            ['billDueToday', '2026-12-10', 0],
            ['billDueSoon', '2026-12-12', 2]
        ]);
    });

    test('a Cleared bill with a posted date today is not alerted on the posted date', () => {
        const app = makeApp({
            debts: [debt(10, 12)],
            ledgerClearedTransactions: { 'debt|10|1|2026-12-12': { clearedAt: '2026-12-10T09:00:00.000Z', postedDate: '2026-12-10' } }
        });
        expect(run(app)).toEqual([]);
    });
});

describe('by-month views place rows on their due day', () => {
    // Today 12/3: a Dec 1 paycheck Cleared as posted Nov 30, and a Nov 28 bill
    // left uncleared, which slips to Dec 3.
    const app = () => makeApp({
        incomes: [{ id: 9, name: 'Pay', amount: 2000, frequency: 'monthly', firstPayDate: '2026-01-01', accountId: 1, category: 'Income' }],
        bills: [{ id: 20, name: 'Rent', amount: 900, dueDay: 28, accountId: 1, category: 'Housing' }],
        ledgerClearedTransactions: { 'income|9|1|2026-12-01': { clearedAt: '2026-11-30T10:00:00.000Z', postedDate: '2026-11-30' } }
    });

    function renderCalendar(a, monthOffset) {
        const container = { innerHTML: '', querySelectorAll: () => [] };
        global.document = { getElementById: id => (id === 'reportsCalendar' ? container : null) };
        a._reportMonthOffset = monthOffset;
        renderReportsCalendar(a);
        delete global.document;
        return a._reportsCalendarDayData.dayDataMap;
    }

    beforeEach(() => {
        jest.useFakeTimers().setSystemTime(new Date('2026-12-03T12:00:00'));
    });

    test('dueDayOfMonth reads the due day, not the effective date', () => {
        const a = app();
        const pay = getLedgerTransactionsForMonth(a, 2026, 11).find(r => r.transactionId === 'income|9|1|2026-12-01');
        expect(pay.date).toBe('2026-11-30T00:00:00.000Z');
        expect(dueDayOfMonth(pay)).toBe(1);
        const rent = getLedgerTransactionsForMonth(a, 2026, 10).find(r => r.transactionId === 'bill|20|1|2026-11-28');
        expect(rent.date).toBe('2026-12-03T00:00:00.000Z');
        expect(dueDayOfMonth(rent)).toBe(28);
        expect(dueDayOfMonth({ date: '2026-12-05T12:00:00.000Z' })).toBe(5);
    });

    test('December calendar: the paycheck posted Nov 30 sits on Dec 1', () => {
        const days = renderCalendar(app(), 0);
        expect(days[1].incomes.map(r => r.name)).toEqual(['Pay']);
        expect(days[30]).toBeUndefined();
    });

    test('November calendar: the bill slipped to Dec 3 sits on Nov 28', () => {
        const days = renderCalendar(app(), -1);
        expect(days[28].bills.map(r => r.name)).toEqual(['Rent']);
        expect(days[3]).toBeUndefined();
    });
});

describe('balance consumers follow the posted date', () => {
    test('Forecast buckets a Feb 1 bill posted Jan 28 into January', () => {
        jest.useFakeTimers().setSystemTime(new Date('2026-12-03T12:00:00'));
        const bills = [{ id: 20, name: 'Rent', amount: 900, dueDay: 1, accountId: 1, category: 'Housing' }];
        const plain = getAccountForecastSeries(makeApp({ bills, settings: [] }), 1, 2);
        expect(plain.map(p => p.outflow)).toEqual([0, 900, 900]);
        const posted = getAccountForecastSeries(makeApp({
            bills, settings: [],
            ledgerClearedTransactions: { 'bill|20|1|2027-02-01': { clearedAt: '2026-12-01T00:00:00.000Z', postedDate: '2027-01-28' } }
        }), 1, 2);
        expect(posted.map(p => p.outflow)).toEqual([0, 1800, 0]);
    });

    test('the overdrawn projection lands on the posted day, not the due day', () => {
        const now = new Date('2026-12-10T12:00:00');
        jest.useFakeTimers().setSystemTime(now);
        const bills = [{ id: 20, name: 'Rent', amount: 1500, dueDay: 20, accountId: 1, category: 'Housing' }];
        const breach = app => {
            const map = buildProjectedAccountTransactions(app, 2026, 11, 1);
            return findProjectedBreach(app, app.accounts[0], map[1].txs, now, 30, null);
        };
        const base = { bills, settings: [], accounts: [{ id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000 }] };
        expect(breach(makeApp(base)).date).toBe('2026-12-20');
        const posted = makeApp({
            ...base,
            ledgerClearedTransactions: { 'bill|20|1|2026-12-20': { clearedAt: '2026-12-10T00:00:00.000Z', postedDate: '2026-12-12' } }
        });
        expect(breach(posted).date).toBe('2026-12-12');
    });
});

describe('wave 2: forecast clamping and an injected clock', () => {
    test('Forecast keeps a Jan 1 bill posted Dec 28 (before the first forecast month) in January', () => {
        jest.useFakeTimers().setSystemTime(new Date('2026-12-03T12:00:00'));
        const bills = [{ id: 20, name: 'Rent', amount: 900, dueDay: 1, accountId: 1, category: 'Housing' }];
        const posted = getAccountForecastSeries(makeApp({
            bills, settings: [],
            ledgerClearedTransactions: { 'bill|20|1|2027-01-01': { clearedAt: '2026-12-01T00:00:00.000Z', postedDate: '2026-12-28' } }
        }), 1, 2);
        // Jan and Feb both keep their bill: nothing drops out of the series.
        expect(posted.map(p => p.outflow)).toEqual([0, 900, 900]);
        expect(posted[2].balance).toBe(5000 - 1800);
    });

    test('buildProjectedAccountTransactions uses the clock it is given for the slip', () => {
        jest.useFakeTimers().setSystemTime(new Date('2026-12-01T12:00:00'));
        const app = makeApp({ debts: [debt(10, 8)] });
        const rowDate = now => {
            const map = buildProjectedAccountTransactions(app, 2026, 11, 1, now);
            return map[1].txs.find(r => r.transactionId === 'debt|10|1|2026-12-08').date.toISOString().slice(0, 10);
        };
        expect(rowDate(null)).toBe('2026-12-08');
        expect(rowDate(new Date('2026-12-10T12:00:00'))).toBe('2026-12-10');
    });

    test('computeNotificationEvents passes its own now to the projection', () => {
        const now = new Date('2026-12-10T12:00:00');
        // The machine clock is later than the job's now: slipped to Dec 20 the
        // bill would not count in today's balance; slipped to the job's Dec 10 it does.
        jest.useFakeTimers().setSystemTime(new Date('2026-12-20T12:00:00'));
        const bills = [{ id: 20, name: 'Rent', amount: 1500, dueDay: 8, accountId: 1, category: 'Housing' }];
        const app = makeApp({
            bills, accounts: [{ id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000, lowBalanceThreshold: null }]
        });
        const prefs = { ...getNotificationPrefs(app.settings), daysAhead: 3 };
        const types = computeNotificationEvents(app, now, prefs).events.map(e => e.type);
        expect(types).toContain('zeroBalance');
    });
});
