import { getLedgerTransactionsForMonth } from './ledgerTransactions.js';
import {
    escapeHtml, formatCurrency, formatCurrencyCompact, renderChartDataTable, getReportDate, PINNED_COLORS,
    getReportRangeMonths, reportRangeMonthsList, getPriorEquivalentRangeEnd, formatReportRangeLabel,
    formatMonthLong, formatMonthYear
} from './utils.js';
import { t, plural, categoryLabel, getIntlLocale } from './i18n.js';
import { restoreSavedLedgerFiltersOnce } from './ledger.js';
import { spendingCategoryForTx, spendingPartsForTx } from './spendingCore.js';
import { buildTagSources, getTransactionTags } from './ledgerStateCore.js';
import { collectTags } from './tags.js';

export const PALETTE = [
    '#6366f1', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6',
    '#06b6d4', '#f97316', '#84cc16', '#ec4899', '#64748b'
];

export function categoryColor(name) {
    name = String(name || 'Other');
    if (Object.prototype.hasOwnProperty.call(PINNED_COLORS, name)) return PINNED_COLORS[name];
    let h = 0;
    for (let i = 0; i < name.length; i++) h = (Math.imul(31, h) + name.charCodeAt(i)) | 0;
    return PALETTE[Math.abs(h) % PALETTE.length];
}

// Lives in spendingCore.js (pure, shared with the server's monthly review).
export { spendingCategoryForTx, spendingPartsForTx };

function _aggregate(txs) {
    const m = new Map();
    for (const tx of txs) {
        for (const { category, total, transaction } of spendingPartsForTx(tx)) {
            if (!m.has(category)) m.set(category, { total: 0, transactions: [] });
            const b = m.get(category);
            b.total += total;
            b.transactions.push(transaction);
        }
    }
    return m;
}

export function computeSpendingByCategory(app, year, month) {
    const txs = getLedgerTransactionsForMonth(app, year, month);
    const buckets = _aggregate(txs);

    let py = year, pm = month - 1;
    if (pm < 0) { pm = 11; py--; }
    const priorBuckets = _aggregate(getLedgerTransactionsForMonth(app, py, pm));

    const result = [];
    for (const [category, { total, transactions }] of buckets) {
        const prior = priorBuckets.get(category);
        const changeVsLastMonth = (prior && prior.total > 0) ? (total - prior.total) / prior.total : null;
        result.push({ category, total, transactions, changeVsLastMonth });
    }
    result.sort((a, b) => b.total - a.total);
    return result;
}

// Multi-month variant of computeSpendingByCategory (issue #329): sums each
// category's total/transactions across every month in the range. Does not
// carry over per-month changeVsLastMonth - for a range, the caller computes
// its own comparison against the equivalent prior range (same pattern the
// YoY toggle below already uses via _totalsByCategory/_changeVsBaseline).
export function computeSpendingByCategoryRange(app, year, month, rangeMonths) {
    if (rangeMonths <= 1) return computeSpendingByCategory(app, year, month);

    const merged = new Map();
    for (const { year: y, month: m } of reportRangeMonthsList(year, month, rangeMonths)) {
        for (const { category, total, transactions } of computeSpendingByCategory(app, y, m)) {
            if (!merged.has(category)) merged.set(category, { category, total: 0, transactions: [] });
            const bucket = merged.get(category);
            bucket.total += total;
            bucket.transactions.push(...transactions);
        }
    }
    return Array.from(merged.values()).sort((a, b) => b.total - a.total);
}

function _changeBadgeHTML(change, prevLabel, cls) {
    if (change === null || change === undefined) return '<span></span>';
    // A tiny baseline (a few cents) would otherwise print "840100%".
    const rounded = Math.round(Math.abs(change) * 100);
    const pct = rounded > 999 ? '>999' : rounded;
    const dir = change >= 0 ? '↑' : '↓';
    return `<span class="spending-change-badge ${cls}">${dir} ${escapeHtml(t('reports.spendChangeVs', { pct, label: prevLabel }))}</span>`;
}

