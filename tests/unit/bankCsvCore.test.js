// Bank CSV import (#269): parsing and normalisation.
import {
    detectDelimiter, parseCsv, parseBankDate, guessDateFormat, parseBankAmount, mapBankRows,
    BANK_IMPORT_MAX_ROWS, BANK_IMPORT_MAX_BYTES, DATE_FORMATS,
    sanitizeBankImportProfile, mappingToProfile, profileToMapping, MAX_SKIP_LINES, guessColumns
} from '../../src/bankCsvCore.js';

describe('limits', () => {
    test('are the documented ones', () => {
        expect(BANK_IMPORT_MAX_BYTES).toBe(5 * 1024 * 1024);
        expect(BANK_IMPORT_MAX_ROWS).toBe(5000);
        expect(DATE_FORMATS).toEqual(['iso', 'mdy', 'dmy']);
    });
});

describe('detectDelimiter', () => {
    test('picks the most frequent candidate in the first line', () => {
        expect(detectDelimiter('a,b,c\n1;2;3;4;5')).toBe(',');
        expect(detectDelimiter('a;b;c\n1,2,3')).toBe(';');
        expect(detectDelimiter('a\tb\tc')).toBe('\t');
        expect(detectDelimiter('a|b|c')).toBe('|');
    });
    test('ignores delimiters inside quotes and skips leading blank lines and the BOM', () => {
        expect(detectDelimiter('﻿\n\n"a,b,c,d";x;y')).toBe(';');
    });
    test('falls back to a comma', () => {
        expect(detectDelimiter('single')).toBe(',');
        expect(detectDelimiter('')).toBe(',');
        expect(detectDelimiter(null)).toBe(',');
    });
    test('stops at the end of the first line', () => {
        expect(detectDelimiter('a,b\n;;;;;;')).toBe(',');
    });
});

describe('parseCsv', () => {
    test('splits fields and rows on LF, CRLF and CR', () => {
        expect(parseCsv('a,b\n1,2\r\n3,4\r5,6').rows).toEqual([['a', 'b'], ['1', '2'], ['3', '4'], ['5', '6']]);
    });
    test('quoted fields keep delimiters, line breaks and doubled quotes', () => {
        expect(parseCsv('"a,b","line1\nline2","say ""hi"""\n').rows).toEqual([['a,b', 'line1\nline2', 'say "hi"']]);
    });
    test('strips a BOM and skips blank lines', () => {
        expect(parseCsv('﻿a,b\n\n\n1,2\n').rows).toEqual([['a', 'b'], ['1', '2']]);
    });
    test('keeps empty fields and ragged rows', () => {
        expect(parseCsv('a,,c\n1\n,').rows).toEqual([['a', '', 'c'], ['1'], ['', '']]);
    });
    test('a quoted empty field is a row, not a blank line', () => {
        expect(parseCsv('""\n').rows).toEqual([['']]);
    });
    test('a quote in the middle of a field is literal', () => {
        expect(parseCsv('ab"c,d').rows).toEqual([['ab"c', 'd']]);
    });
    test('uses the given delimiter', () => {
        expect(parseCsv('a;b,c\n1;2', ';').rows).toEqual([['a', 'b,c'], ['1', '2']]);
    });
    test('an unterminated quote is an error', () => {
        expect(parseCsv('a,"b\nc')).toEqual({ error: 'unterminated-quote' });
    });
    test('empty and nullish input give no rows', () => {
        expect(parseCsv('').rows).toEqual([]);
        expect(parseCsv(null).rows).toEqual([]);
    });
    test('a last line without a newline is kept', () => {
        expect(parseCsv('a,b').rows).toEqual([['a', 'b']]);
        expect(parseCsv('a,b\n1,"2"').rows).toEqual([['a', 'b'], ['1', '2']]);
    });
});

