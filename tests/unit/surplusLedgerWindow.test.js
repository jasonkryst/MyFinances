const { surplusWindowFromLedger } = require('../../src/ledgerStateCore.js');

// Months 1-3 mean the following year (2027): the window runs Dec 10, 2026 to Mar 10, 2027.
const d = (month, day) => new Date(month <= 3 ? 2027 : 2026, month - 1, day);
const TODAY = d(12, 10);
const END = d(3, 10);

// One account's Ledger rows, oldest to newest, with the running balance the Ledger
// computed for each (so overrides, slips and reconciliation snaps are already in them).
const rows = (...list) => list.map(([date, name, balance, type = 'expense']) => ({ date, name, balance, type }));

describe('surplusWindowFromLedger', () => {
    test('the current balance is the Ledger balance at the end of yesterday', () => {
        const r = rows([d(12, 5), 'Past Expense', 800], [d(12, 7), 'Past Pay', 1300, 'income'], [d(12, 20), 'Future Bill', 1200]);
        const w = surplusWindowFromLedger(r, 1000, TODAY, END);
        expect(w.currentBalance).toBe(1300);
        expect(w.windowTxs.map(t => [t.name, t.amount])).toEqual([['Future Bill', -100]]);
    });

    test('a row dated today is still ahead: it belongs to the window, not the current balance', () => {
        const r = rows([d(12, 7), 'Past Pay', 1500, 'income'], [d(12, 10), 'Today Bill', 1400]);
        const w = surplusWindowFromLedger(r, 1000, TODAY, END);
        expect(w.currentBalance).toBe(1500);
        expect(w.windowTxs).toHaveLength(1);
        expect(w.windowTxs[0]).toMatchObject({ name: 'Today Bill', amount: -100 });
    });

    test('with no row before today it starts from the stored balance', () => {
        const r = rows([d(12, 12), 'First Bill', 900]);
        const w = surplusWindowFromLedger(r, 1000, TODAY, END);
        expect(w.currentBalance).toBe(1000);
        expect(w.windowTxs[0].amount).toBe(-100);
        expect(surplusWindowFromLedger([], 1000, TODAY, END)).toEqual({ currentBalance: 1000, windowTxs: [] });
        expect(surplusWindowFromLedger([], undefined, TODAY, END).currentBalance).toBe(0);
    });

    test('amounts are balance changes, so an override or a reconciliation snap is honoured', () => {
        // Planned -100 but overridden to -150; then a statement snap from 1050 to 2000.
        const r = rows([d(12, 5), 'Pay', 1500, 'income'], [d(12, 20), 'Overridden Bill', 1350], [d(12, 22), 'Balance Reconciliation', 2000, 'reconciliation']);
        const w = surplusWindowFromLedger(r, 1000, TODAY, END);
        expect(w.windowTxs.map(t => t.amount)).toEqual([-150, 650]);
    });

    test('same-day rows are walked in order and rows outside the window are left out', () => {
        const r = rows([d(12, 20), 'A', 900], [d(12, 20), 'B', 1400, 'income'], [d(3, 11), 'Too Late', 1300], [new Date(2027, 3, 1), 'Way Too Late', 1200]);
        const w = surplusWindowFromLedger(r, 1000, TODAY, END);
        expect(w.windowTxs.map(t => [t.name, t.amount])).toEqual([['A', -100], ['B', 500]]);
        expect(w.windowTxs.every(t => t.date <= END)).toBe(true);
    });

    test('rows may arrive newest first (as getLedgerTransactions returns them): the Ledger\'s _seq restores the order', () => {
        // Computed in the order A (900), B (1400); the same day, handed over reversed.
        const r = [
            { date: d(12, 20), name: 'B', balance: 1400, type: 'income', _seq: 11 },
            { date: d(12, 20), name: 'A', balance: 900, type: 'expense', _seq: 10 },
            { date: d(12, 7), name: 'Past Pay', balance: 1300, type: 'income', _seq: 9 },
            { date: d(12, 5), name: 'Past Expense', balance: 800, type: 'expense', _seq: 8 },
        ];
        const w = surplusWindowFromLedger(r, 1000, TODAY, END);
        expect(w.currentBalance).toBe(1300);
        expect(w.windowTxs.map(t => [t.name, t.amount])).toEqual([['A', -400], ['B', 500]]);
    });

    test('the window includes both of its ends: a row exactly at today and at the end date', () => {
        const r = rows([TODAY, 'At Today', 900], [END, 'At End', 1000, 'income']);
        const w = surplusWindowFromLedger(r, 1000, TODAY, END);
        expect(w.windowTxs.map(t => t.name)).toEqual(['At Today', 'At End']);
    });

    test('dates may be the ISO strings the Ledger outputs', () => {
        const r = [
            { date: new Date(2026, 11, 20, 12).toISOString(), name: 'Bill', balance: 900, type: 'expense', _seq: 2 },
            { date: new Date(2026, 11, 7, 12).toISOString(), name: 'Pay', balance: 1500, type: 'income', _seq: 1 },
        ];
        const w = surplusWindowFromLedger(r, 1000, TODAY, END);
        expect(w.currentBalance).toBe(1500);
        expect(w.windowTxs).toHaveLength(1);
        expect(w.windowTxs[0].date).toBeInstanceOf(Date);
        expect(w.windowTxs[0].amount).toBe(-600);
    });

    test('rollover and zero-change rows are not transactions', () => {
        const r = rows([d(1, 1), 'Balance Rollover', 1000, 'rollover'], [d(1, 5), 'Visible', 900], [d(1, 6), 'Balance Reconciliation', 900, 'reconciliation']);
        const w = surplusWindowFromLedger(r, 1000, TODAY, END);
        expect(w.windowTxs.map(t => t.name)).toEqual(['Visible']);
    });

    test('cents are rounded so float dust does not leak into totals', () => {
        const r = rows([d(12, 12), 'Penny', 1000.1], [d(12, 13), 'Penny2', 1000.3]);
        const w = surplusWindowFromLedger(r, 1000, TODAY, END);
        expect(w.windowTxs.map(t => t.amount)).toEqual([0.1, 0.2]);
    });
});
