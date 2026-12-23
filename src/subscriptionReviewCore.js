// Subscription review (#939): which recurring templates are subscriptions,
// what each really costs a year, when it next charges, whether its price rose,
// and the reminders before renewals, trial ends and cancel-by dates.
//
// Pure and DOM-free: the Recurring page, Health and the server's notifications
// job (through notificationsCore.js) share it. Never import ui.js,
// postgresSync.js, settings.js, storage.js or any DOM/network module from here.
// Dates are local YYYY-MM-DD strings; `todayIso` is always passed in, so the
// server and pinned-clock tests decide what "today" is.

import { getAmountOn, getAmountChangeSummary } from './amountSchedule.js';
import { getRecurringOccurrencesInMonth } from './recurringOccurrences.js';
import { dateToISO } from './utils.js';

const PER_YEAR = { weekly: 52, biweekly: 26, monthly: 12, quarterly: 4, yearly: 1, biennial: 0.5 };
const RENEWAL_FREQUENCIES = ['yearly', 'biennial'];
const RENEWAL_DAYS = 14;
const TRIAL_DAYS = 3;
const CANCEL_BY_DAYS = 3;
const REVIEW_MAX_AGE_DAYS = 365;
// Biennial charges are up to 24 months apart, plus the month we start in.
const SCAN_MONTHS = 25;

function round2(n) {
    return Math.round(n * 100) / 100;
}

function isIso(s) {
    return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
}

function dayNumber(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d) / 86400000;
}

function daysBetween(fromIso, toIso) {
    return dayNumber(toIso) - dayNumber(fromIso);
}

function isSubscriptionCategory(category) {
    const c = String(category ?? '').trim().toLowerCase();
    return c === 'subscription' || c === 'subscriptions';
}

// Paused as of `todayIso` (the occurrence engine checks pauses against the real
// clock, so this module applies them itself).
function isPausedOn(t, todayIso) {
    if (!t?.paused) return false;
    return !(isIso(t.pauseUntil) && todayIso >= t.pauseUntil);
}

export function isInSubscriptionReview(t, todayIso) {
    if (!t || t.archived || t.type !== 'subscription') return false;
    if (isIso(t.endDate) && t.endDate < todayIso) return false;
    if (t.subscriptionReview === 'always') return true;
    if (t.subscriptionReview === 'never') return false;
    return isSubscriptionCategory(t.category);
}

export function annualCost(t, todayIso) {
    const perYear = PER_YEAR[t?.frequency] ?? PER_YEAR.monthly;
    return round2(getAmountOn(t, todayIso) * perYear);
}

export function nextCharge(t, todayIso) {
    if (!t) return null;
    let from = todayIso;
    if (isPausedOn(t, todayIso)) {
        if (!isIso(t.pauseUntil)) return null;
        from = t.pauseUntil;
    }
    const unpaused = { ...t, paused: false, archived: false };
    let [year, month] = from.split('-').map(Number);
    month -= 1;
    for (let i = 0; i < SCAN_MONTHS; i++) {
        const dates = getRecurringOccurrencesInMonth(unpaused, year, month).map(dateToISO).sort();
        const hit = dates.find(d => d >= from);
        if (hit) return { date: hit, amount: getAmountOn(t, hit) };
        month += 1;
        if (month === 12) { month = 0; year += 1; }
    }
    return null;
}

export function priceChange(t, todayIso) {
    const s = getAmountChangeSummary(t, todayIso);
    if (s.previous === null || !s.previousUntil) return null;
    const on = s.changes.find(c => !c.isFuture)?.from;
    if (!on || daysBetween(on, todayIso) > REVIEW_MAX_AGE_DAYS) return null;
    if (!(s.current > s.previous)) return null;
    const pct = s.previous > 0 ? Math.round(((s.current - s.previous) / s.previous) * 1000) / 10 : null;
    return { from: s.previous, to: s.current, pct, on };
}

export function reviewStatus(t, todayIso) {
    if (isIso(t?.cancelBy)) return 'cancelPlanned';
    if (isIso(t?.trialEndsOn) && t.trialEndsOn >= todayIso) return 'trial';
    if (isPausedOn(t, todayIso)) return 'paused';
    return 'active';
}

export function needsReview(t, todayIso) {
    if (!isIso(t?.lastReviewedOn)) return true;
    return daysBetween(t.lastReviewedOn, todayIso) > REVIEW_MAX_AGE_DAYS;
}

export function subscriptionReviewRows(templates, todayIso) {
    const rows = (Array.isArray(templates) ? templates : [])
        .filter(t => isInSubscriptionReview(t, todayIso))
        .map(t => {
            const annual = annualCost(t, todayIso);
            return {
                template: t,
                annual,
                monthly: round2(annual / 12),
                next: nextCharge(t, todayIso),
                change: priceChange(t, todayIso),
                status: reviewStatus(t, todayIso),
                paused: isPausedOn(t, todayIso),
                needsReview: needsReview(t, todayIso)
            };
        })
        .sort((a, b) => b.annual - a.annual || String(a.template.name).localeCompare(String(b.template.name)));
    const counted = rows.filter(r => !r.paused);
    const annualTotal = round2(counted.reduce((sum, r) => sum + r.annual, 0));
    return {
        rows,
        count: rows.length,
        annualTotal,
        monthlyTotal: round2(annualTotal / 12),
        needsReviewCount: rows.filter(r => r.needsReview).length
    };
}

function reminder(t, reason, date, amount, todayIso) {
    return {
        type: 'subscriptionReminder',
        dedupeKey: `subscriptionReminder|${reason}|${t.id}|${date}`,
        episodeKey: null,
        params: { reason, templateId: t.id, name: t.name || null, date, amount, daysUntil: daysBetween(todayIso, date) }
    };
}

function within(date, todayIso, days) {
    if (!isIso(date)) return false;
    const n = daysBetween(todayIso, date);
    return n >= 0 && n <= days;
}

export function subscriptionReminderEvents(templates, todayIso) {
    const events = [];
    for (const t of Array.isArray(templates) ? templates : []) {
        if (!isInSubscriptionReview(t, todayIso) || isPausedOn(t, todayIso)) continue;
        if (RENEWAL_FREQUENCIES.includes(t.frequency)) {
            const next = nextCharge(t, todayIso);
            if (next && within(next.date, todayIso, RENEWAL_DAYS)) events.push(reminder(t, 'renewal', next.date, next.amount, todayIso));
        }
        if (within(t.trialEndsOn, todayIso, TRIAL_DAYS)) {
            events.push(reminder(t, 'trialEnd', t.trialEndsOn, getAmountOn(t, t.trialEndsOn), todayIso));
        }
        if (within(t.cancelBy, todayIso, CANCEL_BY_DAYS)) {
            events.push(reminder(t, 'cancelBy', t.cancelBy, getAmountOn(t, t.cancelBy), todayIso));
        }
    }
    return events;
}
