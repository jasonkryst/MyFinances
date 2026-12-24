// Net worth snapshots: capture, series aggregation, dashboard widget, and reports-page timeline

import { getDollarsView, forView, dollarsControlsHtml, bindDollarsControls } from './dollarsView.js';
import { formatCurrency, formatCurrencyAxis, formatShortDate, computeMonthlyIncomeForMonth, renderChartDataTable, escapeHtml, todayISO } from './utils.js';
// #579: snapshot metrics are shared with the server's monthly snapshot job.
import { isRetirementLoanTx } from './retirementLoan.js';
import { computeSnapshotMetrics, buildNetWorthSnapshot, snapshotMonthKey, computePropertyAssets, monthValueDate } from './netWorthCore.js';
import { getLedgerTransactionsForMonth } from './ledgerTransactions.js';
import { pgPut, pgPost } from './postgresSync.js';
import { t, getIntlLocale } from './i18n.js';
import { withProjectionCache } from './projectionCache.js';
import { committedPlanMonths } from './committedPlan.js';
import { isStatementPaid } from './debtPayoffSchedule.js';
import { buildNetWorthTrend, withSnapshotProperty } from './netWorthEstimate.js';
import { isHistoryTrackedAccount } from './balanceHistoryCore.js';

function toMonthKey(value) {
    return String(value || '').slice(0, 7);
}

export function getSnapshotSeries(app, months = 12) {
    const snapshots = Array.isArray(app.monthlySnapshots) ? [...app.monthlySnapshots] : [];
    snapshots.sort((a, b) => a.date.localeCompare(b.date));
    const filtered = snapshots.filter(s => Number.isFinite(s.netWorth));
    // A snapshot saved before assets existed gets property added for display
    // (#936), so totals and changes don't jump when a home is first entered.
    const propertyOn = propertyOnFor(app, new Date());
    return filtered.slice(Math.max(0, filtered.length - months))
        .map(s => withSnapshotProperty(s, toMonthKey(s.date), propertyOn));
}

// Today's figures computed the way a snapshot would be, without saving
// anything (#574): rendering must never persist a point.
export function computeLiveNetWorth(app, date = new Date()) {
    return computeSnapshotMetrics(app, date);
}

// Positive projected balances of accounts whose balance history is NOT
// recorded (#585). Estimated months hold these flat, because balance history
// only covers debts and the history-tracked accounts (Credit Card, Loan, Savings).
function computeUntrackedAssets(app, date) {
    let total = 0;
    for (const account of app.accounts || []) {
        if (isHistoryTrackedAccount(account)) continue;
        const projected = app.computeAccountBalance(account.id, date.getFullYear(), date.getMonth());
        if (projected > 0) total += projected;
    }
    return total;
}

// Snapshots plus estimated months (#585) and, with no snapshot at all, a live
// current point (#574). Empty when the user has no accounts or debts either.
export function getNetWorthTrend(app, months = 12) {
    const now = new Date();
    const hasData = (app.accounts || []).length > 0 || (app.debts || []).length > 0;
    const snapshots = Array.isArray(app.monthlySnapshots) ? app.monthlySnapshots : [];
    const hasSnapshot = snapshots.some(s => Number.isFinite(s?.netWorth));
    const history = Array.isArray(app.balanceHistory) ? app.balanceHistory : [];
    return buildNetWorthTrend({
        snapshots,
        entries: history,
        excludeDebtIds: (app.debts || []).filter(d => d.debtType === 'retirementLoan').map(d => d.id),
        baselineAssets: history.length > 0 ? computeUntrackedAssets(app, now) : 0,
        now: { year: now.getFullYear(), month: now.getMonth() },
        horizon: months,
        live: !hasSnapshot && hasData ? computeLiveNetWorth(app, now) : null,
        propertyOn: propertyOnFor(app, now)
    });
}

// Property for a month key (#936): valued on the month's value date (today
// for the current month), so a trend point matches the live figure.
function propertyOnFor(app, now) {
    if (!(app.assets || []).length) return null;
    return key => {
        const [y, m] = key.split('-').map(Number);
        return computePropertyAssets(app, monthValueDate(y, m - 1, now));
    };
}

