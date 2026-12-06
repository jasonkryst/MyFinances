const { lastPayDateOnOrBefore } = require('../../src/incomeArchive.js');

describe('lastPayDateOnOrBefore', () => {
    const biweekly = { firstPayDate: '2026-11-19', frequency: 'biweekly' }; // Nov 19, Dec 3, Dec 17, Dec 31 ...

    test('is the latest payday on or before today', () => {
        expect(lastPayDateOnOrBefore(biweekly, '2026-12-10')).toBe('2026-12-03');
        expect(lastPayDateOnOrBefore(biweekly, '2026-12-17')).toBe('2026-12-17'); // a payday today counts
        expect(lastPayDateOnOrBefore(biweekly, '2026-12-16')).toBe('2026-12-03');
    });

    test('looks back across month and year boundaries', () => {
        const monthly = { firstPayDate: '2025-06-15', frequency: 'monthly' };
        expect(lastPayDateOnOrBefore(monthly, '2026-01-05')).toBe('2025-12-15');
    });

    test('a payday before the end date is found, none after it', () => {
        expect(lastPayDateOnOrBefore({ ...biweekly, endDate: '2026-12-05' }, '2026-12-30')).toBe('2026-12-03');
    });

    test('falls back to today when there has been no payday yet', () => {
        expect(lastPayDateOnOrBefore({ firstPayDate: '2027-03-01', frequency: 'monthly' }, '2026-12-10')).toBe('2026-12-10');
        expect(lastPayDateOnOrBefore({ frequency: 'monthly' }, '2026-12-10')).toBe('2026-12-10');
    });
});
