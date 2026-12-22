// Subscription review (#939): the Recurring page's Templates | Subscriptions
// sub-tabs and the Subscriptions panel. The figures come from the pure
// subscriptionReviewCore.js (shared with Health and the server's reminders).
// Loaded with recurring.js (lazy), never at first paint.

import { subscriptionReviewRows } from './subscriptionReviewCore.js';
import { getAmountOn } from './amountSchedule.js';
import { formatCurrency, formatShortDate, formatMonthYear, escapeHtml, todayISO } from './utils.js';
import { t as tr, plural, getIntlLocale } from './i18n.js';
import { recordView } from './router.js';
import { navigateToRecordCard } from './recordNavigation.js';

export const RECURRING_SUB_TABS = ['templates', 'subscriptions'];

const FREQ_KEYS = {
    weekly: 'recurring.freqWeekly',
    biweekly: 'recurring.freqBiweekly',
    monthly: 'recurring.freqMonthly',
    quarterly: 'recurring.freqQuarterly',
    yearly: 'recurring.freqYearly',
    biennial: 'recurring.freqBiennial'
};

function currentRecurringSubTab(app) {
    return RECURRING_SUB_TABS.includes(app.recurringSubTab) ? app.recurringSubTab : 'templates';
}

// Shows the active sub-tab's panel and wires the tab buttons once (they are
// static markup and this runs on every render).
export function applyRecurringSubTab(app) {
    const section = document.getElementById('recurringSection');
    if (!section) return;
    const active = currentRecurringSubTab(app);
    section.querySelectorAll('.recurring-subtab-btn').forEach(btn => {
        const on = btn.dataset.recurringSubtab === active;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', String(on));
        if (btn.dataset.subtabWired) return;
        btn.dataset.subtabWired = 'true';
        btn.addEventListener('click', () => {
            const subTab = btn.dataset.recurringSubtab;
            app.recurringSubTab = subTab;
            applyRecurringSubTab(app);
            if (subTab === 'subscriptions') renderSubscriptionsPanel(app);
            recordView(app, { page: 'recurring', subTab }, 'push');
        });
    });
    section.querySelectorAll('.recurring-subtab-panel').forEach(panel => {
        panel.classList.toggle('hidden', panel.dataset.subtab !== active);
    });
}

function statusHtml(row) {
    const t = row.template;
    switch (row.status) {
    case 'cancelPlanned':
        return `<span class="subscription-status subscription-status--cancel">${escapeHtml(tr('subs.status.cancelPlanned', { date: formatShortDate(t.cancelBy) }))}</span>`;
    case 'trial':
        return `<span class="subscription-status subscription-status--trial">${escapeHtml(tr('subs.status.trial', { date: formatShortDate(t.trialEndsOn) }))}</span>`;
    case 'paused':
        return `<span class="subscription-status subscription-status--paused">${escapeHtml(tr('subs.status.paused'))}</span>`;
    default:
        return `<span class="subscription-status">${escapeHtml(tr('subs.status.active'))}</span>`;
    }
}

function changeHtml(change, pctFmt) {
    if (!change) return '';
    const vars = { from: formatCurrency(change.from), to: formatCurrency(change.to), date: formatMonthYear(change.on) };
    const text = change.pct === null
        ? tr('subs.priceUpNoPct', vars)
        : tr('subs.priceUp', { ...vars, pct: pctFmt.format(change.pct / 100) });
    return `<div class="subscription-change">↑ ${escapeHtml(text)}</div>`;
}