function _openSpendingDrilldown(app, catData, year, month, triggerEl = null) {
    const modal = document.getElementById('spendingDrilldownModal');
    const content = document.getElementById('spendingDrilldownContent');
    if (!modal || !content) return;
    let py = year, pm = month - 1;
    if (pm < 0) { pm = 11; py--; }
    const monthLabel = formatMonthLong(new Date(year, month, 1));
    const prevLabel = formatMonthYear(new Date(py, pm, 1));
    const typeIcons = { expense: '💸', bill: '🧾', recurring: '🔄', debt: '💳', savings: '💰' };
    const badgeHTML = _changeBadgeHTML(
        catData.changeVsLastMonth, prevLabel,
        catData.changeVsLastMonth !== null && catData.changeVsLastMonth >= 0 ? 'spending-badge--up' : 'spending-badge--down'
    );
    const txRows = catData.transactions.map(tx => {
        const d = new Date(tx.date);
        const dateStr = d.toLocaleDateString(getIntlLocale(), { month: 'short', day: 'numeric' });
        const icon = typeIcons[tx.type] || '•';
        return `<div class="spending-modal-tx-row">
            <span class="spending-modal-tx-name">${escapeHtml(tx.name)}</span>
            <span class="spending-modal-tx-meta">${dateStr} ${icon}</span>
            <span class="spending-modal-tx-amt--neg">–${formatCurrency(Math.abs(tx.amount))}</span>
        </div>`;
    }).join('');
    content.innerHTML = `
        <div class="spending-modal-header">
            <div>
                <h3 class="spending-modal-title" id="spendingDrilldownTitle">${escapeHtml(t('reports.spendDrillTitle', { category: categoryLabel(catData.category), month: monthLabel }))}</h3>
                <p class="spending-modal-subtitle">${escapeHtml(plural('reports.spendTxCount', catData.transactions.length))} · ${formatCurrency(catData.total)}</p>
            </div>
            ${badgeHTML}
        </div>
        <div class="spending-modal-tx-list">${txRows || `<p class="spending-empty-detail">${escapeHtml(t('reports.spendNoTx'))}</p>`}</div>
        <div class="spending-modal-footer">
            ${catData.category === 'Debt Payments' ? '' : `<button class="btn btn-secondary" id="spendingDrilldownViewLedgerBtn" aria-label="${escapeHtml(t('reports.spendViewLedgerAria', { category: categoryLabel(catData.category) }))}">${escapeHtml(t('reports.spendViewLedger'))} &rarr;</button>`}
            <button class="btn btn-secondary" id="spendingDrilldownClose" aria-label="${escapeHtml(t('reports.spendCloseAria'))}">${escapeHtml(t('common.close'))}</button>
        </div>`;
    modal.classList.remove('hidden');

    const close = () => {
        modal.classList.add('hidden');
        modal.removeEventListener('keydown', handleKeydown);
        modal.onclick = null;
        if (triggerEl) triggerEl.focus();
    };

    const handleKeydown = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); close(); return; }
        if (e.key === 'Tab') {
            const focusable = Array.from(modal.querySelectorAll(
                'button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'
            ));
            if (focusable.length === 0) { e.preventDefault(); return; }
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (e.shiftKey && (document.activeElement === first || document.activeElement === modal)) {
                e.preventDefault(); last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault(); first.focus();
            }
        }
    };

    document.getElementById('spendingDrilldownClose').onclick = close;
    const viewLedgerBtn = document.getElementById('spendingDrilldownViewLedgerBtn');
    if (viewLedgerBtn) {
        viewLedgerBtn.onclick = () => {
            close();
            openLedgerFiltered(app, { category: catData.category, label: categoryLabel(catData.category) });
        };
    }
    modal.onclick = e => { if (e.target === modal) close(); };
    modal.addEventListener('keydown', handleKeydown);
    modal.focus();
}

// #932: spending by tag. A row counts toward each of its tags (from
// getTransactionTags, the same tags the Ledger filter matches), so the tag
// totals can add up to more than the spending total; untagged spending is
// reported on its own. A split transaction counts once, at its whole amount.
export function computeSpendingByTagRange(app, year, month, rangeMonths = 1) {
    return spendingByTag(app, reportRangeMonthsList(year, month, Math.max(1, rangeMonths))
        .map(({ year: y, month: m }) => getLedgerTransactionsForMonth(app, y, m)));
}

