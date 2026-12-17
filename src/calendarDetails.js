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
import { plannedDebtPayment, isStatementPaid, getRecordedStatements } from './debtPayoffSchedule.js';
import { getLoanBalanceOn, getLoanPayoffISO, getLoanSyncUpdate } from './recurringOccurrences.js';
import { buildProjectedAccountTransactions, UNLINKED_KEY } from './projectionCore.js';
import { getEffectiveAmount } from './ledgerStateCore.js';
import { computeNetIncomeAmount, getNextIncomePayDates, dateToISO } from './utils.js';
import { RECONCILIATION_ADJUSTS_BALANCE } from './settingsSchema.js';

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

// #870: "Balance today" is the balance before any payment due today, so on a
// due date it differs from "Balance after this payment".
function dayBefore(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}

// ctx: { eventISO, todayISO, payment, schedule, accountName, persons }
export function describeDebt(debt, ctx) {
    const { eventISO, todayISO, payment, schedule, accountName, persons } = ctx;
    const ahead = eventISO >= todayISO;
    const minimum = Number(debt.minimumPayment) || 0;
    const planned = plannedDebtPayment(debt, []);
    const fromPlan = schedule?.fromPlan === true;
    // #865: the committed plan's payment, when it is above the minimum.
    const aboveMinimum = fromPlan ? Number(payment) > minimum : planned > minimum;
    const statementPaid = isStatementPaid(debt);
    // #874: a month with a statement entered for it shows the real bill.
    const billed = getRecordedStatements(debt).some(s => s.dueISO.slice(0, 7) === eventISO.slice(0, 7));
    const lines = [];
    if (Number(payment) > 0 && (billed || aboveMinimum)) {
        lines.push(billed ? `Statement balance: ${formatUsd(payment)}` : `Planned payment: ${formatUsd(payment)}${statementPaid ? ' (estimate)' : ''}`);
        // A last, partial payment can be smaller than the minimum.
        if (minimum > 0) lines.push(`Minimum due: ${formatUsd(Math.min(minimum, payment))}`);
    } else if (Number(payment) > 0) {
        lines.push(`Minimum due: ${formatUsd(payment)}`);
    }
    let balanceToday = null;
    if (ahead && schedule) {
        balanceToday = schedule.balanceOn(dayBefore(todayISO));
        lines.push(`Balance today: ${formatUsd(balanceToday)}`);
        const [y, m] = eventISO.split('-').map(Number);
        const after = schedule.balanceAfterMonth(y, m - 1);
        if (after !== null) lines.push(`Balance after this payment: ${formatUsd(after)}`);
    }
    lines.push(`Interest rate: ${formatRate(getDebtRateOn(debt, eventISO))}`);
    lines.push(promoLine(debt, eventISO));
    if (ahead && fromPlan) {
        if (schedule.paidOffOn) lines.push(`Est. payoff (your plan): ${formatMonthYear(schedule.paidOffOn)}`);
    } else if (ahead && schedule && planned > 0) {
        const label = aboveMinimum ? 'Est. payoff' : 'Est. payoff (minimums)';
        if (schedule.neverPaysOff) lines.push(`${label}: never at ${aboveMinimum ? 'this payment' : 'minimums'}`);
        else if (schedule.paidOffOn) lines.push(`${label}: ${formatMonthYear(schedule.paidOffOn)}`);
    }
    const original = Number(debt.originalBalance);
    if (!statementPaid && balanceToday !== null && original > 0 && original > balanceToday) {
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
        const after = getLoanBalanceOn(debt, incomes, eventISO);
        if (after !== null) {
            // The stored balance less the deductions since it was entered or
            // synced: the schedule's own rows ignore extra payments (#870).
            const synced = getLoanSyncUpdate(debt, incomes, dayBefore(todayISO));
            lines.push(`Balance today: ${formatUsd(synced ? synced.accountBalance : debt.accountBalance)}`);
            // A balance as of the event's date already includes its deduction.
            const included = hasText(debt.balanceAsOf) && eventISO <= debt.balanceAsOf;
            if (!included) lines.push(`Balance after this payment: ${formatUsd(after)}`);
        }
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

// Stored frequency values (incomes and recurring templates) in words.
const FREQUENCY_LABELS = {
    weekly: 'Weekly', biweekly: 'Every 2 weeks', 'bi-weekly': 'Every 2 weeks', twice_monthly: 'Twice a month',
    monthly: 'Monthly', quarterly: 'Quarterly', yearly: 'Yearly', biennial: 'Every 2 years',
};

function frequencyLine(frequency) {
    return line('Frequency', FREQUENCY_LABELS[frequency] || (typeof frequency === 'string' ? frequency : null));
}

export function recurringTypeLabel(type) {
    return type === 'reimbursement' ? 'Reimbursement'
        : type === 'income' ? 'Income'
        : type === 'transfer' ? 'Transfer' : 'Subscription';
}

// End-of-day balance per account, the Ledger's running balance
// (getLedgerTransactions in ledgerTransactions.js, which this pure module cannot
// import): startingBalance seeds the first of LAST month, and with "Reconciliation
// adjusts balance" on a reconciliation row snaps to its statement balance. The
// window runs 14 months so it reaches the feed's 12 months ahead.
// Map<accountId, [[iso, balance], ...]> in date order, the first pair
// ['0000-00-00', startingBalance]. Run it inside withProjectionCache.
export function buildAccountDayBalances(app, now) {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const accountMap = buildProjectedAccountTransactions(app, start.getFullYear(), start.getMonth(), 14, now);
    const adjustsBalance = (app.settings || []).find(s => s.key === RECONCILIATION_ADJUSTS_BALANCE)?.value === true;
    const result = new Map();
    for (const account of app.accounts || []) {
        const entry = accountMap[account.id];
        if (!entry || account.id === UNLINKED_KEY) continue;
        let balance = Number(account.startingBalance) || 0;
        const days = [['0000-00-00', Math.round(balance * 100) / 100]];
        for (const tx of entry.txs) {
            balance += tx.type === 'reconciliation' && tx.meta && adjustsBalance
                ? tx.meta.statementBalance - balance
                : getEffectiveAmount(app, tx);
            const iso = dateToISO(tx.date);
            const rounded = Math.round(balance * 100) / 100;
            if (days[days.length - 1][0] === iso) days[days.length - 1][1] = rounded;
            else days.push([iso, rounded]);
        }
        result.set(account.id, days);
    }
    return result;
}

// The account's balance at the end of `iso`; null for an unknown account or a
// day before today.
export function balanceAfterDay(dayBalances, accountId, iso, todayISO) {
    if (iso < todayISO) return null;
    const days = dayBalances?.get(accountId);
    if (!days) return null;
    let result = null;
    for (const [day, balance] of days) {
        if (day > iso) break;
        result = balance;
    }
    return result;
}

function accountName(ctx, id) {
    const account = ctx.accountsById?.get(id);
    return account && hasText(account.name) ? account.name.trim() : null;
}

function afterLine(ctx, accountId, suffix) {
    const name = accountName(ctx, accountId);
    const balance = name ? balanceAfterDay(ctx.dayBalances, accountId, ctx.eventISO, ctx.todayISO) : null;
    return balance === null ? null : `${name} after ${suffix}: ${formatUsd(balance)}`;
}

function amountLine(label, amount) {
    return Number(amount) > 0 ? `${label}: ${formatUsd(amount)}` : null;
}

// ctx (bill, recurring, income, expense): { eventISO, todayISO, amount, accountsById, persons, dayBalances }
export function describeBill(bill, ctx) {
    return [
        amountLine('Amount due', ctx.amount),
        Number(bill.dueDay) > 0 ? `Due: day ${Number(bill.dueDay)} of each month` : null,
        line('Paid from', accountName(ctx, bill.accountId)),
        line('Category', bill.category),
        afterLine(ctx, bill.accountId, 'this bill'),
    ].filter(Boolean);
}

export function describeRecurring(template, ctx) {
    const transfer = template.type === 'transfer';
    // amount-read-ok: an amount-change entry, not the template's own amount
    const next = (Array.isArray(template.amountChanges) ? template.amountChanges : [])
        .filter(c => typeof c?.from === 'string' && c.from > ctx.eventISO)
        .sort((a, b) => (a.from < b.from ? -1 : 1))[0];
    return [
        amountLine('Amount', ctx.amount),
        `Type: ${recurringTypeLabel(template.type)}`,
        frequencyLine(template.frequency),
        line(transfer ? 'From' : 'Account', accountName(ctx, template.accountId)),
        transfer ? line('To', accountName(ctx, template.targetAccountId)) : null,
        line('Category', template.category),
        line('Ends', template.endDate),
        next ? `Changes to: ${formatUsd(next.amount)} from ${next.from}` : null, // amount-read-ok: amount-change entry
        afterLine(ctx, template.accountId, 'this'),
    ].filter(Boolean);
}

export function describeIncome(income, ctx) {
    const withheld = Number(income.withholdingPercent) > 0;
    const [y, m, d] = ctx.eventISO.split('-').map(Number);
    const next = getNextIncomePayDates(income, 1, new Date(y, m - 1, d + 1, 12))[0];
    return [
        withheld ? amountLine('Net pay', computeNetIncomeAmount(income, ctx.eventISO)) : amountLine('Amount', ctx.amount),
        withheld ? amountLine('Gross pay', ctx.amount) : null,
        frequencyLine(income.frequency),
        line('Deposited to', accountName(ctx, income.accountId)),
        ownerLine(income.personId === null || income.personId === undefined ? [] : [income.personId], null, ctx.persons),
        next ? `Next payday: ${dateToISO(next)}` : null,
        afterLine(ctx, income.accountId, 'this deposit'),
    ].filter(Boolean);
}

export function describeExpense(expense, ctx) {
    return [
        amountLine('Budget', ctx.amount),
        `Date: ${ctx.eventISO}`,
        line('Paid from', accountName(ctx, expense.accountId)),
        line('Category', expense.category),
        afterLine(ctx, expense.accountId, 'this expense'),
    ].filter(Boolean);
}
