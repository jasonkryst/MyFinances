// Pure posted-row helpers (#811): keys, the index, the projection row and the
// transfer group id; plus how the Cleared lookups answer from a posted row.
import {
    POSTED_ROW_TYPES, postedKey, parseLedgerKey, getPostedIndex, postedRowToTx, transferGroupIdFor, otherTransferLegKey
} from '../../src/postedTransactions.js';
import { POSTED_SOURCE_TYPES } from '../../src/sanitizers.js';
import { isCleared, getClearedAt, getPostedDate, getEffectiveAmount } from '../../src/ledgerStateCore.js';
import { isTransferLegTx } from '../../src/utils.js';

const row = (o = {}) => ({
    id: 1, accountId: 2, sourceType: 'bill', sourceId: 7, occurrenceDate: '2026-03-31',
    postedDate: '2026-04-02', amount: -45.5, name: 'Rent', category: 'Housing',
    clearedAt: '2026-04-02T10:00:00.000Z', counterpartAccountId: null, ...o
});

describe('types and keys', () => {
    test('POSTED_ROW_TYPES equals POSTED_SOURCE_TYPES', () => {
        expect([...POSTED_ROW_TYPES].sort()).toEqual([...POSTED_SOURCE_TYPES].sort());
    });

    test('postedKey joins type, source, account and occurrence date', () => {
        expect(postedKey(row())).toBe('bill|7|2|2026-03-31');
    });

    test('parseLedgerKey splits a postable key', () => {
        expect(parseLedgerKey('bill|7|2|2026-03-31')).toEqual({ type: 'bill', sourceId: '7', accountId: '2', date: '2026-03-31' });
    });

    test.each([
        ['manual type', 'manual|1|2|2026-03-31'],
        ['interest type', 'interest|2|2|2026-03-31'],
        ['unknown type', 'mystery|1|2|2026-03-31'],
        ['three parts', 'bill|7|2'],
        ['five parts', 'bill|7|2|2026-03-31|x'],
        ['empty date', 'bill|7|2|'],
        ['date that is not a date', 'bill|7|2|not-a-date'],
        ['date with a time', 'bill|7|2|2026-03-31T10:00'],
        ['impossible date', 'bill|7|2|2026-02-30'],
        ['empty source', 'bill||2|2026-03-31'],
        ['not a string', 42]
    ])('parseLedgerKey rejects %s', (_label, key) => {
        expect(parseLedgerKey(key)).toBeNull();
    });
});

describe('otherTransferLegKey (#816 Mark both)', () => {
    test('the other leg swaps the account and keeps source and date', () => {
        expect(otherTransferLegKey('transfer|7|1|2026-06-10', 2)).toBe('transfer|7|2|2026-06-10');
    });
    test('only a one-off transfer key has another leg (negative)', () => {
        expect(otherTransferLegKey('recurring|7|1|2026-06-10', 2)).toBeNull();
        expect(otherTransferLegKey('bill|7|1|2026-06-10', 2)).toBeNull();
        expect(otherTransferLegKey('manual|7|1|2026-06-10', 2)).toBeNull();
    });
    test('a missing, equal or non-numeric counterpart gives no key (negative)', () => {
        expect(otherTransferLegKey('transfer|7|1|2026-06-10', null)).toBeNull();
        expect(otherTransferLegKey('transfer|7|1|2026-06-10', undefined)).toBeNull();
        expect(otherTransferLegKey('transfer|7|1|2026-06-10', 1)).toBeNull();
        expect(otherTransferLegKey('transfer|7|1|2026-06-10', 'x|y')).toBeNull();
    });
    test('a malformed key gives no key (negative)', () => {
        expect(otherTransferLegKey('transfer|7|1|not-a-date', 2)).toBeNull();
        expect(otherTransferLegKey(null, 2)).toBeNull();
    });
});

