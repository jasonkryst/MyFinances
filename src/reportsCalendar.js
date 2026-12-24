// Reports page: calendar grid and day-detail modal

import {
    formatCurrency,
    escapeHtml,
    getReportDate,
    formatMonthLong,
    formatLongDate
} from './utils.js';
import { t, plural } from './i18n.js';
import { getLedgerTransactionsForMonth, dueDayOfMonth } from './ledgerTransactions.js';
import { navigateToRecordCard } from './recordNavigation.js';
import { focusSoon } from './overlayFocus.js';

export function renderReportsCalendar(app) {
    const container = document.getElementById('reportsCalendar');
    if (!container) return;
    container.innerHTML = '';

    const rptDate = getReportDate(app);
    const year = rptDate.getFullYear();
    const month = rptDate.getMonth();
    const now = new Date();
    const isCurrentMonth = year === now.getFullYear() && month === now.getMonth();
    const today = isCurrentMonth ? now.getDate() : -1;

    const monthLabel = formatMonthLong(rptDate);
    const DAY_LABELS = ['daySun', 'dayMon', 'dayTue', 'dayWed', 'dayThu', 'dayFri', 'daySat'].map(k => t(`strategy.${k}`));

    const monthTxs = getLedgerTransactionsForMonth(app, year, month);
    const dayIncome = {};
    const dayBills = {};
    const dayExpenses = {};
    const dayDebts = {};
    const dayBonuses = {};
    const dayRecurring = {};

    const palette = ['#2563eb', '#dc2626', '#d97706', '#7c3aed', '#db2777', '#0891b2', '#65a30d', '#ea580c', '#6366f1'];
    const debtColorByName = {};
    let ci = 0;

    for (const tx of monthTxs) {
        const day = dueDayOfMonth(tx); // reports stay by due date
        if (tx.type === 'income' || tx.type === 'interest' || (tx.type === 'manual' && tx.amount >= 0)) {
            if (!dayIncome[day]) dayIncome[day] = [];
            dayIncome[day].push(tx);
            continue;
        }
        if (tx.type === 'bonus') {
            if (!dayBonuses[day]) dayBonuses[day] = [];
            dayBonuses[day].push(tx);
            continue;
        }
        if (tx.type === 'bill') {
            if (!dayBills[day]) dayBills[day] = [];
            dayBills[day].push(tx);
            continue;
        }
        if (tx.type === 'expense' || tx.type === 'manual') {
            if (!dayExpenses[day]) dayExpenses[day] = [];
            dayExpenses[day].push(tx);
            continue;
        }
        if (tx.type === 'recurring') {
            if (!dayRecurring[day]) dayRecurring[day] = [];
            dayRecurring[day].push(tx);
            continue;
        }
        if (tx.type === 'debt') {
            if (!dayDebts[day]) dayDebts[day] = [];
            if (!debtColorByName[tx.name]) {
                debtColorByName[tx.name] = palette[ci++ % palette.length];
            }
            dayDebts[day].push({ ...tx, _color: debtColorByName[tx.name] });
        }
    }

    const legendItems = [
        `<span class="rpt-cal-legend-item"><span class="rpt-cal-swatch rpt-cal-swatch--income"></span>${escapeHtml(t('reports.calLegendPayday'))}</span>`,
        `<span class="rpt-cal-legend-item"><span class="rpt-cal-swatch rpt-cal-swatch--bill"></span>${escapeHtml(t('reports.calLegendBill'))}</span>`,
        `<span class="rpt-cal-legend-item"><span class="rpt-cal-swatch rpt-cal-swatch--expense"></span>${escapeHtml(t('reports.calLegendExpense'))}</span>`,
        `<span class="rpt-cal-legend-item"><span class="rpt-cal-swatch rpt-cal-swatch--recurring"></span>${escapeHtml(t('reports.calLegendRecurring'))}</span>`,
        `<span class="rpt-cal-legend-item"><span class="rpt-cal-swatch rpt-cal-swatch--debt"></span>${escapeHtml(t('reports.calLegendDebt'))}</span>`,
        `<span class="rpt-cal-legend-item"><span class="rpt-cal-swatch rpt-cal-swatch--bonus"></span>${escapeHtml(t('reports.calLegendBonus'))}</span>`,
        isCurrentMonth ? `<span class="rpt-cal-legend-item"><span class="rpt-cal-swatch rpt-cal-swatch--today"></span>${escapeHtml(t('reports.calLegendToday'))}</span>` : ''
    ].filter(Boolean);

    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();

    let gridHTML = '<div class="rpt-cal-day-labels">';
    for (const dl of DAY_LABELS) gridHTML += `<div class="rpt-cal-day-label">${dl}</div>`;
    gridHTML += '</div><div class="rpt-cal-grid">';

    for (let i = 0; i < firstDay; i++) {
        gridHTML += '<div class="rpt-cal-cell rpt-cal-empty"></div>';
    }

    // Day cells render only a compact count of dots — full event details
    // (name, amount, icon) are shown in the day modal on click, since the
    // inline chips this used to render don't fit at any width without
    // wrapping or clipping. Data needed to render the modal is kept here
    // rather than re-derived on click.
    const dayDataMap = {};

    for (let day = 1; day <= daysInMonth; day++) {
        const incomes = dayIncome[day] || [];
        const bills = dayBills[day] || [];
        const expenses = dayExpenses[day] || [];
        const recurring = dayRecurring[day] || [];
        const debts = dayDebts[day] || [];
        const bonuses = dayBonuses[day] || [];
        const hasEvts = incomes.length || bills.length || expenses.length || recurring.length || debts.length || bonuses.length;
        const isToday = day === today;

        if (hasEvts) {
            dayDataMap[day] = { incomes, bills, expenses, recurring, debts, bonuses };
        }

        const dotTypes = [
            incomes.length && 'income',
            bills.length && 'bill',
            expenses.length && 'expense',
            recurring.length && 'recurring',
            debts.length && 'debt',
            bonuses.length && 'bonus'
        ].filter(Boolean);
        const eventCount = incomes.length + bills.length + expenses.length + recurring.length + debts.length + bonuses.length;

        const dotsHTML = dotTypes.map(dt => `<span class="rpt-cal-dot rpt-cal-dot--${dt}"></span>`).join('');
        const clickableAttrs = hasEvts ? ` data-cal-day="${day}" tabindex="0" role="button" aria-label="${escapeHtml(plural('reports.calEventsAria', eventCount, { day, date: formatLongDate(new Date(year, month, day)) }))}"` : '';

        gridHTML += `<div class="rpt-cal-cell${hasEvts ? ' rpt-cal-has-events' : ''}${isToday ? ' rpt-cal-today' : ''}"${clickableAttrs}>
            <span class="rpt-cal-day-num">${day}</span>
            ${hasEvts ? `<span class="rpt-cal-dots">${dotsHTML}</span><span class="rpt-cal-count">${eventCount}</span>` : ''}
        </div>`;
    }

    gridHTML += '</div>';

    container.innerHTML = `<h3 class="rpt-cal-month-title">${monthLabel}</h3><div class="rpt-cal-legend">${legendItems.join('')}</div>${gridHTML}`;

    app._reportsCalendarDayData = { monthLabel, year, month, dayDataMap };

    const openDay = (day) => openCalendarDayModal(app, day);
    container.querySelectorAll('[data-cal-day]').forEach(el => {
        el.addEventListener('click', () => openDay(Number(el.dataset.calDay)));
        el.addEventListener('keydown', (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                openDay(Number(el.dataset.calDay));
            }
        });
    });
}