// Projects net worth forward `horizonMonths` from today (issue #335).
// Starts from the latest snapshot (or a freshly computed one if none exist)
// and adds, per month:
//   assets   += monthlyIncome - nonDebtExpenses - cashPaidToDebtThisMonth
//   liabilities = total remaining debt balance that month
// Debt principal paid is a dollar-for-dollar transfer from assets to a
// reduced liability (no net-worth effect by itself — only interest and
// true expenses move net worth), so this avoids double-counting it.
// When app.lastPaymentPlan exists, liabilities/cashPaidToDebt come from its
// real per-debt balance/payment schedule (true compounding); once the plan
// ends (or none exists), falls back to the simplified model the issue
// describes: net worth grows by a flat (income - expenses) delta per month,
// with no further debt-payoff compounding.
export function computeNetWorthProjection(app, horizonMonths) {
    const now = new Date();
    const year = now.getFullYear(), month = now.getMonth();

    const latestSnapshot = getSnapshotSeries(app, 1)[0];
    // A snapshot saved before assets existed gets its property added (#936).
    const propertyOn = propertyOnFor(app, now);
    const current = latestSnapshot
        ? withSnapshotProperty(latestSnapshot, String(latestSnapshot.date).slice(0, 7), propertyOn)
        : computeSnapshotMetrics(app, now);
    // Each future month adds how far property moved from today (appreciation,
    // depreciation, a sale date): the start already holds today's value.
    const propertyNow = (app.assets || []).length ? computePropertyAssets(app, monthValueDate(year, month, now)) : 0;
    const propertyDelta = i => {
        if (!(app.assets || []).length) return 0;
        const end = new Date(year, month + i + 1, 0);
        const iso = `${end.getFullYear()}-${String(end.getMonth() + 1).padStart(2, '0')}-${String(end.getDate()).padStart(2, '0')}`;
        return computePropertyAssets(app, iso) - propertyNow;
    };

    const { monthlyTotal: monthlyIncome } = computeMonthlyIncomeForMonth(app.incomes, app.bonuses, year, month);
    const txs = getLedgerTransactionsForMonth(app, year, month);
    let nonDebtExpenses = 0, debtPayments = 0;
    for (const tx of txs) {
        if ((tx.amount || 0) >= 0) continue;
        // A 401(k) loan is owed to yourself: its deductions restore your own plan
        // balance, so like its liability they stay out of the flat model.
        if (isRetirementLoanTx(app, tx)) continue;
        if (tx.type === 'debt') debtPayments += Math.abs(tx.amount);
        else nonDebtExpenses += Math.abs(tx.amount);
    }

    // #853: the committed plan when there is one, else the plan on screen.
    const committed = committedPlanMonths(app, todayISO());
    const plan = committed?.months ?? (Array.isArray(app.lastPaymentPlan) ? app.lastPaymentPlan : []);
    const planDebts = committed?.debts ?? app.lastWorkingDebts;
    // A card paid by statement is outside a committed plan: still owed, and still paid.
    const statementDebts = committed ? (app.debts || []).filter(d => !d.archived && isStatementPaid(d)) : [];
    const statementOwed = statementDebts.reduce((s, d) => s + (Number(d.accountBalance) || 0), 0);
    const statementPayments = txs.filter(tx => tx.type === 'debt' && tx.amount < 0 && statementDebts.some(d => d.id === tx.sourceId))
        .reduce((s, tx) => s - tx.amount, 0);
    const points = [];
    let assets = current.totalAssets;
    let flatNetWorth = current.netWorth;

    for (let i = 1; i <= horizonMonths; i++) {
        const planMonth = plan[i - 1];
        let netWorth, liabilities;
        if (planMonth) {
            // A 401(k) loan is left out of both (owed to yourself).
            const counted = planMonth.payments.filter(p => planDebts?.[p.debtIndex]?.debtType !== 'retirementLoan');
            const liabilitiesThisMonth = counted.reduce((s, p) => s + Math.max(0, p.balance || 0), 0);
            const cashPaidThisMonth = counted.reduce((s, p) => s + (p.payment || 0), 0);
            assets += monthlyIncome - nonDebtExpenses - cashPaidThisMonth - statementPayments;
            liabilities = liabilitiesThisMonth + statementOwed;
            netWorth = assets - liabilities;
        } else if (committed) {
            // After the committed plan's last month: its payments have stopped.
            const monthStart = new Date(year, month + i - 1, 1);
            const fixedPayments = planDebts.filter(d => !d.archived && d.debtType === 'fixedAmount' && new Date(d.fixedEndDate) >= monthStart)
                .reduce((s, d) => s + (Number(d.fixedAmount) || 0), 0);
            assets += monthlyIncome - nonDebtExpenses - statementPayments - fixedPayments;
            netWorth = assets - statementOwed;
            liabilities = null;
        } else {
            // No plan, or past the end of a plan that's already fully run —
            // simplified flat model; liabilities aren't tracked separately.
            flatNetWorth += monthlyIncome - nonDebtExpenses - debtPayments;
            netWorth = flatNetWorth;
            liabilities = null;
        }
        const d = new Date(year, month + i, 1);
        points.push({
            year: d.getFullYear(), month: d.getMonth(),
            label: d.toLocaleDateString(getIntlLocale(), { month: 'short', year: 'numeric' }),
            netWorth: parseFloat((netWorth + propertyDelta(i)).toFixed(2)),
            liabilities: liabilities !== null ? parseFloat(liabilities.toFixed(2)) : null,
            isYearEnd: (i % 12) === 0
        });
    }
    return points;
}

