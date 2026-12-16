// "How you pay it" UI for debts: reads the method and amount from the add form
// and the inline editor, renders the inline fields and the card's planned
// payment. The rule itself lives in the pure debtPayoffSchedule.js.

import { escapeHtml, formatCurrency, sanitizeFiniteNumber, todayISO } from './utils.js';
import { t } from './i18n.js';
import { PAYMENT_METHODS, currentPlannedPayment, getStatementStatus, isFixedBelowMinimum, isStatementPaid } from './debtPayoffSchedule.js';

const METHOD_LABEL_KEYS = {
    minimum: 'debts.payMinimum',
    fixed: 'debts.payFixed',
    statement: 'debts.payStatement',
};

// Returns { fields } or { error } (a translated message). `minimum` is the
// minimum payment entered beside it: a fixed amount cannot be below it.
export function readPaymentMethod({ method, amount, minimum }) {
    if (method !== 'fixed' && method !== 'statement') return { fields: { paymentMethod: 'minimum', paymentAmount: null } };
    const paymentAmount = sanitizeFiniteNumber(String(amount ?? '').trim() || null, NaN, { min: 0, max: 1e9 });
    if (!(paymentAmount >= 0.01)) return { error: t('debts.errPayAmount') };
    if (method === 'fixed' && paymentAmount < minimum) {
        return { error: t('debts.errPayBelowMin', { amount: formatCurrency(minimum) }) };
    }
    return { fields: { paymentMethod: method, paymentAmount } };
}

export function readFormPaymentMethod(minimum) {
    return readPaymentMethod({
        method: document.querySelector('input[name="debtPaymentMethod"]:checked')?.value,
        amount: document.getElementById('debtPaymentAmount')?.value,
        minimum,
    });
}

// The inline editor's fields for one debt (ids inline-payment-*-<id>).
export function renderInlinePaymentFields(debt) {
    const id = debt.id;
    const current = debt.paymentMethod || 'minimum';
    const only = (methods, html, cls = '') => `<span class="${cls}${methods.split(' ').includes(current) ? '' : ' hidden'}" data-pay-for="${methods}">${escapeHtml(html)}</span>`;
    return `
        <div class="debt-detail"><label for="inline-payment-method-${id}"><strong>${escapeHtml(t('debts.payLegend'))}</strong></label>
            <select id="inline-payment-method-${id}">${PAYMENT_METHODS.map(m => `<option value="${m}"${m === current ? ' selected' : ''}>${escapeHtml(t(METHOD_LABEL_KEYS[m]))}</option>`).join('')}</select>
            ${PAYMENT_METHODS.map(m => only(m, t(`${METHOD_LABEL_KEYS[m]}Desc`), 'debt-pay-desc')).join('')}</div>
        <div class="debt-detail${current === 'minimum' ? ' hidden' : ''}" data-pay-for="fixed statement"><label for="inline-payment-amount-${id}"><strong>${only('fixed', t('debts.payFixedAmountLabel'))}${only('statement', t('debts.payUsualAmountLabel'))}</strong></label>
            <input id="inline-payment-amount-${id}" type="number" step="0.01" min="0.01" value="${escapeHtml(String(debt.paymentAmount ?? ''))}">
            ${only('statement', t('debts.payDoubleCountHint'), 'form-hint')}</div>`;
}

export function wireInlinePaymentFields(card, id) {
    const select = card.querySelector(`#inline-payment-method-${id}`);
    select?.addEventListener('change', () => {
        card.querySelectorAll('[data-pay-for]').forEach(node => node.classList.toggle('hidden', !node.dataset.payFor.split(' ').includes(select.value)));
    });
}

// null when there is nothing to save: the editor shows no payment method (a loan
// or a fixed-amount debt), or what it shows is refused but was already stored.
// Update Balance can raise the minimum past a fixed amount, and that must not
// block an edit to something else (#876).
export function readInlinePaymentMethod(debt, minimum) {
    const select = document.getElementById(`inline-payment-method-${debt.id}`);
    if (!select) return null;
    const amount = document.getElementById(`inline-payment-amount-${debt.id}`)?.value;
    const result = readPaymentMethod({ method: select.value, amount, minimum });
    const untouched = select.value === (debt.paymentMethod || 'minimum')
        && Number(amount) === Number(debt.paymentAmount) && minimum === Number(debt.minimumPayment);
    return result.error && untouched ? null : result;
}

// The card's "Planned payment" tile; '' for a debt paid the minimum.
export function renderPlannedPaymentTile(debt, tile) {
    if (!debt.paymentMethod || debt.paymentMethod === 'minimum') return '';
    // #874: until it is paid, the statement entered is the real amount.
    const statement = getStatementStatus(debt, todayISO());
    const billed = statement?.status === 'due';
    const estimate = isStatementPaid(debt) && !billed ? `<span class="amount-secondary">${escapeHtml(t('debts.payEstimate'))}</span>` : '';
    const below = isFixedBelowMinimum(debt)
        ? `<span class="amount-secondary">${escapeHtml(t('debts.payBelowMinNote', { amount: formatCurrency(debt.paymentAmount) }))}</span>` : '';
    return tile(escapeHtml(t('debts.tilePlannedPayment')), `${formatCurrency(billed ? statement.amount : currentPlannedPayment(debt, []))} ${estimate}${below}`, 'debt-detail--primary');
}
