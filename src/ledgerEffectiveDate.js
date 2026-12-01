// Posted date of a Ledger row: the day a transaction really posted, which may
// differ from its scheduled date (the last segment of its Cleared key). Pure
// and import-free: the server imports this file by relative path.

export const POSTED_DATE_MAX_DRIFT_DAYS = 14;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86400000;

// Epoch ms (UTC midnight) of a real YYYY-MM-DD calendar date, or null.
function isoToUtcMs(value) {
    if (typeof value !== 'string' || !ISO_DATE.test(value)) return null;
    const ms = Date.parse(`${value}T00:00:00Z`);
    if (Number.isNaN(ms)) return null;
    // Date.parse rolls 2026-02-30 over to March; require an exact round trip.
    return new Date(ms).toISOString().slice(0, 10) === value ? ms : null;
}

// A real calendar date within +/- POSTED_DATE_MAX_DRIFT_DAYS of scheduledISO.
export function isValidPostedDate(postedDate, scheduledISO) {
    const posted = isoToUtcMs(postedDate);
    const scheduled = isoToUtcMs(scheduledISO);
    if (posted === null || scheduled === null) return false;
    return Math.abs(posted - scheduled) <= POSTED_DATE_MAX_DRIFT_DAYS * DAY_MS;
}

// What a Cleared entry stores for a submitted postedDate: the value when valid,
// else null. The scheduled date is the key's last segment; a key that does not
// end in a date (e.g. a manual transaction's) accepts any real calendar date.
export function sanitizePostedDate(postedDate, clearedKey) {
    if (typeof postedDate !== 'string') return null;
    const last = typeof clearedKey === 'string' ? clearedKey.split('|').pop() : '';
    if (isoToUtcMs(last) === null) return isoToUtcMs(postedDate) === null ? null : postedDate;
    return isValidPostedDate(postedDate, last) ? postedDate : null;
}
