// #211: the pure notification rules shared by the server's notifications job.
const {
    NOTIFICATION_TYPES, NON_ALERTABLE_ACCOUNT_TYPES,
    getNotificationPrefs, isAlertableAccount, getLowBalanceThreshold,
    computeBalanceToday, findProjectedBreach, isBillTransaction, computeNotificationEvents,
    computeBackupEvents,
} = require('../../src/notificationsCore.js');
const { buildProjectedAccountTransactions } = require('../../src/projectionCore.js');
const { sanitizeLowBalanceThreshold } = require('../../src/sanitizers.js');
const { isAllowedSetting } = require('../../src/settingsSchema.js');

// Sunday 15 Nov 2026, noon local time.
const NOW = new Date(2026, 10, 15, 12, 0, 0);
const DEFAULT_PREFS = getNotificationPrefs([]);

function makeApp(overrides = {}) {
    return {
        accounts: [{ id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000, lowBalanceThreshold: null }],
        debts: [],
        incomes: [],
        bonuses: [],
        bills: [],
        expenses: [],
        transfers: [],
        manualTransactions: [],
        recurringTemplates: [],
        emergencyFunds: [],
        sinkingFunds: [],
        reconciliations: [],
        settings: [],
        ledgerAmountOverrides: {},
        ledgerClearedTransactions: {},
        ...overrides,
    };
}

const debt = (fields = {}) => ({ id: 10, name: 'Visa', accountId: 1, dueDate: 17, minimumPayment: 50, accountBalance: 900, ...fields });
const events = (app, prefs = DEFAULT_PREFS, now = NOW) => computeNotificationEvents(app, now, prefs).events;
const ofType = (list, type) => list.filter(e => e.type === type);
const fund = (fields = {}) => ({
    id: 30, name: 'Vacation', allocationMethod: 'target_date', targetDate: '2027-05-15', targetAmount: 3000,
    currentAmount: 1200, monthlyAllocation: 300, accountId: 1, archived: false, ...fields,
});
const txsFor = (app, id) => buildProjectedAccountTransactions(app, 2026, 10, 3)[id].txs;

describe('getNotificationPrefs', () => {
    test('defaults: every type on, 3 days ahead, both channels, one email per alert', () => {
        expect(getNotificationPrefs(undefined)).toEqual({
            billDue: true, lowBalance: true, zeroBalance: true, projectedLow: true, promoEnding: true, statementClosing: true, sinkingBehind: true, subscriptionReminder: true, monthlyReview: true, backupStale: true, newSignIn: true,
            daysAhead: 3, channel: 'both', delivery: 'perEvent',
        });
    });

    test('stored values are used', () => {
        const prefs = getNotificationPrefs([
            { key: 'notifyBillDue', value: false },
            { key: 'notifyProjectedLow', value: false },
            { key: 'notifyDaysAhead', value: 0 },
            { key: 'notifyChannel', value: 'inApp' },
            { key: 'notifyDelivery', value: 'digest' },
        ]);
        expect(prefs).toMatchObject({ billDue: false, lowBalance: true, projectedLow: false, daysAhead: 0, channel: 'inApp', delivery: 'digest' });
    });

    test('invalid stored values fall back to the defaults', () => {
        const prefs = getNotificationPrefs([
            { key: 'notifyDaysAhead', value: 31 },
            { key: 'notifyChannel', value: 'sms' },
            { key: 'notifyDelivery', value: 'weekly' },
            { key: 'notifyLowBalance', value: 'no' },
        ]);
        expect(prefs).toMatchObject({ daysAhead: 3, channel: 'both', delivery: 'perEvent', lowBalance: true });
        expect(getNotificationPrefs([{ key: 'notifyDaysAhead', value: 2.5 }]).daysAhead).toBe(3);
        expect(getNotificationPrefs([{ key: 'notifyDaysAhead', value: -1 }]).daysAhead).toBe(3);
    });

    test('#683: notifyNewSignIn is on unless stored as false', () => {
        expect(getNotificationPrefs([{ key: 'notifyNewSignIn', value: false }]).newSignIn).toBe(false);
        expect(getNotificationPrefs([{ key: 'notifyNewSignIn', value: true }]).newSignIn).toBe(true);
        expect(getNotificationPrefs([{ key: 'notifyNewSignIn', value: 'no' }]).newSignIn).toBe(true);
        expect(getNotificationPrefs([{ key: 'notifyBillDue', value: false }]).newSignIn).toBe(true);
        expect(isAllowedSetting('notifyNewSignIn', false)).toBe(true);
        expect(isAllowedSetting('notifyNewSignIn', 'off')).toBe(false);
    });
});

describe('settings schema accepts only valid notification preferences', () => {
    test.each([
        ['notifyBillDue', true], ['notifyLowBalance', false], ['notifyZeroBalance', true], ['notifyProjectedLow', false],
        ['notifyDaysAhead', 0], ['notifyDaysAhead', 30], ['notifyChannel', 'both'], ['notifyChannel', 'email'],
        ['notifyChannel', 'inApp'], ['notifyDelivery', 'perEvent'], ['notifyDelivery', 'digest'],
    ])('%s = %p is allowed', (key, value) => {
        expect(isAllowedSetting(key, value)).toBe(true);
    });

    test.each([
        ['notifyBillDue', 'true'], ['notifyDaysAhead', 31], ['notifyDaysAhead', -1], ['notifyDaysAhead', 1.5],
        ['notifyChannel', 'sms'], ['notifyDelivery', 'hourly'], ['notifyChannel', null],
    ])('%s = %p is refused', (key, value) => {
        expect(isAllowedSetting(key, value)).toBe(false);
    });
});

