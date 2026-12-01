// Pure helpers behind the Ledger's "posted on" prompt: the date it opens with
// and the check it runs before saving.
import { defaultPostedDate, isAcceptablePostedDate } from '../../src/ledgerPostedDateModal.js';

describe('defaultPostedDate', () => {
    const today = '2026-12-10';

    test('a row on its scheduled day defaults to the due date', () => {
        expect(defaultPostedDate({ dueDate: '2026-12-05', slipped: false, postedDate: null }, today)).toBe('2026-12-05');
    });

    test('a slipped (overdue) row defaults to today, the day it is shown on', () => {
        expect(defaultPostedDate({ dueDate: '2026-11-28', slipped: true, postedDate: null }, today)).toBe(today);
    });

    test('a row that already has a posted date opens on it (editing)', () => {
        expect(defaultPostedDate({ dueDate: '2026-12-05', slipped: false, postedDate: '2026-12-04' }, today)).toBe('2026-12-04');
    });

    test('a row with no usable due date falls back to today', () => {
        expect(defaultPostedDate({ dueDate: 'garbage', slipped: false, postedDate: null }, today)).toBe(today);
        expect(defaultPostedDate({}, today)).toBe(today);
    });
});

describe('isAcceptablePostedDate', () => {
    test('accepts the due date itself and dates up to 14 days either side', () => {
        expect(isAcceptablePostedDate('2026-12-05', '2026-12-05')).toBe(true);
        expect(isAcceptablePostedDate('2026-12-04', '2026-12-05')).toBe(true);
        expect(isAcceptablePostedDate('2026-12-19', '2026-12-05')).toBe(true);
        expect(isAcceptablePostedDate('2026-11-21', '2026-12-05')).toBe(true);
    });

    test('rejects dates further than 14 days from the due date', () => {
        expect(isAcceptablePostedDate('2026-12-25', '2026-12-05')).toBe(false);
        expect(isAcceptablePostedDate('2026-11-20', '2026-12-05')).toBe(false);
    });

    test('rejects empty and impossible dates', () => {
        expect(isAcceptablePostedDate('', '2026-12-05')).toBe(false);
        expect(isAcceptablePostedDate('2026-02-30', '2026-02-27')).toBe(false);
        expect(isAcceptablePostedDate(null, '2026-12-05')).toBe(false);
    });

    test('with no known due date, any real calendar date is accepted', () => {
        expect(isAcceptablePostedDate('2026-12-25', null)).toBe(true);
        expect(isAcceptablePostedDate('2026-13-01', null)).toBe(false);
    });
});
