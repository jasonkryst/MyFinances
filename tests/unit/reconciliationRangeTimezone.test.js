/** @jest-environment ./tests/unit/tzWarsawEnvironment.js */
// The statement range must pick rows by their LOCAL calendar day. Ledger rows
// carry toISOString() of a local-midnight Date, so east of UTC a Dec 1 row
// reads "2026-11-30T23:00:00.000Z". The docblock above pins a UTC+ zone before any
// Date exists (the rest of the unit suite runs in UTC).

jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgPatch: jest.fn(), pgDelete: jest.fn(), pgPost: jest.fn(), pgCreate: jest.fn() }));
jest.mock('../../src/ledger.js', () => ({ renderLedgerPage: jest.fn() }));
jest.mock('../../src/ui.js', () => ({ showAlertModal: jest.fn(), showReconSaveProgressModal: jest.fn() }));
jest.mock('../../src/accounts.js', () => ({ ACCOUNT_TYPE_ICONS: {} }));
jest.mock('../../src/balanceHistory.js', () => ({ recordBalanceHistory: jest.fn() }));

const { getExpectedTransactionsInRange } = require('../../src/reconciliation.js');
const { selectClearedTransactions } = require('../../src/reconciliationExport.js');

function makeApp(extra = {}) {
    return {
        accounts: [{ id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000 }],
        debts: [], incomes: [], bonuses: [], expenses: [], transfers: [], manualTransactions: [],
        recurringTemplates: [], emergencyFunds: [], sinkingFunds: [], reconciliations: [],
        settings: [], ledgerAmountOverrides: {}, ledgerClearedTransactions: {},
        bills: [{ id: 20, name: 'Rent', amount: 900, dueDay: 1, accountId: 1, category: 'Housing' }],
        ...extra
    };
}

const localDay = v => {
    const d = new Date(v);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const days = rows => rows.map(r => localDay(r.date));

test('the suite really runs east of UTC', () => {
    expect(new Date(2026, 11, 1).getTimezoneOffset()).toBe(-60);
});

test('a Dec 1 row sits in the Dec 1-31 statement and not the Nov 1-30 one', () => {
    const app = makeApp();
    const dec = days(getExpectedTransactionsInRange(app, 1, '2026-12-01', '2026-12-31'));
    const nov = days(getExpectedTransactionsInRange(app, 1, '2026-11-01', '2026-11-30'));
    expect(dec).toEqual(['2026-12-01']);
    expect(nov).toEqual(['2026-11-01']);
});

test('a row posted Nov 30 (due Dec 1) belongs to the Nov statement only', () => {
    const app = makeApp({
        ledgerClearedTransactions: { 'bill|20|1|2026-12-01': { clearedAt: '2026-11-30T10:00:00.000Z', postedDate: '2026-11-30' } }
    });
    expect(days(getExpectedTransactionsInRange(app, 1, '2026-11-01', '2026-11-30'))).toEqual(['2026-11-01', '2026-11-30']);
    expect(days(getExpectedTransactionsInRange(app, 1, '2026-12-01', '2026-12-31'))).toEqual([]);
});

test('the export selector reads the same local day', () => {
    const rows = getExpectedTransactionsInRange(makeApp(), 1, '2026-12-01', '2026-12-31');
    const picked = selectClearedTransactions(rows, '2026-12-01', '2026-12-31', () => true, () => '');
    expect(picked.map(r => r.date)).toEqual(['2026-12-01']);
});