describe('accounts', () => {
    test('liabilities, retirement and archived accounts are never alerted on', () => {
        expect(NON_ALERTABLE_ACCOUNT_TYPES).toEqual(['Credit Card', 'Loan', 'Retirement']);
        expect(isAlertableAccount({ type: 'Checking' })).toBe(true);
        expect(isAlertableAccount({ type: 'Savings' })).toBe(true);
        expect(isAlertableAccount({ type: 'Other' })).toBe(true);
        for (const type of NON_ALERTABLE_ACCOUNT_TYPES) expect(isAlertableAccount({ type })).toBe(false);
        expect(isAlertableAccount({ type: 'Checking', archived: true })).toBe(false);
        expect(isAlertableAccount(null)).toBe(false);
    });

    test('getLowBalanceThreshold: a positive amount, else null', () => {
        expect(getLowBalanceThreshold({ lowBalanceThreshold: 250 })).toBe(250);
        expect(getLowBalanceThreshold({ lowBalanceThreshold: '75.5' })).toBe(75.5);
        for (const v of [null, undefined, 0, -5, 'abc', NaN, Infinity]) {
            expect(getLowBalanceThreshold({ lowBalanceThreshold: v })).toBeNull();
        }
        expect(getLowBalanceThreshold(null)).toBeNull();
    });

    test('sanitizeLowBalanceThreshold keeps a positive amount (2 dp) and nulls anything else', () => {
        expect(sanitizeLowBalanceThreshold(100)).toBe(100);
        expect(sanitizeLowBalanceThreshold('49.999')).toBe(50);
        expect(sanitizeLowBalanceThreshold(1e12)).toBe(1e12);
        for (const v of [null, undefined, '', 0, -1, 'x', NaN, Infinity, 1e12 + 1, {}]) {
            expect(sanitizeLowBalanceThreshold(v)).toBeNull();
        }
    });
});

describe('balances', () => {
    test('balance today counts this month\'s transactions dated today or earlier only', () => {
        const app = makeApp({
            debts: [debt({ dueDate: 10, minimumPayment: 100 }), debt({ id: 11, dueDate: 15, minimumPayment: 40 }), debt({ id: 12, dueDate: 16, minimumPayment: 999 })],
        });
        expect(computeBalanceToday(app, app.accounts[0], txsFor(app, 1), NOW)).toBe(860);
    });

    test('an override changes the balance', () => {
        const app = makeApp({
            debts: [debt({ dueDate: 10, minimumPayment: 100 })],
            ledgerAmountOverrides: { 'debt|10|1|2026-11-10': { amount: -300 } },
        });
        expect(computeBalanceToday(app, app.accounts[0], txsFor(app, 1), NOW)).toBe(700);
    });

    test('findProjectedBreach returns the first date at or below the limit inside the window', () => {
        const app = makeApp({ debts: [debt({ dueDate: 17, minimumPayment: 950 })] });
        const txs = txsFor(app, 1);
        expect(findProjectedBreach(app, app.accounts[0], txs, NOW, 3, 100)).toEqual({ date: '2026-11-17', balance: 50 });
        expect(findProjectedBreach(app, app.accounts[0], txs, NOW, 1, 100)).toBeNull();
        expect(findProjectedBreach(app, app.accounts[0], txs, NOW, 3, 10)).toBeNull();
        expect(findProjectedBreach(app, app.accounts[0], txs, NOW, 0, 100)).toBeNull();
    });

    test('findProjectedBreach with no threshold needs a balance below zero, not at zero', () => {
        const toZero = makeApp({ debts: [debt({ dueDate: 17, minimumPayment: 1000 })] });
        expect(findProjectedBreach(toZero, toZero.accounts[0], txsFor(toZero, 1), NOW, 3, null)).toBeNull();
        const below = makeApp({ debts: [debt({ dueDate: 17, minimumPayment: 1000.01 })] });
        expect(findProjectedBreach(below, below.accounts[0], txsFor(below, 1), NOW, 3, null)).toEqual({ date: '2026-11-17', balance: -0.01 });
        expect(findProjectedBreach(toZero, toZero.accounts[0], txsFor(toZero, 1), NOW, 3, 0)).toEqual({ date: '2026-11-17', balance: 0 });
    });
});

