// Subscription review (#939): the Recurring page's Templates | Subscriptions
// sub-tabs and the Subscriptions panel. The figures come from the pure
// subscriptionReviewCore.js (shared with Health and the server's reminders).
// Loaded with recurring.js (lazy), never at first paint.

import { subscriptionReviewRows } from './subscriptionReviewCore.js';
import { getAmountOn } from './amountSchedule.js';
import { formatCurrency, formatShortDate, formatMonthYear, escapeHtml, todayISO, sanitizeDateISO, withBusy } from './utils.js';
import { pgPatch } from './postgresSync.js';
import { offerUndo } from './undo.js';
import { showDeleteConfirmModal } from './ui.js';
import { makeBackgroundInert, rememberFocus, restoreFocus, focusSoon } from './overlayFocus.js';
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

function actionsHtml(row) {
    const t = row.template;
    const id = escapeHtml(String(t.id));
    const dates = `<button type="button" class="btn btn-small btn-secondary subscription-action" data-subscription-dates="${id}"
        aria-label="${escapeHtml(tr('subs.datesAria', { name: t.name }))}">${escapeHtml(tr('subs.dates'))}</button>`;
    const cancelled = row.status === 'cancelPlanned'
        ? `<button type="button" class="btn btn-small btn-secondary subscription-action" data-subscription-cancelled="${id}"
            aria-label="${escapeHtml(tr('subs.cancelledAria', { name: t.name }))}">${escapeHtml(tr('subs.cancelled'))}</button>`
        : '';
    return `<div class="subscription-actions">${dates}${cancelled}</div>`;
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
        ? `<span class="subscription-review subscription-review--due">${escapeHtml(tr('subs.notReviewed'))}</span>
            <button type="button" class="btn btn-small btn-secondary subscription-action" data-subscription-reviewed="${escapeHtml(String(t.id))}"
                aria-label="${escapeHtml(tr('subs.reviewedKeepAria', { name: t.name }))}">${escapeHtml(tr('subs.reviewedKeep'))}</button>`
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
        <td class="subscription-cell" data-label="${escapeHtml(tr('subs.colStatus'))}">${statusHtml(row)}${actionsHtml(row)}</td>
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

    const idOf = (btn, attr) => Number(btn.getAttribute(attr));
    panel.querySelectorAll('[data-subscription-reviewed]').forEach(btn => {
        btn.addEventListener('click', () => withBusy(btn, () => markSubscriptionReviewed(app, idOf(btn, 'data-subscription-reviewed'))));
    });
    panel.querySelectorAll('[data-subscription-dates]').forEach(btn => {
        btn.addEventListener('click', () => openSubscriptionDatesModal(app, idOf(btn, 'data-subscription-dates')));
    });
    panel.querySelectorAll('[data-subscription-cancelled]').forEach(btn => {
        btn.addEventListener('click', () => cancelSubscription(app, idOf(btn, 'data-subscription-cancelled')));
    });
    panel.querySelectorAll('[data-subscription-open]').forEach(btn => {
        btn.addEventListener('click', () => {
            const id = Number(btn.dataset.subscriptionOpen);
            app.recurringSubTab = 'templates';
            app._revealRecurringId = id;
            navigateToRecordCard(app, 'recurring', id);
        });
    });
}

function findTemplate(app, id) {
    return (app.recurringTemplates || []).find(t => t.id === id) || null;
}

const PATH = id => `/api/recurring-templates/${id}`;

// "Reviewed, keep it": today becomes the last review date.
export async function markSubscriptionReviewed(app, id) {
    const t = findTemplate(app, id);
    if (!t) return;
    t.lastReviewedOn = todayISO();
    await pgPatch(app, PATH(id), { lastReviewedOn: t.lastReviewedOn });
    app.renderRecurringPage();
}