// Render-scoped projection cache (#518): every balance this render reads
// shares one projection build instead of one per account.
export function captureNetWorthSnapshot(app, options = {}) {
    return withProjectionCache(app, () => captureNetWorthSnapshotUncached(app, options));
}

function captureNetWorthSnapshotUncached(app, options = {}) {
    const now = options.date ? new Date(options.date) : new Date();
    if (Number.isNaN(now.getTime())) return null;

    const beforeSeries = getSnapshotSeries(app, 240);
    const previousLatest = beforeSeries.length > 0 ? beforeSeries[beforeSeries.length - 1] : null;
    const baseline = beforeSeries.length > 0 ? beforeSeries[0].netWorth : null;

    const monthKey = snapshotMonthKey(now);
    const snapshot = buildNetWorthSnapshot(app, now, options.source);

    if (!Array.isArray(app.monthlySnapshots)) app.monthlySnapshots = [];
    const existingIndex = app.monthlySnapshots.findIndex(s => toMonthKey(s?.date) === monthKey);
    if (existingIndex >= 0) {
        app.monthlySnapshots[existingIndex] = snapshot;
    } else {
        app.monthlySnapshots.push(snapshot);
    }
    app.monthlySnapshots.sort((a, b) => a.date.localeCompare(b.date));
    pgPut(app, `/api/net-worth-snapshots/${snapshot.date}`, snapshot);

    if (!options.skipMilestone && baseline !== null) {
        const gainNow = snapshot.netWorth - baseline;
        const gainPrev = previousLatest ? (previousLatest.netWorth - baseline) : 0;
        if (!Array.isArray(app.netWorthMilestonesAwarded)) app.netWorthMilestonesAwarded = [];
        for (let threshold = 5000; threshold <= gainNow; threshold += 5000) {
            const alreadyAwarded = app.netWorthMilestonesAwarded.includes(threshold);
            if (alreadyAwarded || gainPrev >= threshold) continue;
            app.netWorthMilestonesAwarded.push(threshold);
            app.showNetWorthMilestone(t('reports.nwMilestoneReached', { amount: formatCurrency(threshold) }));
            // Milestones live in their own table, not the plan-settings row;
            // before #564 this called saveToStorage(), which never sent them.
            pgPost(app, '/api/plan-settings/milestones', { milestone: threshold });
        }
    }

    if (options.source === 'manual' && !options.silent) {
        app.showNetWorthMilestone(t('reports.nwSnapshotCaptured', { amount: formatCurrency(snapshot.netWorth) }));
    }

    return snapshot;
}