// The sum behind both Spending by tag and the Year in review's tagged spending,
// over lists of Ledger rows (one list per month).
export function spendingByTag(app, monthsTx) {
    const sources = buildTagSources(app);
    const byKey = new Map();
    let untagged = 0;
    for (const txs of monthsTx) {
        for (const tx of txs || []) {
            const parts = spendingPartsForTx(tx);
            if (!parts.length) continue;
            const amount = parts.reduce((sum, p) => sum + p.total, 0);
            const tags = getTransactionTags(app, tx, sources);
            if (!tags.length) { untagged += amount; continue; }
            for (const tag of tags) {
                const key = tag.toLowerCase();
                if (!byKey.has(key)) byKey.set(key, { tag, total: 0, count: 0 });
                const bucket = byKey.get(key);
                bucket.total += amount;
                bucket.count += 1;
            }
        }
    }
    const tags = [...byKey.values()].sort((a, b) => b.total - a.total || a.tag.localeCompare(b.tag));
    return { tags, untagged };
}

// Opens the Ledger on every month of one category or one tag. The filters as
// they stand are remembered first, so leaving the Ledger restores them (#571;
// see persistLedgerFilters() in ledger.js).
export function openLedgerFiltered(app, { category = 'all', tag = 'all', label }) {
    // Migrate any pre-#571 device filters first (without the saved Status or
    // page size, which this link has never applied, #645).
    restoreSavedLedgerFiltersOnce(app, { skip: ['clearedFilter', 'pageSize'] });
    app._ledgerPreCrossNavAccount = app._ledgerAccountFilter ?? 'all';
    app._ledgerPreCrossNavDateRange = app._ledgerDateRange ?? 'around7';
    app._ledgerPreCrossNavCategory = app._ledgerCategoryFilter ?? 'all';
    app._ledgerPreCrossNavTag = app._ledgerTagFilter ?? 'all';
    app._ledgerCategoryFilter = category;
    app._ledgerTagFilter = tag;
    app._ledgerClearedFilter = 'all';
    app._ledgerAccountFilter = 'all';
    app._ledgerDateRange = 'all';
    app._ledgerPage = 1;
    // Shows every month (dateRange is 'all'): the label must not imply one month.
    app._ledgerCrossNavLabel = label;
    app.switchPage('ledger');
}

// "Group by" shows once any record has a tag (or tag mode is already on).
function _groupBySelectHtml(mode) {
    return `<label class="spending-group-label" for="spendingGroupBy">${escapeHtml(t('reports.spendGroupBy'))}
                <select id="spendingGroupBy" class="select-styled">
                    <option value="category"${mode === 'tag' ? '' : ' selected'}>${escapeHtml(t('reports.spendGroupCategory'))}</option>
                    <option value="tag"${mode === 'tag' ? ' selected' : ''}>${escapeHtml(t('reports.spendGroupTag'))}</option>
                </select>
            </label>`;
}

function _bindSpendingControls(app) {
    const group = document.getElementById('spendingGroupBy');
    if (group) {
        group.onchange = () => {
            app._spendingGroupBy = group.value === 'tag' ? 'tag' : 'category';
            renderReportsSpending(app);
        };
    }
    const modeSelect = document.getElementById('spendingComparisonMode');
    if (modeSelect) {
        modeSelect.onchange = () => {
            app._spendingYoYMode = modeSelect.value === 'year';
            renderReportsSpending(app);
        };
    }
    const rangeSelect = document.getElementById('spendingRangeMonths');
    if (rangeSelect) {
        rangeSelect.onchange = () => {
            app._reportRangeMonths = parseInt(rangeSelect.value, 10) || 1;
            renderReportsSpending(app);
        };
    }
}

function _rangeAndCompareHtml(rangeMonths, yoyMode) {
    return `<label class="spending-range-toggle-label" for="spendingRangeMonths">${escapeHtml(t('reports.rangeLabel'))}
                <select id="spendingRangeMonths" class="select-styled">
                    <option value="1"${rangeMonths === 1 ? ' selected' : ''}>${escapeHtml(t('reports.rangeSingle'))}</option>
                    <option value="3"${rangeMonths === 3 ? ' selected' : ''}>${escapeHtml(t('reports.rangeQuarter'))}</option>
                    <option value="6"${rangeMonths === 6 ? ' selected' : ''}>${escapeHtml(t('reports.rangeHalf'))}</option>
                    <option value="12"${rangeMonths === 12 ? ' selected' : ''}>${escapeHtml(t('reports.rangeYear'))}</option>
                </select>
            </label>
            <label class="spending-yoy-toggle-label" for="spendingComparisonMode">${escapeHtml(t('reports.spendCompare'))}
                <select id="spendingComparisonMode" class="select-styled">
                    <option value="month"${yoyMode ? '' : ' selected'}>${escapeHtml(rangeMonths > 1 ? t('reports.spendVsPriorPeriod') : t('reports.spendVsLastMonth'))}</option>
                    <option value="year"${yoyMode ? ' selected' : ''}>${escapeHtml(rangeMonths > 1 ? t('reports.spendVsSamePeriod') : t('reports.spendVsSameMonth'))}</option>
                </select>
            </label>`;
}