describe('getPostedIndex', () => {
    test('indexes by exact key and by source/account/month, sorted by date', () => {
        const app = { postedTransactions: [
            row({ id: 2, occurrenceDate: '2026-03-20' }),
            row({ id: 1, occurrenceDate: '2026-03-06' }),
            row({ id: 3, occurrenceDate: '2026-04-03' })
        ] };
        const { byKey, bySlot } = getPostedIndex(app);
        expect(byKey.get('bill|7|2|2026-03-06').id).toBe(1);
        expect(bySlot.get('bill|7|2|2026-03').map(r => r.id)).toEqual([1, 2]);
        expect(bySlot.get('bill|7|2|2026-04').map(r => r.id)).toEqual([3]);
    });

    test('is memoized for the same array and rebuilds when a row is added', () => {
        const app = { postedTransactions: [row()] };
        const first = getPostedIndex(app);
        expect(getPostedIndex(app)).toBe(first);
        app.postedTransactions.push(row({ id: 2, occurrenceDate: '2026-05-31' }));
        const second = getPostedIndex(app);
        expect(second).not.toBe(first);
        expect(second.byKey.size).toBe(2);
    });

    test('rebuilds after a row is removed and another pushed (same length, review finding)', () => {
        const a = row({ id: 1, occurrenceDate: '2026-03-06' });
        const b = row({ id: 2, occurrenceDate: '2026-04-06' });
        const c = row({ id: 3, occurrenceDate: '2026-05-06' });
        const app = { postedTransactions: [a, b] };
        expect(getPostedIndex(app).byKey.has('bill|7|2|2026-03-06')).toBe(true);
        app.postedTransactions.splice(0, 1);   // un-clear A (not the last row)
        app.postedTransactions.push(c);        // B's... C's create lands before any read
        const index = getPostedIndex(app);
        expect(index.byKey.has('bill|7|2|2026-03-06')).toBe(false);
        expect(index.byKey.has('bill|7|2|2026-05-06')).toBe(true);
        // removing the LAST row and pushing another also rebuilds
        app.postedTransactions.pop();
        app.postedTransactions.push(a);
        expect(getPostedIndex(app).byKey.has('bill|7|2|2026-05-06')).toBe(false);
        expect(getPostedIndex(app).byKey.has('bill|7|2|2026-03-06')).toBe(true);
    });

    test('rebuilds when the array is replaced, and a row with a null source has no identity', () => {
        const app = { postedTransactions: [row()] };
        const first = getPostedIndex(app);
        app.postedTransactions = [row({ id: 9, sourceId: null })];
        const next = getPostedIndex(app);
        expect(next).not.toBe(first);
        expect(next.byKey.size).toBe(0);
    });

    test('an app with no list or junk entries yields empty maps', () => {
        expect(getPostedIndex({}).byKey.size).toBe(0);
        expect(getPostedIndex({ postedTransactions: [null, undefined] }).byKey.size).toBe(0);
    });
});

describe('postedRowToTx', () => {
    test('a bill row becomes a projection row keyed like the legacy key', () => {
        const tx = postedRowToTx(row());
        expect(tx).toMatchObject({
            name: 'Rent', originalAmount: -45.5, type: 'bill', sourceId: 7, category: 'Housing',
            transactionId: 'bill|7|2|2026-03-31', postedRowId: 1
        });
        expect(tx.date.getFullYear()).toBe(2026);
        expect(tx.date.getMonth()).toBe(2);
        expect(tx.date.getDate()).toBe(31);
        expect(tx.isTransferLeg).toBeUndefined();
        expect(tx.counterpartAccountId).toBeUndefined();
    });

    test('a recurring transfer leg keeps isTransferLeg and the counterpart', () => {
        const tx = postedRowToTx(row({ sourceType: 'recurring', counterpartAccountId: 5 }));
        expect(tx.isTransferLeg).toBe(true);
        expect(tx.counterpartAccountId).toBe(5);
        expect(isTransferLegTx(tx)).toBe(true);
    });

    test('a one-off transfer row is a transfer by type, not by flag', () => {
        const tx = postedRowToTx(row({ sourceType: 'transfer', counterpartAccountId: 5 }));
        expect(tx.type).toBe('transfer');
        expect(tx.isTransferLeg).toBeUndefined();
        expect(tx.counterpartAccountId).toBe(5);
        expect(isTransferLegTx(tx)).toBe(true);
    });

    test('a recurring income row is not a transfer leg', () => {
        expect(isTransferLegTx(postedRowToTx(row({ sourceType: 'recurring', amount: 100 })))).toBe(false);
    });
});