// Render-scoped projection cache (#518): every balance this render reads
// shares one projection build instead of one per account.
export function renderNetWorthWidget(app) {
    return withProjectionCache(app, () => renderNetWorthWidgetUncached(app));
}

function renderNetWorthWidgetUncached(app) {
    const container = document.getElementById('netWorthWidget');
    if (!container) return;

    const snapshots = getSnapshotSeries(app, 24);
    if (snapshots.length === 0) {
        container.innerHTML = `<p class="nw-widget-empty">${t('netWorth.widgetEmpty')}</p>`;
        return;
    }

    const latest = snapshots[snapshots.length - 1];
    const prev = snapshots.length > 1 ? snapshots[snapshots.length - 2] : null;
    const change = prev ? latest.netWorth - prev.netWorth : 0;
    const changeClass = change >= 0 ? 'nw-change--up' : 'nw-change--down';
    const changeLabel = prev
        ? t('netWorth.widgetChange', { change: `${change >= 0 ? '+' : '-'}${formatCurrency(Math.abs(change))}` })
        : t('netWorth.widgetNoPrior');

    container.innerHTML = `
        <div class="nw-widget-card">
            <div class="nw-widget-head">
                <h3>${t('netWorth.widgetTitle')}</h3>
                <span class="nw-widget-date" title="${escapeHtml(t('netWorth.widgetSnapshotTitle'))}">${escapeHtml(t('netWorth.widgetSnapshotAsOf', { date: formatShortDate(latest.date) }))}</span>
            </div>
            <div class="nw-widget-main">${formatCurrency(latest.netWorth)}</div>
            <div class="nw-widget-change ${changeClass}">${changeLabel}</div>
            <div class="nw-widget-breakdown">
                <span>${t('netWorth.widgetAssets')} <strong>${formatCurrency(latest.totalAssets)}</strong></span>
                <span>${t('netWorth.widgetLiabilities')} <strong>${formatCurrency(latest.totalLiabilities)}</strong></span>
                ${latest.propertyAssets > 0 ? `<span>${escapeHtml(t('reports.nwProperty'))} <strong>${formatCurrency(latest.propertyAssets)}</strong></span>` : ''}
            </div>
        </div>`;
}

// Render-scoped projection cache (#518): every balance this render reads
// shares one projection build instead of one per account.
export function renderReportsNetWorth(app) {
    return withProjectionCache(app, () => renderReportsNetWorthUncached(app));
}

function renderNetWorthEmptyState(container) {
        container.innerHTML = `
            <div class="nw-report-header">
                <h3>${escapeHtml(t('reports.nwTitle'))}</h3>
                <button class="btn btn-primary" id="captureSnapshotBtn" type="button">${escapeHtml(t('reports.nwCapture'))}</button>
            </div>
            <p class="rpt-empty-msg">${escapeHtml(t('reports.nwEmpty'))}</p>`;
        return;
}

function netWorthMilestonesHtml(projection) {
    const yearEndMilestones = projection.filter(p => p.isYearEnd);
    const milestonesHtml = yearEndMilestones.length > 0
        ? `<div class="nw-projection-milestones-list">${yearEndMilestones.map((m, i) =>
            `<div class="nw-projection-milestone-item"><span class="nw-projection-milestone-label">${escapeHtml(t('reports.nwYearMilestone', { n: i + 1, label: m.label }))}</span><span class="nw-projection-milestone-value">${formatCurrency(m.netWorth)}</span></div>`
          ).join('')}</div>`
        : '';
    return milestonesHtml;
}

