// Formatting, date helpers, shared utilities
import { getIntlLocale, getCurrencyCode, getCurrentLocale, t } from './i18n.js';
import { getAmountOn } from './amountSchedule.js';
import { getEffectiveMonthlyAllocation } from './sinkingFundSchedule.js';

export const APP_VERSION = '8.31.0'; // x-release-please-version

// Returns a debounced wrapper that delays invoking `fn` until `waitMs` has
// elapsed since the last call — for expensive work triggered by
// high-frequency events (e.g. a range slider's `input` event).
export function debounce(fn, waitMs) {
    let timeoutId = null;
    return (...args) => {
        clearTimeout(timeoutId);
        timeoutId = setTimeout(() => fn(...args), waitMs);
    };
}

// Format a number as a currency string using the user's chosen currency code
// and locale (e.g. 1234.5 → "$1,234.50" for USD/en-US, "€1.234,50" for EUR/es-ES).
// Both the currency code and locale follow user preferences set in Settings.
// Building an Intl formatter is far more expensive than using one: an
// uncached formatCurrency/formatShortDate made up most of Health's boot render
// (#525). One formatter per locale (and currency, or option set); a locale or
// currency switch just picks a different cache entry.
const currencyFormatters = new Map();

export function formatCurrency(value) {
    const locale = getIntlLocale();
    const currency = getCurrencyCode();
    const key = `${locale}|${currency}`;
    let formatter = currencyFormatters.get(key);
    if (!formatter) {
        formatter = new Intl.NumberFormat(locale, {
            style: 'currency',
            currency,
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
        currencyFormatters.set(key, formatter);
    }
    return formatter.format(value);
}

// A cached currency formatter for the active locale and currency, keyed by a
// variant name so each option set is built once (#509).
function cachedCurrencyFormatter(variant, options) {
    const locale = getIntlLocale();
    const currency = getCurrencyCode();
    const key = `${locale}|${currency}|${variant}`;
    let formatter = currencyFormatters.get(key);
    if (!formatter) {
        formatter = new Intl.NumberFormat(locale, { style: 'currency', currency, ...options });
        currencyFormatters.set(key, formatter);
    }
    return formatter;
}

// Chart axis ticks (#509): whole amounts drop the cents ("$20,000", "20 000 zł"),
// so axes aren't cluttered with ".00"; a fractional tick (a small range such
// as 0-2 stepping by 0.25) keeps two decimals so neighbouring ticks never
// round to the same label.
export function formatCurrencyAxis(value) {
    return Number.isInteger(value)
        ? cachedCurrencyFormatter('axis', { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(value)
        : formatCurrency(value);
}

// Short currency for chart axes with large values ("$12K", "12 tys. zł").
export function formatCurrencyCompact(value) {
    return cachedCurrencyFormatter('compact', { notation: 'compact' }).format(value);
}

// The selected currency's symbol in the app locale and whether that locale
// writes it after the amount: { symbol: '$', after: false } for USD/en,
// { symbol: 'zł', after: true } for PLN/pl. Used for input unit labels.
export function getCurrencyAffix() {
    const parts = cachedCurrencyFormatter('plain', {}).formatToParts(1);
    const symbolIndex = parts.findIndex(p => p.type === 'currency');
    const numberIndex = parts.findIndex(p => p.type === 'integer');
    if (symbolIndex < 0) return { symbol: getCurrencyCode(), after: false };
    return { symbol: parts[symbolIndex].value, after: symbolIndex > numberIndex };
}

const dateFormatters = new Map();

// Formats a Date with a cached Intl.DateTimeFormat for the active locale.
// `name` identifies the option set; toLocaleDateString returned
// 'Invalid Date' for an invalid date, where format() throws, so keep that.
function formatDateCached(date, name, options) {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) return 'Invalid Date';
    const locale = getIntlLocale();
    const key = `${locale}|${name}`;
    let formatter = dateFormatters.get(key);
    if (!formatter) {
        formatter = new Intl.DateTimeFormat(locale, options);
        dateFormatters.set(key, formatter);
    }
    return formatter.format(date);
}

// Reads and drops a fetch response body (#461). The API answers with
// `Cache-Control: no-store`, and an unread body keeps its connection pending,
// which stalls Playwright's `networkidle` (and holds a socket in the browser).
// Every fetch in src/ either reads its body or passes the response here.
export async function discardBody(res) {
    try { if (res) await res.arrayBuffer(); } catch (_) { /* aborted or already consumed */ }
}

export function normalizeText(value, maxLen = 120) {
    const raw = String(value ?? '');
    return raw
        .replace(/[<>"`]/g, '')
        .replace(/[\u0000-\u001F\u007F]/g, '')
        .trim()
        .slice(0, maxLen);
}

// Multi-line free text (account notes). Same character stripping as
// normalizeText, but newlines survive: CRLF/CR become LF, each line is trimmed,
// and the whole value is trimmed and capped.
export function normalizeMultilineText(value, maxLen = 500) {
    const raw = typeof value === 'string' ? value : '';
    return raw
        .replace(/\r\n?/g, '\n')
        .replace(/[<>"`]/g, '')
        .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
        .split('\n')
        .map(line => line.trim())
        .join('\n')
        .trim()
        .slice(0, maxLen);
}

export function sanitizeFiniteNumber(value, fallback = 0, { min = null, max = null } = {}) {
    if (value === null || value === undefined || value === '') return fallback;
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    if (min !== null && n < min) return min;
    if (max !== null && n > max) return max;
    return n;
}

export function parseFiniteOrNull(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

// Formats a bare "YYYY-MM-DD" string, an ISO datetime string, or a Date object as "Mon D, YYYY".
// Bare dates are padded with T12:00:00 before parsing so they don't roll back a day in
// negative-UTC-offset timezones (new Date("2026-07-15") parses as UTC midnight).
export function formatShortDate(value) {
    const isBareDate = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
    const date = isBareDate ? new Date(`${value}T12:00:00`) : new Date(value);
    return formatDateCached(date, 'short', { year: 'numeric', month: 'short', day: 'numeric' });
}

// Formats an ISO timestamp or Date as a short date plus the local time
// ("Nov 22, 2026, 11:44 AM" in English). Used by the Change history list (#580).
export function formatShortDateTime(value) {
    return formatDateCached(new Date(value), 'shortDateTime', {
        year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'
    });
}

// Formats a bare "YYYY-MM-DD" string, an ISO datetime string, or a Date object as "Mon YYYY".
// Bare dates are padded with T12:00:00 before parsing so they don't roll back a day in
// negative-UTC-offset timezones (new Date("2026-07-15") parses as UTC midnight).
// toLocaleDateString(locale, options) builds a new Intl.DateTimeFormat on every
// call, which dominated Forecast's per-account month labels (#518). One cached
// formatter per locale; the locale is part of the key, so a switch still works.
const monthYearFormatters = new Map();

export function formatMonthYear(value) {
    const isBareDate = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
    const date = isBareDate ? new Date(`${value}T12:00:00`) : new Date(value);
    // format() throws on an invalid date where toLocaleDateString returned this.
    if (Number.isNaN(date.getTime())) return 'Invalid Date';
    const locale = getIntlLocale();
    let formatter = monthYearFormatters.get(locale);
    if (!formatter) {
        formatter = new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric' });
        monthYearFormatters.set(locale, formatter);
    }
    return formatter.format(date);
}

// Long-form date ("January 15, 2026") in the active locale. Matches
// DebtCalculator.formatDate in English; the calculator itself stays
// locale-agnostic because CSV exports reuse it.
export function formatLongDate(date) {
    return formatDateCached(date, 'long', { year: 'numeric', month: 'long', day: 'numeric' });
}

// "January 2026" for the Nth plan month (same offset convention as
// DebtCalculator.getMonthName), in the active locale.
export function formatPlanMonth(monthOffset) {
    const start = DebtCalculator.getStartingMonth();
    const target = new Date(start.getFullYear(), start.getMonth() + monthOffset, 1);
    return formatDateCached(target, 'monthLong', { month: 'long', year: 'numeric' });
}

export function sanitizeInteger(value, fallback = null, { min = null, max = null } = {}) {
    const n = Number.parseInt(value, 10);
    if (!Number.isFinite(n)) return fallback;
    if (min !== null && n < min) return min;
    if (max !== null && n > max) return max;
    return n;
}

export function sanitizeDateISO(value) {
    if (!value) return null;
    const text = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
        const date = new Date(`${text}T12:00:00`);
        if (Number.isNaN(date.getTime())) return null;
        return text;
    }
    // Heal legacy full ISO timestamps stored by Date.toISOString() (e.g. '2026-08-30T05:00:00.000Z')
    const isoMatch = text.match(/^(\d{4}-\d{2}-\d{2})T/);
    if (isoMatch) {
        const datePart = isoMatch[1];
        const date = new Date(`${datePart}T12:00:00`);
        if (!Number.isNaN(date.getTime())) return datePart;
    }
    return null;
}

export function sanitizeTimestampISO(value) {
    if (!value) return null;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    return date.toISOString();
}

// Whole minutes until a rate limit lifts, from a 429's Retry-After header
// (delay-seconds or an HTTP date) or RateLimit-Reset (seconds). At least 1;
// null when the value is missing or unreadable.
export function parseRetryAfterMinutes(value, now = Date.now()) {
    if (value === null || value === undefined) return null;
    const s = String(value).trim();
    if (s === '') return null;
    let seconds;
    if (/^\d+$/.test(s)) {
        seconds = Number(s);
    } else {
        // An HTTP date names its day and month; Date.parse alone would also
        // accept bare numbers such as "-5" or "1.5" as years.
        if (!/[A-Za-z]/.test(s)) return null;
        const at = Date.parse(s);
        if (!Number.isFinite(at)) return null;
        seconds = (at - now) / 1000;
    }
    if (!Number.isFinite(seconds)) return null;
    return Math.max(1, Math.ceil(seconds / 60));
}

// A Savings contribution (#546): a finite amount above 0 and at most 1e9,
// rounded to cents; null otherwise (blank, zero, negative, non-numeric).
export function parseContributionAmount(raw) {
    const s = String(raw ?? '').trim();
    if (s === '') return null;
    const n = Number(s);
    if (!Number.isFinite(n) || n <= 0 || n > 1e9) return null;
    const cents = Math.round(n * 100) / 100;
    return cents > 0 ? cents : null;
}

export function dateToISO(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

export function todayISO() {
    return dateToISO(new Date());
}

export function getReportDate(app) {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + app._reportMonthOffset, 1);
}

// Shared by the Spending and Variance reports (issue #329): both support
// aggregating across a multi-month range ending at the report's current
// month, rather than just that single month. `app._reportRangeMonths`
// (default 1, meaning "single month" - the pre-#329 behavior) is the one
// shared piece of range state; it lives on `app` rather than a module-local
// variable so it gets reset to 1 by the exact same resetToDefaults path in
// renderPageData() that already zeroes app._reportMonthOffset on navigation
// into Reports, and so Spending/Variance stay in sync when switching tabs.
export function getReportRangeMonths(app) {
    return app._reportRangeMonths && app._reportRangeMonths > 1 ? app._reportRangeMonths : 1;
}

// Chronological (oldest-first) list of { year, month } for the rangeMonths
// months ending at (year, month) inclusive.
export function reportRangeMonthsList(year, month, rangeMonths) {
    const months = [];
    for (let i = rangeMonths - 1; i >= 0; i--) {
        let m = month - i, y = year;
        while (m < 0) { m += 12; y--; }
        months.push({ year: y, month: m });
    }
    return months;
}

// The end month of the equivalent-length range immediately preceding the
// range ending at (year, month) - e.g. for a 3-month range ending Sep 2026
// (Jul-Sep), this returns Jun 2026, so the caller can build Apr-Jun 2026.
export function getPriorEquivalentRangeEnd(year, month, rangeMonths) {
    let m = month - rangeMonths, y = year;
    while (m < 0) { m += 12; y--; }
    return { year: y, month: m };
}

// Short label for a report range: a single month name for rangeMonths===1,
// or "<start short month> – <end short month> <year>" otherwise (crossing a
// year boundary spells out both years, e.g. "Dec 2025 – Feb 2026").
// "January 2026" for a Date, in the active locale.
export function formatMonthLong(date) {
    return formatDateCached(date, 'monthLong', { month: 'long', year: 'numeric' });
}

export function formatReportRangeLabel(year, month, rangeMonths) {
    const end = new Date(year, month, 1);
    if (rangeMonths <= 1) {
        return formatMonthLong(end);
    }
    const months = reportRangeMonthsList(year, month, rangeMonths);
    const start = new Date(months[0].year, months[0].month, 1);
    const sameYear = start.getFullYear() === end.getFullYear();
    const startLabel = sameYear
        ? formatDateCached(start, 'monthShort', { month: 'short' })
        : formatDateCached(start, 'monthYearShort', { month: 'short', year: 'numeric' });
    const endLabel = formatDateCached(end, 'monthYearShort', { month: 'short', year: 'numeric' });
    return `${startLabel} – ${endLabel}`;
}

// Pinned category->color overrides shared by spending.js (categoryColor())
// and recurring.js (its category color-picker's suggested-colors list).
// Lives here, not in spending.js, because recurring.js -> spending.js ->
// ledgerTransactions.js -> recurring.js forms a 3-module import cycle
// (ledgerTransactions.js pulls in getRecurringOccurrencesInMonth, spending.js
// pulls in getLedgerTransactionsForMonth) - a `const` export read across
// that cycle intermittently throws "Cannot access before initialization"
// depending on which module the browser happens to evaluate first. utils.js
// has no outgoing edge back into that cycle, so importing this constant
// from here instead is cycle-safe. See CLAUDE.md's "Module import
// constraints" section for the same hazard class in the ui.js/postgresSync.js
// cycle.
export const PINNED_COLORS = { 'Debt Payments': '#ef4444', 'Savings': '#10b981' };

export function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// Build (or replace) a visually-hidden <table> data-equivalent next to a chart
// canvas, so screen-reader users get the same information sighted users get
// from the chart. Looked up by the canvas's immediate parent element.
export function renderChartDataTable(canvasId, { caption, columns, rows }) {
    const canvas = document.getElementById(canvasId);
    const host = canvas ? canvas.parentElement : null;
    if (!host) return;

    const tableId = `${canvasId}-sr-table`;
    const existing = document.getElementById(tableId);
    if (existing) existing.remove();

    const theadHtml = `<tr>${columns.map(c => `<th scope="col">${escapeHtml(c)}</th>`).join('')}</tr>`;
    const tbodyHtml = rows.map(row =>
        `<tr>${row.map(cell => `<td>${escapeHtml(String(cell))}</td>`).join('')}</tr>`
    ).join('');

    host.insertAdjacentHTML('beforeend', `
        <table id="${escapeHtml(tableId)}" class="sr-only chart-sr-table">
            <caption>${escapeHtml(caption)}</caption>
            <thead>${theadHtml}</thead>
            <tbody>${tbodyHtml}</tbody>
        </table>
    `);
}

// Issue #278: graceful fallback for a lazily-`import()`ed feature module
// that failed to load (e.g. a network error, or offline in a PWA session
// before the service worker's precache has populated). Replaces the target
// container's content with a plain-language message — built with
// createElement/textContent, never innerHTML of interpolated text, per the
// CSP/XSS conventions in CLAUDE.md — so a failed dynamic import degrades to
// an in-page error state instead of a blank section or an unhandled
// rejection reaching the browser.
export function renderLazyLoadError(containerId, label) {
    const container = document.getElementById(containerId);
    if (!container) return;

    container.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'lazy-load-error';
    const msg = document.createElement('p');
    msg.textContent = `Couldn't load ${label}. Check your connection and try again.`;
    wrap.appendChild(msg);
    container.appendChild(wrap);
}

export function getDayOrdinal(day) {
    // English ordinals ("1st", "22nd") only make sense in English; other
    // locales word the surrounding sentence around a plain number.
    if (getCurrentLocale() !== 'en') return String(day);
    const j = day % 10;
    const k = day % 100;

    if (j === 1 && k !== 11) return day + 'st';
    if (j === 2 && k !== 12) return day + 'nd';
    if (j === 3 && k !== 13) return day + 'rd';
    return day + 'th';
}

// Return all payday dates for an income source within the given month.
// Supports both `firstPayDate` and legacy `firstDate` fields.
export function getIncomePaydaysInMonth(income, year, month) {
    const monthStart = new Date(year, month, 1);
    const monthEnd = new Date(year, month + 1, 0, 23, 59, 59);
    const msPerDay = 24 * 60 * 60 * 1000;
    const firstDate = income.firstPayDate || income.firstDate;
    const first = new Date((firstDate || '') + 'T12:00:00');
    if (isNaN(first.getTime())) return [];

    const paydays = [];
    const freq = income.frequency;
    const isBiweekly = freq === 'biweekly' || freq === 'bi-weekly';
    const isWeekly = freq === 'weekly';
    const isTwiceMonthly = freq === 'twice_monthly';

    if (isWeekly || isBiweekly) {
        const interval = isWeekly ? 7 : 14;
        let pay = new Date(first);
        const diffDays = Math.floor((monthStart - pay) / msPerDay);
        const periods = Math.floor(diffDays / interval);
        pay = new Date(pay.getTime() + Math.max(0, periods) * interval * msPerDay);
        while (pay < monthStart) pay = new Date(pay.getTime() + interval * msPerDay);
        while (pay <= monthEnd) {
            paydays.push(new Date(pay));
            pay = new Date(pay.getTime() + interval * msPerDay);
        }
    } else if (isTwiceMonthly) {
        const daysInMonth = monthEnd.getDate();
        const mid = new Date(year, month, 15, 12, 0, 0);
        const last = new Date(year, month, daysInMonth, 12, 0, 0);
        if (mid >= first) paydays.push(mid);
        if (last >= first) paydays.push(last);
    } else {
        const payDay = first.getDate();
        const daysInMonth = monthEnd.getDate();
        const actualDay = Math.min(payDay, daysInMonth);
        const candidate = new Date(year, month, actualDay, 12, 0, 0);
        // #705: never before the first payday (both sides are noon local).
        if (candidate >= monthStart && candidate <= monthEnd && candidate >= first) {
            paydays.push(candidate);
        }
    }

    // #679: no payday after the income's end date (inclusive).
    const end = getIncomeEndDate(income);
    return end ? paydays.filter(d => dateToISO(d) <= end) : paydays;
}

// #679: an income's optional end date (YYYY-MM-DD, inclusive), or null.
export function getIncomeEndDate(income) {
    const end = income?.endDate;
    return typeof end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(end) ? end : null;
}

// #679: true once the end date has passed (an income ending today is still active).
export function isIncomeEnded(income, iso = todayISO()) {
    const end = getIncomeEndDate(income);
    return end !== null && end < iso;
}

export function countIncomePaydaysInMonth(income, year, month) {
    return getIncomePaydaysInMonth(income, year, month).length;
}

export function getNextIncomePayDates(income, n = 3, fromDate = new Date()) {
    const firstDate = income.firstPayDate || income.firstDate;
    const first = new Date((firstDate || '') + 'T12:00:00');
    if (isNaN(first.getTime())) return [];

    const msPerDay = 24 * 60 * 60 * 1000;
    const today = new Date(fromDate);
    today.setHours(0, 0, 0, 0);
    const dates = [];

    const freq2 = income.frequency;
    const isBiweekly = freq2 === 'biweekly' || freq2 === 'bi-weekly';
    const isWeekly2 = freq2 === 'weekly';
    const isTwiceMonthly2 = freq2 === 'twice_monthly';

    if (isWeekly2 || isBiweekly) {
        const interval = isWeekly2 ? 7 : 14;
        let pay = new Date(first);
        const diffDays = Math.floor((today - pay) / msPerDay);
        if (diffDays > 0) {
            const periods = Math.floor(diffDays / interval);
            pay = new Date(pay.getTime() + periods * interval * msPerDay);
        }
        while (pay < today) pay = new Date(pay.getTime() + interval * msPerDay);
        while (dates.length < n) {
            dates.push(new Date(pay));
            pay = new Date(pay.getTime() + interval * msPerDay);
        }
    } else if (isTwiceMonthly2) {
        let yr = today.getFullYear();
        let mo = today.getMonth();
        while (dates.length < n) {
            const daysInMonth = new Date(yr, mo + 1, 0).getDate();
            const mid = new Date(yr, mo, 15, 12, 0, 0);
            const last = new Date(yr, mo, daysInMonth, 12, 0, 0);
            if (mid >= today && mid >= first && dates.length < n) dates.push(mid);
            if (last >= today && last >= first && dates.length < n) dates.push(last);
            mo++;
            if (mo > 11) { mo = 0; yr++; }
        }
    } else {
        const payDay = first.getDate();
        let yr = today.getFullYear();
        let mo = today.getMonth();
        while (dates.length < n) {
            const daysInMonth = new Date(yr, mo + 1, 0).getDate();
            const actualDay = Math.min(payDay, daysInMonth);
            const candidate = new Date(yr, mo, actualDay, 12, 0, 0);
            if (candidate >= today && candidate >= first) dates.push(candidate); // #705
            mo++;
            if (mo > 11) {
                mo = 0;
                yr++;
            }
        }
    }

    // #679: the list stops at the end date, so an ended income has none.
    const end = getIncomeEndDate(income);
    return end ? dates.filter(d => dateToISO(d) <= end) : dates;
}

// Parses the leading YYYY-MM-DD of a bonus date string (also tolerates a
// legacy full ISO timestamp). Returns { y, m (0-based), d } or null.
function _parseBonusYmd(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
    if (!match) return null;
    return { y: Number(match[1]), m: Number(match[2]) - 1, d: Number(match[3]) };
}

function _ymdKey(y, m, d) {
    return y * 10000 + m * 100 + d;
}

// The occurrence of a bonus in a given year, or null (issue #290). A one-time
// bonus occurs only in its own year. An annual bonus (recurringAnnually) occurs
// on `date`'s month and day in `date`'s year and every later year, through
// `recurUntil` (inclusive) when set. A Feb 29 date falls on Feb 28 in
// non-leap years (clamped to the month's last day).
function _bonusOccurrenceInYear(bonus, year) {
    const start = _parseBonusYmd(bonus?.date);
    if (!start || year < start.y) return null;
    if (!bonus.recurringAnnually && year !== start.y) return null;
    const lastDay = new Date(year, start.m + 1, 0).getDate();
    const day = Math.min(start.d, lastDay);
    const until = bonus.recurringAnnually ? _parseBonusYmd(bonus.recurUntil) : null;
    if (until && _ymdKey(year, start.m, day) > _ymdKey(until.y, until.m, until.d)) return null;
    return new Date(year, start.m, day);
}

// THE single rule for when a bonus lands (issue #290). Every per-month bonus
// consumer must go through this; never compare `bonus.date`'s month directly.
// Returns the occurrence dates (local midnight) in the month: zero or one.
export function getBonusDatesInMonth(bonus, year, month) {
    const occurrence = _bonusOccurrenceInYear(bonus, year);
    return occurrence && occurrence.getMonth() === month ? [occurrence] : [];
}

// The first occurrence on or after `fromDate` (date part only), or null when
// the bonus has none left (a one-time bonus in the past, or an ended series).
export function getNextBonusDate(bonus, fromDate) {
    const from = fromDate instanceof Date ? fromDate : new Date();
    const fromKey = _ymdKey(from.getFullYear(), from.getMonth(), from.getDate());
    const start = _parseBonusYmd(bonus?.date);
    if (!start) return null;
    const firstYear = Math.max(from.getFullYear(), start.y);
    for (let year = firstYear; year <= firstYear + 1; year++) {
        const occurrence = _bonusOccurrenceInYear(bonus, year);
        if (occurrence && _ymdKey(occurrence.getFullYear(), occurrence.getMonth(), occurrence.getDate()) >= fromKey) {
            return occurrence;
        }
    }
    return null;
}

export function computeMonthlyBonusesForMonth(bonuses, year, month) {
    return (bonuses || []).reduce((sum, b) => {
        return sum + getBonusDatesInMonth(b, year, month).length * (b.amount || 0);
    }, 0);
}

// Returns the take-home (net) amount for a single paycheck after applying
// the income's optional withholdingPercent (issue #251) — 0 by default, so
// an income record with no withholding set returns its raw `amount`
// unchanged (fully backward compatible).
// #678: `date` (a Date or 'YYYY-MM-DD'; default today) picks the gross amount
// in effect on that day; withholding applies to it.
export function computeNetIncomeAmount(income, date) {
    const pct = income?.withholdingPercent || 0;
    const iso = typeof date === 'string' ? date : dateToISO(date instanceof Date ? date : new Date());
    return getAmountOn(income, iso) * (1 - pct / 100);
}

// Returns the net (take-home) monthly income total — every call site is a
// cash-flow/affordability calculation, so withholding is applied here rather
// than at each caller (issue #251). Bonuses are never withheld.
export function computeMonthlyIncomeForMonth(incomes, bonuses, year, month) {
    let monthlyTotal = 0;
    for (const inc of (incomes || [])) {
        for (const payDate of getIncomePaydaysInMonth(inc, year, month)) {
            monthlyTotal += computeNetIncomeAmount(inc, payDate);
        }
    }
    monthlyTotal += computeMonthlyBonusesForMonth(bonuses, year, month);
    return { monthlyTotal };
}

// Sum of this month's active savings contributions (emergency fund monthly
// contributions + sinking fund monthly allocations) — shared by Health's
// Savings Rate card and the Savings page's rate summary panel (issue #303)
// so the two pages can never disagree about what counts as "saving".
export function computeTotalSavingsContribution(app) {
    // #680: a target_date fund counts its live required amount, never the stored one.
    const todayISO = dateToISO(new Date());
    return (app.emergencyFunds || []).reduce((s, f) => s + (f.monthlyContribution || 0), 0) +
           (app.sinkingFunds   || []).reduce((s, f) => s + getEffectiveMonthlyAllocation(f, todayISO), 0);
}

// Single source of truth for the "Savings Rate" shown on both the Health card and
// the Savings page summary (issue #427). Definition: active monthly savings
// contributions (emergency fund + sinking fund) divided by this month's NET income
// (salary after withholding + bonuses, i.e. computeMonthlyIncomeForMonth). Recurring
// inflows (reimbursements etc., #252) are deliberately NOT in the denominator: they
// are cash-flow items, not earned income, and Health's DTI/trend use the same basis.
// Returns { contribution, income, ratio, pct } where pct is ratio*100 capped at 100.
export function computeSavingsRate(app, year, month) {
    const contribution = computeTotalSavingsContribution(app);
    const { monthlyTotal: income } = computeMonthlyIncomeForMonth(app.incomes, app.bonuses, year, month);
    const ratio = income > 0 ? contribution / income : 0;
    return { contribution, income, ratio, pct: Math.min(ratio * 100, 100) };
}

export function dailyCompoundInterest(balance, aprPct, days) {
    const dailyRate = (aprPct || 0) / 100 / 365;
    return balance * (Math.pow(1 + dailyRate, days) - 1);
}

export function computeInterestPaidToDate(debt) {
    const isCC = !debt.debtType || debt.debtType === 'creditCard';
    if (!debt.debtStartDate || !isCC) return null;

    const start = new Date(debt.debtStartDate + 'T12:00:00');
    const today = new Date();
    if (isNaN(start.getTime()) || start >= today) return null;

    const origBal = debt.originalBalance || debt.accountBalance;
    const dailyRate = (debt.interestRate || 0) / 100 / 365;
    const days = Math.floor((today - start) / (1000 * 60 * 60 * 24));
    if (days <= 0) return null;

    const totalAccrued = origBal * (Math.pow(1 + dailyRate, days) - 1);
    const principalPaid = Math.max(0, origBal - debt.accountBalance);
    const interestPaid = Math.max(0, totalAccrued - principalPaid);
    return { interestPaid, days, start };
}

export function buildPersonPillsHtml(personIds, persons) {
    if (!personIds || !personIds.length || !persons || !persons.length) return '';
    const names = personIds.map(id => (persons || []).find(p => p.id === id)?.name).filter(Boolean);
    return names.map(n => `<span class="person-pill">${escapeHtml(n)}</span>`).join('');
}

export function getBillsByDayForMonth(bills, year, month) {
    const dayBills = {};
    for (const bill of (bills || [])) {
        if (!bill.dueDay) continue;
        const daysInM = new Date(year, month + 1, 0).getDate();
        const day = Math.min(bill.dueDay, daysInM);
        if (!dayBills[day]) dayBills[day] = [];
        dayBills[day].push(bill);
    }
    return dayBills;
}

export function getExpensesByDayForMonth(expenses, year, month) {
    const dayExpenses = {};
    for (const exp of (expenses || [])) {
        if (!exp.date) continue;
        const ed = new Date(exp.date);
        if (ed.getFullYear() === year && ed.getMonth() === month) {
            const day = ed.getDate();
            if (!dayExpenses[day]) dayExpenses[day] = [];
            dayExpenses[day].push(exp);
        }
    }
    return dayExpenses;
}

export function getBonusesByDayForMonth(bonuses, year, month) {
    const dayBonuses = {};
    for (const b of (bonuses || [])) {
        for (const occurrence of getBonusDatesInMonth(b, year, month)) {
            const day = occurrence.getDate();
            if (!dayBonuses[day]) dayBonuses[day] = [];
            dayBonuses[day].push(b);
        }
    }
    return dayBonuses;
}

export function getIncomeEventsByMonthForRange(incomes, startDate, endDate) {
    const byMonth = new Map();
    if (!startDate || !endDate) return byMonth;

    let y = startDate.getFullYear();
    let m = startDate.getMonth();
    const endY = endDate.getFullYear();
    const endM = endDate.getMonth();

    while (y < endY || (y === endY && m <= endM)) {
        const key = `${y}-${m}`;
        const events = [];
        for (const inc of (incomes || [])) {
            const paydays = getIncomePaydaysInMonth(inc, y, m);
            for (const payDate of paydays) {
                events.push({ name: inc.name, amount: getAmountOn(inc, dateToISO(payDate)), day: payDate.getDate() });
            }
        }
        byMonth.set(key, events);

        m++;
        if (m > 11) {
            m = 0;
            y++;
        }
    }

    return byMonth;
}

/** True for recurring template types that add money (issue #252): 'income' and 'reimbursement'. */
export function isRecurringInflow(template) {
    return template?.type === 'income' || template?.type === 'reimbursement';
}

/**
 * True for a ledger leg that moves money between the user's own accounts (issue #566):
 * a one-off transfer (type 'transfer') or a recurring transfer template's leg
 * (type 'recurring' + isTransferLeg). Reports must never count these as income or spending.
 */
export function isTransferLegTx(tx) {
    return !!tx && (tx.type === 'transfer' || tx.isTransferLeg === true);
}

// ── Mobile collapsibles & filter disclosures (issue #428) ────────────────
// A `[data-collapse-toggle="<bodyId>"]` button controls the element with that
// id. Below 768px the body is hidden by CSS unless it carries `.is-open`; on
// desktop the toggle is hidden and the body is always shown. The open set is
// module-level so re-rendered markup (the Ledger rebuilds its filter bar on
// every change) can restore the state with isCollapsibleOpen().
const _collapsibleState = new Map();

// #499: link a field to the error message about it. Sets aria-invalid and adds
// the error element's id to the field's aria-describedby token list (other
// tokens, such as the password strength meter's, are kept), so a screen reader
// user who returns to the field hears the error again. Both are cleared when
// the user edits the field, or by clearFieldInvalid().
export function markFieldInvalid(field, errorEl) {
    if (!field || !errorEl || !errorEl.id) return;
    field.setAttribute('aria-invalid', 'true');
    const ids = new Set((field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
    ids.add(errorEl.id);
    field.setAttribute('aria-describedby', [...ids].join(' '));
    if (!field._a11yInvalidListener) {
        field._a11yInvalidListener = () => clearFieldInvalid(field, errorEl);
        field.addEventListener('input', field._a11yInvalidListener);
    }
}

export function clearFieldInvalid(field, errorEl) {
    if (!field) return;
    field.removeAttribute('aria-invalid');
    if (errorEl && errorEl.id) {
        const ids = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(t => t && t !== errorEl.id);
        if (ids.length) field.setAttribute('aria-describedby', ids.join(' '));
        else field.removeAttribute('aria-describedby');
    }
    if (field._a11yInvalidListener) {
        field.removeEventListener('input', field._a11yInvalidListener);
        field._a11yInvalidListener = null;
    }
}

const NON_TEXT_INPUTS = new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image']);

// True for a control that takes typed text (text-like inputs, textarea,
// select, contenteditable). Live refresh waits while one has focus. The phone
// tab bar (#731) hides for the subset that raises a keyboard (ui.js
// raisesKeyboard: not a select or a date/time picker).
export function isTextEntryElement(el) {
    if (!el) return false;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable) return true;
    return el.tagName === 'INPUT' && !NON_TEXT_INPUTS.has((el.type || '').toLowerCase());
}

// Lock a form or modal while its save is pending (#459). A second submit
// while busy is ignored (returns undefined without calling fn), so a double
// click can't create two records. Text fields go read-only rather than
// disabled, so the focused field keeps focus and nothing typed mid-save is
// lost to the form reset; buttons, selects and checkboxes are disabled.
// Only controls this call changed are restored.
export async function withBusy(root, fn) {
    if (!root) return fn();
    if (root.getAttribute('aria-busy') === 'true') return undefined;
    root.setAttribute('aria-busy', 'true');
    const locked = [];
    for (const el of root.querySelectorAll('input, textarea, select, button')) {
        const isText = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'reset', 'file'].includes(el.type));
        const prop = isText ? 'readOnly' : 'disabled';
        if (el[prop]) continue;
        el[prop] = true;
        locked.push([el, prop]);
    }
    try {
        return await fn();
    } finally {
        for (const [el, prop] of locked) el[prop] = false;
        root.removeAttribute('aria-busy');
    }
}

export function isCollapsibleOpen(bodyId, defaultOpen = false) {
    return _collapsibleState.has(bodyId) ? _collapsibleState.get(bodyId) : defaultOpen;
}

export function setCollapsibleOpen(bodyId, open) {
    _collapsibleState.set(bodyId, open);
    const body = document.getElementById(bodyId);
    if (body) body.classList.toggle('is-open', open);
    document.querySelectorAll('[data-collapse-toggle]').forEach(btn => {
        if (btn.getAttribute('data-collapse-toggle') !== bodyId) return;
        btn.setAttribute('aria-expanded', String(open));
        btn.classList.toggle('is-open', open);
        if (btn.classList.contains('debt-form-toggle')) btn.classList.toggle('debt-form-toggle--open', open);
    });
}

export function buildFiltersLabel(activeCount) {
    return activeCount > 0 ? t('filters.labelActive', { count: activeCount }) : t('filters.label');
}

// Recompute the "Filters (n active)" label of every DOM-counted disclosure:
// a select counts as active when its value differs from its first option.
// Selects marked `data-no-count` (sort/group-by) are not filters.
export function refreshFilterDisclosureCounts(root = document) {
    root.querySelectorAll('[data-filters-count="dom"]').forEach(btn => {
        const body = document.getElementById(btn.getAttribute('data-collapse-toggle'));
        if (!body) return;
        let n = 0;
        body.querySelectorAll('select:not([data-no-count])').forEach(sel => {
            const first = sel.options[0];
            if (first && sel.value !== first.value) n++;
        });
        btn.textContent = buildFiltersLabel(n);
        btn.classList.toggle('filters-disclosure-toggle--active', n > 0);
    });
}