describe('parseBankDate', () => {
    test('iso', () => {
        expect(parseBankDate('2026-12-09', 'iso')).toBe('2026-12-09');
        expect(parseBankDate('2026/1/5', 'iso')).toBe('2026-01-05');
        expect(parseBankDate('2026.12.09', 'iso')).toBe('2026-12-09');
        expect(parseBankDate('2026-12-09T10:00:00Z', 'iso')).toBe('2026-12-09');
        expect(parseBankDate(' 2026-12-09 ', 'iso')).toBe('2026-12-09');
        expect(parseBankDate('12/09/2026', 'iso')).toBeNull();
    });
    test('month first and day first', () => {
        expect(parseBankDate('12/09/2026', 'mdy')).toBe('2026-12-09');
        expect(parseBankDate('12/09/2026', 'dmy')).toBe('2026-09-12');
        expect(parseBankDate('3-4-26', 'mdy')).toBe('2026-03-04');
        expect(parseBankDate('13.04.2026', 'dmy')).toBe('2026-04-13');
        expect(parseBankDate('13/04/2026', 'mdy')).toBeNull();
    });
    test('rejects impossible dates, bad formats and out-of-range years', () => {
        expect(parseBankDate('2026-02-30', 'iso')).toBeNull();
        expect(parseBankDate('02/29/2025', 'mdy')).toBeNull();
        expect(parseBankDate('02/29/2028', 'mdy')).toBe('2028-02-29');
        expect(parseBankDate('2026-13-01', 'iso')).toBeNull();
        expect(parseBankDate('1899-01-01', 'iso')).toBeNull();
        expect(parseBankDate('2101-01-01', 'iso')).toBeNull();
        expect(parseBankDate('2026-00-10', 'iso')).toBeNull();
        expect(parseBankDate('2026-01-00', 'iso')).toBeNull();
        expect(parseBankDate('hello', 'mdy')).toBeNull();
        expect(parseBankDate('', 'iso')).toBeNull();
        expect(parseBankDate(null, 'iso')).toBeNull();
        expect(parseBankDate('2026-12-09', 'bogus')).toBeNull();
    });
});

describe('guessDateFormat', () => {
    test('iso when every sample is year-first', () => {
        expect(guessDateFormat(['2026-12-09', '2026-01-02'])).toBe('iso');
    });
    test('a part above 12 settles the order', () => {
        expect(guessDateFormat(['12/13/2026', '01/02/2026'])).toBe('mdy');
        expect(guessDateFormat(['13/12/2026', '01/02/2026'])).toBe('dmy');
    });
    test('both orders fitting every sample is ambiguous', () => {
        expect(guessDateFormat(['01/02/2026', '03/04/2026'])).toBe('ambiguous');
    });
    test('conflicting samples fit neither', () => {
        expect(guessDateFormat(['13/01/2026', '01/13/2026'])).toBeNull();
        expect(guessDateFormat(['nope'])).toBeNull();
    });
    test('a few unreadable values are ignored, many are not', () => {
        expect(guessDateFormat(['2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', 'Total'])).toBe('iso');
        expect(guessDateFormat(['2026-12-09', 'Total', 'Balance', 'Footer'])).toBeNull();
        expect(guessDateFormat(['2026-12-09', 'Total', '2026-12-10'])).toBe('iso');
        expect(guessDateFormat(['13/12/2026', 'x', '01/02/2026', '14/03/2026', '15/03/2026', '16/03/2026'])).toBe('dmy');
        expect(guessDateFormat(['words', 'more words'])).toBeNull();
    });
    test('blank and missing samples are ignored', () => {
        expect(guessDateFormat(['', null, '2026-12-09'])).toBe('iso');
        expect(guessDateFormat([])).toBeNull();
        expect(guessDateFormat(['', ' '])).toBeNull();
        expect(guessDateFormat(undefined)).toBeNull();
    });
});

