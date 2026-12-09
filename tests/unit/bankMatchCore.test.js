// Bank CSV import (#269, #814): matching and fingerprint inputs.
import {
    normalizeDescription, withOccurrenceNumbers, fingerprintInput, matchBankRows, MATCH_TOLERANCE_DAYS, DIGEST_PATTERN, descriptionDigest
} from '../../src/bankMatchCore.js';

describe('normalizeDescription', () => {
    test('folds case, spaces and the field separator', () => {
        expect(normalizeDescription('  ACME   Corp | Pay ')).toBe('acme corp pay');
        expect(normalizeDescription('ＡＢＣ')).toBe('abc');
        expect(normalizeDescription(null)).toBe('');
        expect(normalizeDescription(undefined)).toBe('');
        expect(normalizeDescription(42)).toBe('42');
    });
});

describe('withOccurrenceNumbers', () => {
    test('numbers identical rows in file order and leaves others at 0', () => {
        const rows = [
            { date: '2026-12-01', cents: -450, description: 'Coffee' },
            { date: '2026-12-01', cents: -450, description: 'coffee ' },
            { date: '2026-12-01', cents: -450, description: 'Coffee' },
            { date: '2026-12-02', cents: -450, description: 'Coffee' },
            { date: '2026-12-01', cents: -451, description: 'Coffee' },
            { date: '2026-12-01', cents: -450, description: 'Tea' }
        ];
        expect(withOccurrenceNumbers(rows).map(r => r.n)).toEqual([0, 1, 2, 0, 0, 0]);
    });
    test('keeps the other fields and tolerates bad input', () => {
        expect(withOccurrenceNumbers([{ date: 'd', cents: 1, description: 'x', line: 4 }])).toEqual([
            { date: 'd', cents: 1, description: 'x', line: 4, n: 0 }
        ]);
        expect(withOccurrenceNumbers(null)).toEqual([]);
    });
    test('the same file gives the same numbers each time', () => {
        const rows = [{ date: 'd', cents: 1, description: 'x' }, { date: 'd', cents: 1, description: 'x' }];
        expect(withOccurrenceNumbers(rows)).toEqual(withOccurrenceNumbers(rows));
    });
});

describe('fingerprintInput', () => {
    const digest = 'a'.repeat(32);
    test('joins account, date, cents, digest and number', () => {
        expect(fingerprintInput(7, { date: '2026-12-01', cents: -450, digest, n: 1 }))
            .toBe(`7|2026-12-01|-450|${digest}|1`);
    });
    test('a missing occurrence number is 0', () => {
        expect(fingerprintInput(7, { date: 'd', cents: 5, digest })).toBe(`7|d|5|${digest}|0`);
    });
    test('differs by account, date, amount, digest and number', () => {
        const row = { date: '2026-12-01', cents: 1, digest, n: 0 };
        const base = fingerprintInput(1, row);
        expect(fingerprintInput(2, row)).not.toBe(base);
        expect(fingerprintInput(1, { ...row, date: '2026-12-02' })).not.toBe(base);
        expect(fingerprintInput(1, { ...row, cents: 2 })).not.toBe(base);
        expect(fingerprintInput(1, { ...row, digest: 'b'.repeat(32) })).not.toBe(base);
        expect(fingerprintInput(1, { ...row, n: 1 })).not.toBe(base);
    });
});

describe('DIGEST_PATTERN', () => {
    test('accepts exactly 32 lower-case hex characters', () => {
        expect(DIGEST_PATTERN.test('0123456789abcdef0123456789abcdef')).toBe(true);
        expect(DIGEST_PATTERN.test('0123456789abcdef0123456789abcde')).toBe(false);
        expect(DIGEST_PATTERN.test('0123456789abcdef0123456789abcdef0')).toBe(false);
        expect(DIGEST_PATTERN.test('0123456789ABCDEF0123456789ABCDEF')).toBe(false);
        expect(DIGEST_PATTERN.test('0123456789abcdef0123456789abcdeg')).toBe(false);
        expect(DIGEST_PATTERN.test('x0123456789abcdef0123456789abcdef')).toBe(false);
        expect(DIGEST_PATTERN.test('')).toBe(false);
    });
});