// #932: Spending grouped by tag: a ranked list (no doughnut: tags overlap, so
// slices of one whole would mislead). A row opens the Ledger on that tag.
function _renderSpendingByTag(app, container, { year, month, rangeMonths, monthLabel }) {
    const yoyMode = !!app._spendingYoYMode;
    const { tags, untagged } = computeSpendingByTagRange(app, year, month, rangeMonths);
    const base = yoyMode ? { year: year - 1, month } : getPriorEquivalentRangeEnd(year, month, rangeMonths);
    const baselineLabel = formatReportRangeLabel(base.year, base.month, rangeMonths);
    const before = new Map(computeSpendingByTagRange(app, base.year, base.month, rangeMonths).tags
        .map(x => [x.tag.toLowerCase(), x.total]));
    const rows = tags.map((x, i) => {
        const prior = before.get(x.tag.toLowerCase());
        const change = prior > 0 ? (x.total - prior) / prior : null;
        const changeHTML = _changeBadgeHTML(change, baselineLabel,
            change !== null && change >= 0 ? 'spending-ranked-change--up' : 'spending-ranked-change--down');
        return `<div class="spending-ranked-row" data-spending-tag="${escapeHtml(x.tag)}" role="button" tabindex="0" aria-label="${escapeHtml(t('reports.spendViewTagAria', { tag: x.tag }))}">
            <span class="spending-ranked-rank">${i + 1}.</span>
            <span class="spending-ranked-name">${escapeHtml(x.tag)} <span class="spending-tag-count">${escapeHtml(plural('reports.spendTxCount', x.count))}</span></span>
            <span class="spending-ranked-total">${formatCurrency(x.total)}</span>
            ${changeHTML}
            <span class="spending-ranked-chevron" aria-hidden="true">›</span>
        </div>`;
    }).join('');
    const body = tags.length
        ? `<p class="spending-tag-note">${escapeHtml(t('reports.spendTagNote'))}</p>
        <div class="spending-ranked-list spending-ranked-list--tags" id="spendingRankedList">${rows}</div>`
        : `<p class="spending-empty">${escapeHtml(t('reports.spendTagEmpty', { label: monthLabel }))}</p>`;
    container.innerHTML = `
        <div class="spending-summary-strip">
            <span>${escapeHtml(monthLabel)}</span>
            ${_rangeAndCompareHtml(rangeMonths, yoyMode)}
            ${_groupBySelectHtml('tag')}
        </div>
        ${body}
        <p class="spending-untagged" id="spendingUntagged">${escapeHtml(t('reports.spendUntagged', { amount: formatCurrency(untagged) }))}</p>`;
    _bindSpendingControls(app);
    const list = document.getElementById('spendingRankedList');
    if (!list) return;
    const open = row => openLedgerFiltered(app, { tag: row.getAttribute('data-spending-tag'), label: row.getAttribute('data-spending-tag') });
    list.addEventListener('click', e => {
        const row = e.target.closest('[data-spending-tag]');
        if (row) open(row);
    });
    list.addEventListener('keydown', e => {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        const row = e.target.closest('[data-spending-tag]');
        if (!row) return;
        e.preventDefault();
        open(row);
    });
}

