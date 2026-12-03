// How an income's pay has changed over time, built from its dated amount changes
// (#678). Pure and DOM-free: the Income card's "pay history" chart draws it.
// Only history is charted: a change scheduled for the future is not included.

import { getAmountOn, getAmountChangeSummary } from './amountSchedule.js';

// Returns null when the income has no change on or before today (nothing to
// chart); otherwise { points, first, current, change, pct } where points are
// { date, amount } in date order: the starting amount, each past change, and a
// closing point at today (or at the end date of an income that has ended) so the
// last level is drawn out to the present.
export function buildPayHistory(income, todayIso) {
    const endIso = income?.endDate && income.endDate < todayIso ? income.endDate : todayIso;
    const past = getAmountChangeSummary(income, todayIso).changes
        .filter(c => !c.isFuture && c.from <= endIso)
        .reverse();
    if (past.length === 0) return null;

    const first = getAmountOn(income, '0000-01-01');
    const start = income.firstPayDate && income.firstPayDate < past[0].from ? income.firstPayDate : past[0].from;
    const points = [{ date: start, amount: first }, ...past.map(c => ({ date: c.from, amount: c.amount }))];
    const last = points[points.length - 1];
    if (last.date < endIso) points.push({ date: endIso, amount: last.amount });

    const current = last.amount;
    const change = Math.round((current - first) * 100) / 100;
    const pct = first !== 0 ? Math.round((change / first) * 1000) / 10 : null;
    return { points, first, current, change, pct };
}