function netWorthHistoryRowsHtml(series) {
    const historyRows = [...series]
        .reverse()
        .map(snapshot => {
            const isSnap = snapshot.kind === 'snapshot';
            const displayDate = isSnap
                ? new Date(`${snapshot.date}T12:00:00`).toLocaleDateString(getIntlLocale(), { month: 'short', day: '2-digit', year: 'numeric' })
                : new Date(`${snapshot.date}T12:00:00`).toLocaleDateString(getIntlLocale(), { month: 'short', year: 'numeric' });
            const kindTag = snapshot.kind === 'estimated'
                ? ` <span class="nw-estimated-tag">${escapeHtml(t('reports.nwEstimatedTag'))}</span>`
                : snapshot.kind === 'live' ? ` <span class="nw-estimated-tag">${escapeHtml(t('reports.nwLiveTag'))}</span>` : '';
            const flow = v => (isSnap ? formatCurrency(v || 0) : '—');
            return `
                <tr>
                    <td>${displayDate}${kindTag}</td>
                    <td>${formatCurrency(snapshot.totalAssets || 0)}</td>
                    <td>${formatCurrency(snapshot.totalLiabilities || 0)}</td>
                    <td>${formatCurrency(snapshot.netWorth || 0)}</td>
                    <td>${flow(snapshot.incomeReceived)}</td>
                    <td>${flow(snapshot.debtPaymentMade)}</td>
                </tr>`;
        })
        .join('');
    return historyRows;
}

function netWorthReportHtml(c) {
    const { horizon, projectionYears, latest, hasEstimates, debtDrop, assetGrowth, netChange, projection, milestonesHtml, historyRows, dollarsHtml } = c;
    return `
        <div class="nw-report-header">
            <h3>${escapeHtml(t('reports.nwTitle'))}</h3>
            <div class="nw-report-actions">
                <div class="nw-range-buttons" role="group" aria-label="${escapeHtml(t('reports.nwRangeAria'))}">
                    <button class="nw-range-btn ${horizon === 3 ? 'active' : ''}" data-networth-range="3" type="button" aria-pressed="${horizon === 3 ? 'true' : 'false'}" aria-label="${escapeHtml(t('reports.nwLastMonthsAria', { n: 3 }))}">3M</button>
                    <button class="nw-range-btn ${horizon === 6 ? 'active' : ''}" data-networth-range="6" type="button" aria-pressed="${horizon === 6 ? 'true' : 'false'}" aria-label="${escapeHtml(t('reports.nwLastMonthsAria', { n: 6 }))}">6M</button>
                    <button class="nw-range-btn ${horizon === 12 ? 'active' : ''}" data-networth-range="12" type="button" aria-pressed="${horizon === 12 ? 'true' : 'false'}" aria-label="${escapeHtml(t('reports.nwLastMonthsAria', { n: 12 }))}">12M</button>
                </div>
                <div class="nw-range-buttons" role="group" aria-label="${escapeHtml(t('reports.nwProjAria'))}">
                    <button class="nw-range-btn ${projectionYears === 1 ? 'active' : ''}" data-networth-projection="1" type="button" aria-pressed="${projectionYears === 1 ? 'true' : 'false'}">${escapeHtml(t('reports.nwProjectBtn', { n: 1 }))}</button>
                    <button class="nw-range-btn ${projectionYears === 3 ? 'active' : ''}" data-networth-projection="3" type="button" aria-pressed="${projectionYears === 3 ? 'true' : 'false'}">${escapeHtml(t('reports.nwProjectBtn', { n: 3 }))}</button>
                    <button class="nw-range-btn ${projectionYears === 5 ? 'active' : ''}" data-networth-projection="5" type="button" aria-pressed="${projectionYears === 5 ? 'true' : 'false'}">${escapeHtml(t('reports.nwProjectBtn', { n: 5 }))}</button>
                </div>
                <button class="btn btn-primary" id="captureSnapshotBtn" type="button">${escapeHtml(t('reports.nwCapture'))}</button>
            </div>
        </div>
        <div class="nw-report-summary">
            <div class="nw-report-stat"><span>${escapeHtml(t('reports.nwCurrent'))} <small class="nw-snapshot-note">${escapeHtml(latest.kind === 'live' ? t('reports.nwLiveNote') : t('reports.nwSnapshotNote', { date: formatShortDate(latest.date) }))}</small></span><strong>${formatCurrency(latest.netWorth)}</strong></div>
            <div class="nw-report-stat"><span>${escapeHtml(t('reports.nwNetChange', { n: horizon }))}</span><strong class="${netChange >= 0 ? 'nw-change--up' : 'nw-change--down'}">${netChange >= 0 ? '+' : '-'}${formatCurrency(Math.abs(netChange))}</strong></div>
            <div class="nw-report-stat"><span>${escapeHtml(t('reports.nwAssetGrowth'))}</span><strong class="${assetGrowth >= 0 ? 'nw-change--up' : 'nw-change--down'}">${assetGrowth >= 0 ? '+' : '-'}${formatCurrency(Math.abs(assetGrowth))}</strong></div>
            <div class="nw-report-stat"><span>${escapeHtml(t('reports.nwDebtReduction'))}</span><strong>${formatCurrency(debtDrop)}</strong></div>
            ${latest.propertyAssets > 0 ? `<div class="nw-report-stat"><span>${escapeHtml(t('reports.nwProperty'))}</span><strong>${formatCurrency(latest.propertyAssets)}</strong></div>` : ''}
        </div>
        <div class="rpt-charts-row">
            <div class="rpt-chart-card">
                <h4 class="rpt-chart-title">${escapeHtml(t('reports.nwTrendTitle'))}</h4>
                <p class="rpt-chart-sub">${escapeHtml(t('reports.nwTrendSub', { years: projectionYears }))}</p>
                ${dollarsHtml || ''}
                <div class="rpt-chart-canvas-wrap"><canvas id="rptNetWorthTrendChart"></canvas></div>
                ${hasEstimates ? `<p class="rpt-chart-sub nw-estimated-note">${escapeHtml(t('reports.nwEstimatedNote'))}</p>` : ''}
                ${milestonesHtml}
            </div>
            <div class="rpt-chart-card">
                <h4 class="rpt-chart-title">${escapeHtml(t('reports.nwCompTitle'))}</h4>
                <p class="rpt-chart-sub">${escapeHtml(t('reports.nwCompSub'))}</p>
                <div class="rpt-chart-canvas-wrap"><canvas id="rptNetWorthCompositionChart"></canvas></div>
            </div>
        </div>
        <div class="nw-history-card">
            <h4 class="rpt-chart-title">${escapeHtml(t('reports.nwHistTitle'))}</h4>
            <p class="rpt-chart-sub">${escapeHtml(t('reports.nwHistSub'))}</p>
            <div class="nw-history-table-wrap">
                <table class="nw-history-table" id="netWorthHistoryTable">
                    <thead>
                        <tr>
                            <th>${escapeHtml(t('reports.colDate'))}</th>
                            <th>${escapeHtml(t('reports.colAssets'))}</th>
                            <th>${escapeHtml(t('reports.colLiabilities'))}</th>
                            <th>${escapeHtml(t('reports.colNetWorth'))}</th>
                            <th>${escapeHtml(t('reports.colIncome'))}</th>
                            <th>${escapeHtml(t('reports.colDebtPaid'))}</th>
                        </tr>
                    </thead>
                    <tbody>${historyRows}</tbody>
                </table>
            </div>
        </div>`;
}

