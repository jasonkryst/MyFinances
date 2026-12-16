// #854: future months stop a debt's minimum payment once the payoff schedule
// says the balance is gone (the last payment is partial).
process.env.TZ = 'UTC';
jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgPatch: jest.fn(), pgDelete: jest.fn(), pgPost: jest.fn(), pgCreate: jest.fn() }));

const { buildProjectedAccountTransactions } = require('../../src/projectionCore.js');
const { getEffectiveAmount } = require('../../src/ledgerStateCore.js');
const { getPayoffScheduleBuildCount } = require('../../src/debtPayoffSchedule.js');

const NOW = new Date('2026-12-10T12:00:00');

const debt = (o = {}) => ({
    id: 1, name: 'Card', accountBalance: 300, minimumPayment: 75, dueDate: 15, interestRate: 0,
    balanceAsOf: '2026-12-10', accountId: 1, ...o
});
const makeApp = (debts, extra = {}) => ({
    accounts: [{ id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000, interestRate: 0 }],
    bills: [], incomes: [], debts, bonuses: [], expenses: [], transfers: [], manualTransactions: [],
    recurringTemplates: [], emergencyFunds: [], sinkingFunds: [], reconciliations: [],
    ledgerAmountOverrides: {}, ledgerClearedTransactions: {}, settings: [], postedTransactions: [],
    ...extra
});
const rows = (app, start = [2026, 11], count = 6) =>
    buildProjectedAccountTransactions(app, start[0], start[1], count, NOW)[1].txs
        .filter(t => t.type === 'debt')
        .map(t => [t.date.getFullYear() * 100 + t.date.getMonth() + 1, t.originalAmount]);

describe('debt payments in the projection stop at payoff', () => {
    test('stops after payoff', () => {
        expect(rows(makeApp([debt()]))).toEqual([[202612, -75], [202701, -75], [202702, -75], [202703, -75]]);
    });

    test('partial last payment', () => {
        const r = rows(makeApp([debt({ interestRate: 12 })]));
        expect(r).toEqual([[202612, -75], [202701, -75], [202702, -75], [202703, -75], [202704, -5.15]]);
    });

    test('never pays off keeps the minimum', () => {
        const r = rows(makeApp([debt({ accountBalance: 10000, minimumPayment: 150, interestRate: 24 })]));
        expect(r).toHaveLength(6);
        expect(r.every(([, amt]) => amt === -150)).toBe(true);
    });

    test('a debt with no due date or minimum still emits nothing', () => {
        expect(rows(makeApp([debt({ dueDate: null })]))).toEqual([]);
        expect(rows(makeApp([debt({ minimumPayment: 0 })]))).toEqual([]);
    });

    test('stale updatedAt fallback anchors the balance in the past', () => {
        const d = debt({ accountBalance: 375, updatedAt: '2026-08-10' }); // 5 payments, Aug to Dec
        delete d.balanceAsOf;
        const r = rows(makeApp([d]), [2026, 7], 8);
        expect(r.filter(([k]) => k >= 202608 && k <= 202612)).toEqual([[202608, -75], [202609, -75], [202610, -75], [202611, -75], [202612, -75]]);
        expect(r.filter(([k]) => k >= 202701)).toEqual([]);
    });

    test('one schedule per debt per build', () => {
        const app = makeApp([debt({ id: 1 }), debt({ id: 2, name: 'B' }), debt({ id: 3, name: 'C' })]);
        const before = getPayoffScheduleBuildCount();
        buildProjectedAccountTransactions(app, 2026, 11, 24, NOW);
        expect(getPayoffScheduleBuildCount() - before).toBe(3);
    });

    test('a posted debt row after the projected payoff is still emitted', () => {
        const postedRow = {
            id: 7, accountId: 1, sourceType: 'debt', sourceId: 1, occurrenceDate: '2027-04-15', postedDate: '2027-04-15',
            amount: -75, name: 'Card', category: 'Card', clearedAt: '2027-04-15T10:00:00.000Z', counterpartAccountId: null
        };
        const r = rows(makeApp([debt()], { postedTransactions: [postedRow] }));
        expect(r).toEqual([[202612, -75], [202701, -75], [202702, -75], [202703, -75], [202704, -75]]);
    });

    test('a statement debt projects its usual amount every month, with no balance or minimum', () => {
        const r = rows(makeApp([debt({ accountBalance: 0, minimumPayment: 0, paymentMethod: 'statement', paymentAmount: 800 })]), [2026, 11], 24);
        expect(r).toHaveLength(24);
        expect(r.every(([, amt]) => amt === -800)).toBe(true);
    });

    describe('a recorded statement (#874)', () => {
        const recorded = (statementBalance) => debt({ paymentMethod: 'statement', paymentAmount: 800, statementDay: 20, statementClosedOn: '2026-12-20', statementBalance });
        test('replaces that one payment', () => {
            expect(rows(makeApp([recorded(812.4)]), [2026, 11], 3)).toEqual([[202612, -800], [202701, -812.4], [202702, -800]]);
        });
        test('of $0 leaves no payment that month', () => {
            expect(rows(makeApp([recorded(0)]), [2026, 11], 3)).toEqual([[202612, -800], [202702, -800]]);
        });
        test('of $0 keeps a payment edited in the Ledger', () => {
            const app = makeApp([recorded(0)], { ledgerAmountOverrides: { 'debt|1|1|2027-01-15': { amount: -200 } } });
            const tx = buildProjectedAccountTransactions(app, 2026, 11, 3, NOW)[1].txs.find(t => t.transactionId === 'debt|1|1|2027-01-15');
            expect(tx && getEffectiveAmount(app, tx)).toBe(-200);
        });
        test('does not replace an amount edited in the Ledger', () => {
            const app = makeApp([recorded(812.4)], { ledgerAmountOverrides: { 'debt|1|1|2027-01-15': { amount: -500 } } });
            const tx = buildProjectedAccountTransactions(app, 2026, 11, 3, NOW)[1].txs.find(t => t.transactionId === 'debt|1|1|2027-01-15');
            expect([tx.originalAmount, getEffectiveAmount(app, tx)]).toEqual([-812.4, -500]);
        });
    });

    test('a fixed debt projects its amount until payoff', () => {
        expect(rows(makeApp([debt({ paymentMethod: 'fixed', paymentAmount: 200 })]))).toEqual([[202612, -200], [202701, -100]]);
    });

    test('the minimum method projects exactly what a debt without one does', () => {
        const plain = rows(makeApp([debt({ interestRate: 12 })]));
        expect(rows(makeApp([debt({ interestRate: 12, paymentMethod: 'minimum', paymentAmount: null })]))).toEqual(plain);
    });
});
