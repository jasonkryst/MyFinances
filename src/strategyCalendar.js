// Strategy payment-calendar feature module

import {
    getBillsByDayForMonth,
    getExpensesByDayForMonth,
    getBonusesByDayForMonth,
    getIncomeEventsByMonthForRange,
    formatCurrency,
    escapeHtml
} from './utils.js';
import { t, getIntlLocale } from './i18n.js';
import { applyWeekendRule } from './weekendRule.js';
import { getLoanDeductionsInMonth } from './recurringOccurrences.js';

/**
 * Render the payment calendar for a given page (1 month per page).
 */
export function renderCalendarView(app, page = 0) {
    const container = document.getElementById('calendarView');
    if (!container || !app.lastPaymentPlan || app.lastPaymentPlan.length === 0) return;
    container.innerHTML = '';

    const MONTHS_PER_PAGE = 1;

    const debtColors = {};
    // Each color must reach 4.5:1 contrast with the white text in .cal-event (WCAG AA)
    const palette = [
        '#2563eb', '#dc2626', '#b45309', '#7c3aed',
        '#be185d', '#0e7490', '#4d7c0f', '#9a3412', '#4f46e5'
    ];
    let colorIdx = 0;
    for (const debt of app.debts) {
        debtColors[debt.name] = palette[colorIdx++ % palette.length];
    }

    const planStart = app.lastPaymentPlan[0].date;
    const planEnd = app.lastPaymentPlan[app.lastPaymentPlan.length - 1].date;
    const incomeByMonth = getIncomeEventsByMonthForRange(app.incomes || [], planStart, planEnd);

    const incomeIds = new Set((app.incomes || []).filter(Boolean).map(i => i.id));
    const monthMap = new Map();
    for (const monthData of app.lastPaymentPlan) {
        const d = monthData.date;
        const key = `${d.getFullYear()}-${d.getMonth()}`;
        if (!monthMap.has(key)) {
            monthMap.set(key, { year: d.getFullYear(), month: d.getMonth(), payments: [] });
        }
        for (const payment of monthData.payments) {
            if (payment.payment <= 0) continue;
            const orig = app.debts.find(dbt => dbt.name === payment.debtName);
            // A 401(k) loan is repaid by payroll on each payday of its income: one chip per deduction, the
            // same dates and amounts as the Ledger (the plan itself uses the monthly equivalent, so the
            // calendar shows the real per-paycheck deductions, not the plan's monthly figure).
            if (orig?.debtType === 'retirementLoan' && incomeIds.has(orig.incomeId)) {
                for (const ded of getLoanDeductionsInMonth(orig, app.incomes, d.getFullYear(), d.getMonth())) {
                    monthMap.get(key).payments.push({
                        name: payment.debtName,
                        payment: ded.amount,
                        dueDay: ded.date.getDate(),
                        color: debtColors[payment.debtName] || '#2563eb',
                        badge: t('debts.loanBadge')
                    });
                }
                continue;
            }
            let dueDay = orig?.dueDate || 1;
            // #165: place the payment on the weekend-shifted day.
            if (orig?.dueDate && orig.weekendRule && orig.weekendRule !== 'none') {
                const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
                dueDay = applyWeekendRule(new Date(d.getFullYear(), d.getMonth(), Math.min(dueDay, dim), 12), orig.weekendRule).getDate();
            }
            monthMap.get(key).payments.push({
                name: payment.debtName,
                payment: payment.payment,
                dueDay,
                color: debtColors[payment.debtName] || '#2563eb'
            });
        }
    }

    const allMonths = [...monthMap.values()];
    const totalPages = Math.ceil(allMonths.length / MONTHS_PER_PAGE);
    page = Math.max(0, Math.min(page, totalPages - 1));
    const pageMonths = allMonths.slice(page * MONTHS_PER_PAGE, page * MONTHS_PER_PAGE + MONTHS_PER_PAGE);

    const DAY_LABELS = ['daySun', 'dayMon', 'dayTue', 'dayWed', 'dayThu', 'dayFri', 'daySat']
        .map(k => t(`strategy.${k}`));

    const hasIncome = (app.incomes || []).length > 0;
    const hasBills = (app.bills || []).some(b => b.dueDay);
    const hasExpenses = (app.expenses || []).some(e => e.date);
    const hasBonuses = (app.bonuses || []).some(b => b.date);
    const legendDiv = document.createElement('div');
    legendDiv.className = 'cal-legend';
    legendDiv.innerHTML = `
        <span class="cal-legend-item"><span class="cal-legend-swatch bg-blue-debt"></span>${escapeHtml(t('strategy.calLegendDebt'))}</span>
        ${hasIncome ? `<span class="cal-legend-item"><span class="cal-legend-swatch cal-legend-swatch--income"></span>${escapeHtml(t('strategy.calLegendPayday'))}</span>` : ''}
        ${hasBills ? `<span class="cal-legend-item"><span class="cal-legend-swatch cal-legend-swatch--bill"></span>${escapeHtml(t('strategy.calLegendBill'))}</span>` : ''}
        ${hasExpenses ? `<span class="cal-legend-item"><span class="cal-legend-swatch cal-legend-swatch--expense"></span>${escapeHtml(t('strategy.calLegendExpense'))}</span>` : ''}
        ${hasBonuses ? `<span class="cal-legend-item"><span class="cal-legend-swatch cal-legend-swatch--bonus"></span>${escapeHtml(t('strategy.calLegendBonus'))}</span>` : ''}
        <span class="cal-legend-item"><span class="cal-legend-swatch cal-legend-swatch--today"></span>${escapeHtml(t('strategy.calLegendToday'))}</span>
    `;
    container.appendChild(legendDiv);

    const paginationTop = document.createElement('div');
    paginationTop.className = 'cal-pagination';
    paginationTop.innerHTML = `
        <button class="btn btn-secondary cal-prev" ${page === 0 ? 'disabled' : ''}>&#8592; ${escapeHtml(t('strategy.calPrev'))}</button>
        <span class="cal-page-label">${escapeHtml(t('strategy.calPageLabel', { from: page * MONTHS_PER_PAGE + 1, to: Math.min((page + 1) * MONTHS_PER_PAGE, allMonths.length), total: allMonths.length }))}</span>
        <button class="btn btn-secondary cal-next" ${page >= totalPages - 1 ? 'disabled' : ''}>${escapeHtml(t('strategy.calNext'))} &#8594;</button>
    `;
    container.appendChild(paginationTop);

    const monthsRow = document.createElement('div');
    monthsRow.className = 'cal-months-row';

    const today = new Date();
    const todayYear = today.getFullYear();
    const todayMonth = today.getMonth();
    const todayDay = today.getDate();

    for (const { year, month, payments } of pageMonths) {
        const monthLabel = new Date(year, month, 1).toLocaleDateString(getIntlLocale(), { month: 'long', year: 'numeric' });

        const dayPayments = {};
        for (const p of payments) {
            if (!dayPayments[p.dueDay]) dayPayments[p.dueDay] = [];
            dayPayments[p.dueDay].push(p);
        }

        const monthKey = `${year}-${month}`;
        const incomeEvents = incomeByMonth.get(monthKey) || [];
        const dayIncome = {};
        for (const inc of incomeEvents) {
            if (!dayIncome[inc.day]) dayIncome[inc.day] = [];
            dayIncome[inc.day].push(inc);
        }

        const dayBills = getBillsByDayForMonth(app.bills, year, month);
        const dayExpenses = getExpensesByDayForMonth(app.expenses, year, month);
        const dayBonuses = getBonusesByDayForMonth(app.bonuses, year, month);

        const firstDay = new Date(year, month, 1).getDay();
        const daysInMonth = new Date(year, month + 1, 0).getDate();

        let gridHTML = `<div class="cal-day-labels">`;
        for (const dl of DAY_LABELS) gridHTML += `<div class="cal-day-label">${dl}</div>`;
        gridHTML += `</div><div class="cal-grid">`;

        for (let i = 0; i < firstDay; i++) {
            gridHTML += `<div class="cal-cell cal-empty"></div>`;
        }

        for (let day = 1; day <= daysInMonth; day++) {
            const events = dayPayments[day] || [];
            const incomes = dayIncome[day] || [];
            const bills = dayBills[day] || [];
            const expenses = dayExpenses[day] || [];
            const bonuses = dayBonuses[day] || [];
            const hasEvents = events.length > 0 || incomes.length > 0 || bills.length > 0 || expenses.length > 0 || bonuses.length > 0;
            const isToday = (year === todayYear && month === todayMonth && day === todayDay);

            gridHTML += `<div class="cal-cell${hasEvents ? ' cal-has-events' : ''}${isToday ? ' cal-today' : ''}">
                <span class="cal-day-num">${day}</span>`;

            for (const ev of events) {
                const badgeTitle = ev.badge ? ` (${escapeHtml(ev.badge)})` : '';
                gridHTML += `<div class="cal-event" data-event-bg="${ev.color}" title="${escapeHtml(ev.name)}${badgeTitle}: ${formatCurrency(ev.payment)}">
                    <span class="cal-event-name">${escapeHtml(ev.name)}</span>
                    <span class="cal-event-amount">${formatCurrency(ev.payment)}</span>${ev.badge ? `
                    <span class="cal-event-badge">${escapeHtml(ev.badge)}</span>` : ''}
                </div>`;
            }

            for (const inc of incomes) {
                const incAmount = inc.amount; // amount-read-ok: payday event from getIncomeEventsByMonthForRange, already dated
                gridHTML += `<div class="cal-income-event" title="💰 ${escapeHtml(inc.name)}: ${formatCurrency(incAmount)}">
                    <span class="cal-income-name">💰 ${escapeHtml(inc.name)}</span>
                    <span class="cal-income-amount">${formatCurrency(incAmount)}</span>
                </div>`;
            }

            for (const bill of bills) {
                gridHTML += `<div class="cal-bill-event" title="🧾 ${escapeHtml(bill.name)}: ${formatCurrency(bill.amount)}">
                    <span class="cal-bill-name">🧾 ${escapeHtml(bill.name)}</span>
                    <span class="cal-bill-amount">${formatCurrency(bill.amount)}</span>
                </div>`;
            }

            for (const exp of expenses) {
                gridHTML += `<div class="cal-expense-event" title="📊 ${escapeHtml(exp.name)}: ${formatCurrency(exp.budgetAmount)}">
                    <span class="cal-expense-name">📊 ${escapeHtml(exp.name)}</span>
                    <span class="cal-expense-amount">${formatCurrency(exp.budgetAmount)}</span>
                </div>`;
            }

            for (const bonus of bonuses) {
                gridHTML += `<div class="cal-bonus-event" title="🎁 ${escapeHtml(bonus.name)}: ${formatCurrency(bonus.amount)}">
                    <span class="cal-bonus-name">🎁 ${escapeHtml(bonus.name)}</span>
                    <span class="cal-bonus-amount">${formatCurrency(bonus.amount)}</span>
                </div>`;
            }

            gridHTML += `</div>`;
        }
        gridHTML += `</div>`;

        const monthBlock = document.createElement('div');
        monthBlock.className = 'cal-month';
        monthBlock.innerHTML = `<h4 class="cal-month-title">${monthLabel}</h4>${gridHTML}`;
        monthBlock.querySelectorAll('[data-event-bg]').forEach(el =>
            el.style.setProperty('--event-bg', el.dataset.eventBg));
        monthsRow.appendChild(monthBlock);
    }

    container.appendChild(monthsRow);

    const paginationBottom = paginationTop.cloneNode(true);
    container.appendChild(paginationBottom);

    container.querySelectorAll('.cal-prev').forEach(btn => {
        btn.addEventListener('click', () => app.renderCalendarView(page - 1));
    });
    container.querySelectorAll('.cal-next').forEach(btn => {
        btn.addEventListener('click', () => app.renderCalendarView(page + 1));
    });
}
