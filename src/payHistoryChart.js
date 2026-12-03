// The Income card's pay history chart: a stepped line of an income's pay over
// time (see payHistory.js), drawn when the card's "changes" disclosure opens.
// Exports stay hoisted function declarations (income.js and amountChangeUi.js
// sit in the ui.js import cycles).

import { escapeHtml, formatCurrency, formatCurrencyAxis, formatShortDate, renderChartDataTable, todayISO } from './utils.js';
import { t } from './i18n.js';
import { buildPayHistory } from './payHistory.js';

const CHARTS_KEY = '_payHistoryCharts';

// UTC noon of an ISO date, so the same day maps back to the same ISO string.
function isoToMs(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    return Date.UTC(y, m - 1, d, 12);
}

function msToIso(ms) {
    return new Date(ms).toISOString().slice(0, 10);
}

// The one-line summary under the disclosure: "From $2,000.00 to $2,400.00
// (+$400.00, +20%) since Jan 2, 2025".
export function payHistorySummaryText(history) {
    const sign = history.change > 0 ? '+' : history.change < 0 ? '-' : '';
    const pct = history.pct === null ? '' : `, ${sign}${Math.abs(history.pct)}%`;
    return t('amounts.payHistorySummary', {
        first: formatCurrency(history.first),
        current: formatCurrency(history.current),
        change: `${sign}${formatCurrency(Math.abs(history.change))}${pct}`,
        date: formatShortDate(history.points[0].date)
    });
}

// The disclosure under an income card's change list, or '' when the income has no
// past change to chart. The chart itself is drawn when it opens (see
// installPayHistoryListeners), so closed cards cost nothing.
export function renderPayHistory(income, todayIso) {
    const history = buildPayHistory(income, todayIso);
    if (!history) return '';
    const id = escapeHtml(String(income.id));
    return `<details class="pay-history" data-pay-history-for="${id}">
        <summary>${escapeHtml(t('amounts.payHistoryTitle'))}</summary>
        <p class="pay-history-summary">${escapeHtml(payHistorySummaryText(history))}</p>
        <div class="pay-history-chart-wrap"><canvas id="payHistoryChart-${id}" role="img" aria-label="${escapeHtml(t('amounts.payHistoryChartAria', { name: income.name || '' }))}"></canvas></div>
    </details>`;
}

let listenersInstalled = false;

// Draws a card's chart when its pay-history disclosure opens. `toggle` does not
// bubble, so this listens in the capture phase; installed once.
export function installPayHistoryListeners(getApp) {
    if (listenersInstalled) return;
    listenersInstalled = true;
    document.addEventListener('toggle', e => {
        const details = e.target;
        if (!details?.matches?.('details.pay-history') || !details.open) return;
        renderPayHistoryChart(getApp(), details.getAttribute('data-pay-history-for'));
    }, true);
}

export function destroyPayHistoryCharts(app) {
    const charts = app[CHARTS_KEY];
    if (charts) for (const chart of Object.values(charts)) chart.destroy();
    app[CHARTS_KEY] = {};
}

// `incomeId` comes from the card's data attribute (page text); only the matching
// income record's own id is used from here on (for the canvas id and the chart key).
export function renderPayHistoryChart(app, incomeId) {
    const income = (app.incomes || []).find(i => String(i.id) === String(incomeId));
    if (!income) return;
    const canvasId = `payHistoryChart-${income.id}`;
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    if (typeof Chart === 'undefined') {
        // Chart.js is a deferred CDN script: if the disclosure was opened before it
        // arrived, draw once the page has finished loading.
        if (document.readyState !== 'complete') window.addEventListener('load', () => renderPayHistoryChart(app, income.id), { once: true });
        return;
    }
    const history = buildPayHistory(income, todayISO());
    if (!history) return;

    if (!app[CHARTS_KEY]) app[CHARTS_KEY] = {};
    if (app[CHARTS_KEY][income.id]) app[CHARTS_KEY][income.id].destroy();

    // The axis spans exactly the data with three evenly spaced date ticks (start,
    // middle, end): a linear axis would pick arbitrary "nice" numbers as dates, and
    // ticks on the change dates collide when changes are close together.
    const xs = history.points.map(p => isoToMs(p.date));
    const tickXs = [xs[0], Math.round((xs[0] + xs[xs.length - 1]) / 2), xs[xs.length - 1]];

    const dark = document.body.classList.contains('dark-mode');
    const grid = dark ? '#374151' : '#e5e7eb';
    const label = dark ? '#d1d5db' : '#374151';
    const color = dark ? '#60a5fa' : '#2563eb';

    app[CHARTS_KEY][income.id] = new Chart(canvas, {
        type: 'line',
        data: {
            datasets: [{
                label: t('amounts.payHistoryAmountCol'),
                data: history.points.map(p => ({ x: isoToMs(p.date), y: p.amount })),
                borderColor: color, backgroundColor: color, stepped: 'after', pointRadius: 3, fill: false
            }]
        },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: { callbacks: { title: items => formatShortDate(msToIso(items[0].parsed.x)), label: ctx => formatCurrency(ctx.parsed.y) } }
            },
            scales: {
                x: {
                    type: 'linear', min: xs[0], max: xs[xs.length - 1], grid: { color: grid },
                    afterBuildTicks: scale => { scale.ticks = [...new Set(tickXs)].map(value => ({ value })); },
                    ticks: { color: label, align: 'inner', maxRotation: 0, callback: v => formatShortDate(msToIso(v)) }
                },
                y: { ticks: { color: label, callback: v => formatCurrencyAxis(v) }, grid: { color: grid } }
            }
        }
    });

    renderChartDataTable(canvasId, {
        caption: t('amounts.payHistoryCaption', { name: income.name }),
        columns: [t('amounts.payHistoryDateCol'), t('amounts.payHistoryAmountCol')],
        rows: history.points.map(p => [formatShortDate(p.date), formatCurrency(p.amount)])
    });
}
