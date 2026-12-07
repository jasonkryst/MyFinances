// Posted transactions (#810, design 2026-12-07): sanitizer, validity rule and
// how sanitizeParsedState treats them on import.
import {
    POSTED_SOURCE_TYPES,
    sanitizePostedTransaction,
    isValidPostedTransaction,
    postedTransactionKey,
    sanitizeParsedState
} from '../../src/sanitizers.js';

const base = {
    id: 1, accountId: 2, sourceType: 'bill', sourceId: 7,
    occurrenceDate: '2026-03-31', postedDate: '2026-04-02', amount: -45.5,
    name: 'Rent', category: 'Housing', memo: '', clearedAt: '2026-04-02T10:00:00.000Z',
    transferGroupId: null, autoPosted: false, bankRef: null, counterpartAccountId: null
};
const clean = overrides => sanitizePostedTransaction({ ...base, ...overrides }, 99);

describe('sanitizePostedTransaction', () => {
    test('a valid record round-trips', () => {
        const tx = clean({});
        expect(tx).toMatchObject(base);
        expect(isValidPostedTransaction(tx)).toBe(true);
    });

    test('postedDate defaults to occurrenceDate when absent or invalid', () => {
        expect(clean({ postedDate: undefined }).postedDate).toBe('2026-03-31');
        expect(clean({ postedDate: '2026-02-30' }).postedDate).toBe('2026-03-31');
    });

    test('text is capped and autoPosted is a strict boolean', () => {
        expect(clean({ name: 'x'.repeat(101) }).name).toHaveLength(100);
        expect(clean({ category: 'c'.repeat(80) }).category).toHaveLength(40);
        expect(clean({ memo: 'm'.repeat(300) }).memo).toHaveLength(200);
        expect(clean({ bankRef: 'b'.repeat(150) }).bankRef).toHaveLength(100);
        expect(clean({ transferGroupId: 'g'.repeat(60) }).transferGroupId).toHaveLength(40);
        expect(clean({ autoPosted: 'yes' }).autoPosted).toBe(false);
        expect(clean({ autoPosted: true }).autoPosted).toBe(true);
    });

    test('counterpartAccountId round-trips as an integer, junk and absent become null (#811)', () => {
        expect(clean({ counterpartAccountId: 4 }).counterpartAccountId).toBe(4);
        expect(clean({ counterpartAccountId: 'abc' }).counterpartAccountId).toBeNull();
        expect(clean({ counterpartAccountId: undefined }).counterpartAccountId).toBeNull();
    });

    test('an empty category falls back to Other and a null sourceId stays null', () => {
        expect(clean({ category: '' }).category).toBe('Other');
        expect(clean({ sourceId: null }).sourceId).toBeNull();
    });

    test('uses the id fallback when the record has no id', () => {
        expect(sanitizePostedTransaction({ ...base, id: undefined }, 55).id).toBe(55);
    });
});

describe('isValidPostedTransaction', () => {
    test.each([
        ['zero amount', { amount: 0 }],
        ['NaN amount', { amount: 'abc' }],
        ['amount over the cap', { amount: 1e9 + 1 }],
        ['unknown source type', { sourceType: 'mystery' }],
        ['manual source type', { sourceType: 'manual' }],
        ['interest source type', { sourceType: 'interest' }],
        ['impossible occurrence date', { occurrenceDate: '2026-02-30' }],
        ['missing occurrence date', { occurrenceDate: undefined }],
        ['no account', { accountId: null }],
        ['empty name', { name: '' }]
    ])('rejects %s', (_label, overrides) => {
        expect(isValidPostedTransaction(clean(overrides))).toBe(false);
    });

    test('rejects null and undefined', () => {
        expect(isValidPostedTransaction(null)).toBe(false);
        expect(isValidPostedTransaction(undefined)).toBe(false);
    });

    test('every listed source type is valid', () => {
        expect(POSTED_SOURCE_TYPES).toEqual(['income', 'bonus', 'debt', 'bill', 'expense', 'transfer', 'recurring', 'savings']);
        for (const sourceType of POSTED_SOURCE_TYPES) {
            expect(isValidPostedTransaction(clean({ sourceType }))).toBe(true);
        }
    });
});

describe('postedTransactionKey', () => {
    test('joins type, source, account and occurrence date', () => {
        expect(postedTransactionKey(clean({}))).toBe('bill|7|2|2026-03-31');
    });
});

describe('sanitizeParsedState posted transactions', () => {
    const accounts = [{ id: 2, name: 'Checking', type: 'Checking', startingBalance: 0 }];

    test('an absent field yields an empty list', () => {
        expect(sanitizeParsedState({ accounts }).postedTransactions).toEqual([]);
    });

    test('a row for a missing account is dropped with a rejected warning', () => {
        const warnings = [];
        const state = sanitizeParsedState({
            accounts,
            postedTransactions: [{ ...base, id: 1 }, { ...base, id: 2, accountId: 99, sourceId: 8 }]
        }, warnings);
        expect(state.postedTransactions.map(p => p.id)).toEqual([1]);
        expect(warnings.some(w => w.recordType === 'Posted transaction' && w.kind === 'rejected')).toBe(true);
    });

    test('an invalid row is rejected with a warning and a good one is kept', () => {
        const warnings = [];
        const state = sanitizeParsedState({
            accounts,
            postedTransactions: [{ ...base, id: 1, amount: 0 }, { ...base, id: 2, sourceId: 9 }]
        }, warnings);
        expect(state.postedTransactions.map(p => p.id)).toEqual([2]);
        expect(warnings.some(w => w.kind === 'rejected')).toBe(true);
    });

    test('two rows with the same key keep the first and warn', () => {
        const warnings = [];
        const state = sanitizeParsedState({
            accounts,
            postedTransactions: [{ ...base, id: 1, amount: -10 }, { ...base, id: 2, amount: -20 }]
        }, warnings);
        expect(state.postedTransactions).toHaveLength(1);
        expect(state.postedTransactions[0].amount).toBe(-10);
        expect(warnings.some(w => w.recordType === 'Posted transaction' && /duplicate/i.test(w.reason))).toBe(true);
    });

    test('rows with a null sourceId are never treated as duplicates', () => {
        const state = sanitizeParsedState({
            accounts,
            postedTransactions: [{ ...base, id: 1, sourceId: null }, { ...base, id: 2, sourceId: null }]
        });
        expect(state.postedTransactions).toHaveLength(2);
    });
});