describe('matchBankRows', () => {
    const occ = (key, date, cents) => ({ key, date, cents });

    test('the tolerance is three days', () => {
        expect(MATCH_TOLERANCE_DAYS).toBe(3);
    });
    test('an exact date and amount matches', () => {
        expect(matchBankRows([{ id: 'r1', date: '2026-12-10', cents: -5000 }], [occ('a', '2026-12-10', -5000)]))
            .toEqual([{ id: 'r1', status: 'matched', key: 'a' }]);
    });
    test('three days either side matches, four does not', () => {
        const o = [occ('a', '2026-12-10', -5000)];
        const at = date => matchBankRows([{ id: 'r', date, cents: -5000 }], o)[0].status;
        expect(at('2026-12-07')).toBe('matched');
        expect(at('2026-12-13')).toBe('matched');
        expect(at('2026-12-06')).toBe('none');
        expect(at('2026-12-14')).toBe('none');
    });
    test('the amount must be exact, to the cent and in sign', () => {
        const o = [occ('a', '2026-12-10', -5000)];
        const at = cents => matchBankRows([{ id: 'r', date: '2026-12-10', cents }], o)[0].status;
        expect(at(-5001)).toBe('none');
        expect(at(-4999)).toBe('none');
        expect(at(5000)).toBe('none');
        expect(at(-5000)).toBe('matched');
    });
    test('two occurrences that fit one row make it ambiguous and list both', () => {
        const out = matchBankRows([{ id: 'r', date: '2026-12-10', cents: -5000 }],
            [occ('a', '2026-12-09', -5000), occ('b', '2026-12-11', -5000)]);
        expect(out).toEqual([{ id: 'r', status: 'ambiguous', candidates: ['a', 'b'] }]);
    });
    test('two rows wanting one occurrence are both ambiguous', () => {
        const out = matchBankRows([
            { id: 'r1', date: '2026-12-10', cents: -5000 },
            { id: 'r2', date: '2026-12-11', cents: -5000 }
        ], [occ('a', '2026-12-10', -5000)]);
        expect(out).toEqual([
            { id: 'r1', status: 'ambiguous', candidates: ['a'] },
            { id: 'r2', status: 'ambiguous', candidates: ['a'] }
        ]);
    });
    test('two rows with their own occurrence each match', () => {
        const out = matchBankRows([
            { id: 'r1', date: '2026-12-10', cents: -5000 },
            { id: 'r2', date: '2026-12-10', cents: -7000 }
        ], [occ('a', '2026-12-10', -5000), occ('b', '2026-12-10', -7000)]);
        expect(out.map(r => r.status)).toEqual(['matched', 'matched']);
        expect(out.map(r => r.key)).toEqual(['a', 'b']);
    });
    test('a row that fits nothing is none, whatever its neighbours do', () => {
        const out = matchBankRows([
            { id: 'r1', date: '2026-12-10', cents: -1 },
            { id: 'r2', date: '2026-12-10', cents: -5000 }
        ], [occ('a', '2026-12-10', -5000)]);
        expect(out).toEqual([{ id: 'r1', status: 'none' }, { id: 'r2', status: 'matched', key: 'a' }]);
    });
    test('an occurrence already posted is simply not offered, so its row is none', () => {
        expect(matchBankRows([{ id: 'r', date: '2026-12-10', cents: -5000 }], [])).toEqual([{ id: 'r', status: 'none' }]);
    });
    test('a custom tolerance is honoured, including zero', () => {
        const o = [occ('a', '2026-12-10', -5000)];
        const row = [{ id: 'r', date: '2026-12-11', cents: -5000 }];
        expect(matchBankRows(row, o, 0)[0].status).toBe('none');
        expect(matchBankRows(row, o, 1)[0].status).toBe('matched');
    });
    test('month and year boundaries count calendar days', () => {
        expect(matchBankRows([{ id: 'r', date: '2027-01-02', cents: 1 }], [occ('a', '2026-12-30', 1)])[0].status).toBe('matched');
        expect(matchBankRows([{ id: 'r', date: '2027-01-03', cents: 1 }], [occ('a', '2026-12-30', 1)])[0].status).toBe('none');
        expect(matchBankRows([{ id: 'r', date: '2028-03-01', cents: 1 }], [occ('a', '2028-02-27', 1)])[0].status).toBe('matched');
    });
    test('malformed dates never match and bad input gives no results', () => {
        expect(matchBankRows([{ id: 'r', date: 'nope', cents: 1 }], [occ('a', '2026-12-10', 1)])[0].status).toBe('none');
        expect(matchBankRows([{ id: 'r', date: '2026-12-10', cents: 1 }], [occ('a', 'bad', 1)])[0].status).toBe('none');
        expect(matchBankRows([{ id: 'r', date: null, cents: 1 }], [occ('a', '2026-12-10', 1)])[0].status).toBe('none');
        expect(matchBankRows(null, null)).toEqual([]);
        expect(matchBankRows([{ id: 'r', date: '2026-12-10', cents: 1 }], null)[0].status).toBe('none');
    });
});

describe('descriptionDigest', () => {
    const { webcrypto } = require('crypto');
    const subtle = webcrypto.subtle;

    test('is 32 lower-case hex characters, the first half of the SHA-256 of the normalised text', async () => {
        const out = await descriptionDigest('  ACME   Corp ', subtle);
        expect(out).toMatch(DIGEST_PATTERN);
        const full = Buffer.from(await subtle.digest('SHA-256', new TextEncoder().encode('acme corp'))).toString('hex');
        expect(out).toBe(full.slice(0, 32));
    });
    test('the same words in any case or spacing give the same digest, different words do not', async () => {
        expect(await descriptionDigest('Coffee  Shop', subtle)).toBe(await descriptionDigest('coffee shop', subtle));
        expect(await descriptionDigest('Coffee Shop', subtle)).not.toBe(await descriptionDigest('Tea Shop', subtle));
    });
    test('an empty or missing description still has a digest', async () => {
        expect(await descriptionDigest('', subtle)).toMatch(DIGEST_PATTERN);
        expect(await descriptionDigest(null, subtle)).toBe(await descriptionDigest('', subtle));
    });
    test('without a SubtleCrypto it rejects instead of sending the text', async () => {
        await expect(descriptionDigest('x', null)).rejects.toThrow('crypto-unavailable');
    });
    test('uses the global crypto.subtle by default', async () => {
        expect(await descriptionDigest('x')).toMatch(DIGEST_PATTERN);
    });
});
