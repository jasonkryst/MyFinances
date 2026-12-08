// Recurring paid state from posted rows (#816): a month whose occurrences are
// all posted stays paid after the template's day or amount changes.
process.env.TZ = 'UTC';

jest.mock('../../src/postgresSync.js', () => ({
    pgPut: jest.fn(), pgPatch: jest.fn(), pgDelete: jest.fn(() => Promise.resolve()),
    pgPost: jest.fn(), pgCreate: jest.fn()
}));
jest.mock('../../src/ui.js', () => ({ confirmZeroAmountAllowed: jest.fn(() => true) }));

const { getRecurringMonthPaidStatus, reconcileRecurringPaidState } = require('../../src/recurringPaid.js');

const tmpl = (over = {}) => ({
    id: 7, name: 'Gym', type: 'subscription', amount: 40, frequency: 'monthly', dayOfMonth: 5,
    accountId: 1, startDate: '2026-01-01', paidMonths: [], ...over
});
const row = (over = {}) => ({
    id: 1, sourceType: 'recurring', sourceId: 7, accountId: 1,
    occurrenceDate: '2026-12-05', postedDate: '2026-12-05', clearedAt: '2026-12-06T00:00:00.000Z',
    amount: -40, ...over
});
const makeApp = (extra = {}) => ({
    accounts: [{ id: 1, name: 'Checking', type: 'Checking', startingBalance: 0 }],
    recurringTemplates: [tmpl()], ledgerClearedTransactions: {}, ledgerAmountOverrides: {},
    postedTransactions: [], settings: [], ...extra
});

describe('recurring month paid from posted rows', () => {
    test('rows alone mark the month paid when the occurrence is unchanged', () => {
        const app = makeApp({ postedTransactions: [row()] });
        expect(getRecurringMonthPaidStatus(app, app.recurringTemplates[0], 2026, 11).allPaid).toBe(true);
    });

    test('the month stays paid after the template day changes', () => {
        const app = makeApp({ postedTransactions: [row()] });
        app.recurringTemplates[0].dayOfMonth = 20; // occurrence key no longer matches the row
        expect(getRecurringMonthPaidStatus(app, app.recurringTemplates[0], 2026, 11).allPaid).toBe(true);
    });

    test('reconcile keeps a posted month in paidMonths after a day edit', () => {
        const app = makeApp({ postedTransactions: [row()] });
        app.recurringTemplates[0].paidMonths = ['2026-12'];
        app.recurringTemplates[0].dayOfMonth = 20;
        reconcileRecurringPaidState(app);
        expect(app.recurringTemplates[0].paidMonths).toContain('2026-12');
    });

    test('no row and no key: unpaid (negative)', () => {
        const app = makeApp();
        expect(getRecurringMonthPaidStatus(app, app.recurringTemplates[0], 2026, 11).allPaid).toBe(false);
    });

    test('a row for another template or another month does not count (negative)', () => {
        const app = makeApp({ postedTransactions: [row({ sourceId: 8 }), row({ id: 2, occurrenceDate: '2026-11-05' })] });
        expect(getRecurringMonthPaidStatus(app, app.recurringTemplates[0], 2026, 11).allPaid).toBe(false);
    });

    test('a weekly month needs a row per occurrence (negative then positive)', () => {
        const weekly = tmpl({ frequency: 'weekly', startDate: '2026-12-01', dayOfWeek: 2 });
        const app = makeApp({ recurringTemplates: [weekly], postedTransactions: [row({ occurrenceDate: '2026-12-01' })] });
        const total = getRecurringMonthPaidStatus(app, weekly, 2026, 11).total;
        expect(total).toBeGreaterThan(1);
        expect(getRecurringMonthPaidStatus(app, weekly, 2026, 11).allPaid).toBe(false);
        app.postedTransactions = Array.from({ length: total }, (_, i) => row({ id: i + 1, occurrenceDate: `2026-12-${String(i + 1).padStart(2, '0')}` }));
        expect(getRecurringMonthPaidStatus(app, weekly, 2026, 11).allPaid).toBe(true);
    });

    test('paidMonths is unchanged for an unedited template (before/after equal)', () => {
        const legacy = makeApp({ ledgerClearedTransactions: { 'recurring|7|1|2026-12-05': { clearedAt: 'x' } } });
        const posted = makeApp({ postedTransactions: [row()] });
        for (const app of [legacy, posted]) reconcileRecurringPaidState(app);
        expect(posted.recurringTemplates[0].paidMonths).toEqual(legacy.recurringTemplates[0].paidMonths);
        expect(posted.recurringTemplates[0].paidMonths).toEqual(['2026-12']);
    });
});