describe('bill alerts', () => {
    test('a bill due today and one due within the window; later ones are ignored', () => {
        const app = makeApp({ debts: [debt({ id: 10, dueDate: 15 }), debt({ id: 11, name: 'Car', dueDate: 18 }), debt({ id: 12, dueDate: 19 })] });
        const list = events(app);
        expect(ofType(list, 'billDueToday')).toEqual([{
            type: 'billDueToday',
            dedupeKey: 'billDueToday|debt|10|1|2026-11-15',
            episodeKey: null,
            params: { name: 'Visa', amount: 50, dueDate: '2026-11-15', daysUntil: 0, accountId: 1, accountName: 'Checking', sourceType: 'debt', sourceId: 10 },
        }]);
        const soon = ofType(list, 'billDueSoon');
        expect(soon.map(e => e.params.name)).toEqual(['Car']);
        expect(soon[0]).toMatchObject({ dedupeKey: 'billDueSoon|debt|11|1|2026-11-18', params: { daysUntil: 3, dueDate: '2026-11-18' } });
    });

    test('bills already due earlier this month are not alerted', () => {
        const app = makeApp({ debts: [debt({ dueDate: 14 })] });
        expect(ofType(events(app), 'billDueToday')).toEqual([]);
        expect(ofType(events(app), 'billDueSoon')).toEqual([]);
    });

    test('a Cleared occurrence is not alerted', () => {
        const app = makeApp({
            debts: [debt({ dueDate: 16 })],
            ledgerClearedTransactions: { 'debt|10|1|2026-11-16': { clearedAt: '2026-11-14' } },
        });
        expect(ofType(events(app), 'billDueSoon')).toEqual([]);
    });

    test('the window crosses into next month', () => {
        const now = new Date(2026, 10, 29, 9);
        const app = makeApp({ debts: [debt({ dueDate: 1 })] });
        const soon = ofType(events(app, DEFAULT_PREFS, now), 'billDueSoon');
        expect(soon.map(e => e.params.dueDate)).toEqual(['2026-12-01']);
        expect(soon[0].params.daysUntil).toBe(2);
    });

    test('recurring subscriptions alert; inflows and transfer legs do not', () => {
        const app = makeApp({
            accounts: [
                { id: 1, name: 'Checking', type: 'Checking', startingBalance: 5000 },
                { id: 2, name: 'Savings', type: 'Savings', startingBalance: 5000 },
            ],
            recurringTemplates: [
                { id: 20, name: 'Netflix', type: 'subscription', amount: 15, frequency: 'monthly', dayOfMonth: 16, accountId: 1 },
                { id: 21, name: 'Refund', type: 'reimbursement', amount: 30, frequency: 'monthly', dayOfMonth: 16, accountId: 1 },
                { id: 22, name: 'Side gig', type: 'income', amount: 300, frequency: 'monthly', dayOfMonth: 16, accountId: 1 },
                { id: 23, name: 'To savings', type: 'transfer', amount: 100, frequency: 'monthly', dayOfMonth: 16, accountId: 1, targetAccountId: 2 },
                { id: 24, name: 'Archived', type: 'subscription', amount: 9, frequency: 'monthly', dayOfMonth: 16, accountId: 1, archived: true },
            ],
        });
        const soon = ofType(events(app), 'billDueSoon');
        expect(soon.map(e => e.params.name)).toEqual(['Netflix']);
        expect(soon[0].params).toMatchObject({ amount: 15, sourceType: 'recurring', daysUntil: 1 });
    });

    test('a bill with no account is still alerted, with no account name', () => {
        const app = makeApp({ debts: [debt({ accountId: null, dueDate: 15 })] });
        const today = ofType(events(app), 'billDueToday');
        expect(today).toHaveLength(1);
        expect(today[0].params).toMatchObject({ accountId: null, accountName: null });
    });

    test('archived debts and legacy bills: archived skipped, bills alerted', () => {
        const app = makeApp({
            debts: [debt({ archived: true, dueDate: 15 })],
            bills: [{ id: 30, name: 'Rent', amount: 1200, dueDay: 16, accountId: 1 }],
        });
        const list = events(app);
        expect(ofType(list, 'billDueToday')).toEqual([]);
        expect(ofType(list, 'billDueSoon').map(e => e.params.name)).toEqual(['Rent']);
    });

    test('the alert carries the overridden amount', () => {
        const app = makeApp({
            debts: [debt({ dueDate: 16 })],
            ledgerAmountOverrides: { 'debt|10|1|2026-11-16': { amount: -75.5 } },
        });
        expect(ofType(events(app), 'billDueSoon')[0].params.amount).toBe(75.5);
    });

    test('0 days ahead alerts only on the due date; the switch turns bills off', () => {
        const app = makeApp({ debts: [debt({ id: 10, dueDate: 15 }), debt({ id: 11, dueDate: 16 })] });
        const zero = events(app, { ...DEFAULT_PREFS, daysAhead: 0 });
        expect(ofType(zero, 'billDueToday')).toHaveLength(1);
        expect(ofType(zero, 'billDueSoon')).toEqual([]);
        const off = events(app, { ...DEFAULT_PREFS, billDue: false });
        expect(off.filter(e => e.type.startsWith('billDue'))).toEqual([]);
    });

    test('a 401(k) loan payroll deduction is not a bill, an ordinary debt payment still is', () => {
        const app = makeApp({ debts: [{ id: 5, debtType: 'retirementLoan' }, { id: 6, debtType: 'creditCard' }] });
        expect(isBillTransaction(app, { type: 'debt', sourceId: 5, originalAmount: -100 })).toBe(false);
        expect(isBillTransaction(app, { type: 'debt', sourceId: 6, originalAmount: -100 })).toBe(true);
        expect(isBillTransaction(app, { type: 'bill', sourceId: 5, originalAmount: -100 })).toBe(true);
    });

    test('isBillTransaction', () => {
        const app = makeApp();
        expect(isBillTransaction(app, { type: 'debt', originalAmount: -1 })).toBe(true);
        expect(isBillTransaction(app, { type: 'bill', originalAmount: -1 })).toBe(true);
        expect(isBillTransaction(app, { type: 'recurring', originalAmount: -1 })).toBe(true);
        expect(isBillTransaction(app, { type: 'recurring', originalAmount: 5 })).toBe(false);
        expect(isBillTransaction(app, { type: 'recurring', originalAmount: -5, isTransferLeg: true })).toBe(false);
        for (const type of ['income', 'bonus', 'expense', 'transfer', 'manual', 'savings', 'interest']) {
            expect(isBillTransaction(app, { type, originalAmount: -5 })).toBe(false);
        }
    });
});