function buildNetWorthChartData(series, projection) {
    const labels = series.map(s => new Date(`${s.date}T12:00:00`).toLocaleDateString(getIntlLocale(), { month: 'short', year: '2-digit' }));
    // #585: estimated months are drawn as their own dashed dataset; they also
    // include the neighbouring real points so the segments connect.
    const isEst = series.map(s => s.kind === 'estimated');
    const netWorthData = series.map(s => s.netWorth);
    const netWorthRealData = series.map((s, i) => (isEst[i] ? null : s.netWorth));
    const netWorthEstData = series.map((s, i) => (isEst[i] || isEst[i - 1] || isEst[i + 1] ? s.netWorth : null));
    const debtData = series.map(s => s.totalLiabilities);

    // Forward projection (issue #335): a dashed continuation of the Net Worth
    // line. The projected dataset is null everywhere except the last
    // historical point (so it visually connects) and the projected months
    // themselves, so Chart.js draws a single unbroken dashed segment rather
    // than a gap. `projection` itself was already computed above (also used
    // for the milestones list).
    const projectedLabels = projection.map(p => p.label);
    const allLabels = [...labels, ...projectedLabels];
    const netWorthHistorical = [...netWorthRealData, ...projection.map(() => null)];
    const netWorthProjected = [
        ...labels.map(() => null).slice(0, -1), netWorthData[netWorthData.length - 1],
        ...projection.map(p => p.netWorth)
    ];

    const compLabels = [];
    const growthData = [];
    const reductionData = [];
    for (let idx = 1; idx < series.length; idx++) {
        compLabels.push(labels[idx]);
        growthData.push(parseFloat((series[idx].totalAssets - series[idx - 1].totalAssets).toFixed(2)));
        reductionData.push(parseFloat((series[idx - 1].totalLiabilities - series[idx].totalLiabilities).toFixed(2)));
    }
    return { labels, isEst, netWorthData, netWorthRealData, netWorthEstData, debtData, projectedLabels, allLabels, netWorthHistorical, netWorthProjected, compLabels, growthData, reductionData };
}

