// Cleared-to-posted converter (#811). Every Cleared key that matches a generated
// occurrence becomes a posted row; nothing about balances, rows or reports may
// change when those rows are added (the before/after snapshot).
process.env.TZ = 'UTC';
jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgPatch: jest.fn(), pgDelete: jest.fn(), pgPost: jest.fn(), pgCreate: jest.fn() }));

const { buildPostedRowsFromCleared } = require('../../src/postedBackfill.js');
const { buildProjectedAccountTransactions, getLedgerTransactionsForMonth } = require('../../src/ledgerTransactions.js');
const { computeAccountBalance } = require('../../src/accounts.js');
const { computeMonthCashFlowTotals } = require('../../src/reportsCashFlow.js');
const { isValidPostedTransaction, sanitizePostedTransaction } = require('../../src/sanitizers.js');
const { makePostedDateApp } = require('./fixtures/postedDateApp.js');

beforeEach(() => { jest.useFakeTimers().setSystemTime(new Date('2026-12-10T12:00:00')); });
afterEach(() => { jest.useRealTimers(); });

const simpleApp = (extra = {}) => ({
    accounts: [
        { id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000, interestRate: 0 },
        { id: 2, name: 'Savings', type: 'Savings', startingBalance: 5000, interestRate: 0 }
    ],
    bills: [{ id: 20, name: 'Rent', amount: 1200, dueDay: 15, accountId: 1, category: 'Housing' }],
    incomes: [{ id: 9, name: 'Pay', amount: 2000, frequency: 'monthly', firstPayDate: '2026-01-05', accountId: 1, category: 'Income', withholdingPercent: 20 }],
    debts: [], bonuses: [], expenses: [], transfers: [], manualTransactions: [],
    recurringTemplates: [], emergencyFunds: [], sinkingFunds: [], reconciliations: [],
    ledgerAmountOverrides: {}, ledgerClearedTransactions: {}, settings: [], postedTransactions: [],
    ...extra
});
const cleared = (at = '2026-11-16T10:00:00.000Z', extra = {}) => ({ clearedAt: at, ...extra });

