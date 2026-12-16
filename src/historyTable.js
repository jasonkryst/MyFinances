// Shared pieces of the Balance History window's two tables (balances and, for a
// card paid by statement balance, statements). Text goes in through textContent.

import { t } from './i18n.js';

export function makeCell(text, labelText, className) {
    const td = document.createElement('td');
    td.textContent = text;
    td.dataset.label = labelText;
    if (className) td.className = className;
    return td;
}

// A Delete button that asks once more: the first press turns it into Confirm.
export function makeDeleteButton({ label, confirmLabel, onDelete }) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-secondary btn-small';
    btn.textContent = t('common.delete');
    btn.setAttribute('aria-label', label);
    btn.onclick = () => {
        if (btn.dataset.armed !== 'true') {
            btn.dataset.armed = 'true';
            btn.textContent = t('balanceHistory.confirmBtn');
            btn.classList.remove('btn-secondary');
            btn.classList.add('btn-danger');
            btn.setAttribute('aria-label', confirmLabel);
            return;
        }
        onDelete();
    };
    return btn;
}
