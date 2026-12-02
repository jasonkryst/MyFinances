jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgDelete: jest.fn() }));

const { pgPut, pgDelete } = require('../../src/postgresSync.js');
const { setLedgerCleared, getPostedDate, isCleared } = require('../../src/ledgerCleared.js');
const { isValidPostedDate, sanitizePostedDate, POSTED_DATE_MAX_DRIFT_DAYS } = require('../../src/ledgerEffectiveDate.js');
const { sanitizeLedgerClearedTransactions } = require('../../src/sanitizers.js');

const KEY = 'income|7|3|2026-12-05';

beforeEach(() => {
    pgPut.mockClear();
    pgDelete.mockClear();
});

describe('setLedgerCleared with a posted date', () => {
    test('PUTs { clearedAt, postedDate } and stores both', () => {
        const app = { ledgerClearedTransactions: {} };
        setLedgerCleared(app, KEY, true, '2026-12-04');
        const body = pgPut.mock.calls[0][2];
        expect(body.postedDate).toBe('2026-12-04');
        expect(typeof body.clearedAt).toBe('string');
        expect(app.ledgerClearedTransactions[KEY]).toEqual(body);
        expect(getPostedDate(app, KEY)).toBe('2026-12-04');
    });

    test('omits postedDate when none is given', () => {
        const app = { ledgerClearedTransactions: {} };
        setLedgerCleared(app, KEY, true);
        expect('postedDate' in pgPut.mock.calls[0][2]).toBe(false);
        expect(getPostedDate(app, KEY)).toBeNull();
    });

    test('re-posting an already Cleared row keeps its original clearedAt', () => {
        const app = { ledgerClearedTransactions: { [KEY]: { clearedAt: '2026-12-01T09:00:00.000Z' } } };
        setLedgerCleared(app, KEY, true, '2026-12-04');
        expect(pgPut.mock.calls[0][2].clearedAt).toBe('2026-12-01T09:00:00.000Z');
        expect(getPostedDate(app, KEY)).toBe('2026-12-04');
    });

    test('getPostedDate is null for an uncleared or missing row', () => {
        const app = { ledgerClearedTransactions: {} };
        expect(getPostedDate(app, KEY)).toBeNull();
        expect(getPostedDate(app, '')).toBeNull();
        expect(getPostedDate({}, KEY)).toBeNull();
    });

    test('unticking deletes the entry and its posted date', () => {
        const app = { ledgerClearedTransactions: { [KEY]: { clearedAt: '2026-12-01T09:00:00.000Z', postedDate: '2026-12-04' } } };
        setLedgerCleared(app, KEY, false);
        expect(isCleared(app, KEY)).toBe(false);
        expect(getPostedDate(app, KEY)).toBeNull();
        expect(pgDelete).toHaveBeenCalledTimes(1);
    });
});

describe('isValidPostedDate', () => {
    test('accepts real dates within 14 days either side', () => {
        expect(POSTED_DATE_MAX_DRIFT_DAYS).toBe(14);
        expect(isValidPostedDate('2026-12-05', '2026-12-05')).toBe(true);
        expect(isValidPostedDate('2026-11-21', '2026-12-05')).toBe(true);
        expect(isValidPostedDate('2026-12-19', '2026-12-05')).toBe(true);
    });

    test('rejects out-of-range, impossible and malformed dates', () => {
        expect(isValidPostedDate('2026-11-20', '2026-12-05')).toBe(false);
        expect(isValidPostedDate('2026-12-20', '2026-12-05')).toBe(false);
        expect(isValidPostedDate('2026-02-30', '2026-02-28')).toBe(false);
        expect(isValidPostedDate('not-a-date', '2026-12-05')).toBe(false);
        expect(isValidPostedDate(null, '2026-12-05')).toBe(false);
        expect(isValidPostedDate('2026-12-05', 'abc')).toBe(false);
    });
});

describe('sanitizePostedDate and the Cleared import sanitizer', () => {
    test('a key that does not end in a date accepts any real date, no drift check', () => {
        expect(sanitizePostedDate('2026-01-15', 'manual|12|3|abc')).toBe('2026-01-15');
        expect(sanitizePostedDate('2026-02-30', 'manual|12|3|abc')).toBeNull();
    });

    test('a dated key applies the drift check', () => {
        expect(sanitizePostedDate('2026-12-04', KEY)).toBe('2026-12-04');
        expect(sanitizePostedDate('2026-12-25', KEY)).toBeNull();
    });

    test('keeps a valid postedDate and still requires clearedAt', () => {
        const out = sanitizeLedgerClearedTransactions({
            [KEY]: { clearedAt: '2026-12-04T10:00:00.000Z', postedDate: '2026-12-04' },
            'bill|1|2|2026-12-05': { postedDate: '2026-12-04' }
        });
        expect(out[KEY].postedDate).toBe('2026-12-04');
        expect(out['bill|1|2|2026-12-05']).toBeUndefined();
    });

    test('drops an invalid postedDate and leaves an old backup entry unchanged', () => {
        const out = sanitizeLedgerClearedTransactions({
            [KEY]: { clearedAt: '2026-12-04T10:00:00.000Z', postedDate: '2026-12-30' },
            'bill|1|2|2026-12-05': { clearedAt: '2026-12-04T10:00:00.000Z' }
        });
        expect(out[KEY]).toEqual({ clearedAt: '2026-12-04T10:00:00.000Z' });
        expect(Object.keys(out['bill|1|2|2026-12-05'])).toEqual(['clearedAt']);
    });
});
