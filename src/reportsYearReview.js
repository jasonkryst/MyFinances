// #689: Reports → Year in review. Builds the plain input the pure rules in
// yearReviewCore.js need, then renders the observations: real events first
// ("What happened"), planned flows second ("From your plan"). Loaded lazily
// through loadReportsSubModules(); stores nothing.
import { t, plural, categoryLabel } from './i18n.js';
import { escapeHtml, formatCurrency, formatMonthYear, formatShortDate, dateToISO } from './utils.js';
import { getLedgerTransactionsForMonth } from './ledgerTransactions.js';
import { getClearedMap } from './ledgerStateCore.js';
import { getNetWorthTrend } from './reportsNetWorth.js';
import { spendingByTag, openLedgerFiltered } from './spending.js';
import { collectTags } from './tags.js';
import {
    buildPeriod, priorPeriodOf, dataFloorIso, computeYearInsights, NET_WORTH_TREND_MONTHS
} from './yearReviewCore.js';

export function buildYearReviewInput(app, year, today = new Date()) {
    const todayIso = dateToISO(today);
    const period = buildPeriod(year, todayIso);
    const priorPeriod = priorPeriodOf(period);
    const floorIso = dataFloorIso({
        balanceHistory: app.balanceHistory,
        snapshots: app.monthlySnapshots,
        manualTransactions: app.manualTransactions,
        reconciliations: app.reconciliations,
        overrides: app.ledgerAmountOverrides,
        cleared: getClearedMap(app),
        incomes: app.incomes,
        recurringTemplates: app.recurringTemplates,
        bonuses: app.bonuses
    });
    return {
        period,
        priorPeriod,
        floorIso,
        netWorthPoints: getNetWorthTrend(app, NET_WORTH_TREND_MONTHS)
            .map(p => ({ monthKey: p.monthKey, netWorth: p.netWorth, kind: p.kind })),
        debts: (app.debts || []).map(d => ({ id: d.id, name: d.name, interestRate: d.interestRate })),
        balanceHistory: (app.balanceHistory || []).filter(e => e && e.debtId !== null && e.debtId !== undefined),
        overrides: app.ledgerAmountOverrides || {},
        reconciliations: app.reconciliations || [],
        sinkingFunds: app.sinkingFunds || [],
        incomes: app.incomes || [],
        recurringTemplates: app.recurringTemplates || [],
        monthsTx: period.months.map(m => getLedgerTransactionsForMonth(app, period.year, m)),
        priorMonthsTx: priorPeriod.months.map(m => getLedgerTransactionsForMonth(app, priorPeriod.year, m))
    };
}

function formatVar(v) {
    if (v && typeof v === 'object') {
        if ('$' in v) return formatCurrency(v.$);
        if ('m' in v) return formatMonthYear(`${v.m}-01`);
        if ('d' in v) return formatShortDate(v.d);
        if ('pct' in v) return `${v.pct}%`;
        if ('cat' in v) return categoryLabel(v.cat);
    }
    return String(v ?? '');
}

export function formatInsight(insight) {
    const vars = {};
    for (const [k, v] of Object.entries(insight.vars || {})) vars[k] = formatVar(v);
    return insight.plural ? plural(insight.key, Number(insight.vars.count) || 0, vars) : t(insight.key, vars);
}

// #932: the year's spending under one tag (say, "tax deductible"), from the
// same sum as Spending by tag. Shown once any record has a tag.
function tagSectionHtml(app, input, label) {
    const tags = collectTags(app);
    if (!tags.length) return '';
    const wanted = String(app._yearReviewTag || '').toLowerCase();
    const chosen = tags.find(tag => tag.toLowerCase() === wanted) || '';
    if (!chosen) app._yearReviewTag = '';
    const options = tags.map(tag => `<option value="${escapeHtml(tag)}"${tag === chosen ? ' selected' : ''}>${escapeHtml(tag)}</option>`).join('');
    let result = '';
    if (chosen) {
        const hit = spendingByTag(app, input.monthsTx).tags.find(x => x.tag.toLowerCase() === wanted);
        const total = hit ? hit.total : 0;
        const count = hit ? hit.count : 0;
        result = `<p class="yr-tag-result" id="yrTagResult">${escapeHtml(t('yearReview.tagTotal', { tag: chosen, amount: formatCurrency(total), period: label }))} ${escapeHtml(plural('reports.spendTxCount', count))}</p>
            <button type="button" class="btn btn-secondary btn-small" id="yrTagLedger">${escapeHtml(t('yearReview.tagLedger', { tag: chosen }))}</button>`;
    }
    return `<section class="yr-section yr-tags" id="yrTagSection"><h4>${escapeHtml(t('yearReview.tagTitle'))}</h4>
        <label class="yr-tag-label" for="yrTag">${escapeHtml(t('yearReview.tagLabel'))}
            <select id="yrTag" class="select-styled"><option value="">${escapeHtml(t('yearReview.tagNone'))}</option>${options}</select>
        </label>
        ${result}
    </section>`;
}