describe('balance alerts', () => {
    const acct = fields => ({ id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000, lowBalanceThreshold: null, ...fields });

    test('at or below the threshold (and above zero) raises lowBalance with an episode', () => {
        const app = makeApp({ accounts: [acct({ startingBalance: 200, lowBalanceThreshold: 200 })] });
        const { events: list, activeEpisodes } = computeNotificationEvents(app, NOW, DEFAULT_PREFS);
        expect(list).toEqual([{
            type: 'lowBalance',
            dedupeKey: 'lowBalance|1|2026-11-15',
            episodeKey: 'lowBalance|1',
            params: { accountId: 1, accountName: 'Checking', balance: 200, threshold: 200 },
        }]);
        expect(activeEpisodes).toEqual(['lowBalance|1']);
    });

    test('above the threshold: no alert and no open episode', () => {
        const app = makeApp({ accounts: [acct({ startingBalance: 200.01, lowBalanceThreshold: 200 })] });
        expect(computeNotificationEvents(app, NOW, DEFAULT_PREFS)).toEqual({ events: [], activeEpisodes: [] });
    });

    test('below zero (overdrawn) raises zeroBalance only, even with a threshold', () => {
        for (const startingBalance of [-0.01, -25]) {
            const app = makeApp({ accounts: [acct({ startingBalance, lowBalanceThreshold: 100 })] });
            const { events: list, activeEpisodes } = computeNotificationEvents(app, NOW, DEFAULT_PREFS);
            expect(list.map(e => e.type)).toEqual(['zeroBalance']);
            expect(list[0].params.balance).toBe(startingBalance);
            expect(activeEpisodes).toEqual(['zeroBalance|1']);
        }
    });

    test('exactly $0 is not overdrawn: no alert without a threshold', () => {
        const app = makeApp({ accounts: [acct({ startingBalance: 0 })] });
        expect(computeNotificationEvents(app, NOW, DEFAULT_PREFS)).toEqual({ events: [], activeEpisodes: [] });
    });

    test('exactly $0 with a threshold is a lowBalance alert, not zeroBalance', () => {
        const app = makeApp({ accounts: [acct({ startingBalance: 0, lowBalanceThreshold: 100 })] });
        expect(events(app).map(e => e.type)).toEqual(['lowBalance']);
    });

    test('a muted account raises no balance alert of any kind and opens no episode', () => {
        for (const fields of [
            { startingBalance: -50 },
            { startingBalance: 50, lowBalanceThreshold: 100 },
            { startingBalance: 500, lowBalanceThreshold: 100 },
        ]) {
            const app = makeApp({ accounts: [acct({ ...fields, muteBalanceAlerts: true })], debts: [debt({ dueDate: 17, minimumPayment: 450 })] });
            const result = computeNotificationEvents(app, NOW, DEFAULT_PREFS);
            expect(result.events.filter(e => e.type !== 'billDueSoon' && e.type !== 'billDueToday')).toEqual([]);
            expect(result.activeEpisodes).toEqual([]);
        }
    });

    test('muting keeps bill alerts for debts paid from the account', () => {
        const app = makeApp({ accounts: [acct({ startingBalance: -50, muteBalanceAlerts: true })], debts: [debt({ dueDate: 16 })] });
        expect(events(app).map(e => e.type)).toEqual(['billDueSoon']);
    });

    test('isAlertableAccount: muted is not alertable; unmuted (false or missing) is', () => {
        expect(isAlertableAccount({ type: 'Checking', muteBalanceAlerts: true })).toBe(false);
        expect(isAlertableAccount({ type: 'Checking', muteBalanceAlerts: false })).toBe(true);
        expect(isAlertableAccount({ type: 'Checking' })).toBe(true);
    });

    test('no threshold: only zero alerts', () => {
        const app = makeApp({ accounts: [acct({ startingBalance: 5 })] });
        expect(events(app)).toEqual([]);
    });

    test('liability, retirement and archived accounts never alert', () => {
        const app = makeApp({
            accounts: [
                acct({ id: 1, type: 'Credit Card', startingBalance: -500, lowBalanceThreshold: 100 }),
                acct({ id: 2, type: 'Loan', startingBalance: -9000 }),
                acct({ id: 3, type: 'Retirement', startingBalance: 0 }),
                acct({ id: 4, type: 'Checking', startingBalance: -1, archived: true }),
            ],
        });
        expect(computeNotificationEvents(app, NOW, DEFAULT_PREFS)).toEqual({ events: [], activeEpisodes: [] });
    });

    test('switched-off types raise nothing and leave no open episode', () => {
        const low = makeApp({ accounts: [acct({ startingBalance: 50, lowBalanceThreshold: 100 })] });
        expect(computeNotificationEvents(low, NOW, { ...DEFAULT_PREFS, lowBalance: false })).toEqual({ events: [], activeEpisodes: [] });
        const zero = makeApp({ accounts: [acct({ startingBalance: -1 })] });
        expect(computeNotificationEvents(zero, NOW, { ...DEFAULT_PREFS, zeroBalance: false })).toEqual({ events: [], activeEpisodes: [] });
    });

    test('projectedLow: fine today, reaches the threshold within the window', () => {
        const app = makeApp({
            accounts: [acct({ startingBalance: 500, lowBalanceThreshold: 100 })],
            debts: [debt({ dueDate: 17, minimumPayment: 450 })],
        });
        const projected = ofType(events(app), 'projectedLow');
        expect(projected).toEqual([{
            type: 'projectedLow',
            dedupeKey: 'projectedLow|1|2026-11-15',
            episodeKey: 'projectedLow|1',
            params: { accountId: 1, accountName: 'Checking', balance: 500, threshold: 100, projectedBalance: 50, date: '2026-11-17' },
        }]);
    });

    test('projectedLow without a threshold fires only below zero', () => {
        const app = makeApp({ accounts: [acct({ startingBalance: 40 })], debts: [debt({ dueDate: 16, minimumPayment: 50 })] });
        expect(ofType(events(app), 'projectedLow')[0].params).toMatchObject({ threshold: null, projectedBalance: -10, date: '2026-11-16' });
        const toZero = makeApp({ accounts: [acct({ startingBalance: 50 })], debts: [debt({ dueDate: 16, minimumPayment: 50 })] });
        expect(ofType(events(toZero), 'projectedLow')).toEqual([]);
    });

    test('projectedLow: not raised when already low, outside the window, at 0 days or switched off', () => {
        const alreadyLow = makeApp({ accounts: [acct({ startingBalance: 90, lowBalanceThreshold: 100 })], debts: [debt({ dueDate: 17, minimumPayment: 80 })] });
        expect(ofType(events(alreadyLow), 'projectedLow')).toEqual([]);
        const later = makeApp({ accounts: [acct({ startingBalance: 500, lowBalanceThreshold: 100 })], debts: [debt({ dueDate: 25, minimumPayment: 450 })] });
        expect(ofType(events(later), 'projectedLow')).toEqual([]);
        const soon = makeApp({ accounts: [acct({ startingBalance: 500, lowBalanceThreshold: 100 })], debts: [debt({ dueDate: 16, minimumPayment: 450 })] });
        expect(ofType(events(soon, { ...DEFAULT_PREFS, daysAhead: 0 }), 'projectedLow')).toEqual([]);
        expect(ofType(events(soon, { ...DEFAULT_PREFS, projectedLow: false }), 'projectedLow')).toEqual([]);
        expect(ofType(events(soon), 'projectedLow')).toHaveLength(1);
    });

    test('the default prefs come from app.settings', () => {
        const app = makeApp({
            accounts: [acct({ startingBalance: -1 })],
            settings: [{ key: 'notifyZeroBalance', value: false }],
        });
        expect(computeNotificationEvents(app, NOW).events).toEqual([]);
    });

    test('every event type is a known type', () => {
        const app = makeApp({
            accounts: [acct({ id: 1, startingBalance: 50, lowBalanceThreshold: 100 }), acct({ id: 2, startingBalance: -1 }), acct({ id: 3, startingBalance: 500, lowBalanceThreshold: 100 })],
            debts: [debt({ id: 10, accountId: 3, dueDate: 15 }), debt({ id: 11, accountId: 3, dueDate: 17, minimumPayment: 400 }),
                debt({ id: 12, accountId: 3, dueDate: 28, promoRate: 0, promoEndDate: '2026-12-31', interestRate: 24.99 }),
                debt({ id: 13, accountId: 3, dueDate: 28, accountBalance: 1920, creditLimit: 5000, statementDay: 18, balanceAsOf: '2026-11-15' })],
            sinkingFunds: [fund({ id: 30, monthlyAllocation: 200 })],
            recurringTemplates: [{ id: 40, name: 'Prime', type: 'subscription', category: 'Subscription', amount: 139, frequency: 'yearly', dayOfMonth: 25, startDate: '2025-11-25', accountId: 3 }],
        });
        const types = new Set(events(app).map(e => e.type));
        // backupStale (#582) comes from the server's backup status, not the user's data.
        const stale = { state: 'stale', newest: { modifiedAt: '2026-11-01T00:00:00.000Z' }, count: 1, maxAgeHours: 26 };
        for (const e of computeBackupEvents(stale, DEFAULT_PREFS, NOW).events) types.add(e.type);
        // monthlyReview (#938) goes out from the 2nd to the 7th, for last month.
        for (const e of computeNotificationEvents(app, new Date(2026, 11, 2, 12)).events) types.add(e.type);
        expect([...types].sort()).toEqual([...NOTIFICATION_TYPES].sort());
    });
});