/**
 * Render the full event list for one calendar day into the day-detail modal.
 */
export function openCalendarDayModal(app, day) {
    const modal = document.getElementById('calendarDayModal');
    const titleEl = document.getElementById('calendarDayModalTitle');
    const bodyEl = document.getElementById('calendarDayModalBody');
    const closeBtn = document.getElementById('calendarDayModalCloseBtn');
    const data = app._reportsCalendarDayData;
    if (!modal || !titleEl || !bodyEl || !closeBtn || !data || !data.dayDataMap[day]) return;

    const { incomes, bills, expenses, recurring, debts, bonuses } = data.dayDataMap[day];
    titleEl.textContent = formatLongDate(new Date(data.year, data.month, day));

    let html = '';
    for (const inc of incomes) {
        html += `<div class="rpt-cal-modal-evt rpt-cal-evt--income"><span class="rpt-cal-evt-name">💰 ${escapeHtml(inc.name)}</span><span class="rpt-cal-evt-amt">${formatCurrency(inc.amount)}</span></div>`; // amount-read-ok: `inc` is a dated Ledger transaction
    }
    for (const bill of bills) {
        const amount = Math.abs(bill.amount || 0);
        html += `<div class="rpt-cal-modal-evt rpt-cal-evt--bill"><span class="rpt-cal-evt-name">🧾 ${escapeHtml(bill.name)}</span><span class="rpt-cal-evt-amt">${formatCurrency(amount)}</span></div>`;
    }
    for (const exp of expenses) {
        const amount = Math.abs(exp.amount || 0);
        html += `<div class="rpt-cal-modal-evt rpt-cal-evt--expense"><span class="rpt-cal-evt-name">🛒 ${escapeHtml(exp.name)}</span><span class="rpt-cal-evt-amt">${formatCurrency(amount)}</span></div>`;
    }
    for (const rec of recurring) {
        const amount = Math.abs(rec.amount || 0);
        html += `<div class="rpt-cal-modal-evt rpt-cal-evt--recurring"><span class="rpt-cal-evt-name">🔄 ${escapeHtml(rec.name)}</span><span class="rpt-cal-evt-amt">${formatCurrency(amount)}</span></div>`;
    }
    for (const debt of debts) {
        const amount = Math.abs(debt.amount || 0);
        const debtColor = debt._color ? debt._color.replace(/'/g, '') : '#2563eb';
        // ↗ opens the debt itself (the same jump the Ledger's ↗ button makes).
        const link = Number.isFinite(Number(debt.sourceId))
            ? `<button type="button" class="rpt-cal-evt-link" data-cal-debt-id="${Number(debt.sourceId)}" title="${escapeHtml(t('ledger.navDebtTitle'))}" aria-label="${escapeHtml(t('ledger.navDebtAria', { name: debt.name || '' }))}">↗</button>`
            : '';
        html += `<div class="rpt-cal-modal-evt rpt-cal-evt--debt-dynamic" data-debt-color="${debtColor}"><span class="rpt-cal-evt-name">💳 ${escapeHtml(debt.name)}</span>${link}<span class="rpt-cal-evt-amt">${escapeHtml(t('reports.calMinAmount', { amount: formatCurrency(amount) }))}</span></div>`;
    }
    for (const b of bonuses) {
        html += `<div class="rpt-cal-modal-evt rpt-cal-evt--bonus"><span class="rpt-cal-evt-name">🎁 ${escapeHtml(b.name)}</span><span class="rpt-cal-evt-amt">${formatCurrency(b.amount)}</span></div>`;
    }
    bodyEl.innerHTML = html;
    bodyEl.querySelectorAll('[data-debt-color]').forEach(el =>
        el.style.setProperty('--debt-color', el.dataset.debtColor));

    const lastFocused = document.activeElement;
    const close = () => {
        modal.classList.add('hidden'); modal.classList.remove('flex-visible');
        modal.onkeydown = null;
        if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
    };
    closeBtn.onclick = close;
    bodyEl.querySelectorAll('[data-cal-debt-id]').forEach(btn => {
        btn.onclick = () => {
            close();
            navigateToRecordCard(app, 'debt', Number(btn.dataset.calDebtId));
        };
    });
    modal.onclick = (event) => {
        if (event.target === modal) close();
    };
    modal.onkeydown = (event) => {
        if (event.key === 'Escape') { event.preventDefault(); close(); return; }
        if (event.key === 'Tab') {
            const focusable = modal.querySelectorAll('button:not([disabled]), [tabindex]:not([tabindex="-1"])');
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (!first || !last) return;
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
    };

    modal.classList.add('flex-visible'); modal.classList.remove('hidden');
    modal.focus();
    focusSoon(() => closeBtn, 30);
}