describe('parseBankAmount', () => {
    test('plain, signed and symbol-prefixed amounts', () => {
        expect(parseBankAmount('12.34')).toBe(1234);
        expect(parseBankAmount('-12.34')).toBe(-1234);
        expect(parseBankAmount('+12.34')).toBe(1234);
        expect(parseBankAmount('$12.34')).toBe(1234);
        expect(parseBankAmount('-$12.34')).toBe(-1234);
        expect(parseBankAmount('$ 12.34')).toBe(1234);
        expect(parseBankAmount('€5')).toBe(500);
        expect(parseBankAmount('£0.07')).toBe(7);
        expect(parseBankAmount('12.5')).toBe(1250);
        expect(parseBankAmount('12')).toBe(1200);
        expect(parseBankAmount('.5')).toBe(50);
        expect(parseBankAmount('0.00')).toBe(0);
        expect(parseBankAmount('12.34 USD')).toBe(1234);
    });
    test('parentheses and a trailing minus are negative, and cancel a leading minus', () => {
        expect(parseBankAmount('(12.34)')).toBe(-1234);
        expect(parseBankAmount('12.34-')).toBe(-1234);
        expect(parseBankAmount('-12.34-')).toBe(1234);
        expect(parseBankAmount('(-12.34)')).toBe(1234);
        expect(parseBankAmount('($1,234.50)')).toBe(-123450);
    });
    test('thousands separators in either style', () => {
        expect(parseBankAmount('1,234.56')).toBe(123456);
        expect(parseBankAmount('1.234,56')).toBe(123456);
        expect(parseBankAmount('1,234,567.89')).toBe(123456789);
        expect(parseBankAmount('1.234.567,89')).toBe(123456789);
        expect(parseBankAmount('1,234')).toBe(123400);
        expect(parseBankAmount('1,234,567')).toBe(123456700);
        expect(parseBankAmount('1.234.567')).toBe(123456700);
        expect(parseBankAmount('12,34')).toBe(1234);
        expect(parseBankAmount('12,3')).toBe(1230);
        expect(parseBankAmount('1 234.56')).toBe(123456);
    });
    test('refuses what it cannot read exactly', () => {
        expect(parseBankAmount('1.234')).toBeNull();
        expect(parseBankAmount('12.345')).toBeNull();
        expect(parseBankAmount('1,23,456')).toBeNull();
        expect(parseBankAmount('12,34,56.78')).toBeNull();
        expect(parseBankAmount('1.2.3,45')).toBeNull();
        expect(parseBankAmount('1,2,3.45')).toBeNull();
        expect(parseBankAmount('1,234.5.6')).toBeNull();
        expect(parseBankAmount('12.')).toBeNull();
        expect(parseBankAmount('abc')).toBeNull();
        expect(parseBankAmount('12abc')).toBeNull();
        expect(parseBankAmount('--5')).toBeNull();
        expect(parseBankAmount('.')).toBeNull();
        expect(parseBankAmount(',')).toBeNull();
        expect(parseBankAmount('$')).toBeNull();
        expect(parseBankAmount('')).toBeNull();
        expect(parseBankAmount('   ')).toBeNull();
        expect(parseBankAmount(null)).toBeNull();
        expect(parseBankAmount(undefined)).toBeNull();
        expect(parseBankAmount('()')).toBeNull();
    });
    test('refuses an amount too large to hold exactly', () => {
        expect(parseBankAmount('99999999999999999999')).toBeNull();
    });
});

