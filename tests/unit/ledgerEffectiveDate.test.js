// Effective date of a Ledger row: posted date (Cleared with one) beats the
// late-item slip, which beats the scheduled date.
const { getEffectiveDateISO, SLIP_LOOKBACK_DAYS } = require('../../src/ledgerEffectiveDate.js');

const TODAY = '2026-12-10';
const base = { type: 'bill', cleared: false, postedDate: null, slipEnabled: true, todayISO: TODAY };

describe('getEffectiveDateISO', () => {
    test('the lookback is 14 days', () => {
        expect(SLIP_LOOKBACK_DAYS).toBe(14);
    });

    test('a Cleared row with a posted date uses it, even when slip would apply', () => {
        expect(getEffectiveDateISO({ ...base, scheduledISO: '2026-12-08', cleared: true, postedDate: '2026-12-07' }))
            .toEqual({ iso: '2026-12-07', slipped: false, posted: true });
    });

    test('a posted date applies with slip disabled too', () => {
        expect(getEffectiveDateISO({ ...base, slipEnabled: false, scheduledISO: '2026-12-05', cleared: true, postedDate: '2026-12-04' }))
            .toEqual({ iso: '2026-12-04', slipped: false, posted: true });
    });

    test('a postedDate on an uncleared row is ignored', () => {
        expect(getEffectiveDateISO({ ...base, slipEnabled: false, scheduledISO: '2026-12-05', postedDate: '2026-12-04' }))
            .toEqual({ iso: '2026-12-05', slipped: false, posted: false });
    });

    test('a row scheduled today is not slipped', () => {
        expect(getEffectiveDateISO({ ...base, scheduledISO: TODAY }))
            .toEqual({ iso: TODAY, slipped: false, posted: false });
    });

    test('a future row is not slipped', () => {
        expect(getEffectiveDateISO({ ...base, scheduledISO: '2026-12-11' }))
            .toEqual({ iso: '2026-12-11', slipped: false, posted: false });
    });

    test('one day late slips to today', () => {
        expect(getEffectiveDateISO({ ...base, scheduledISO: '2026-12-09' }))
            .toEqual({ iso: TODAY, slipped: true, posted: false });
    });

    test('14 days late slips, 15 does not', () => {
        expect(getEffectiveDateISO({ ...base, scheduledISO: '2026-11-26' }))
            .toEqual({ iso: TODAY, slipped: true, posted: false });
        expect(getEffectiveDateISO({ ...base, scheduledISO: '2026-11-25' }))
            .toEqual({ iso: '2026-11-25', slipped: false, posted: false });
    });

    test('the lookback counts calendar days across a DST change', () => {
        // US DST ended 2026-11-01; 14 calendar days still slips.
        expect(getEffectiveDateISO({ ...base, scheduledISO: '2026-10-25', todayISO: '2026-11-08' }))
            .toEqual({ iso: '2026-11-08', slipped: true, posted: false });
    });

    test('a Cleared row without a posted date keeps its scheduled date', () => {
        expect(getEffectiveDateISO({ ...base, scheduledISO: '2026-12-08', cleared: true }))
            .toEqual({ iso: '2026-12-08', slipped: false, posted: false });
    });

    test.each(['interest', 'reconciliation', 'rollover'])('%s rows never slip', type => {
        expect(getEffectiveDateISO({ ...base, type, scheduledISO: '2026-12-08' }))
            .toEqual({ iso: '2026-12-08', slipped: false, posted: false });
    });

    test.each(['income', 'debt', 'recurring', 'transfer', 'bonus', 'manual', 'expense', 'savings'])('%s rows slip', type => {
        expect(getEffectiveDateISO({ ...base, type, scheduledISO: '2026-12-08' }).slipped).toBe(true);
    });

    test('slip disabled returns the scheduled date', () => {
        expect(getEffectiveDateISO({ ...base, slipEnabled: false, scheduledISO: '2026-12-08' }))
            .toEqual({ iso: '2026-12-08', slipped: false, posted: false });
    });
});