function netWorthChartColors() {
    const isDark = document.body.classList.contains('dark-mode');
    const gridColor = isDark ? '#374151' : '#e5e7eb';
    const labelColor = isDark ? '#d1d5db' : '#374151';
    return { gridColor, labelColor };
}

function renderNetWorthTrendChart(app, c) {
    const { projectionYears, hasEstimates, projection, labels, isEst, netWorthData, netWorthEstData, debtData, allLabels, netWorthHistorical, netWorthProjected, gridColor, labelColor } = c;
    const trendCanvas = document.getElementById('rptNetWorthTrendChart');
    if (trendCanvas) {
        if (app._rptNetWorthTrendChart) { app._rptNetWorthTrendChart.destroy(); app._rptNetWorthTrendChart = null; }
        app._rptNetWorthTrendChart = new Chart(trendCanvas, {
            type: 'line',
            data: {
                labels: allLabels,
                datasets: [
                    {
                        label: t('reports.colNetWorth'),
                        data: netWorthHistorical,
                        borderColor: '#2563eb',
                        backgroundColor: 'rgba(37,99,235,0.12)',
                        tension: 0.32,
                        fill: true,
                        pointRadius: 3,
                        borderWidth: 2.2,
                        spanGaps: false
                    },
                    ...(hasEstimates ? [{
                        label: t('reports.nwEstimatedLabel'),
                        data: [...netWorthEstData, ...projection.map(() => null)],
                        borderColor: '#2563eb',
                        backgroundColor: 'transparent',
                        borderDash: [2, 4],
                        tension: 0.32,
                        fill: false,
                        pointRadius: 4,
                        pointStyle: 'rectRot',
                        borderWidth: 2,
                        spanGaps: false
                    }] : []),
                    {
                        label: t('reports.colLiabilities'),
                        data: [...debtData, ...projection.map(() => null)],
                        borderColor: '#dc2626',
                        backgroundColor: 'rgba(220,38,38,0.08)',
                        tension: 0.32,
                        fill: false,
                        pointRadius: 3,
                        borderWidth: 2.2
                    },
                    {
                        label: t('reports.nwProjectedLabel'),
                        data: netWorthProjected,
                        borderColor: '#2563eb',
                        backgroundColor: 'transparent',
                        borderDash: [6, 4],
                        tension: 0.32,
                        fill: false,
                        pointRadius: 2,
                        borderWidth: 2,
                        spanGaps: true
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'top', labels: { color: labelColor, usePointStyle: true } },
                    tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}` } }
                },
                scales: {
                    y: { ticks: { color: labelColor, callback: v => formatCurrencyAxis(v) }, grid: { color: gridColor } },
                    x: { ticks: { color: labelColor }, grid: { color: gridColor } }
                }
            }
        });

        renderChartDataTable('rptNetWorthTrendChart', {
            caption: t('reports.nwTrendCaption', { years: projectionYears }),
            columns: [t('reports.colMonth'), t('reports.colNetWorth'), t('reports.colLiabilities'), t('reports.colProjected'), t('reports.colEstimated')],
            rows: [
                ...labels.map((label, idx) => [label, formatCurrency(netWorthData[idx]), formatCurrency(debtData[idx]), t('reports.no'), isEst[idx] ? t('reports.yes') : t('reports.no')]),
                ...projection.map(p => [p.label, formatCurrency(p.netWorth), p.liabilities !== null ? formatCurrency(p.liabilities) : '—', t('reports.yes'), t('reports.no')])
            ]
        });
    }
}

function renderNetWorthCompositionChart(app, c) {
    const { labels, compLabels, growthData, reductionData, gridColor, labelColor } = c;
    const compCanvas = document.getElementById('rptNetWorthCompositionChart');
    if (compCanvas) {
        if (app._rptNetWorthCompositionChart) { app._rptNetWorthCompositionChart.destroy(); app._rptNetWorthCompositionChart = null; }
        app._rptNetWorthCompositionChart = new Chart(compCanvas, {
            type: 'bar',
            data: {
                labels: compLabels,
                datasets: [
                    { label: t('reports.nwAssetGrowth'), data: growthData, backgroundColor: '#10b981', borderRadius: 5 },
                    { label: t('reports.nwDebtReduction'), data: reductionData, backgroundColor: '#f59e0b', borderRadius: 5 }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { position: 'top', labels: { color: labelColor, usePointStyle: true } },
                    tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}` } }
                },
                scales: {
                    y: { ticks: { color: labelColor, callback: v => formatCurrencyAxis(v) }, grid: { color: gridColor } },
                    x: { ticks: { color: labelColor }, grid: { color: gridColor } }
                }
            }
        });
        renderChartDataTable('rptNetWorthCompositionChart', {
            caption: t('reports.nwCompCaption'),
            columns: [t('reports.colMonth'), t('reports.nwAssetGrowth'), t('reports.nwDebtReduction')],
            rows: compLabels.map((label, i) => [label, formatCurrency(growthData[i]), formatCurrency(reductionData[i])])
        });
    }
}