describe('mapBankRows', () => {
    const header = ['Date', 'Description', 'Amount'];
    const base = { dateCol: 0, descCol: 1, amountCol: 2, dateFormat: 'iso' };

    test('maps rows after the header with 1-based file line numbers', () => {
        const out = mapBankRows([header, ['2026-12-01', 'Coffee', '-4.50'], ['2026-12-02', 'Pay', '1,000.00']], base);
        expect(out).toEqual({
            rows: [
                { line: 2, date: '2026-12-01', cents: -450, description: 'Coffee' },
                { line: 3, date: '2026-12-02', cents: 100000, description: 'Pay' }
            ],
            errors: [], tooMany: false
        });
    });
    test('skipLines skips extra leading lines before the header', () => {
        const out = mapBankRows([['Bank export'], header, ['2026-12-01', 'x', '1']], { ...base, skipLines: 1 });
        expect(out.rows).toEqual([{ line: 3, date: '2026-12-01', cents: 100, description: 'x' }]);
    });
    test('hasHeader false keeps the first line', () => {
        const out = mapBankRows([['2026-12-01', 'x', '1']], { ...base, hasHeader: false });
        expect(out.rows).toHaveLength(1);
        expect(out.rows[0].line).toBe(1);
    });
    test('invertSign flips every amount', () => {
        const out = mapBankRows([header, ['2026-12-01', 'Charge', '25.00'], ['2026-12-02', 'Payment', '-100.00']],
            { ...base, invertSign: true });
        expect(out.rows.map(r => r.cents)).toEqual([-2500, 10000]);
    });
    test('separate debit and credit columns', () => {
        const mapping = { dateCol: 0, descCol: 1, debitCol: 2, creditCol: 3, dateFormat: 'iso' };
        const out = mapBankRows([['d', 'n', 'dr', 'cr'],
            ['2026-12-01', 'Rent', '900.00', ''],
            ['2026-12-02', 'Pay', '', '2,000.00'],
            ['2026-12-03', 'Odd', '-5.00', ''],
            ['2026-12-04', 'Both', '1.00', '2.00'],
            ['2026-12-05', 'Neither', '', ' '],
            ['2026-12-06', 'Bad', 'x', '']], mapping);
        expect(out.rows.map(r => [r.description, r.cents])).toEqual([['Rent', -90000], ['Pay', 200000], ['Odd', -500]]);
        expect(out.errors).toEqual([
            { line: 5, reason: 'both-amounts' }, { line: 6, reason: 'amount' }, { line: 7, reason: 'amount' }
        ]);
    });
    test('a bad credit amount is an amount error', () => {
        const mapping = { dateCol: 0, debitCol: 2, creditCol: 3, dateFormat: 'iso' };
        const out = mapBankRows([['h'], ['2026-12-01', '', '', 'zz']], mapping);
        expect(out.errors).toEqual([{ line: 2, reason: 'amount' }]);
    });
    test('unreadable dates and amounts are listed, not imported', () => {
        const out = mapBankRows([header, ['bad', 'x', '1'], ['2026-12-01', 'y', 'oops'], ['2026-12-02', 'ok', '2']], base);
        expect(out.rows).toHaveLength(1);
        expect(out.errors).toEqual([{ line: 2, reason: 'date' }, { line: 3, reason: 'amount' }]);
    });
    test('a missing description column gives an empty description; ragged rows are errors', () => {
        const out = mapBankRows([header, ['2026-12-01'], ['2026-12-02', 'x', '5']], { dateCol: 0, amountCol: 2, dateFormat: 'iso' });
        expect(out.rows).toEqual([{ line: 3, date: '2026-12-02', cents: 500, description: '' }]);
        expect(out.errors).toEqual([{ line: 2, reason: 'amount' }]);
    });
    test('more rows than the limit is refused whole', () => {
        const many = [header];
        for (let i = 0; i < BANK_IMPORT_MAX_ROWS + 1; i++) many.push(['2026-12-01', 'x', '1']);
        const out = mapBankRows(many, base);
        expect(out.tooMany).toBe(true);
        expect(out.rows).toEqual([]);
        const exactly = mapBankRows(many.slice(0, BANK_IMPORT_MAX_ROWS + 1), base);
        expect(exactly.tooMany).toBe(false);
        expect(exactly.rows).toHaveLength(BANK_IMPORT_MAX_ROWS);
    });
    test('missing input and mapping give an empty result', () => {
        expect(mapBankRows(null, null)).toEqual({ rows: [], errors: [], tooMany: false });
        expect(mapBankRows([header], undefined).rows).toEqual([]);
    });
});

