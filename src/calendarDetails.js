// #864: the detailed DESCRIPTION lines of calendar feed events, one builder per
// event type. Pure and DOM-free: src/calendarCore.js calls these for both the
// browser's .ics download and the server's webcal feed (imported by relative
// path), so never import ui.js, postgresSync.js, settings.js, storage.js,
// i18n.js or any DOM or network module here.
//
// The feed is English with US dollars: language and currency are per-device
// preferences the server cannot see. Each builder returns `Label: value`
// lines and leaves out any line without a value; projected lines (balances
// ahead, payoff) appear only on events dated today or later.

import { hasPromo, isPromoActive, getDebtRateOn } from './promoApr.js';
import { getLoanBalanceOn, getLoanPayoffISO } from './recurringOccurrences.js';

const USD = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatUsd(n) {
    return USD.format(Math.round((Number(n) || 0) * 100) / 100);
}

// 'YYYY-MM-DD' -> 'Aug 2051'.
export function formatMonthYear(iso) {
    return `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
}

export function formatRate(rate) {
    return `${Number((Number(rate) || 0).toFixed(3))}% APR`;
}

function hasText(value) {
    return typeof value === 'string' && value.trim() !== '';
}

function line(label, value) {
    return hasText(value) ? `${label}: ${value.trim()}` : null;
}

// `Owner: Alex`, `Owners: Alex / Sam` or `Owners: Alex 60% / Sam 40%` (an
// unequal split, stored as fractions); ids without a person are skipped.
export function ownerLine(personIds, ownershipSplit, persons) {
    const byId = new Map((Array.isArray(persons) ? persons : []).map(p => [p.id, p]));
    const people = (Array.isArray(personIds) ? personIds : []).map(id => byId.get(id)).filter(p => p && hasText(p.name));
    if (people.length === 0) return null;
    if (people.length === 1) return `Owner: ${people[0].name.trim()}`;
    const shares = people.map(p => Number(ownershipSplit?.[p.id]));
    const unequal = shares.every(Number.isFinite) && shares.some(f => Math.abs(f - shares[0]) > 0.005);
    const names = people.map((p, i) => (unequal ? `${p.name.trim()} ${Math.round(shares[i] * 100)}%` : p.name.trim()));
    return `Owners: ${names.join(' / ')}`;
}

function promoLine(debt, eventISO) {
    if (!hasPromo(debt) || !isPromoActive(debt, eventISO)) return null;
    const deferred = debt.deferredInterest === true ? ', deferred interest' : '';
    return `Promo rate: ${formatRate(debt.promoRate).replace(' APR', '')} until ${debt.promoEndDate}, then ${formatRate(debt.interestRate)}${deferred}`;
}

// ctx: { eventISO, todayISO, payment, schedule, accountName, persons }
export function describeDebt(debt, ctx) {
    const { eventISO, todayISO, payment, schedule, accountName, persons } = ctx;
    const ahead = eventISO >= todayISO;
    const minimum = Number(debt.minimumPayment) || 0;
    const lines = [];
    if (Number(payment) > 0) lines.push(`Minimum due: ${formatUsd(payment)}`);
    let balanceToday = null;
    if (ahead && schedule) {
        balanceToday = schedule.balanceOn(todayISO);
        lines.push(`Balance today: ${formatUsd(balanceToday)}`);
        const [y, m] = eventISO.split('-').map(Number);
        const after = schedule.balanceAfterMonth(y, m - 1);
        if (after !== null) lines.push(`Balance after this payment: ${formatUsd(after)}`);
    }
    lines.push(`Interest rate: ${formatRate(getDebtRateOn(debt, eventISO))}`);
    lines.push(promoLine(debt, eventISO));
    if (ahead && schedule && minimum > 0) {
        if (schedule.neverPaysOff) lines.push('Est. payoff (minimums): never at minimums');
        else if (schedule.paidOffOn) lines.push(`Est. payoff (minimums): ${formatMonthYear(schedule.paidOffOn)}`);
    }
    const original = Number(debt.originalBalance);
    if (balanceToday !== null && original > 0 && original > balanceToday) {
        const pct = Math.round(((original - balanceToday) / original) * 100);
        lines.push(`Paid off so far: ${pct}% of ${formatUsd(original)}`);
    }
    lines.push(ownerLine(debt.personIds, debt.ownershipSplit, persons));
    lines.push(line('Paid from', accountName));
    lines.push(line('Category', debt.category));
    lines.push(line('Notes', debt.notes));
    return lines.filter(Boolean);
}

// ctx: { eventISO, todayISO, payment, persons, incomes }
export function describeRetirementLoan(debt, ctx) {
    const { eventISO, todayISO, payment, persons, incomes } = ctx;
    const ahead = eventISO >= todayISO;
    const income = (Array.isArray(incomes) ? incomes : []).find(i => i && i.id === debt.incomeId);
    const lines = [];
    if (Number(payment) > 0) lines.push(`Payment: ${formatUsd(payment)}`);
    if (ahead) {
        const today = getLoanBalanceOn(debt, incomes, todayISO);
        if (today !== null) lines.push(`Balance today: ${formatUsd(today)}`);
        const after = getLoanBalanceOn(debt, incomes, eventISO);
        if (after !== null) lines.push(`Balance after this payment: ${formatUsd(after)}`);
    }
    lines.push(`Interest rate: ${formatRate(getDebtRateOn(debt, eventISO))}`);
    if (ahead) {
        const payoff = getLoanPayoffISO(debt, incomes);
        if (payoff) lines.push(`Est. payoff: ${formatMonthYear(payoff)}`);
    }
    lines.push(ownerLine(debt.personIds, debt.ownershipSplit, persons));
    lines.push(line('Deducted from', income?.name));
    lines.push(line('Notes', debt.notes));
    return lines.filter(Boolean);
}