describe('resolving Cleared keys', () => {
    test('a cleared bill becomes a row with the snapshot, amount and cleared time', () => {
        const app = simpleApp({ ledgerClearedTransactions: { 'bill|20|1|2026-11-15': cleared() } });
        const { rows, unresolved, skipped } = buildPostedRowsFromCleared(app);
        expect(unresolved).toEqual([]);
        expect(skipped).toBe(0);
        expect(rows).toEqual([expect.objectContaining({
            accountId: 1, sourceType: 'bill', sourceId: 20, occurrenceDate: '2026-11-15', postedDate: '2026-11-15',
            amount: -1200, name: 'Rent', category: 'Housing', clearedAt: '2026-11-16T10:00:00.000Z',
            transferGroupId: null, counterpartAccountId: null, autoPosted: false
        })]);
        expect(isValidPostedTransaction(sanitizePostedTransaction(rows[0], 1))).toBe(true);
    });

    test('an income row carries the net amount and a posted date moves postedDate', () => {
        const app = simpleApp({ ledgerClearedTransactions: { 'income|9|1|2026-11-05': cleared('2026-11-04T10:00:00.000Z', { postedDate: '2026-11-04' }) } });
        const [row] = buildPostedRowsFromCleared(app).rows;
        expect(row.amount).toBe(1600);
        expect(row.occurrenceDate).toBe('2026-11-05');
        expect(row.postedDate).toBe('2026-11-04');
    });

    test('an override amount wins over the template amount', () => {
        const app = simpleApp({
            ledgerClearedTransactions: { 'bill|20|1|2026-11-15': cleared() },
            ledgerAmountOverrides: { 'bill|20|1|2026-11-15': { amount: -1311.25 } }
        });
        expect(buildPostedRowsFromCleared(app).rows[0].amount).toBe(-1311.25);
    });

    test('a recurring transfer produces two legs with one group id and each other as counterpart', () => {
        const app = simpleApp({
            bills: [],
            recurringTemplates: [{
                id: 30, name: 'To savings', type: 'transfer', amount: 200, frequency: 'monthly', dayOfMonth: 7,
                accountId: 1, targetAccountId: 2, startDate: '2026-01-01', skippedMonths: [], paidMonths: [], category: 'Transfer'
            }],
            ledgerClearedTransactions: { 'recurring|30|1|2026-11-07': cleared(), 'recurring|30|2|2026-11-07': cleared() }
        });
        const { rows } = buildPostedRowsFromCleared(app);
        expect(rows).toHaveLength(2);
        const out = rows.find(r => r.accountId === 1);
        const into = rows.find(r => r.accountId === 2);
        expect(out.amount).toBe(-200);
        expect(into.amount).toBe(200);
        expect(out.transferGroupId).toBe('recurring:30:2026-11-07');
        expect(into.transferGroupId).toBe(out.transferGroupId);
        expect(out.counterpartAccountId).toBe(2);
        expect(into.counterpartAccountId).toBe(1);
    });

    test('a one-off transfer and an auto-contributing savings fund resolve', () => {
        const app = simpleApp({
            bills: [],
            transfers: [{ id: 5, fromAccountId: 1, toAccountId: 2, amount: 100, date: '2026-11-10' }],
            emergencyFunds: [{ id: 3, accountId: 2, autoContribute: true, monthlyContribution: 50, currentAmount: 0, targetAmount: 1000 }],
            ledgerClearedTransactions: { 'transfer|5|1|2026-11-10': cleared(), 'savings|3|2|2026-11-01': cleared() }
        });
        const { rows, unresolved } = buildPostedRowsFromCleared(app);
        expect(unresolved).toEqual([]);
        expect(rows.map(r => r.sourceType).sort()).toEqual(['savings', 'transfer']);
        expect(rows.find(r => r.sourceType === 'transfer').transferGroupId).toBe('transfer:5:2026-11-10');
        expect(rows.find(r => r.sourceType === 'savings').amount).toBe(-50);
    });

    test('manual, interest and malformed keys are skipped, not converted', () => {
        const app = simpleApp({
            ledgerClearedTransactions: {
                'manual|1|1|2026-11-03': cleared(), 'interest|1|1|2026-11-30': cleared(), 'garbage': cleared(),
                'bill|20|1|2026-11-15': cleared()
            }
        });
        const { rows, skipped, unresolved } = buildPostedRowsFromCleared(app);
        expect(rows).toHaveLength(1);
        expect(skipped).toBe(3);
        expect(unresolved).toEqual([]);
    });

    test('a key that already has a posted row is skipped (idempotent)', () => {
        const app = simpleApp({ ledgerClearedTransactions: { 'bill|20|1|2026-11-15': cleared() } });
        const first = buildPostedRowsFromCleared(app);
        app.postedTransactions = first.rows.map((r, i) => ({ ...r, id: i + 1 }));
        const second = buildPostedRowsFromCleared(app);
        expect(second.rows).toEqual([]);
        expect(second.skipped).toBe(1);
        expect(second.unresolved).toEqual([]);
    });

    test('orphans stay unresolved and are never converted or guessed', () => {
        const app = simpleApp({
            bills: [{ id: 20, name: 'Rent', amount: 1200, dueDay: 25, accountId: 1, category: 'Housing' }], // day edited since
            ledgerClearedTransactions: {
                'bill|20|1|2026-11-15': cleared(),   // the old day no longer generates
                'bill|99|1|2026-11-15': cleared(),   // deleted source
                'bill|20|__unlinked__|2026-11-25': cleared(), // no account
                'bill|20|1|2026-11-25': cleared()    // resolves
            }
        });
        const { rows, unresolved } = buildPostedRowsFromCleared(app);
        expect(rows.map(r => r.occurrenceDate)).toEqual(['2026-11-25']);
        expect(unresolved.sort()).toEqual(['bill|20|1|2026-11-15', 'bill|20|__unlinked__|2026-11-25', 'bill|99|1|2026-11-15']);
    });

    test('a bill due on the 31st resolves in the month it was generated in', () => {
        const app = simpleApp({
            bills: [{ id: 20, name: 'Rent', amount: 1200, dueDay: 31, accountId: 1, category: 'Housing' }],
            ledgerClearedTransactions: { 'bill|20|1|2026-03-03': cleared('2026-03-03T10:00:00.000Z') } // February's overflow
        });
        const { rows, unresolved } = buildPostedRowsFromCleared(app);
        expect(unresolved).toEqual([]);
        expect(rows).toHaveLength(1);
    });

    test('a zero-amount occurrence is skipped (the route would refuse it)', () => {
        const app = simpleApp({
            ledgerClearedTransactions: { 'bill|20|1|2026-11-15': cleared() },
            ledgerAmountOverrides: { 'bill|20|1|2026-11-15': { amount: 0 } }
        });
        const { rows, skipped } = buildPostedRowsFromCleared(app);
        expect(rows).toEqual([]);
        expect(skipped).toBe(1);
    });

    test('no Cleared history gives empty results', () => {
        expect(buildPostedRowsFromCleared(simpleApp())).toEqual({ rows: [], unresolved: [], skipped: 0 });
        expect(buildPostedRowsFromCleared({ accounts: [] })).toEqual({ rows: [], unresolved: [], skipped: 0 });
    });

    test('a key beyond the 240-month window is unresolved, the rest still convert', () => {
        const app = simpleApp({
            ledgerClearedTransactions: { 'bill|20|1|2026-11-15': cleared(), 'bill|20|1|2060-01-15': cleared() }
        });
        const { rows, unresolved } = buildPostedRowsFromCleared(app);
        expect(rows).toHaveLength(1);
        expect(unresolved).toEqual(['bill|20|1|2060-01-15']);
    });
});

