// #880: the Statements section of the Balance History window, for a card paid by
// statement balance: a chart, every statement with Edit and Delete, and the
// average offered as the usual monthly amount. The rules are in the pure
// debtPayoffSchedule.js; text goes in through textContent.

import { clearFieldInvalid, formatCurrency, formatCurrencyAxis, formatShortDate, markFieldInvalid, renderChartDataTable } from './utils.js';
import { plural, t } from './i18n.js';
import { pgPatch } from './postgresSync.js';
import { getStatementDueDate } from './weekendRule.js';
import { averageStatement, isStatementPaid, withStatement } from './debtPayoffSchedule.js';
import { makeCell, makeDeleteButton } from './historyTable.js';

const CHART_KEY = '_statementHistoryChart';
const CHART_ID = 'statementHistoryChart';

export function destroyStatementChart(app) {
    if (app[CHART_KEY]) { app[CHART_KEY].destroy(); app[CHART_KEY] = null; }
}

function renderChart(app, statements) {
    destroyStatementChart(app);
    const shown = statements.length > 1;
    document.getElementById('statementHistoryChartWrap').classList.toggle('hidden', !shown);
    if (!shown) {
        document.getElementById(`${CHART_ID}-sr-table`)?.remove();
        return;
    }
    if (typeof Chart === 'undefined') return;
    const dark = document.body.classList.contains('dark-mode');
    const grid = { color: dark ? '#374151' : '#e5e7eb' };
    const color = dark ? '#d1d5db' : '#374151';
    app[CHART_KEY] = new Chart(document.getElementById(CHART_ID), {
        type: 'bar',
        data: {
            labels: statements.map(s => formatShortDate(s.closedOn)),
            datasets: [{ label: t('statements.colBalance'), data: statements.map(s => s.balance), backgroundColor: '#2563eb', maxBarThickness: 48 }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}` } }
            },
            scales: { x: { ticks: { color }, grid }, y: { beginAtZero: true, ticks: { color, callback: formatCurrencyAxis }, grid } }
        }
    });
    renderChartDataTable(CHART_ID, {
        caption: t('statements.caption'),
        columns: [t('statements.colClosed'), t('statements.colBalance')],
        rows: statements.map(s => [s.closedOn, formatCurrency(s.balance)])
    });
}

// Store a change to the card, then redraw this section and the page behind it.
function save(app, debt, fields) {
    Object.assign(debt, fields);
    pgPatch(app, `/api/debts/${debt.id}`, debt);
    app.refreshCurrentPageData();
    renderStatementHistory(app, debt);
    document.getElementById('statementHistoryTitle').focus();
}

function makeButton(text, label, onclick, className = 'btn-secondary') {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn ${className} btn-small`;
    btn.textContent = text;
    if (label) btn.setAttribute('aria-label', label);
    btn.onclick = onclick;
    return btn;
}

function makeInput(type, value, label) {
    const input = document.createElement('input');
    input.type = type;
    if (type === 'number') { input.step = '0.01'; input.min = '0'; }
    input.value = value;
    input.setAttribute('aria-label', label);
    return input;
}

function editRow(app, debt, statement, row) {
    const closed = makeInput('date', statement.closedOn, t('statements.colClosed'));
    const balance = makeInput('number', Number(statement.balance).toFixed(2), t('statements.colBalance'));
    const error = document.getElementById('statementHistoryError');
    const fail = (field, message) => {
        error.textContent = message;
        markFieldInvalid(field, error);
        field.focus();
    };
    const submit = () => {
        [closed, balance].forEach(field => clearFieldInvalid(field, error));
        if (!closed.value) { fail(closed, t('statements.errDate')); return; }
        const amount = balance.value.trim() === '' ? NaN : Number(balance.value);
        if (!(amount >= 0 && amount <= 1e9)) { fail(balance, t('statements.errBalance')); return; }
        const others = debt.statements.filter(s => s !== statement);
        const statements = withStatement({ ...debt, statements: others }, closed.value, Math.round(amount * 100) / 100);
        // withStatement replaced another entry: that bill is already in the list.
        if (statements.length !== others.length + 1) { fail(closed, t('statements.errDuplicate')); return; }
        save(app, debt, { statements });
    };
    const cell = (label, ...nodes) => {
        const td = makeCell('', label);
        td.append(...nodes);
        return td;
    };
    row.replaceChildren(
        cell(t('statements.colClosed'), closed),
        cell(t('statements.colBalance'), balance),
        makeCell('—', t('statements.colDue')),
        cell('', makeButton(t('common.save'), null, submit, 'btn-success'), makeButton(t('common.cancel'), null, () => renderStatementHistory(app, debt)))
    );
    row.onkeydown = (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') submit(); };
    balance.focus();
}

function renderRows(app, debt, statements) {
    document.getElementById('statementHistoryRows').replaceChildren(...[...statements].reverse().map(statement => {
        const row = document.createElement('tr');
        const date = formatShortDate(statement.closedOn);
        const dueISO = getStatementDueDate(debt, statement.closedOn);
        const actions = makeCell('', '');
        actions.append(
            makeButton(t('common.edit'), t('statements.editAria', { date }), () => editRow(app, debt, statement, row)),
            makeDeleteButton({
                label: t('statements.deleteAria', { date }),
                confirmLabel: t('statements.confirmDeleteAria', { date }),
                onDelete: () => save(app, debt, { statements: debt.statements.filter(s => s !== statement) })
            })
        );
        row.append(
            makeCell(date, t('statements.colClosed')),
            makeCell(formatCurrency(statement.balance), t('statements.colBalance')),
            makeCell(dueISO ? formatShortDate(dueISO) : '—', t('statements.colDue')),
            actions
        );
        return row;
    }));
}

function renderAverage(app, debt) {
    const average = averageStatement(debt);
    document.getElementById('statementAverage').classList.toggle('hidden', average === null);
    if (average === null) return;
    document.getElementById('statementAverageText').textContent = plural('statements.average', average.count, { amount: formatCurrency(average.amount) });
    const use = document.getElementById('useStatementAverage');
    use.classList.toggle('hidden', average.amount === Number(debt.paymentAmount));
    use.onclick = () => save(app, debt, { paymentAmount: average.amount });
}

// Hidden unless `debt` is a card paid by statement balance (null for an account).
export function renderStatementHistory(app, debt) {
    const shown = Boolean(debt) && isStatementPaid(debt);
    document.getElementById('statementHistory').classList.toggle('hidden', !shown);
    if (!shown) { destroyStatementChart(app); return; }
    const statements = debt.statements || [];
    document.getElementById('statementHistoryError').textContent = '';
    document.getElementById('statementHistoryEmpty').classList.toggle('hidden', statements.length > 0);
    document.getElementById('statementHistoryTable').classList.toggle('hidden', statements.length === 0);
    renderAverage(app, debt);
    renderChart(app, statements);
    renderRows(app, debt, statements);
}
