// #873: the statement closing day on the debt form, inline editor and card. The
// dates and the hint come from the pure weekendRule.js and debtPayoffSchedule.js;
// the hint's wording is shared with the Health page (statementHintText).

import { escapeHtml, formatShortDate, todayISO } from './utils.js';
import { t } from './i18n.js';
import { getNextStatementClose, getPurchaseDueDate, parseStatementDay } from './weekendRule.js';
import { computeStatementHint } from './debtPayoffSchedule.js';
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

// What to pay before the close, and when today's purchases are due.
export function renderStatementNotes(debt) {
    if (debt.archived) return '';
    const today = todayISO();
    const hint = computeStatementHint(debt, today);
    const due = getPurchaseDueDate(debt, today);
    return [
        hint ? statementHintText(hint) : '',
        due ? t('debts.purchasesDue', { date: formatShortDate(due) }) : '',
    ].filter(Boolean).map(text => `<div class="debt-util-detail">${escapeHtml(text)}</div>`).join('');
}