// ── Before/after snapshot (acceptance) ────────────────────────────────────────

function seededApp(slip) {
    const app = makePostedDateApp({
        bonuses: [{ id: 60, name: 'Bonus', amount: 1000, date: '2026-10-15', accountId: 1, category: 'Bonus' }],
        transfers: [{ id: 5, fromAccountId: 1, toAccountId: 2, amount: 100, date: '2026-11-10' }],
        expenses: [{ id: 70, name: 'Trip', budgetAmount: 300, date: '2026-11-20', accountId: 1, category: 'Travel' }],
        emergencyFunds: [{ id: 3, accountId: 2, autoContribute: true, monthlyContribution: 50, currentAmount: 0, targetAmount: 5000 }],
        settings: slip ? [{ key: 'ledgerSlipLateItems', value: true }] : []
    });
    app.ledgerClearedTransactions = {};
    app.postedTransactions = [];
    // Deterministic selection: every second past occurrence between Sep and Dec 2026
    // is cleared; some get a posted date, some an override.
    const legacy = buildProjectedAccountTransactions(app, 2026, 8, 4);
    let n = 0;
    for (const acctId in legacy) {
        for (const tx of legacy[acctId].txs) {
            if (!tx.transactionId || tx.type === 'interest' || tx.type === 'reconciliation' || tx.type === 'manual') continue;
            if (tx.date >= new Date('2026-12-10T00:00:00')) continue;
            n++;
            if (n % 2 !== 0) continue;
            const entry = { clearedAt: '2026-12-01T10:00:00.000Z' };
            if (n % 4 === 0) entry.postedDate = new Date(tx.date.getTime() + 2 * 86400000).toISOString().slice(0, 10);
            app.ledgerClearedTransactions[tx.transactionId] = entry;
            if (n % 6 === 0) app.ledgerAmountOverrides[tx.transactionId] = { amount: tx.originalAmount - (tx.originalAmount < 0 ? 7 : -7) };
        }
    }
    return app;
}

function snapshot(app) {
    const months = [];
    for (let i = 0; i < 8; i++) months.push([2026 + Math.floor((8 + i) / 12), (8 + i) % 12]);
    return months.map(([y, m]) => ({
        y, m,
        balances: app.accounts.map(a => computeAccountBalance(app, a.id, y, m)),
        cashFlow: computeMonthCashFlowTotals(app, y, m),
        // Day, not time of day, and a stable order: a posted row sits at local
        // noon where a generated bill sits at midnight.
        rows: getLedgerTransactionsForMonth(app, y, m).sort((a, b) => `${a.transactionId}|${a.name}|${a.date}`.localeCompare(`${b.transactionId}|${b.name}|${b.date}`)).map(r => ({
            date: r.date.slice(0, 10), accountId: r.accountId, name: r.name, amount: r.amount, category: r.category, type: r.type,
            transactionId: r.transactionId, cleared: r.cleared, postedDate: r.postedDate, dueDate: r.dueDate,
            slipped: r.slipped, posted: r.posted, isTransferLeg: r.isTransferLeg, counterpartAccountId: r.counterpartAccountId
        }))
    }));
}

describe.each([['slip off', false], ['slip on', true]])('before/after snapshot (%s)', (_label, slip) => {
    test('adding the converted rows changes no balance, Ledger row or Cash Flow total', () => {
        const app = seededApp(slip);
        expect(Object.keys(app.ledgerClearedTransactions).length).toBeGreaterThan(10);
        const before = snapshot(app);
        const { rows, unresolved } = buildPostedRowsFromCleared(app);
        expect(unresolved).toEqual([]);
        expect(rows.length).toBe(Object.keys(app.ledgerClearedTransactions).length);
        app.postedTransactions = rows.map((r, i) => ({ ...r, id: i + 1 }));
        expect(snapshot(app)).toEqual(before);
    });

    test('and editing the templates afterwards leaves every converted row exactly as it was', () => {
        const app = seededApp(slip);
        const { rows } = buildPostedRowsFromCleared(app);
        app.postedTransactions = rows.map((r, i) => ({ ...r, id: i + 1 }));
        const converted = s => s.filter(x => x.m >= 8 && x.m <= 11 && x.y === 2026)
            .flatMap(x => x.rows.filter(r => r.cleared)).sort((a, b) => a.transactionId.localeCompare(b.transactionId));
        const before = converted(snapshot(app));
        expect(before.length).toBe(rows.length);
        app.bills.forEach(b => { b.amount += 50; b.dueDay += 3; });
        app.incomes.forEach(i => { i.amount += 100; });
        app.recurringTemplates.forEach(t => { t.amount += 25; });
        app.debts.forEach(d => { if (d.minimumPayment) d.minimumPayment += 10; });
        expect(converted(snapshot(app))).toEqual(before);
    });
});
