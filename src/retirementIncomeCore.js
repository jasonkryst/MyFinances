// #929: retirement income streams (Social Security, pension, annuity, other).
// Pure: no DOM, no app state. A stream's amount is either in today's money
// (`basis: 'today'`, as an SSA statement shows it: it keeps pace with prices
// until it starts) or the amount paid on its start date (`basis: 'start'`,
// as a pension quote is). Once paying, it grows by its cost-of-living
// adjustment. Everything here returns face value unless it says otherwise;
// the page converts with forView (dollarsView.js).
import { inflationFactor, sanitizeInflationRate } from './inflation.js';

export { sanitizeInflationRate };

const BREAKEVEN_MONTHS = 480;

function parts(iso) {
    const [y, m, d] = String(iso).split('-').map(Number);
    return { y, m, d };
}

/** Months from `fromISO` to `toISO`: whole months plus a day fraction (negative when earlier). */
export function monthsBetween(fromISO, toISO) {
    const a = parts(fromISO);
    const b = parts(toISO);
    return (b.y - a.y) * 12 + (b.m - a.m) + (b.d - a.d) / 30;
}

/** `iso` plus `n` months, on the same day or the month's last day. */
export function addMonthsISO(iso, n) {
    const { y, m, d } = parts(iso);
    const index = y * 12 + (m - 1) + n;
    const year = Math.floor(index / 12);
    const month = index - year * 12 + 1;
    const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

/** The start date of the option the plan uses, or null. */
export function chosenStart(stream) {
    const option = stream?.options?.[stream.chosenOption ?? 0];
    return option ? option.startDate : null;
}

/** What option `optionIndex` (the chosen one by default) pays a month on `dateISO`, at face value. */
export function streamFaceValueOn(stream, dateISO, todayISO, inflationPct, optionIndex = stream?.chosenOption ?? 0) {
    const option = stream?.options?.[optionIndex];
    if (!option || dateISO < option.startDate) return 0;
    const cola = 1 + (Number(stream.colaPct) || 0) / 100;
    const amount = Number(option.monthlyAmount) || 0;
    if (stream.basis === 'start') {
        return amount * cola ** (monthsBetween(option.startDate, dateISO) / 12);
    }
    // In today's money: priced up to when it starts (or today, if it already
    // pays: the amount is today's payment), then grown by its COLA.
    const from = option.startDate > todayISO ? option.startDate : todayISO;
    return amount * inflationFactor(monthsBetween(todayISO, from), inflationPct) * cola ** (monthsBetween(from, dateISO) / 12);
}

/** Every unarchived stream's monthly payment on `dateISO`, at face value. */
export function guaranteedFaceValueOn(streams, dateISO, todayISO, inflationPct) {
    return (streams || []).reduce((sum, s) => sum + (s?.archived ? 0 : streamFaceValueOn(s, dateISO, todayISO, inflationPct)), 0);
}

/**
 * The yearly guaranteed income that lowers the FIRE number, in today's money:
 * the streams paying by the retirement date (`targetISO`, or today when there
 * is none). `later` counts the streams that start after it.
 */
export function fireGuaranteedAnnual(streams, targetISO, todayISO, inflationPct) {
    const at = targetISO || todayISO;
    let monthly = 0;
    let counted = 0;
    let later = 0;
    for (const s of streams || []) {
        if (!s || s.archived) continue;
        const start = chosenStart(s);
        if (!start) continue;
        if (start > at) { later += 1; continue; }
        counted += 1;
        monthly += streamFaceValueOn(s, at, todayISO, inflationPct);
    }
    const annual = (monthly * 12) / inflationFactor(monthsBetween(todayISO, at), inflationPct);
    return { annual, counted, later };
}

/**
 * Social Security claiming options side by side: each one's monthly amount
 * when it starts, in today's money, and the date its total paid passes the
 * earliest option's (in today's money; null for the earliest and for one that
 * never catches up within 40 years).
 */
export function claimingComparison(stream, todayISO, inflationPct) {
    const options = stream?.options || [];
    const real = (index, iso) => streamFaceValueOn(stream, iso, todayISO, inflationPct, index)
        / inflationFactor(monthsBetween(todayISO, iso), inflationPct);
    const first = options[0]?.startDate;
    return options.map((option, index) => {
        let breakevenISO = null;
        if (index > 0 && first) {
            let earliest = 0;
            let mine = 0;
            for (let n = 1; n <= BREAKEVEN_MONTHS; n++) {
                const iso = addMonthsISO(first, n - 1);
                earliest += real(0, iso);
                mine += real(index, iso);
                if (mine > 0 && mine >= earliest - 0.005) { breakevenISO = addMonthsISO(first, n); break; }
            }
        }
        return { index, startDate: option.startDate, monthlyAtStartToday: real(index, option.startDate), breakevenISO };
    });
}
