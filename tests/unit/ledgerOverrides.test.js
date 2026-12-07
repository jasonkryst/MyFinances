jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgDelete: jest.fn(), pgPatch: jest.fn(), pgCreate: jest.fn() }));
jest.mock('../../src/ui.js', () => ({ showAlertModal: jest.fn(), confirmZeroAmountAllowed: jest.fn() }));
jest.mock('../../src/i18n.js', () => ({ t: jest.fn((key) => key) }));

const { pgPut, pgDelete } = require('../../src/postgresSync.js');
const { setLedgerAmountOverride, clearLedgerAmountOverride } = require('../../src/ledgerOverrides.js');

// Override keys are `type|id|accountId|date`, so they can contain `|` and other
// characters that are not valid in a URL path segment unencoded.
const PIPE_KEY = 'expense|42|acct-1|2026-01-31';

function makeApp(overrides = {}) {
    return {
        ledgerAmountOverrides: {},
        ...overrides,
    };
}

beforeEach(() => {
    pgPut.mockClear();
    pgDelete.mockClear();
});

describe('override API URLs encode the composite key', () => {
    test('setLedgerAmountOverride PUTs an encoded key', () => {
        const app = makeApp();
        setLedgerAmountOverride(app, PIPE_KEY, '-12.5');
        expect(pgPut).toHaveBeenCalledTimes(1);
        const [, path] = pgPut.mock.calls[0];
        expect(path).toBe(`/api/ledger-overrides/${encodeURIComponent(PIPE_KEY)}`);
        expect(path).not.toContain(PIPE_KEY);
        const sent = pgPut.mock.calls[0][2];
        expect(sent.overrideKey).toBe(PIPE_KEY);
    });

    test('clearLedgerAmountOverride DELETEs an encoded key', () => {
        const app = makeApp({ ledgerAmountOverrides: { [PIPE_KEY]: { amount: 1 } } });
        clearLedgerAmountOverride(app, PIPE_KEY);
        expect(pgDelete).toHaveBeenCalledTimes(1);
        const [, path] = pgDelete.mock.calls[0];
        expect(path).toBe(`/api/ledger-overrides/${encodeURIComponent(PIPE_KEY)}`);
        expect(path).not.toContain(PIPE_KEY);
    });
});

// #811: a posted row holds the actual amount, so an override edit follows it.
describe('an override edit keeps the posted row in step', () => {
    const { pgPatch } = require('../../src/postgresSync.js');
    const { whenPostedSettled } = require('../../src/postedSync.js');
    const KEY = 'bill|20|1|2026-11-15';
    const postedApp = () => makeApp({
        postedTransactions: [{ id: 7, accountId: 1, sourceType: 'bill', sourceId: 20, occurrenceDate: '2026-11-15', postedDate: '2026-11-15', amount: -1200, name: 'Rent', category: 'Housing' }]
    });

    beforeEach(() => pgPatch.mockClear());

    test('setting an override patches the row amount', async () => {
        const app = postedApp();
        setLedgerAmountOverride(app, KEY, '-1311.25', { originalAmount: -1200 });
        await whenPostedSettled(app);
        expect(app.postedTransactions[0].amount).toBe(-1311.25);
        expect(pgPatch).toHaveBeenCalledWith(app, '/api/posted-transactions/7', { amount: -1311.25 });
    });

    test('clearing the override puts the original amount back', async () => {
        const app = postedApp();
        setLedgerAmountOverride(app, KEY, '-1311.25', { originalAmount: -1200 });
        await whenPostedSettled(app);
        clearLedgerAmountOverride(app, KEY);
        await whenPostedSettled(app);
        expect(app.postedTransactions[0].amount).toBe(-1200);
    });

    test('an override on an unposted key, or an invalid amount, sends nothing', async () => {
        const app = makeApp();
        setLedgerAmountOverride(app, KEY, '-5');
        setLedgerAmountOverride(postedApp(), KEY, 'abc');
        await whenPostedSettled(app);
        expect(pgPatch).not.toHaveBeenCalled();
    });
});