describe('sanitizeBankImportProfile', () => {
    const good = { dateHeader: 'Date', descHeader: 'Description', amountHeader: 'Amount', dateFormat: 'mdy', invertSign: true, skipLines: 2 };

    test('keeps a valid single-amount profile', () => {
        expect(sanitizeBankImportProfile(good)).toEqual({
            dateHeader: 'Date', descHeader: 'Description', amountHeader: 'Amount', debitHeader: '', creditHeader: '',
            dateFormat: 'mdy', invertSign: true, skipLines: 2
        });
    });
    test('keeps a debit and credit profile and drops the single amount', () => {
        const out = sanitizeBankImportProfile({ ...good, amountHeader: 'Amount', debitHeader: 'Debit', creditHeader: 'Credit' });
        expect(out.amountHeader).toBe('');
        expect(out.debitHeader).toBe('Debit');
        expect(out.creditHeader).toBe('Credit');
    });
    test('refuses what cannot map a date and an amount (negative)', () => {
        expect(sanitizeBankImportProfile(null)).toBeNull();
        expect(sanitizeBankImportProfile('x')).toBeNull();
        expect(sanitizeBankImportProfile([])).toBeNull();
        expect(sanitizeBankImportProfile({ ...good, dateHeader: ' ' })).toBeNull();
        expect(sanitizeBankImportProfile({ ...good, dateFormat: 'ambiguous' })).toBeNull();
        expect(sanitizeBankImportProfile({ ...good, amountHeader: '' })).toBeNull();
        expect(sanitizeBankImportProfile({ ...good, amountHeader: '', debitHeader: 'Debit' })).toBeNull();
        expect(sanitizeBankImportProfile({ ...good, amountHeader: '', creditHeader: 'Credit' })).toBeNull();
        expect(sanitizeBankImportProfile({ ...good, dateHeader: 5 })).toBeNull();
    });
    test('cleans header text and clamps skipLines', () => {
        const out = sanitizeBankImportProfile({ ...good, dateHeader: '  Post\u0000ing\n  Date ', descHeader: 'x'.repeat(200), skipLines: 999 });
        expect(out.dateHeader).toBe('Post ing Date');
        expect(out.descHeader).toHaveLength(80);
        expect(out.skipLines).toBe(MAX_SKIP_LINES);
        expect(sanitizeBankImportProfile({ ...good, skipLines: -3 }).skipLines).toBe(0);
        expect(sanitizeBankImportProfile({ ...good, skipLines: 1.5 }).skipLines).toBe(0);
        expect(sanitizeBankImportProfile({ ...good, skipLines: '2' }).skipLines).toBe(0);
        expect(sanitizeBankImportProfile({ ...good, invertSign: 'yes' }).invertSign).toBe(false);
    });
    test('an unknown field never survives', () => {
        expect(sanitizeBankImportProfile({ ...good, secret: 'x', __proto__: { a: 1 } })).not.toHaveProperty('secret');
    });
});

describe('mappingToProfile and profileToMapping', () => {
    const header = ['Posting Date', 'Memo', 'Amount', 'Debit', 'Credit'];

    test('a mapping round-trips through a profile and a header row', () => {
        const mapping = { dateCol: 0, descCol: 1, amountCol: 2, dateFormat: 'dmy', invertSign: true, skipLines: 1 };
        const profile = mappingToProfile(mapping, header);
        expect(profile).toEqual(expect.objectContaining({ dateHeader: 'Posting Date', descHeader: 'Memo', amountHeader: 'Amount' }));
        expect(profileToMapping(profile, header)).toEqual({ ...mapping, hasHeader: true });
    });
    test('a reordered export still maps, and header case is ignored', () => {
        const profile = mappingToProfile({ dateCol: 0, descCol: 1, amountCol: 2, dateFormat: 'iso' }, header);
        expect(profileToMapping(profile, ['AMOUNT', 'memo', 'POSTING date'])).toEqual({
            dateCol: 2, descCol: 1, amountCol: 0, dateFormat: 'iso', invertSign: false, hasHeader: true, skipLines: 0
        });
    });
    test('a debit and credit mapping round-trips', () => {
        const mapping = { dateCol: 0, debitCol: 3, creditCol: 4, dateFormat: 'iso' };
        const profile = mappingToProfile(mapping, header);
        expect(profile.debitHeader).toBe('Debit');
        expect(profileToMapping(profile, header)).toEqual(expect.objectContaining({ dateCol: 0, debitCol: 3, creditCol: 4 }));
        expect(profileToMapping(profile, header).amountCol).toBeUndefined();
    });
    test('a missing description column is allowed', () => {
        const profile = mappingToProfile({ dateCol: 0, amountCol: 2, dateFormat: 'iso' }, header);
        expect(profileToMapping(profile, header).descCol).toBeUndefined();
        const withDesc = mappingToProfile({ dateCol: 0, descCol: 1, amountCol: 2, dateFormat: 'iso' }, header);
        expect(profileToMapping(withDesc, ['Posting Date', 'Amount']).descCol).toBeUndefined();
    });
    test('a file that lacks a mapped column gives no mapping (negative)', () => {
        const profile = mappingToProfile({ dateCol: 0, amountCol: 2, dateFormat: 'iso' }, header);
        expect(profileToMapping(profile, ['Other', 'Amount'])).toBeNull();
        expect(profileToMapping(profile, ['Posting Date', 'Other'])).toBeNull();
        const split = mappingToProfile({ dateCol: 0, debitCol: 3, creditCol: 4, dateFormat: 'iso' }, header);
        expect(profileToMapping(split, ['Posting Date', 'Debit'])).toBeNull();
        expect(profileToMapping(split, ['Posting Date', 'Credit'])).toBeNull();
    });
    test('bad input gives null', () => {
        expect(profileToMapping(null, header)).toBeNull();
        expect(profileToMapping({ dateHeader: 'x' }, header)).toBeNull();
        const profile = mappingToProfile({ dateCol: 0, amountCol: 2, dateFormat: 'iso' }, header);
        expect(profileToMapping(profile, null)).toBeNull();
        expect(mappingToProfile(null, header)).toBeNull();
        expect(mappingToProfile({ dateCol: 0, amountCol: 2, dateFormat: 'ambiguous' }, header)).toBeNull();
        expect(mappingToProfile({ dateCol: 9, amountCol: 2, dateFormat: 'iso' }, header)).toBeNull();
        expect(mappingToProfile({ dateCol: 0, amountCol: 2, dateFormat: 'iso' }, null)).toBeNull();
    });
});