// #873: a card that needs an extra payment before its statement closes.
describe('statementClosing', () => {
    // 30% of 5000 is 1500, so 420 more is needed; NOW is 2026-11-15.
    const card = (fields = {}) => debt({
        id: 30, name: 'Visa', dueDate: 28, minimumPayment: 0, interestRate: 0, accountBalance: 1920, creditLimit: 5000,
        statementDay: 20, balanceAsOf: '2026-11-15', ...fields,
    });
    const closing = (fields, prefs = DEFAULT_PREFS) => ofType(events(makeApp({ debts: [card(fields)] }), prefs, NOW), 'statementClosing');

    test('five days before the close: one event with the amount', () => {
        expect(closing()).toEqual([{
            type: 'statementClosing',
            dedupeKey: 'statementClosing|30|2026-11-20',
            episodeKey: null,
            params: { name: 'Visa', debtId: 30, closeDate: '2026-11-20', daysUntil: 5, amount: 420 },
        }]);
    });

    test('the window is the close itself to five days before', () => {
        expect(closing({ statementDay: 15 })[0].params.daysUntil).toBe(0);
        expect(closing({ statementDay: 21 })).toEqual([]);
        expect(closing({ statementDay: 14 })).toEqual([]);
    });

    test('nothing when a planned payment covers it, the card is fine, archived or has no day', () => {
        expect(closing({ dueDate: 18, paymentMethod: 'fixed', paymentAmount: 600 })).toEqual([]);
        expect(closing({ accountBalance: 1000 })).toEqual([]);
        expect(closing({ archived: true })).toEqual([]);
        expect(closing({ statementDay: null })).toEqual([]);
    });

    test('a nameless card has a null name, and the switch turns it off', () => {
        expect(closing({ name: '' })[0].params.name).toBeNull();
        const prefs = getNotificationPrefs([{ key: 'notifyStatementClosing', value: false }]);
        expect(prefs.statementClosing).toBe(false);
        expect(closing({}, prefs)).toEqual([]);
    });
});

