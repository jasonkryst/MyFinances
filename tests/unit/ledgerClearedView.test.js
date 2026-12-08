/** @jest-environment node */
// Merged Cleared view (#812): legacy map keys plus posted rows.
import { getClearedKeys, getClearedMap } from '../../src/ledgerStateCore.js';

const row = (over = {}) => ({
    id: 1, sourceType: 'bill', sourceId: 5, accountId: 2,
    occurrenceDate: '2026-12-15', postedDate: '2026-12-15', clearedAt: '2026-12-16T10:00:00.000Z',
    amount: -100, ...over
});

describe('getClearedKeys', () => {
    test('map only', () => {
        const app = { ledgerClearedTransactions: { 'bill|5|2|2026-12-15': { clearedAt: 'x' } } };
        expect(getClearedKeys(app)).toEqual(['bill|5|2|2026-12-15']);
    });
    test('rows only', () => {
        expect(getClearedKeys({ postedTransactions: [row()] })).toEqual(['bill|5|2|2026-12-15']);
    });
    test('same key in both appears once', () => {
        const app = { ledgerClearedTransactions: { 'bill|5|2|2026-12-15': { clearedAt: 'x' } }, postedTransactions: [row()] };
        expect(getClearedKeys(app)).toEqual(['bill|5|2|2026-12-15']);
    });
    test('missing fields and malformed rows give nothing', () => {
        expect(getClearedKeys({})).toEqual([]);
        expect(getClearedKeys(undefined)).toEqual([]);
        expect(getClearedKeys({ postedTransactions: [null, row({ sourceId: null })] })).toEqual([]);
    });
    test('a key added to the map later is seen', () => {
        const app = { ledgerClearedTransactions: {}, postedTransactions: [row()] };
        expect(getClearedKeys(app)).toHaveLength(1);
        app.ledgerClearedTransactions['manual|9|2|2026-12-01'] = { clearedAt: 'y' };
        expect(getClearedKeys(app).sort()).toEqual(['bill|5|2|2026-12-15', 'manual|9|2|2026-12-01']);
    });
    test('a row added later is seen', () => {
        const app = { postedTransactions: [row()] };
        expect(getClearedKeys(app)).toHaveLength(1);
        app.postedTransactions.push(row({ id: 2, occurrenceDate: '2027-01-15' }));
        expect(getClearedKeys(app)).toHaveLength(2);
    });
});

describe('getClearedMap', () => {
    test('a row on its scheduled date has no postedDate', () => {
        expect(getClearedMap({ postedTransactions: [row()] })['bill|5|2|2026-12-15'])
            .toEqual({ clearedAt: '2026-12-16T10:00:00.000Z' });
    });
    test('a row posted on another day carries it', () => {
        const m = getClearedMap({ postedTransactions: [row({ postedDate: '2026-12-17' })] });
        expect(m['bill|5|2|2026-12-15']).toEqual({ clearedAt: '2026-12-16T10:00:00.000Z', postedDate: '2026-12-17' });
    });
    test('the legacy map wins when both exist', () => {
        const app = {
            ledgerClearedTransactions: { 'bill|5|2|2026-12-15': { clearedAt: 'legacy', postedDate: '2026-12-18' } },
            postedTransactions: [row()]
        };
        expect(getClearedMap(app)['bill|5|2|2026-12-15']).toEqual({ clearedAt: 'legacy', postedDate: '2026-12-18' });
    });
    test('empty app gives an empty object', () => {
        expect(getClearedMap({})).toEqual({});
    });
});