function _hexToRgba(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r},${g},${b},${alpha})`;
}

// Builds a category -> total lookup from computeSpendingByCategory's result,
// for comparing the current month against an arbitrary baseline month
// (prior calendar month, or the same month one year prior).
function _totalsByCategory(cats) {
    return new Map(cats.map(c => [c.category, c.total]));
}

function _changeVsBaseline(total, baselineTotals, category) {
    const baseline = baselineTotals.get(category);
    return (baseline && baseline > 0) ? (total - baseline) / baseline : null;
}

export function renderReportsSpending(app) {
    const container = document.getElementById('reportsSpending');
    if (!container) return;

    if (app._rptSpendingPieChart) { app._rptSpendingPieChart.destroy(); app._rptSpendingPieChart = null; }
    if (app._rptSpendingBarChart) { app._rptSpendingBarChart.destroy(); app._rptSpendingBarChart = null; }

    const d = getReportDate(app);
    const year = d.getFullYear(), month = d.getMonth();
    const rangeMonths = getReportRangeMonths(app);
    const monthLabel = formatReportRangeLabel(year, month, rangeMonths);

    if (app._spendingGroupBy === 'tag') {
        _renderSpendingByTag(app, container, { year, month, rangeMonths, monthLabel });
        return;
    }
    const groupSelect = collectTags(app).length ? _groupBySelectHtml('category') : '';

    const categories = computeSpendingByCategoryRange(app, year, month, rangeMonths);

    if (categories.length === 0) {
        container.innerHTML = `<p class="spending-empty">${escapeHtml(t('reports.spendEmpty', { label: monthLabel }))}</p>`;
        return;
    }

    const total = categories.reduce((s, c) => s + c.total, 0);

    // Prior-period baseline: the equivalent-length range immediately before this
    // one (issue #329 generalizes the pre-existing single-prior-month comparison
    // the same way for a multi-month range).
    const priorEnd = getPriorEquivalentRangeEnd(year, month, rangeMonths);
    const prevLabel = formatReportRangeLabel(priorEnd.year, priorEnd.month, rangeMonths);
    const prevCats = computeSpendingByCategoryRange(app, priorEnd.year, priorEnd.month, rangeMonths);
    const prevTotal = prevCats.reduce((s, c) => s + c.total, 0);

    // Year-over-year baseline: the same range, one calendar year prior (issue #332,
    // generalized to ranges by #329). Default comparison mode is always "vs. last
    // period" — YoY is opt-in via the toggle.
    const yoyMode = !!app._spendingYoYMode;
    const yoyLabel = formatReportRangeLabel(year - 1, month, rangeMonths);
    const yoyCats = computeSpendingByCategoryRange(app, year - 1, month, rangeMonths);
    const yoyTotal = yoyCats.reduce((s, c) => s + c.total, 0);

    const baselineLabel = yoyMode ? yoyLabel : prevLabel;
    const baselineTotals = yoyMode ? _totalsByCategory(yoyCats) : _totalsByCategory(prevCats);
    const totalBaseline = yoyMode ? yoyTotal : prevTotal;
    const totalChange = totalBaseline > 0 ? (total - totalBaseline) / totalBaseline : null;
    const totalBadge = _changeBadgeHTML(totalChange, baselineLabel, totalChange !== null && totalChange >= 0 ? 'spending-badge--up' : 'spending-badge--down');

    const rankedRows = categories.map((cat, i) => {
        const change = _changeVsBaseline(cat.total, baselineTotals, cat.category);
        const changeHTML = _changeBadgeHTML(change, baselineLabel,
            change !== null && change >= 0 ? 'spending-ranked-change--up' : 'spending-ranked-change--down');
        return `<div class="spending-ranked-row" data-spending-cat="${escapeHtml(cat.category)}" role="button" tabindex="0" aria-label="${escapeHtml(t('reports.spendViewTxAria', { category: categoryLabel(cat.category) }))}">
            <span class="spending-ranked-rank">${i + 1}.</span>
            <span class="spending-ranked-name">${escapeHtml(categoryLabel(cat.category))}</span>
            <span class="spending-ranked-total">${formatCurrency(cat.total)}</span>
            ${changeHTML}
            <span class="spending-ranked-chevron" aria-hidden="true">›</span>
        </div>`;
    }).join('');

    container.innerHTML = `
        <div class="spending-summary-strip">
            <span>${escapeHtml(t('reports.spendTotal'))} <strong>${formatCurrency(total)}</strong> · ${escapeHtml(monthLabel)}</span>
            ${totalBadge}
            ${_rangeAndCompareHtml(rangeMonths, yoyMode)}
            ${groupSelect}
        </div>
        <div class="spending-hero-row">
            <div class="spending-pie-wrap"><canvas id="rptSpendingPieChart"></canvas></div>
            <div class="spending-ranked-list" id="spendingRankedList">${rankedRows}</div>
        </div>
        <div class="spending-bar-section">
            <h4 class="spending-bar-title">${escapeHtml(t('reports.spendTrendTitle'))}</h4>
            <div class="spending-bar-wrap"><canvas id="rptSpendingBarChart"></canvas></div>
        </div>`;

    _bindSpendingControls(app);

    const rankedList = document.getElementById('spendingRankedList');
    if (rankedList) {
        rankedList.addEventListener('click', e => {
            const row = e.target.closest('[data-spending-cat]');
            if (!row) return;
            const cat = categories.find(c => c.category === row.getAttribute('data-spending-cat'));
            if (cat) _openSpendingDrilldown(app, cat, year, month, row);
        });
        rankedList.addEventListener('keydown', e => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const row = e.target.closest('[data-spending-cat]');
            if (!row) return;
            e.preventDefault();
            const cat = categories.find(c => c.category === row.getAttribute('data-spending-cat'));
            if (cat) _openSpendingDrilldown(app, cat, year, month, row);
        });
    }

    // Pie chart
    const pieCvs = document.getElementById('rptSpendingPieChart');
    if (pieCvs && typeof Chart !== 'undefined') {
        app._rptSpendingPieChart = new Chart(pieCvs, {
            type: 'doughnut',
            data: {
                labels: categories.map(c => categoryLabel(c.category)),
                datasets: [{
                    data: categories.map(c => c.total),
                    backgroundColor: categories.map(c => categoryColor(c.category)),
                    borderWidth: 2,
                    borderColor: '#ffffff'
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                onClick: (event, elements) => {
                    if (!elements.length) return;
                    const cat = categories[elements[0].index];
                    _openSpendingDrilldown(app, cat, year, month, pieCvs);
                },
                plugins: {
                    legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
                    tooltip: {
                        callbacks: {
                            label: ctx => ` ${ctx.label}: ${formatCurrency(ctx.parsed)}`
                        }
                    }
                }
            }
        });


        renderChartDataTable('rptSpendingPieChart', {
            caption: t('reports.spendPieCaption', { label: monthLabel }),
            columns: [t('reports.colCategory'), t('reports.colAmount')],
            rows: categories.map(c => [categoryLabel(c.category), formatCurrency(c.total)])
        });
    }

    // 6-month stacked bar chart
    const barCvs = document.getElementById('rptSpendingBarChart');
    if (barCvs && typeof Chart !== 'undefined') {
        const months = [];
        for (let i = 5; i >= 0; i--) {
            let bm = month - i, by = year;
            if (bm < 0) { bm += 12; by--; }
            months.push({ year: by, month: bm, label: new Date(by, bm, 1).toLocaleDateString(getIntlLocale(), { month: 'short', year: '2-digit' }) });
        }
        const monthCats = months.map(({ year: by, month: bm }) => computeSpendingByCategory(app, by, bm));
        const allCatNames = [...new Set(monthCats.flatMap(mc => mc.map(c => c.category)))];

        const barDatasets = allCatNames.map(cat => {
            const color = categoryColor(cat);
            return {
                label: categoryLabel(cat),
                data: monthCats.map(mc => { const found = mc.find(c => c.category === cat); return found ? found.total : 0; }),
                backgroundColor: monthCats.map((_, idx) => idx === 5 ? color : _hexToRgba(color, 0.5)),
                borderWidth: 0
            };
        });

        app._rptSpendingBarChart = new Chart(barCvs, {
            type: 'bar',
            data: { labels: months.map(m => m.label), datasets: barDatasets },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                scales: {
                    x: { stacked: true },
                    y: { stacked: true, ticks: { callback: v => formatCurrencyCompact(v) } }
                },
                plugins: {
                    legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 11 } } },
                    tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}` } }
                }
            }
        });


        renderChartDataTable('rptSpendingBarChart', {
            caption: t('reports.spendBarCaption'),
            columns: [t('reports.colMonth'), ...barDatasets.map(ds => ds.label)],
            rows: months.map((m, idx) => [m.label, ...barDatasets.map(ds => formatCurrency(ds.data[idx]))])
        });
    }
}