// Cancelled: the template ends today (inclusive, so a charge dated today still
// counts), stops being planned for cancellation and moves to Archived. Undo puts
// all three back.
export async function cancelSubscription(app, id) {
    const t = findTemplate(app, id);
    if (!t) return;
    const ok = await showDeleteConfirmModal(tr('subs.cancelConfirm', { name: t.name }), tr('subs.cancelled'));
    if (!ok) return;
    const before = { endDate: t.endDate ?? null, cancelBy: t.cancelBy ?? null, archived: !!t.archived };
    const after = { endDate: todayISO(), cancelBy: null, archived: true };
    Object.assign(t, after);
    await pgPatch(app, PATH(id), after);
    app.renderRecurringPage();
    offerUndo(tr('subs.undoCancelled', { name: t.name || tr('undo.unnamed') }), async () => {
        const cur = findTemplate(app, id);
        if (!cur) return;
        Object.assign(cur, before);
        await pgPatch(app, PATH(id), before);
        app.renderRecurringPage();
    });
}

const DATES_MODAL_ID = 'subscriptionDatesModal';

// Trial end and cancel-by dates: reminders only; neither changes the forecast.
export function openSubscriptionDatesModal(app, id) {
    const t = findTemplate(app, id);
    if (!t) return;
    document.getElementById(DATES_MODAL_ID)?.remove();

    const modal = document.createElement('div');
    modal.id = DATES_MODAL_ID;
    modal.className = 'modal-overlay flex-visible';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'subscriptionDatesTitle');
    modal.setAttribute('aria-describedby', 'subscriptionDatesDesc');
    modal.setAttribute('tabindex', '-1');
    modal.innerHTML = `<div class="modal-content">
        <h3 class="modal-subtitle" id="subscriptionDatesTitle">${escapeHtml(tr('subs.datesTitle', { name: t.name }))}</h3>
        <p class="modal-description" id="subscriptionDatesDesc">${escapeHtml(tr('subs.datesDesc'))}</p>
        <div class="form-group modal-form-group">
            <label for="subscriptionTrialEndsInput">${escapeHtml(tr('subs.trialEndsLabel'))}</label>
            <input type="date" id="subscriptionTrialEndsInput" class="form-control" value="${escapeHtml(t.trialEndsOn || '')}">
        </div>
        <div class="form-group modal-form-group">
            <label for="subscriptionCancelByInput">${escapeHtml(tr('subs.cancelByLabel'))}</label>
            <input type="date" id="subscriptionCancelByInput" class="form-control" value="${escapeHtml(t.cancelBy || '')}">
        </div>
        <div class="modal-actions">
            <button type="button" class="btn btn-primary" id="subscriptionDatesSaveBtn">${escapeHtml(tr('common.save'))}</button>
            <button type="button" class="btn btn-secondary" id="subscriptionDatesCancelBtn">${escapeHtml(tr('common.cancel'))}</button>
        </div>
    </div>`;
    document.body.appendChild(modal);

    const returnTo = rememberFocus(modal);
    const releaseInert = makeBackgroundInert(modal);
    let closed = false;
    const close = () => {
        if (closed) return;
        closed = true;
        releaseInert();
        modal.remove();
        const target = returnTo && returnTo.isConnected
            ? returnTo
            : document.querySelector(`[data-subscription-dates="${id}"]`);
        if (target) restoreFocus(target);
    };
    const save = () => withBusy(modal, async () => {
        const trialEndsOn = sanitizeDateISO(modal.querySelector('#subscriptionTrialEndsInput').value) || null;
        const cancelBy = sanitizeDateISO(modal.querySelector('#subscriptionCancelByInput').value) || null;
        const cur = findTemplate(app, id);
        if (cur) {
            Object.assign(cur, { trialEndsOn, cancelBy });
            await pgPatch(app, PATH(id), { trialEndsOn, cancelBy });
        }
        close();
        app.renderRecurringPage();
    });
    modal.querySelector('#subscriptionDatesSaveBtn').onclick = save;
    modal.querySelector('#subscriptionDatesCancelBtn').onclick = () => { if (modal.getAttribute('aria-busy') !== 'true') close(); };
    modal.onclick = e => { if (e.target === modal) close(); };
    modal.onkeydown = e => {
        if (e.key === 'Escape') { e.preventDefault(); close(); return; }
        if (e.key === 'Tab') {
            const focusable = modal.querySelectorAll('button:not([disabled]), input:not([disabled])');
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (!first || !last) return;
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
    };
    modal.focus();
    focusSoon(() => modal.querySelector('#subscriptionTrialEndsInput'), 30);
}
