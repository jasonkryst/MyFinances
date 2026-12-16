// Weekend due-date shift (issue #165). Pure leaf module (no imports) so the
// browser and the server (server/src/calendarGenerator.js) share one rule.
//
// weekendRule: 'none' keeps the date, 'before' moves a Saturday/Sunday to the
// Friday before, 'after' to the Monday after. The result always stays in the
// same calendar month: when the chosen direction would leave it (Saturday the
// 1st with 'before', Sunday the 31st with 'after') the other direction is used.

export const WEEKEND_RULES = ['none', 'before', 'after'];

export function sanitizeWeekendRule(value) {
    return WEEKEND_RULES.includes(value) ? value : 'none';
}

// Returns a new Date (never mutates), keeping the input's time of day.
export function applyWeekendRule(date, rule) {
    const out = new Date(date.getTime());
    if (rule !== 'before' && rule !== 'after') return out;
    const dow = out.getDay();
    if (dow !== 0 && dow !== 6) return out;
    const daysInMonth = new Date(out.getFullYear(), out.getMonth() + 1, 0).getDate();
    // Friday-before offset: Sat -1, Sun -2. Monday-after offset: Sat +2, Sun +1.
    const back = dow === 6 ? -1 : -2;
    const fwd = dow === 6 ? 2 : 1;
    const day = out.getDate();
    let delta = rule === 'before' ? back : fwd;
    const target = day + delta;
    if (target < 1 || target > daysInMonth) delta = rule === 'before' ? fwd : back;
    out.setDate(day + delta);
    return out;
}

// A debt's due date in the given month (month is 0-indexed). Without a rule
// this is the long-standing `new Date(year, month, dueDate)` (midnight, no
// day clamp); with a rule the day is clamped to the month first so the shifted
// date stays inside it.
export function getDebtDueDateInMonth(debt, year, month) {
    const rule = debt?.weekendRule;
    if (rule !== 'before' && rule !== 'after') return new Date(year, month, debt.dueDate);
    const dim = new Date(year, month + 1, 0).getDate();
    return applyWeekendRule(new Date(year, month, Math.min(debt.dueDate, dim)), rule);
}

