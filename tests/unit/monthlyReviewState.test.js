// #938: the monthly review's input from a user's state, and its notification.
import {
    accountLastUpdated, savingsAddedIn, buildReviewInputFromState, monthlyReviewKeyFor, monthlyReviewEvents,
    HOUSEKEEPING_MONTHS, REVIEW_SEND_FIRST_DAY, REVIEW_SEND_LAST_DAY
} from '../../src/monthlyReviewState.js';
import { emailSummary, buildMonthlyReview } from '../../src/monthlyReviewCore.js';
import { getNotificationPrefs, computeNotificationEvents, NOTIFICATION_TYPES } from '../../src/notificationsCore.js';
import { NOTIFY_MONTHLY_REVIEW, isAllowedSetting } from '../../src/settingsSchema.js';

const CHECKING = { id: 1, name: 'Checking', type: 'Checking', startingBalance: 5000 };
const PAY = { id: 2, name: 'Pay', amount: 4000, frequency: 'monthly', firstPayDate: '2026-01-01', accountId: 1 };
const RENT = { id: 3, name: 'Rent', budgetAmount: 1500, date: '2026-11-05', category: 'Housing', accountId: 1 };

function state(extra = {}) {
    return {
        accounts: [CHECKING], incomes: [PAY], expenses: [RENT], debts: [], bills: [], bonuses: [],
        recurringTemplates: [], manualTransactions: [], sinkingFunds: [], monthlySnapshots: [], balanceHistory: [],
        settings: [], ledgerClearedTransactions: {}, ledgerAmountOverrides: {}, postedTransactions: [],
        ...extra
    };
}

describe('the send window', () => {
    test('the 2nd through the 7th, for the month before', () => {
        expect(REVIEW_SEND_FIRST_DAY).toBe(2);
        expect(REVIEW_SEND_LAST_DAY).toBe(7);
        expect(monthlyReviewKeyFor(new Date(2026, 11, 2, 9))).toBe('monthlyReview|2026-11');
        expect(monthlyReviewKeyFor(new Date(2026, 11, 7, 23))).toBe('monthlyReview|2026-11');
    });

    test('January reviews December of the year before', () => {
        expect(monthlyReviewKeyFor(new Date(2027, 0, 3, 9))).toBe('monthlyReview|2026-12');
    });

    test('not on the 1st, the 8th or later, nor for junk', () => {
        expect(monthlyReviewKeyFor(new Date(2026, 11, 1, 23))).toBeNull();
        expect(monthlyReviewKeyFor(new Date(2026, 11, 8, 0))).toBeNull();
        expect(monthlyReviewKeyFor(new Date(2026, 11, 20))).toBeNull();
        expect(monthlyReviewKeyFor(new Date('junk'))).toBeNull();
        expect(monthlyReviewKeyFor('2026-12-02')).toBeNull();
    });
});

describe('monthlyReviewEvents', () => {
    test('one event in the window, carrying only the email summary', () => {
        const events = monthlyReviewEvents(state(), new Date(2026, 11, 2, 9));
        expect(events).toHaveLength(1);
        const [e] = events;
        expect(e.type).toBe('monthlyReview');
        expect(e.dedupeKey).toBe('monthlyReview|2026-11');
        expect(e.episodeKey).toBeNull();
        expect(Object.keys(e.params).sort()).toEqual(
            ['housekeepingCount', 'income', 'month', 'net', 'netWorthChange', 'savingsRatePct', 'spending', 'year']);
        expect(e.params).toMatchObject({ year: 2026, month: 10, income: 4000, spending: 1500, net: 2500 });
        // No name or account anywhere in what is stored and emailed.
        expect(JSON.stringify(e.params)).not.toMatch(/Checking|Pay|Rent/);
    });

    test('the same figures as the review the page builds from the same state', () => {
        const now = new Date(2026, 11, 3, 9);
        const [e] = monthlyReviewEvents(state(), now);
        expect(e.params).toEqual(emailSummary(buildMonthlyReview(buildReviewInputFromState(state(), 2026, 10, now))));
    });

    test('nothing outside the window', () => {
        expect(monthlyReviewEvents(state(), new Date(2026, 11, 1, 9))).toEqual([]);
        expect(monthlyReviewEvents(state(), new Date(2026, 11, 8, 9))).toEqual([]);
    });

    test('nothing for a month with no income, no spending and no net worth figure', () => {
        expect(monthlyReviewEvents(state({ incomes: [], expenses: [] }), new Date(2026, 11, 2, 9))).toEqual([]);
    });

    test('a net worth figure alone is enough', () => {
        const snapshots = [{ date: '2026-10-31', netWorth: 100, totalLiabilities: 0 }, { date: '2026-11-30', netWorth: 150, totalLiabilities: 0 }];
        const events = monthlyReviewEvents(state({ incomes: [], expenses: [], monthlySnapshots: snapshots }), new Date(2026, 11, 2, 9));
        expect(events).toHaveLength(1);
        expect(events[0].params.netWorthChange).toBe(50);
    });
});