function itemHtml(insight) {
    const tag = insight.estimated
        ? `<span class="yr-tag yr-tag--estimated">${escapeHtml(t('yearReview.tagEstimated'))}</span>`
        : '';
    return `<li class="yr-item"><span>${escapeHtml(formatInsight(insight))}</span>${tag}</li>`;
}

export function renderReportsYearReview(app) {
    const container = document.getElementById('reportsYearReview');
    if (!container) return;
    const today = new Date();
    const thisYear = today.getFullYear();
    // The floor year needs only the dated records, not the projections.
    const floorIso = dataFloorIso({
        balanceHistory: app.balanceHistory, snapshots: app.monthlySnapshots,
        manualTransactions: app.manualTransactions, reconciliations: app.reconciliations,
        overrides: app.ledgerAmountOverrides, cleared: getClearedMap(app),
        incomes: app.incomes, recurringTemplates: app.recurringTemplates, bonuses: app.bonuses
    });
    const floorYear = floorIso ? Math.min(Number(floorIso.slice(0, 4)), thisYear) : thisYear;
    const year = Math.max(floorYear, Math.min(thisYear, Number(app._yearReviewYear) || thisYear));
    app._yearReviewYear = year;

    const input = buildYearReviewInput(app, year, today);
    const insights = computeYearInsights(input);
    const headline = insights.find(i => i.id === 'netWorthChange');
    const actual = insights.filter(i => i.kind === 'actual' && i !== headline);
    const planned = insights.filter(i => i.kind === 'planned');
    const label = input.period.isYtd ? t('yearReview.yearSoFar', { year }) : String(year);

    const headlineHtml = headline
        ? `<p class="yr-headline" id="yrHeadline"><span>${escapeHtml(formatInsight(headline))}</span>${headline.estimated ? `<span class="yr-tag yr-tag--estimated">${escapeHtml(t('yearReview.tagEstimated'))}</span>` : ''}</p>`
        : '';
    const actualHtml = actual.length
        ? `<section class="yr-section"><h4>${escapeHtml(t('yearReview.whatHappened'))}</h4><ul class="yr-list" id="yrActual">${actual.map(itemHtml).join('')}</ul></section>`
        : '';
    const plannedHtml = planned.length
        ? `<section class="yr-section"><h4><span>${escapeHtml(t('yearReview.fromPlan'))}</span><span class="yr-tag yr-tag--planned">${escapeHtml(t('yearReview.tagPlanned'))}</span></h4><ul class="yr-list" id="yrPlanned">${planned.map(itemHtml).join('')}</ul></section>`
        : '';
    const emptyHtml = insights.length
        ? ''
        : `<div class="yr-empty" id="yrEmpty"><p>${escapeHtml(t('yearReview.empty'))}</p><p class="yr-empty-hint">${escapeHtml(t('yearReview.emptyHint'))}</p></div>`;

    container.innerHTML = `
        <div class="yr-header">
            <button type="button" class="rpt-month-btn" id="yrPrevYear" aria-label="${escapeHtml(t('yearReview.prevYearAria'))}" title="${escapeHtml(t('yearReview.prevYearAria'))}"${year <= floorYear ? ' disabled' : ''}>&#8249;</button>
            <h3 class="yr-year-label" id="yrYearLabel">${escapeHtml(label)}</h3>
            <button type="button" class="rpt-month-btn" id="yrNextYear" aria-label="${escapeHtml(t('yearReview.nextYearAria'))}" title="${escapeHtml(t('yearReview.nextYearAria'))}"${year >= thisYear ? ' disabled' : ''}>&#8250;</button>
        </div>
        ${headlineHtml}${actualHtml}${plannedHtml}${emptyHtml}${tagSectionHtml(app, input, label)}`;

    const tagSelect = document.getElementById('yrTag');
    if (tagSelect) {
        tagSelect.addEventListener('change', async () => {
            app._yearReviewTag = tagSelect.value;
            await app.renderReportsPage();
            document.getElementById('yrTag')?.focus();
        });
    }
    document.getElementById('yrTagLedger')?.addEventListener('click', () => {
        openLedgerFiltered(app, { tag: app._yearReviewTag, label: app._yearReviewTag });
    });

    // Re-rendering replaces the stepper buttons, so after a step put focus back
    // on the one used (or the other, once it is disabled) and announce the year
    // through the persistent #yrAnnounce region outside the container.
    const prevBtn = document.getElementById('yrPrevYear');
    const nextBtn = document.getElementById('yrNextYear');
    if (app._yearReviewFocus) {
        const wanted = app._yearReviewFocus === 'prev' ? prevBtn : nextBtn;
        const other = app._yearReviewFocus === 'prev' ? nextBtn : prevBtn;
        (wanted && !wanted.disabled ? wanted : other)?.focus();
        const announce = document.getElementById('yrAnnounce');
        if (announce) announce.textContent = label;
        app._yearReviewFocus = null;
    }
    const step = (delta, which) => {
        app._yearReviewYear = year + delta;
        app._yearReviewFocus = which;
        app.renderReportsPage();
    };
    prevBtn?.addEventListener('click', () => step(-1, 'prev'));
    nextBtn?.addEventListener('click', () => step(1, 'next'));
}
