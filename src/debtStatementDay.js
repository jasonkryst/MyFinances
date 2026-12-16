// #873: the statement closing day on the debt form, inline editor and card, and
// #874: the latest statement balance in Update Balance and on the card. The
// dates and the hint come from the pure weekendRule.js and debtPayoffSchedule.js;
// the hint's wording is shared with the Health page (statementHintText).

import { escapeHtml, formatCurrency, formatShortDate, todayISO } from './utils.js';
import { t } from './i18n.js';
import { getNextStatementClose, getPurchaseDueDate, getStatementToEnter, parseStatementDay } from './weekendRule.js';
import { computeStatementHint, getRecordedStatement, getStatementStatus, isStatementPaid } from './debtPayoffSchedule.js';
import { statementHintText } from './health.js';

// { day } (null when empty) or { error } (a translated message).
export function readStatementDay(input) {
    const raw = String(input?.value ?? '').trim();
    // A number field reports text it cannot parse as an empty value.
    if (raw === '' && !input?.validity?.badInput) return { day: null };
    const day = parseStatementDay(raw);
    return day === null ? { error: t('debts.errStatementDay') } : { day };
}

export function renderInlineStatementDay(debt) {
    return `
                <div class="debt-detail"><label for="inline-statement-day-${debt.id}"><strong>${escapeHtml(t('debts.statementDayLabel'))}</strong></label>
                    <input id="inline-statement-day-${debt.id}" type="number" step="any" value="${debt.statementDay ?? ''}"></div>`;
}

// The card's "Statement closes" tile; '' without a closing day.
export function renderStatementCloseTile(debt, tile) {
    const close = debt.archived ? null : getNextStatementClose(debt, todayISO());
    return close ? tile(escapeHtml(t('debts.tileStatementCloses')), escapeHtml(`~${formatShortDate(close)}`)) : '';
}

// Shows the statement field in Update Balance for a card paid by statement
// balance (hidden for any other debt) and returns its reader: { fields } to
// store, {} to leave the stored statement alone, or { error }.
export function showStatementField(debt) {
    const input = document.getElementById('updateStatementInput');
    const next = isStatementPaid(debt) ? getStatementToEnter(debt, todayISO()) : null;
    document.getElementById('updateStatementGroup').classList.toggle('hidden', next === null);
    const recorded = getRecordedStatement(debt);
    const saved = next !== null && recorded?.closeISO === next.closeISO;
    input.value = saved ? Number(recorded.amount).toFixed(2) : '';
    document.getElementById('updateStatementHint').textContent = next === null ? ''
        : t('debts.updateStatementHint', { close: formatShortDate(next.closeISO), due: formatShortDate(next.dueISO) });
    return () => {
        if (next === null) return {};
        const raw = input.value.trim();
        // A number field reports text it cannot parse as an empty value.
        if (raw === '' && !input.validity.badInput) return saved ? { fields: { statementBalance: null, statementClosedOn: null } } : {};
        const amount = raw === '' ? NaN : Number(raw);
        if (!(amount >= 0 && amount <= 1e9)) return { error: t('debts.errStatementBalance') };
        return { fields: { statementBalance: Math.round(amount * 100) / 100, statementClosedOn: next.closeISO } };
    };
}

function statementStatusText(debt, today) {
    const statement = getStatementStatus(debt, today);
    if (statement === null) return '';
    if (statement.status === 'enter') return t('debts.statementEnterNew');
    const due = formatShortDate(statement.dueISO);
    return statement.amount > 0 ? t('debts.statementWillPay', { amount: formatCurrency(statement.amount), due }) : t('debts.statementNothing', { due });
}

// The statement, what to pay before the close, and when today's purchases are due.
export function renderStatementNotes(debt) {
    if (debt.archived) return '';
    const today = todayISO();
    const hint = computeStatementHint(debt, today);
    const due = getPurchaseDueDate(debt, today);
    return [
        statementStatusText(debt, today),
        hint ? statementHintText(hint) : '',
        due ? t('debts.purchasesDue', { date: formatShortDate(due) }) : '',
    ].filter(Boolean).map(text => `<div class="debt-util-detail">${escapeHtml(text)}</div>`).join('');
}