// #681: a promotional APR ending within 60 days.
describe('promoEnding', () => {
    const promoDebt = (fields = {}) => debt({ id: 20, name: 'Store Card', dueDate: 28, interestRate: 26.99, promoRate: 0, promoEndDate: '2026-12-31', accountBalance: 1200, ...fields });
    const promoEvents = (app, prefs = DEFAULT_PREFS, now = NOW) => ofType(events(app, prefs, now), 'promoEnding');

    test('a promo ending within 60 days raises one event with its params', () => {
        const list = promoEvents(makeApp({ debts: [promoDebt()] }));
        expect(list).toEqual([{
            type: 'promoEnding',
            dedupeKey: 'promoEnding|20|2026-12-31',
            episodeKey: null,
            params: {
                name: 'Store Card', debtId: 20, promoEndDate: '2026-12-31', daysUntil: 46,
                promoRate: 0, regularRate: 26.99, balance: 1200, deferredInterest: false,
            },
        }]);
    });

    test('the 60-day window is inclusive at both ends', () => {
        expect(promoEvents(makeApp({ debts: [promoDebt({ promoEndDate: '2027-01-14' })] }))[0].params.daysUntil).toBe(60);
        expect(promoEvents(makeApp({ debts: [promoDebt({ promoEndDate: '2027-01-15' })] }))).toEqual([]);
        expect(promoEvents(makeApp({ debts: [promoDebt({ promoEndDate: '2026-11-15' })] }))[0].params.daysUntil).toBe(0);
        expect(promoEvents(makeApp({ debts: [promoDebt({ promoEndDate: '2026-11-14' })] }))).toEqual([]);
    });

    test('deferred interest, a missing name and a missing rate are carried', () => {
        const [e] = promoEvents(makeApp({ debts: [promoDebt({ deferredInterest: true, name: '', interestRate: undefined, accountBalance: 10.005 })] }));
        expect(e.params).toMatchObject({ deferredInterest: true, name: null, regularRate: 0, balance: 10.01 });
    });

    test('no event for archived, fixed-amount, paid-off or promo-less debts', () => {
        const app = makeApp({ debts: [
            promoDebt({ id: 21, archived: true }),
            promoDebt({ id: 22, debtType: 'fixedAmount' }),
            promoDebt({ id: 23, accountBalance: 0 }),
            promoDebt({ id: 24, accountBalance: undefined }),
            promoDebt({ id: 25, promoRate: null }),
            promoDebt({ id: 26, promoEndDate: null }),
        ] });
        expect(promoEvents(app)).toEqual([]);
    });

    test('the notifyPromoEnding setting turns it off', () => {
        const prefs = getNotificationPrefs([{ key: 'notifyPromoEnding', value: false }]);
        expect(prefs.promoEnding).toBe(false);
        expect(promoEvents(makeApp({ debts: [promoDebt()] }), prefs)).toEqual([]);
        expect(isAllowedSetting('notifyPromoEnding', true)).toBe(true);
        expect(isAllowedSetting('notifyPromoEnding', 'yes')).toBe(false);
    });

    test('no debts list at all is fine', () => {
        expect(promoEvents(makeApp({ debts: undefined }))).toEqual([]);
    });
});