function isoLocal(date) {
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${m}-${d}`;
}

// #873: statement closing dates. A card's `statementDay` is the day of the month
// its statement closes: the month's last day when the month is shorter, and
// never moved off a weekend. Issuers can shift it by a day or so, so callers
// word these dates as approximate.

// A whole number from 1 to 31 (or its text), else null.
export function parseStatementDay(value) {
    const text = typeof value === 'number' || typeof value === 'string' ? String(value).trim() : '';
    if (!/^\d{1,2}$/.test(text)) return null;
    const day = Number(text);
    return day >= 1 && day <= 31 ? day : null;
}

// The closing date (ISO) in a month (month0 is 0-indexed and may run past the year).
export function getStatementCloseInMonth(debt, year, month0) {
    const day = parseStatementDay(debt?.statementDay);
    if (day === null) return null;
    const dim = new Date(year, month0 + 1, 0).getDate();
    return isoLocal(new Date(year, month0, Math.min(day, dim)));
}

// The next close: today counts.
export function getNextStatementClose(debt, todayISO) {
    const [y, m] = todayISO.split('-').map(Number);
    const close = getStatementCloseInMonth(debt, y, m - 1);
    return close === null || close >= todayISO ? close : getStatementCloseInMonth(debt, y, m);
}

// The latest close, today included.
export function getLatestStatementClose(debt, todayISO) {
    const next = getNextStatementClose(debt, todayISO);
    return next === todayISO ? next : getPreviousStatementClose(debt, todayISO);
}

// The last close before today.
export function getPreviousStatementClose(debt, todayISO) {
    const [y, m] = todayISO.split('-').map(Number);
    const close = getStatementCloseInMonth(debt, y, m - 1);
    return close === null || close < todayISO ? close : getStatementCloseInMonth(debt, y, m - 2);
}

// A due day sooner than this after a close pays the statement before it. Grace
// periods are about 21 days, less what a short month takes away.
const MIN_GRACE_DAYS = 14;

// The due date (ISO) that pays a statement. A due day past the end of the month
// is its last day, as in the calendar feed, never a date in the next month.
export function getStatementDueInMonth(debt, year, month0) {
    const dim = new Date(year, month0 + 1, 0).getDate();
    return isoLocal(getDebtDueDateInMonth({ ...debt, dueDate: Math.min(debt.dueDate, dim) }, year, month0));
}

// When the statement that closed on closeISO is paid: the first due day at least
// MIN_GRACE_DAYS after that close. The days are counted over a 30-day month, so a
// card keeps the same pattern in February. A close that is not on the card's
// closing day was recorded before the day was corrected: its own day counts, or
// the correction would move a bill that is already known to another month.
export function getStatementDueDate(debt, closeISO) {
    const statementDay = parseStatementDay(debt?.statementDay);
    if (!closeISO || statementDay === null || !debt.dueDate) return null;
    const [y, m, d] = closeISO.split('-').map(Number);
    const closeDay = getStatementCloseInMonth(debt, y, m - 1) === closeISO ? statementDay : d;
    let month0 = m - 1;
    let gap = debt.dueDate - closeDay;
    while (gap < MIN_GRACE_DAYS) { gap += 30; month0 += 1; }
    return getStatementDueInMonth(debt, y, month0);
}

// When something bought today is due: it lands on the next statement.
export function getPurchaseDueDate(debt, todayISO) {
    return getStatementDueDate(debt, getNextStatementClose(debt, todayISO));
}

// #874: the statement a balance entered today belongs to: the latest close, today
// included. Once that one's due date has passed it is the next close, because a
// bank can close a day or so before the closing day.
export function getStatementToEnter(debt, todayISO) {
    const next = getNextStatementClose(debt, todayISO);
    const latest = getLatestStatementClose(debt, todayISO);
    const dueISO = getStatementDueDate(debt, latest);
    if (dueISO === null) return null;
    return dueISO >= todayISO ? { closeISO: latest, dueISO } : { closeISO: next, dueISO: getStatementDueDate(debt, next) };
}

// #624: how many distinct dates of an item's Cleared / amount-override Ledger
// entries would stop matching if its weekend rule became `newRule`.
// Keys are `type|sourceId|accountKey|YYYY-MM-DD`. A date counts when it is an
// occurrence under the item's current rule but not under the new one, so a
// cleared and an override entry on the same date count once. Nothing here
// re-derives weekend logic: `kind` 'debt' uses getDebtDueDateInMonth and
// 'recurring' uses the injected `getRecurringDates(template, year, month)`
// (recurring.js's getRecurringOccurrencesInMonth, kept out of this leaf module).
export function countEntriesMovedByWeekendRule({ kind, item, newRule, clearedKeys = [], overrideKeys = [], getRecurringDates }) {
    if (!item || (kind !== 'debt' && kind !== 'recurring')) return 0;
    const oldRule = sanitizeWeekendRule(item.weekendRule);
    const nextRule = sanitizeWeekendRule(newRule);
    if (oldRule === nextRule) return 0;
    const datesFor = (rule, year, month) => {
        const copy = { ...item, weekendRule: rule };
        if (kind === 'debt') {
            return copy.dueDate ? [isoLocal(getDebtDueDateInMonth(copy, year, month))] : [];
        }
        return typeof getRecurringDates === 'function' ? getRecurringDates(copy, year, month).map(isoLocal) : [];
    };
    const seen = new Set();
    let count = 0;
    for (const key of [...clearedKeys, ...overrideKeys]) {
        const parts = String(key).split('|');
        if (parts.length < 4 || parts[0] !== kind || parts[1] !== String(item.id)) continue;
        const date = parts[parts.length - 1];
        const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(date);
        if (!match || seen.has(date)) continue;
        seen.add(date);
        const year = Number(match[1]);
        const month = Number(match[2]) - 1;
        if (datesFor(oldRule, year, month).includes(date) && !datesFor(nextRule, year, month).includes(date)) count++;
    }
    return count;
}
