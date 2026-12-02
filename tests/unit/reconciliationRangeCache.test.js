// The Reconcile page asks getExpectedTransactionsInRange once per account for
// the same months. Inside a projection scope (renderReconciliationPage wraps
// its render in one) every month is built once, however many accounts ask, and
// the rows are the same as without the scope.
process.env.TZ = 'UTC';

jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgPatch: jest.fn(), pgDelete: jest.fn(), pgPost: jest.fn(), pgCreate: jest.fn() }));
jest.mock('../../src/ledger.js', () => ({ renderLedgerPage: jest.fn() }));
jest.mock('../../src/ui.js', () => ({ showAlertModal: jest.fn(), showReconSaveProgressModal: jest.fn() }));
jest.mock('../../src/accounts.js', () => ({ ACCOUNT_TYPE_ICONS: {} }));
jest.mock('../../src/balanceHistory.js', () => ({ recordBalanceHistory: jest.fn() }));

const { getExpectedTransactionsInRange } = require('../../src/reconciliation.js');
const { getProjectionBuildCount } = require('../../src/ledgerTransactions.js');
const { withProjectionCache } = require('../../src/projectionCache.js');

function makeApp() {
    return {
        accounts: [1, 2, 3].map(id => ({ id, name: `Acct ${id}`, type: 'Checking', startingBalance: 1000 })),
        debts: [], incomes: [], bonuses: [], expenses: [], transfers: [], manualTransactions: [],
        recurringTemplates: [], emergencyFunds: [], sinkingFunds: [], reconciliations: [],
        settings: [], ledgerAmountOverrides: {}, ledgerClearedTransactions: {},
        bills: [1, 2, 3].map(id => ({ id: 20 + id, name: `Rent ${id}`, amount: 900, dueDay: 1, accountId: id, category: 'Housing' }))
    };
}

test('three accounts over one range build each month once inside a scope', () => {
    const app = makeApp();
    const run = () => app.accounts.map(a => getExpectedTransactionsInRange(app, a.id, '2026-11-01', '2026-11-30'));

    const before = getProjectionBuildCount();
    const plain = run();
    const plainBuilds = getProjectionBuildCount() - before;

    const scopedStart = getProjectionBuildCount();
    const scoped = withProjectionCache(app, run);
    const scopedBuilds = getProjectionBuildCount() - scopedStart;

    expect(scoped).toEqual(plain);
    // Window = Oct, Nov, Dec: three months per account without a scope, three in all with one.
    expect(plainBuilds).toBe(9);
    expect(scopedBuilds).toBe(3);
});