function renderReportsNetWorthUncached(app) {
    const container = document.getElementById('reportsNetWorth');
    if (!container) return;

    const horizon = [3, 6, 12].includes(app._netWorthRangeMonths) ? app._netWorthRangeMonths : 6;
    app._netWorthRangeMonths = horizon;
    const series = getNetWorthTrend(app, horizon);

    const projectionYears = [1, 3, 5].includes(app._netWorthProjectionYears) ? app._netWorthProjectionYears : 3;
    app._netWorthProjectionYears = projectionYears;
    if (series.length === 0) {
        renderNetWorthEmptyState(container);
        return;
    }

    const latest = series[series.length - 1];
    const first = series[0];
    const hasEstimates = series.some(s => s.kind === 'estimated');
    const debtDrop = Math.max(0, first.totalLiabilities - latest.totalLiabilities);
    const assetGrowth = latest.totalAssets - first.totalAssets;
    const netChange = latest.netWorth - first.netWorth;

    // #928: month i of the projection in the chosen view; the history is real
    // figures already and stays as it is.
    const view = getDollarsView();
    const projection = computeNetWorthProjection(app, projectionYears * 12).map((p, i) => ({
        ...p,
        netWorth: Math.round(forView(app, p.netWorth, i + 1, view) * 100) / 100,
        liabilities: p.liabilities === null ? null : Math.round(forView(app, p.liabilities, i + 1, view) * 100) / 100
    }));
    const c = { horizon, projectionYears, series, latest, hasEstimates, debtDrop, assetGrowth, netChange, projection, dollarsHtml: dollarsControlsHtml(app, 'nw', view) };
    c.milestonesHtml = netWorthMilestonesHtml(projection);
    c.historyRows = netWorthHistoryRowsHtml(series);

    container.innerHTML = netWorthReportHtml(c);

    Object.assign(c, buildNetWorthChartData(series, projection), netWorthChartColors());
    renderNetWorthTrendChart(app, c);
    renderNetWorthCompositionChart(app, c);
    bindDollarsControls(app, container, () => renderReportsNetWorth(app));
}