function rowHtml(row, pctFmt, todayIso) {
    const t = row.template;
    const name = escapeHtml(t.name);
    const freq = FREQ_KEYS[t.frequency] ? tr(FREQ_KEYS[t.frequency]) : '';
    const amountLine = `${escapeHtml(formatCurrency(getAmountOn(t, todayIso)))} · ${escapeHtml(freq)}`;
    const next = row.next
        ? escapeHtml(formatShortDate(row.next.date))
        : `<span class="subscription-muted">${escapeHtml(tr('subs.noNextCharge'))}</span>`;
    const review = row.needsReview
        ? `<span class="subscription-review subscription-review--due">${escapeHtml(tr('subs.notReviewed'))}</span>`
        : `<span class="subscription-review">${escapeHtml(tr('subs.reviewedOn', { month: formatMonthYear(t.lastReviewedOn) }))}</span>`;
    return `<tr class="subscription-row" data-template-id="${escapeHtml(String(t.id))}">
        <th scope="row" class="subscription-cell subscription-cell--name">
            <button type="button" class="subscription-name link-button" data-subscription-open="${escapeHtml(String(t.id))}"
                aria-label="${escapeHtml(tr('subs.openTemplateAria', { name: t.name }))}">${name}</button>
            ${changeHtml(row.change, pctFmt)}
        </th>
        <td class="subscription-cell" data-label="${escapeHtml(tr('subs.colCost'))}">
            <div class="subscription-annual">${escapeHtml(tr('subs.perYear', { amount: formatCurrency(row.annual) }))}</div>
            <div class="subscription-muted">${amountLine}</div>
        </td>
        <td class="subscription-cell" data-label="${escapeHtml(tr('subs.colNext'))}">${next}</td>
        <td class="subscription-cell" data-label="${escapeHtml(tr('subs.colStatus'))}">${statusHtml(row)}</td>
        <td class="subscription-cell subscription-cell--review" data-label="${escapeHtml(tr('subs.colReview'))}">${review}</td>
    </tr>`;
}

export function renderSubscriptionsPanel(app) {
    const panel = document.getElementById('subscriptionsPanel');
    if (!panel) return;
    const today = todayISO();
    const review = subscriptionReviewRows(app.recurringTemplates, today);

    if (review.count === 0) {
        panel.innerHTML = `<div class="subscriptions-empty">
            <p>${escapeHtml(tr('subs.empty'))}</p>
            <button type="button" class="btn btn-secondary" data-subscription-goto-templates>${escapeHtml(tr('subs.emptyLink'))}</button>
        </div>`;
        panel.querySelector('[data-subscription-goto-templates]')?.addEventListener('click', () => {
            app.recurringSubTab = 'templates';
            applyRecurringSubTab(app);
            recordView(app, { page: 'recurring', subTab: 'templates' }, 'push');
        });
        return;
    }

    // One formatter per render, never per row.
    const pctFmt = new Intl.NumberFormat(getIntlLocale(), { style: 'percent', maximumFractionDigits: 1 });
    const parts = [
        plural('subs.count', review.count, { count: review.count }),
        tr('subs.totals', { annual: formatCurrency(review.annualTotal), monthly: formatCurrency(review.monthlyTotal) })
    ];
    if (review.needsReviewCount > 0) parts.push(plural('subs.needsReviewCount', review.needsReviewCount, { count: review.needsReviewCount }));

    panel.innerHTML = `<h3 class="subscriptions-heading">📦 ${escapeHtml(tr('subs.title'))}</h3>
        <p id="subscriptionsSummary" class="subscriptions-summary">${parts.map(escapeHtml).join(' · ')}</p>
        <div class="table-wrapper subscriptions-table-wrapper">
            <table class="subscriptions-table">
                <caption class="sr-only">${escapeHtml(tr('subs.title'))}</caption>
                <thead><tr>
                    <th scope="col">${escapeHtml(tr('subs.colName'))}</th>
                    <th scope="col">${escapeHtml(tr('subs.colCost'))}</th>
                    <th scope="col">${escapeHtml(tr('subs.colNext'))}</th>
                    <th scope="col">${escapeHtml(tr('subs.colStatus'))}</th>
                    <th scope="col">${escapeHtml(tr('subs.colReview'))}</th>
                </tr></thead>
                <tbody>${review.rows.map(r => rowHtml(r, pctFmt, today)).join('')}</tbody>
            </table>
        </div>`;

    panel.querySelectorAll('[data-subscription-open]').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = Number(btn.dataset.subscriptionOpen);
            app.recurringSubTab = 'templates';
            app._revealRecurringId = id;
            navigateToRecordCard(app, 'recurring', id);
        });
    });
}