describe('postedRowToTx autoPosted (#813)', () => {
    const base = { id: 3, accountId: 1, sourceType: 'bill', sourceId: 20, occurrenceDate: '2026-11-15', postedDate: '2026-11-15', amount: -1200, name: 'Rent', category: 'Housing' };
    test('an auto-posted row carries the flag, an ordinary row does not (negative)', () => {
        expect(postedRowToTx({ ...base, autoPosted: true }).autoPosted).toBe(true);
        expect(postedRowToTx({ ...base, autoPosted: false }).autoPosted).toBeUndefined();
        expect(postedRowToTx(base).autoPosted).toBeUndefined();
    });
});

describe('transferGroupIdFor', () => {
    test('both legs of one transfer share an id; a bill has none', () => {
        const out = { type: 'transfer', sourceId: 3, date: new Date(2026, 2, 5) };
        const into = { type: 'transfer', sourceId: 3, date: new Date(2026, 2, 5), counterpartAccountId: 1 };
        expect(transferGroupIdFor(out)).toBe('transfer:3:2026-03-05');
        expect(transferGroupIdFor(into)).toBe(transferGroupIdFor(out));
        expect(transferGroupIdFor({ type: 'recurring', isTransferLeg: true, sourceId: 8, date: new Date(2026, 2, 5) })).toBe('recurring:8:2026-03-05');
        expect(transferGroupIdFor({ type: 'bill', sourceId: 7, date: new Date(2026, 2, 5) })).toBeNull();
        expect(transferGroupIdFor(null)).toBeNull();
    });

    test('uses the scheduled date, not a moved effective date, and stays within 40 characters', () => {
        const tx = { type: 'transfer', sourceId: 999999999, scheduledDate: new Date(2026, 2, 5), date: new Date(2026, 2, 9) };
        expect(transferGroupIdFor(tx)).toBe('transfer:999999999:2026-03-05');
        expect(transferGroupIdFor(tx).length).toBeLessThanOrEqual(40);
    });

    test('accepts an ISO string date', () => {
        expect(transferGroupIdFor({ type: 'transfer', sourceId: 3, date: '2026-03-05T00:00:00.000Z' })).toBe('transfer:3:2026-03-05');
    });
});

describe('Cleared lookups answer from a posted row', () => {
    const KEY = 'bill|7|2|2026-03-31';

    test('a posted row alone makes the key Cleared, with its cleared time', () => {
        const app = { postedTransactions: [row()] };
        expect(isCleared(app, KEY)).toBe(true);
        expect(getClearedAt(app, KEY)).toBe('2026-04-02T10:00:00.000Z');
    });

    test('getPostedDate is the row\'s posted date only when it differs from the occurrence date', () => {
        expect(getPostedDate({ postedTransactions: [row()] }, KEY)).toBe('2026-04-02');
        expect(getPostedDate({ postedTransactions: [row({ postedDate: '2026-03-31' })] }, KEY)).toBeNull();
    });

    test('the Cleared map wins when both exist', () => {
        const app = {
            postedTransactions: [row()],
            ledgerClearedTransactions: { [KEY]: { clearedAt: '2026-04-09T00:00:00.000Z', postedDate: '2026-04-09' } }
        };
        expect(getClearedAt(app, KEY)).toBe('2026-04-09T00:00:00.000Z');
        expect(getPostedDate(app, KEY)).toBe('2026-04-09');
    });

    test('with no posted rows nothing changes, and an unrelated key stays uncleared', () => {
        expect(isCleared({}, KEY)).toBe(false);
        expect(isCleared({ postedTransactions: [row()] }, 'bill|7|2|2026-04-30')).toBe(false);
        expect(isCleared({ postedTransactions: [row()] }, '')).toBe(false);
        expect(getClearedAt({ postedTransactions: [row()] }, null)).toBeNull();
        expect(getPostedDate({}, KEY)).toBeNull();
    });
});

describe('getEffectiveAmount for a posted row', () => {
    test('uses the row amount and ignores an override entry for the key', () => {
        const app = { ledgerAmountOverrides: { 'bill|7|2|2026-03-31': { amount: -999 } } };
        const posted = { transactionId: 'bill|7|2|2026-03-31', originalAmount: -45.5, postedRowId: 1 };
        expect(getEffectiveAmount(app, posted)).toBe(-45.5);
    });

    test('an unposted row still honours the override', () => {
        const app = { ledgerAmountOverrides: { 'bill|7|2|2026-03-31': { amount: -60 } } };
        expect(getEffectiveAmount(app, { transactionId: 'bill|7|2|2026-03-31', originalAmount: -45.5 })).toBe(-60);
    });
});