describe('the notification type and its preference', () => {
    test('registered, on by default, off when the setting is false', () => {
        expect(NOTIFICATION_TYPES).toContain('monthlyReview');
        expect(getNotificationPrefs([]).monthlyReview).toBe(true);
        expect(getNotificationPrefs([{ key: NOTIFY_MONTHLY_REVIEW, value: false }]).monthlyReview).toBe(false);
        expect(isAllowedSetting(NOTIFY_MONTHLY_REVIEW, true)).toBe(true);
        expect(isAllowedSetting(NOTIFY_MONTHLY_REVIEW, 'yes')).toBe(false);
    });

    test('computeNotificationEvents raises it in the window, and not when turned off', () => {
        const now = new Date(2026, 11, 2, 9);
        const on = computeNotificationEvents(state(), now).events.filter(e => e.type === 'monthlyReview');
        expect(on).toHaveLength(1);
        const prefs = getNotificationPrefs([{ key: NOTIFY_MONTHLY_REVIEW, value: false }]);
        const off = computeNotificationEvents(state(), now, prefs).events.filter(e => e.type === 'monthlyReview');
        expect(off).toEqual([]);
    });
});

describe('buildReviewInputFromState', () => {
    test('the reviewed month and the three before it', () => {
        const input = buildReviewInputFromState(state(), 2026, 10, new Date(2026, 11, 2));
        expect(input.months.map(m => `${m.year}-${m.month}`)).toEqual(['2026-10', '2026-9', '2026-8', '2026-7']);
        expect(input.months[0].netIncome).toBe(4000);
        expect(input.todayIso).toBe('2026-12-02');
        expect(input.budgetRows).toEqual([]);
        expect(input.lowestNext).toBeNull();
    });

    test('extras from the browser pass through', () => {
        const input = buildReviewInputFromState(state(), 2026, 10, new Date(2026, 11, 2), { budgetRows: [{ x: 1 }], lowestNext: { balance: 5 } });
        expect(input.budgetRows).toEqual([{ x: 1 }]);
        expect(input.lowestNext).toEqual({ balance: 5 });
    });

    test('housekeeping rows cover the last three months at most', () => {
        expect(HOUSEKEEPING_MONTHS).toBe(3);
        const expenses = [5, 8, 10, 11].map(m => ({ id: 100 + m, name: `E${m}`, budgetAmount: 10, date: `2026-${String(m).padStart(2, '0')}-05`, category: 'Other', accountId: 1 }));
        const months = rows => [...new Set(rows.map(r => r.date.slice(0, 7)))].sort();
        const old = buildReviewInputFromState(state({ expenses, incomes: [] }), 2026, 4, new Date(2026, 11, 2));
        expect(months(old.rows)).toEqual(['2026-10', '2026-11']);
        const recent = buildReviewInputFromState(state({ expenses, incomes: [] }), 2026, 10, new Date(2026, 11, 2));
        expect(months(recent.rows)).toEqual(['2026-11']);
    });

    test('rows carry their Cleared state', () => {
        const input = buildReviewInputFromState(state({ incomes: [] }), 2026, 10, new Date(2026, 11, 2));
        expect(input.rows).toHaveLength(1);
        // Ledger rows carry an ISO timestamp and a string account id.
        expect(input.rows[0]).toMatchObject({ name: 'Rent', cleared: false, accountId: '1' });
        expect(input.rows[0].date.slice(0, 10)).toBe('2026-11-05');
        expect(input.rows[0].id).toEqual(expect.any(String));
    });

    test('archived debts are left out; the rate is today\'s', () => {
        const debts = [
            { id: 7, name: 'Card', accountBalance: 1000, interestRate: 24, minimumPayment: 50, dueDate: 5 },
            { id: 8, name: 'Old', accountBalance: 0, interestRate: 10, minimumPayment: 0, dueDate: 5, archived: true }
        ];
        const input = buildReviewInputFromState(state({ debts }), 2026, 10, new Date(2026, 11, 2));
        expect(input.debts).toEqual([{ id: 7, balance: 1000, ratePct: 24 }]);
    });
});

describe('accountLastUpdated', () => {
    test('the newest of the account\'s update and its balance history', () => {
        const history = [
            { accountId: 1, date: '2026-10-01' }, { accountId: 1, date: '2026-11-20' }, { accountId: 2, date: '2026-12-01' }
        ];
        expect(accountLastUpdated({ id: 1, updatedAt: '2026-11-01T10:00:00Z' }, history)).toBe('2026-11-20');
        expect(accountLastUpdated({ id: 1, updatedAt: '2026-12-01T10:00:00Z' }, history)).toBe('2026-12-01');
    });

    test('never updated: null; junk history ignored', () => {
        expect(accountLastUpdated({ id: 3 }, [null, { accountId: 3 }, { accountId: 3, date: 5 }])).toBeNull();
        expect(accountLastUpdated({ id: 3 }, 'junk')).toBeNull();
    });
});

describe('savingsAddedIn', () => {
    test('Savings & debt rows, without the debt payments', () => {
        const app = state({ accounts: [CHECKING, { id: 9, name: 'HYSA', type: 'Savings', startingBalance: 0 }] });
        const tx = [
            { type: 'manual', amount: -200, category: 'Savings', accountId: 1, date: '2026-11-10' },
            { type: 'debt', amount: -300, category: 'Debt Payments', accountId: 1, date: '2026-11-12' },
            { type: 'manual', amount: -50, category: 'Dining', accountId: 1, date: '2026-11-13' }
        ];
        expect(savingsAddedIn(app, tx)).toBe(200);
    });

    test('no rows: 0', () => {
        expect(savingsAddedIn(state(), [])).toBe(0);
    });
});

test('a cleared row is marked cleared', () => {
    const first = buildReviewInputFromState(state({ incomes: [] }), 2026, 10, new Date(2026, 11, 2));
    const id = first.rows[0].id;
    const again = buildReviewInputFromState(state({ incomes: [], ledgerClearedTransactions: { [id]: true } }), 2026, 10, new Date(2026, 11, 2));
    expect(again.rows[0].cleared).toBe(true);
});