// #701: a target-date sinking fund behind its planned pace, or past its date.
describe('subscriptionReminder (#939)', () => {
    const prime = (fields = {}) => ({
        id: 40, name: 'Prime', type: 'subscription', category: 'Subscription', amount: 139, frequency: 'yearly',
        dayOfMonth: 25, startDate: '2025-11-25', accountId: 1, ...fields,
    });
    const subEvents = (app, prefs = DEFAULT_PREFS) => ofType(events(app, prefs), 'subscriptionReminder');

    test('is a notification type', () => {
        expect(NOTIFICATION_TYPES).toContain('subscriptionReminder');
    });

    test('a yearly renewal 10 days out alerts once, keyed by its charge date', () => {
        expect(subEvents(makeApp({ recurringTemplates: [prime()] }))).toEqual([{
            type: 'subscriptionReminder',
            dedupeKey: 'subscriptionReminder|renewal|40|2026-11-25',
            episodeKey: null,
            params: { reason: 'renewal', templateId: 40, name: 'Prime', date: '2026-11-25', amount: 139, daysUntil: 10 },
        }]);
    });

    test('the preference turns it off', () => {
        const prefs = getNotificationPrefs([{ key: 'notifySubscriptionReminder', value: false }]);
        expect(prefs.subscriptionReminder).toBe(false);
        expect(subEvents(makeApp({ recurringTemplates: [prime()] }), prefs)).toEqual([]);
    });

    test('the setting is allowed', () => {
        expect(isAllowedSetting('notifySubscriptionReminder', false)).toBe(true);
    });
});

describe('sinkingBehind', () => {
    // NOW is 2026-11-15; the default fund targets 2027-05-15 (6 months left), 1800 to go = 300/mo.
    const sinkEvents = (app, prefs = DEFAULT_PREFS, now = NOW) => ofType(events(app, prefs, now), 'sinkingBehind');
    const withFund = (fields, prefs, now) => sinkEvents(makeApp({ sinkingFunds: [fund(fields)] }), prefs, now);

    test('a fund behind its planned pace raises one event with its params and episode key', () => {
        expect(withFund({})).toEqual([]);
        expect(withFund({ monthlyAllocation: 200 })).toEqual([{
            type: 'sinkingBehind',
            dedupeKey: 'sinkingBehind|30|2027-05-15|behind|2026-11-15',
            episodeKey: 'sinkingBehind|30|2027-05-15|behind',
            params: { name: 'Vacation', fundId: 30, kind: 'behind', targetDate: '2027-05-15', targetAmount: 3000, remaining: 1800, required: 300, planned: 200 },
        }]);
    });

    test('exactly 10% above the planned pace alerts (inclusive); just under does not', () => {
        expect(withFund({ monthlyAllocation: 272.73 })).toEqual([]);
        expect(withFund({ monthlyAllocation: 272.72 })).toHaveLength(1);
        // 1980 left over 6 months is 330 required against planned 300.
        expect(withFund({ currentAmount: 1020, monthlyAllocation: 300 })).toHaveLength(1);
        expect(withFund({ currentAmount: 1030, monthlyAllocation: 300 })).toEqual([]);
    });

    test('an on-pace, ahead or slightly behind fund never alerts', () => {
        expect(withFund({ currentAmount: 1100, monthlyAllocation: 300 })).toEqual([]);
        expect(withFund({ currentAmount: 2400, monthlyAllocation: 300 })).toEqual([]);
    });

    test('past its date with money missing raises a pastDue event, even with no planned pace', () => {
        const [e] = withFund({ targetDate: '2026-05-01', monthlyAllocation: 0 });
        expect(e.episodeKey).toBe('sinkingBehind|30|2026-05-01|pastDue');
        expect(e.params).toMatchObject({ kind: 'pastDue', remaining: 1800, targetDate: '2026-05-01' });
    });

    test('behind and pastDue are different episodes', () => {
        const behind = withFund({ monthlyAllocation: 200 })[0];
        const past = withFund({ monthlyAllocation: 200, targetDate: '2026-11-14' })[0];
        expect(behind.episodeKey).not.toBe(past.episodeKey);
    });

    test('no event for funded, archived, non-target-date, undated or planned-0 funds', () => {
        const app = makeApp({ sinkingFunds: [
            fund({ id: 31, currentAmount: 3000, monthlyAllocation: 200 }),
            fund({ id: 32, archived: true, monthlyAllocation: 200 }),
            fund({ id: 33, allocationMethod: 'fixed', monthlyAllocation: 200 }),
            fund({ id: 34, targetDate: null, monthlyAllocation: 200 }),
            fund({ id: 35, monthlyAllocation: 0 }),
            fund({ id: 36, monthlyAllocation: undefined }),
            fund({ id: 37, targetAmount: 0, currentAmount: 0, targetDate: '2026-05-01' }),
        ] });
        expect(sinkEvents(app)).toEqual([]);
        expect(sinkEvents(makeApp({ sinkingFunds: undefined }))).toEqual([]);
    });

    test('active episodes list the open ones, and nothing when the setting is off', () => {
        const app = makeApp({ sinkingFunds: [fund({ monthlyAllocation: 200 })] });
        expect(computeNotificationEvents(app, NOW, DEFAULT_PREFS).activeEpisodes).toContain('sinkingBehind|30|2027-05-15|behind');
        const prefs = getNotificationPrefs([{ key: 'notifySinkingBehind', value: false }]);
        expect(prefs.sinkingBehind).toBe(false);
        const off = computeNotificationEvents(app, NOW, prefs);
        expect(off.events).toEqual([]);
        expect(off.activeEpisodes).toEqual([]);
        expect(isAllowedSetting('notifySinkingBehind', true)).toBe(true);
        expect(isAllowedSetting('notifySinkingBehind', 'yes')).toBe(false);
    });
});