describe('guessColumns', () => {
    test('finds date, description and a single amount by common wording', () => {
        expect(guessColumns(['Posting Date', 'Description', 'Amount', 'Balance'])).toEqual({ dateCol: 0, amountCol: 2, descCol: 1 });
        expect(guessColumns(['Transaction Date', 'Payee', 'Amt'])).toEqual({ dateCol: 0, amountCol: 2, descCol: 1 });
        expect(guessColumns(['value', 'memo', 'DATE'])).toEqual({ dateCol: 2, amountCol: 0, descCol: 1 });
    });
    test('finds separate debit and credit columns when there is no single amount', () => {
        expect(guessColumns(['Date', 'Details', 'Withdrawals', 'Deposits'])).toEqual({ dateCol: 0, descCol: 1, debitCol: 2, creditCol: 3 });
        expect(guessColumns(['Date', 'Narrative', 'Money out', 'Money in'])).toEqual({ dateCol: 0, descCol: 1, debitCol: 2, creditCol: 3 });
        expect(guessColumns(['Date', 'Name', 'Paid out', 'Paid in'])).toEqual({ dateCol: 0, descCol: 1, debitCol: 2, creditCol: 3 });
    });
    test('a single amount wins over debit and credit columns, which are never taken as the amount', () => {
        const out = guessColumns(['Date', 'Debit', 'Credit', 'Amount']);
        expect(out.amountCol).toBe(3);
        expect(out.debitCol).toBeUndefined();
        expect(guessColumns(['Date', 'Debit Amount', 'Credit Amount'])).toEqual({ dateCol: 0, debitCol: 1, creditCol: 2 });
    });
    test('one lone debit or credit column is not enough to map an amount', () => {
        expect(guessColumns(['Date', 'Debit'])).toEqual({ dateCol: 0 });
    });
    test('the description is never the date or amount column', () => {
        expect(guessColumns(['Date', 'Amount'])).toEqual({ dateCol: 0, amountCol: 1 });
        expect(guessColumns(['Transaction date and details', 'Amount name'])).toEqual({ dateCol: 0, amountCol: 1 });
    });
    test('nothing found and bad input give no columns', () => {
        expect(guessColumns(['a', 'b'])).toEqual({});
        expect(guessColumns([])).toEqual({});
        expect(guessColumns(null)).toEqual({});
        expect(guessColumns([null, undefined, 'Date'])).toEqual({ dateCol: 2 });
    });
});