// #582 part B: the stale-backup alert, from the server's backup status.
describe('backupStale', () => {
    const NEWEST = '2026-11-13T02:00:00.000Z';
    const status = (state) => ({
        state,
        newest: state === 'missing' || state === 'notConfigured' ? null : { name: 'myfinances-x.dump', modifiedAt: NEWEST, sizeBytes: 10, ageMinutes: 3000 },
        count: state === 'missing' || state === 'notConfigured' ? 0 : 3,
        maxAgeHours: 26,
    });
    const hoursBefore = h => new Date(NOW.getTime() - h * 3600000);
    const UP_LONG = hoursBefore(27);
    const UP_SHORT = hoursBefore(2);
    const NONE = { events: [], activeEpisodes: [] };

    test('backupStale is a notification type, on by default and settable', () => {
        expect(NOTIFICATION_TYPES).toContain('backupStale');
        expect(DEFAULT_PREFS.backupStale).toBe(true);
        expect(getNotificationPrefs([{ key: 'notifyBackupStale', value: false }]).backupStale).toBe(false);
        expect(isAllowedSetting('notifyBackupStale', false)).toBe(true);
        expect(isAllowedSetting('notifyBackupStale', 'no')).toBe(false);
    });

    test('stale raises one event and an open episode', () => {
        const out = computeBackupEvents(status('stale'), DEFAULT_PREFS, NOW, UP_SHORT);
        expect(out.events).toEqual([{
            type: 'backupStale',
            episodeKey: 'backupStale',
            dedupeKey: 'backupStale|2026-11-13T02:00:00.000Z|2026-11-15',
            params: { state: 'stale', newestAt: NEWEST, maxAgeHours: 26 },
        }]);
        expect(out.activeEpisodes).toEqual(['backupStale']);
    });

    test('missing alerts once the server has been up longer than the limit', () => {
        const out = computeBackupEvents(status('missing'), DEFAULT_PREFS, NOW, UP_LONG);
        expect(out.events).toEqual([{
            type: 'backupStale',
            episodeKey: 'backupStale',
            dedupeKey: 'backupStale|none|2026-11-15',
            params: { state: 'missing', newestAt: null, maxAgeHours: 26 },
        }]);
        expect(out.activeEpisodes).toEqual(['backupStale']);
    });

    test('missing on a fresh server raises nothing (the first backup has not run yet)', () => {
        expect(computeBackupEvents(status('missing'), DEFAULT_PREFS, NOW, UP_SHORT)).toEqual(NONE);
    });

    test('missing with no start time known raises nothing', () => {
        expect(computeBackupEvents(status('missing'), DEFAULT_PREFS, NOW, undefined)).toEqual(NONE);
    });

    test('ok, notConfigured and no status raise nothing', () => {
        for (const s of [status('ok'), status('notConfigured'), null, undefined]) {
            expect(computeBackupEvents(s, DEFAULT_PREFS, NOW, UP_LONG)).toEqual(NONE);
        }
    });

    test('unavailable (the read failed) keeps an open episode open and raises nothing', () => {
        expect(computeBackupEvents({ state: 'unavailable' }, DEFAULT_PREFS, NOW, UP_LONG)).toEqual({ events: [], activeEpisodes: ['backupStale'] });
    });

    test('a second stale stretch on the same day gets its own key (a different newest backup)', () => {
        const first = computeBackupEvents(status('stale'), DEFAULT_PREFS, NOW, UP_LONG).events[0];
        const again = { ...status('stale'), newest: { ...status('stale').newest, modifiedAt: '2026-11-14T02:00:00.000Z' } };
        const second = computeBackupEvents(again, DEFAULT_PREFS, NOW, UP_LONG).events[0];
        expect(second.dedupeKey).not.toBe(first.dedupeKey);
        expect(second.episodeKey).toBe(first.episodeKey);
    });

    test('switched off: nothing, even when stale', () => {
        const prefs = { ...DEFAULT_PREFS, backupStale: false };
        expect(computeBackupEvents(status('stale'), prefs, NOW, UP_LONG)).toEqual(NONE);
    });
});
