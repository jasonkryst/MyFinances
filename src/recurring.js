// Recurring Transaction Templates — subscriptions, reimbursements, transfers

import {
    formatCurrency,
    formatShortDate,
    normalizeText,
    sanitizeFiniteNumber,
    sanitizeInteger,
    sanitizeDateISO,
    escapeHtml,
    PINNED_COLORS,
    isRecurringInflow,
    dateToISO
} from './utils.js';
import { buildAccountOptionsHtml } from './accounts.js';
import { applyWeekendRule, sanitizeWeekendRule, countEntriesMovedByWeekendRule } from './weekendRule.js';
import { buildWeekendRuleOptionsHtml, weekendRuleLabel } from './weekendRuleUi.js';
import { pgCreate, pgPatch, pgDelete } from './postgresSync.js';
import { offerUndo, restoreDeletedRecord } from './undo.js';
import { showDeleteConfirmModal, showAlertModal, confirmZeroAmountAllowed } from './ui.js';
import { getSetting, SHOW_ARCHIVED_RECURRING } from './settings.js';
import { t as tr, plural, categoryLabel, accountTypeLabel, getIntlLocale } from './i18n.js';
import { getRecurringMonthPaidStatus, buildRecurringPaidBadge, reconcileRecurringPaidState } from './recurringPaid.js';
import { isEffectivelyPaused, getRecurringOccurrencesInMonth } from './recurringOccurrences.js';
import { paginateList, pageContaining, DEFAULT_PAGE_SIZE } from './pagination.js';
import { renderPagerHtml, pagerDirectionFromEvent, afterPagerRender } from './paginationUi.js';
import { getAmountOn, getCurrentAmount } from './amountSchedule.js';
import { amountInputAttrs, renderAppliesFromRow, renderAmountChangeSummary, resolveAmountEdit } from './amountChangeUi.js';
import { transactionCategories } from './manualSplits.js';

import { sumOccurrenceAmounts } from './recurringCashFlow.js';
import { ensureTagField, setTagField, readTagField } from './tags.js';
import { applyRecurringSubTab, renderSubscriptionsPanel } from './subscriptionReview.js';
import { focusSoon } from './overlayFocus.js';

const TYPES = ['subscription', 'income', 'reimbursement', 'transfer'];
// Stored values stay English ('subscription', 'monthly', ...); labels are looked up at render time.
const TYPE_LABEL_KEYS = {
    subscription: 'recurring.typeSubscription',
    income: 'recurring.typeIncome',
    reimbursement: 'recurring.typeReimbursement',
    transfer: 'recurring.typeTransfer'
};
function typeLabel(type) {
    return TYPE_LABEL_KEYS[type] ? tr(TYPE_LABEL_KEYS[type]) : String(type ?? '');
}
const TYPE_ICONS = { subscription: '📦', income: '💰', reimbursement: '💸', transfer: '🔄' };

const FREQUENCIES = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', 'biennial'];
const FREQ_LABEL_KEYS = {
    weekly: 'recurring.freqWeekly',
    biweekly: 'recurring.freqBiweekly',
    monthly: 'recurring.freqMonthly',
    quarterly: 'recurring.freqQuarterly',
    yearly: 'recurring.freqYearly',
    biennial: 'recurring.freqBiennial'
};
function freqLabel(freq) {
    return FREQ_LABEL_KEYS[freq] ? tr(FREQ_LABEL_KEYS[freq]) : String(freq ?? '');
}

const CATEGORIES = [
    'Subscription', 'Insurance', 'Rent / Mortgage', 'Utilities', 'Transport',
    'Food', 'Entertainment', 'Health', 'Education', 'Savings', 'Transfer',
    'Income', 'Reimbursement', 'Other'
];

// ─── Occurrence calculation ────────────────────────────────────────────────────

// Lives in recurringOccurrences.js (pure, shared with the server, #579);
// re-exported here so existing imports of recurring.js keep working.
export { getRecurringOccurrencesInMonth };

// ─── R-02: Overdue detection ──────────────────────────────────────────────────

function isOverdue(template, now) {
    if (!template || template.archived) return false;
    if (isEffectivelyPaused(template, now)) return false;
    if (template.frequency !== 'monthly') return false;
    const dom = Number(template.dayOfMonth);
    if (!dom || dom < 1 || dom > 31) return false;

    const year = now.getFullYear();
    const month = now.getMonth();
    const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;

    if (Array.isArray(template.paidMonths) && template.paidMonths.includes(monthKey)) return false;
    if (Array.isArray(template.skippedMonths) && template.skippedMonths.includes(monthKey)) return false;

    const daysInMonth = new Date(year, month + 1, 0).getDate();
    // #165: overdue is judged against the weekend-shifted due date.
    const dueDay = applyWeekendRule(new Date(year, month, Math.min(dom, daysInMonth), 12), template.weekendRule).getDate();
    return now.getDate() > dueDay;
}

// ─── #382: Upcoming-due urgency badge ────────────────────────────────────────

function daysBetweenCalendarDates(a, b) {
    const utc1 = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
    const utc2 = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
    return Math.round((utc2 - utc1) / (24 * 60 * 60 * 1000));
}

function getUrgencyBadge(occurrences, now) {
    if (!occurrences || occurrences.length === 0) return '';
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const upcoming = occurrences
        .filter(d => d >= todayStart)
        .sort((a, b) => a - b)[0];
    if (!upcoming) return '';

    const daysUntil = daysBetweenCalendarDates(now, upcoming);
    if (daysUntil < 3) {
        const label = daysUntil <= 0 ? tr('recurring.dueToday') : tr('recurring.dueInDays', { days: daysUntil });
        return `<span class="recurring-urgency-badge recurring-urgency-badge--red" role="status">${escapeHtml(label)}</span>`;
    }
    if (daysUntil < 7) {
        return `<span class="recurring-urgency-badge recurring-urgency-badge--yellow" role="status">${escapeHtml(tr('recurring.dueInDays', { days: daysUntil }))}</span>`;
    }
    return '';
}

// ─── R-01: Upcoming this month panel ─────────────────────────────────────────

function renderUpcomingThisMonthPanel(app) {
    const panel = document.getElementById('recurringUpcomingPanel');
    if (!panel) return;

    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;

    const active = (app.recurringTemplates || []).filter(t => !isEffectivelyPaused(t, now) && !t.archived);

    if (active.length === 0) {
        panel.innerHTML = `<div class="recurring-upcoming-panel recurring-upcoming-panel--empty" role="region" aria-label="${escapeHtml(tr('recurring.upcomingTitle'))}"><span class="recurring-upcoming-empty">${escapeHtml(tr('recurring.upcomingEmpty'))}</span></div>`;
        return;
    }

    let totalCount = 0;
    let totalAmount = 0;
    let paidCount = 0;
    let overdueCount = 0;

    for (const t of active) {
        const occurrences = getRecurringOccurrencesInMonth(t, year, month);
        if (occurrences.length === 0) continue;
        const isPaid = Array.isArray(t.paidMonths) && t.paidMonths.includes(monthKey);
        totalCount += occurrences.length;
        totalAmount += sumOccurrenceAmounts(t, occurrences);
        if (isPaid) paidCount++;
        if (isOverdue(t, now)) overdueCount++;
    }

    // #427: Overdue is a filter toggle with helper text. Overdue = monthly template whose
    // due day has already passed this month and that isn't marked paid or skipped.
    if (overdueCount === 0) app._recurringOverdueOnly = false;
    const overdueOnly = !!app._recurringOverdueOnly;
    const overdueHtml = overdueCount > 0
        ? `<button type="button" class="recurring-upcoming-stat recurring-upcoming-stat--overdue recurring-overdue-filter-btn${overdueOnly ? ' active' : ''}" id="recurringOverdueFilterBtn" aria-pressed="${overdueOnly ? 'true' : 'false'}" aria-label="${escapeHtml(tr(overdueOnly ? 'recurring.overdueAriaOn' : 'recurring.overdueAriaOff', { count: overdueCount }))}" title="${escapeHtml(tr('recurring.overdueTitle'))}"><span class="recurring-upcoming-label">${escapeHtml(tr('recurring.overdue'))}</span><span class="recurring-upcoming-value recurring-upcoming-value--overdue">${overdueCount}</span></button>`
        : '';
    const overdueHelpHtml = overdueCount > 0
        ? `<p class="recurring-overdue-help" id="recurringOverdueHelp">${escapeHtml(tr(overdueOnly ? 'recurring.overdueHelpOn' : 'recurring.overdueHelpOff'))}</p>`
        : '';

    panel.innerHTML = `
        <div class="recurring-upcoming-panel" role="region" aria-label="${escapeHtml(tr('recurring.upcomingTitle'))}">
            <h3 class="recurring-upcoming-title">${escapeHtml(tr('recurring.upcomingTitle'))}</h3>
            <div class="recurring-upcoming-stats">
                <div class="recurring-upcoming-stat">
                    <span class="recurring-upcoming-label">${escapeHtml(tr('recurring.occurrences'))}</span>
                    <span class="recurring-upcoming-value">${totalCount}</span>
                </div>
                <div class="recurring-upcoming-stat">
                    <span class="recurring-upcoming-label">${escapeHtml(tr('recurring.total'))}</span>
                    <span class="recurring-upcoming-value">${formatCurrency(totalAmount)}</span>
                </div>
                <div class="recurring-upcoming-stat">
                    <span class="recurring-upcoming-label">${escapeHtml(tr('recurring.paid'))}</span>
                    <span class="recurring-upcoming-value">${paidCount}</span>
                </div>
                ${overdueHtml}
            </div>
            ${overdueHelpHtml}
        </div>`;

    const overdueBtn = panel.querySelector('#recurringOverdueFilterBtn');
    if (overdueBtn) {
        overdueBtn.addEventListener('click', () => {
            app._recurringOverdueOnly = !app._recurringOverdueOnly;
            app._recurringListPage = 1;
            renderRecurringPage(app);
        });
    }
}

// ─── Category datalist helpers ────────────────────────────────────────────────

const DEFAULT_CATEGORIES = [
    'Childcare', 'Clothing', 'Debt Payments', 'Dining', 'Education',
    'Entertainment', 'Food', 'Gifts', 'Groceries', 'Health',
    'Housing', 'Insurance', 'Other', 'Personal', 'Pets',
    'Savings', 'Subscriptions', 'Transportation', 'Travel', 'Utilities',
    ...Object.keys(PINNED_COLORS)
];

function getKnownCategories(app) {
    const used = [
        ...(app.recurringTemplates || []).map(t => t.category),
        ...(app.bills || []).map(b => b.category),
        ...(app.expenses || []).map(e => e.category),
        ...(app.manualTransactions || []).flatMap(m => transactionCategories(m, '')),
    ].filter(Boolean);
    return [...new Set([...DEFAULT_CATEGORIES, ...used])].sort();
}

export function refreshCategoryDatalist(app) {
    const dl = document.getElementById('categoryOptions');
    if (!dl) return;
    dl.innerHTML = getKnownCategories(app).map(c => `<option value="${escapeHtml(c)}"></option>`).join('');
}

// ─── Rendering ────────────────────────────────────────────────────────────────

export function renderRecurringPage(app) {
    const container = document.getElementById('recurringList');
    if (!container) return;
    ensureTagField(app, document.getElementById('recurringTags')); // #932

    // #434: legacy paidMonths/paidAmounts and ledger-side Cleared changes made
    // outside the Ledger UI (import, injected state) are folded in before any
    // paid/overdue state is read below.
    // It persists the templates it changes itself.
    reconcileRecurringPaidState(app);

    // #939: Templates | Subscriptions. Both panels render, so a tab switch is instant.
    applyRecurringSubTab(app);
    renderSubscriptionsPanel(app);

    refreshCategoryDatalist(app);
    renderUpcomingThisMonthPanel(app);

    const allTemplates = app.recurringTemplates || [];
    const showArchived = getSetting(app, SHOW_ARCHIVED_RECURRING, false);

    const active = allTemplates.filter(t => !t.archived);
    const archived = allTemplates.filter(t => t.archived);
    const visible = showArchived ? allTemplates : active;

    if (allTemplates.length === 0) {
        container.innerHTML = `<p class="recurring-empty-msg">${escapeHtml(tr('recurring.emptyMsg'))}</p>`;
        return;
    }
    if (active.length === 0 && !showArchived) {
        container.innerHTML = `<p class="recurring-empty-msg">${escapeHtml(tr('recurring.allArchived'))}</p>`;
        return;
    }

    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;

    // Populate category filter
    const catFilter = document.getElementById('recurringCategoryFilter');
    if (catFilter) {
        const prevCat = catFilter.value;
        catFilter.innerHTML = `<option value="">${escapeHtml(tr('filters.all'))}</option>`;
        const cats = Array.from(new Set(allTemplates.map(t => t.category).filter(Boolean))).sort();
        cats.forEach(c => {
            const o = document.createElement('option');
            o.value = c; o.textContent = categoryLabel(c);
            catFilter.appendChild(o);
        });
        if (cats.includes(prevCat)) catFilter.value = prevCat;
    }

    // Populate account filter
    const acctFilter = document.getElementById('recurringAccountFilter');
    if (acctFilter) {
        const prevAcct = acctFilter.value;
        acctFilter.innerHTML = `<option value="">${escapeHtml(tr('filters.all'))}</option>`;
        const acctIds = Array.from(new Set(allTemplates.flatMap(t => [t.accountId, t.targetAccountId].filter(Boolean))));
        acctIds.forEach(id => {
            const a = app.accounts?.find(a => a.id === id);
            if (!a) return;
            const o = document.createElement('option');
            o.value = String(id); o.textContent = a.name;
            acctFilter.appendChild(o);
        });
        if (acctIds.map(String).includes(prevAcct)) acctFilter.value = prevAcct;
    }

    // Populate month filter (current month + next 11 months)
    const monthFilterEl = document.getElementById('recurringMonthFilter');
    if (monthFilterEl) {
        const prevMonth = monthFilterEl.value;
        monthFilterEl.innerHTML = `<option value="">${escapeHtml(tr('filters.any'))}</option>`;
        for (let d = 0; d < 12; d++) {
            const ref = new Date(year, month + d, 1);
            const ky = `${ref.getFullYear()}-${String(ref.getMonth() + 1).padStart(2, '0')}`;
            const label = ref.toLocaleDateString(getIntlLocale(), { month: 'short', year: 'numeric' });
            const o = document.createElement('option');
            o.value = ky; o.textContent = label;
            monthFilterEl.appendChild(o);
        }
        if (monthFilterEl.querySelector(`option[value="${prevMonth}"]`)) monthFilterEl.value = prevMonth;
    }

    // Apply filters
    let displayTemplates = visible.slice();
    if (catFilter && catFilter.value) {
        displayTemplates = displayTemplates.filter(t => t.category === catFilter.value);
    }
    if (acctFilter && acctFilter.value) {
        displayTemplates = displayTemplates.filter(t =>
            String(t.accountId) === acctFilter.value || String(t.targetAccountId) === acctFilter.value
        );
    }
    if (monthFilterEl && monthFilterEl.value) {
        const [fy, fm] = monthFilterEl.value.split('-').map(Number);
        displayTemplates = displayTemplates.filter(t =>
            t.archived || getRecurringOccurrencesInMonth(t, fy, fm - 1).length > 0
        );
    }

    if (app._recurringOverdueOnly) {
        displayTemplates = displayTemplates.filter(t => isOverdue(t, now));
    }

    // Apply sort
    const sortBy = document.getElementById('recurringSortBy')?.value || '';
    const todayIso = dateToISO(now);
    if (sortBy) {
        displayTemplates = [...displayTemplates].sort((a, b) => {
            // #678: sort by the amount the cards show (in effect today).
            if (sortBy === 'amount-desc') return getCurrentAmount(b, todayIso) - getCurrentAmount(a, todayIso);
            if (sortBy === 'amount-asc') return getCurrentAmount(a, todayIso) - getCurrentAmount(b, todayIso);
            if (sortBy === 'due-asc' || sortBy === 'due-desc') {
                const va = a.dayOfMonth || 32, vb = b.dayOfMonth || 32;
                return sortBy === 'due-asc' ? va - vb : vb - va;
            }
            if (sortBy === 'name-asc') return (a.name || '').localeCompare(b.name || '');
            return 0;
        });
    }

    // #330: only the current page's templates are rendered; filter and sort
    // above already ran over the whole list.
    // #686: the command palette asks for the page holding one template.
    if (app._revealRecurringId != null) {
        const p = pageContaining(displayTemplates, t => String(t.id) === String(app._revealRecurringId), DEFAULT_PAGE_SIZE);
        if (p) app._recurringListPage = p;
        // One reveal per request: left set, it would pin the pager to this page.
        app._revealRecurringId = null;
    }
    const recurringPage = paginateList(displayTemplates, app._recurringListPage, DEFAULT_PAGE_SIZE);
    app._recurringListPage = recurringPage.page;
    const cards = recurringPage.items.map(t => {
        if (app.editingRecurringId === t.id) {
            return _buildEditCard(app, t);
        }
        return _buildReadCard(app, t, year, month, monthKey);
    }).join('');

    const archivedNote = (archived.length > 0 && !showArchived)
        ? `<p class="recurring-archived-note">${escapeHtml(plural('recurring.archivedNote', archived.length))}</p>`
        : '';

    container.innerHTML = cards + renderPagerHtml('recurring', recurringPage, 'pager.recurring') + archivedNote;
    const editing = recurringPage.items.find(t => t.id === app.editingRecurringId);
    if (editing) setTagField(app, document.getElementById(`re-tags-${editing.id}`), editing.tags || []); // #932
    if (app._recurringPagerFocusDir && recurringPage.totalPages > 1) {
        afterPagerRender(container, 'recurring', app._recurringPagerFocusDir);
    }
    app._recurringPagerFocusDir = null;

    container.onclick = async (event) => {
        const pagerDir = pagerDirectionFromEvent(event, 'recurring');
        if (pagerDir) {
            app._recurringListPage = (app._recurringListPage || 1) + (pagerDir === 'next' ? 1 : -1);
            app._recurringPagerFocusDir = pagerDir;
            renderRecurringPage(app);
            return;
        }
        const actionEl = event.target.closest('[data-recurring-action]');
        if (!actionEl) return;
        const action = actionEl.getAttribute('data-recurring-action');
        const id = parseInt(actionEl.getAttribute('data-recurring-id'), 10);
        const mk = actionEl.getAttribute('data-recurring-monthkey') || null;
        if (action === 'cancel') { app.cancelEditRecurring(); return; }
        if (Number.isNaN(id)) return;
        if (action === 'edit') app.startEditRecurring(id);
        else if (action === 'save') app.saveEditRecurring(id);
        else if (action === 'delete') {
            const name = app.recurringTemplates?.find(x => x.id === id)?.name || tr('recurring.templateFallback');
            if (await showDeleteConfirmModal(tr('recurring.deleteConfirm', { name }))) {
                app.deleteRecurringTemplate(id);
            }
        }
        else if (action === 'pause') app.openRecurringPauseModal(id);
        else if (action === 'unpause') app.pauseRecurringTemplate(id, false);
        else if (action === 'skip') app.skipRecurringOccurrence(id, mk, false);
        else if (action === 'unskip') app.skipRecurringOccurrence(id, mk, true);
        else if (action === 'mark-paid') app.openRecurringMarkPaidModal(id, mk);
        else if (action === 'unmark-paid') app.markRecurringPaid(id, mk, true);
        else if (action === 'archive') app.archiveRecurringTemplate(id);
        else if (action === 'unarchive') app.unarchiveRecurringTemplate(id);
    };
}

function _buildReadCard(app, t, year, month, monthKey) {
    const typeText = TYPE_LABEL_KEYS[t.type] ? typeLabel(t.type) : t.type;
    const typeIcon = TYPE_ICONS[t.type] || '📋';
    const freqText = FREQ_LABEL_KEYS[t.frequency] ? freqLabel(t.frequency) : t.frequency;

    // Reimbursements show as positive; everything else as negative
    const sign = isRecurringInflow(t) ? '+' : '-';
    const amountClass = isRecurringInflow(t) ? 'recurring-amount--pos' : 'recurring-amount--neg';

    const now = new Date();
    // #299: a template whose pauseUntil date has passed behaves exactly like
    // an active one everywhere on this card (badge, buttons, occurrences).
    const paused = isEffectivelyPaused(t, now);

    const occurrences = getRecurringOccurrencesInMonth(t, year, month);
    const thisMonthTotal = sumOccurrenceAmounts(t, occurrences);
    const isSkippedThisMonth = Array.isArray(t.skippedMonths) && t.skippedMonths.includes(monthKey);
    // #434: paid state comes from the Ledger (each occurrence's Cleared flag
    // and amount override), not from a separate copy on the template.
    const paidStatus = getRecurringMonthPaidStatus(app, t, year, month);
    const isPaidThisMonth = paidStatus.allPaid;
    const paidBadge = buildRecurringPaidBadge(paidStatus, t);

    let statusBadge;
    if (paused) {
        const resumeNote = t.pauseUntil
            ? ` <span class="recurring-pause-resume-note">${escapeHtml(tr('recurring.pausedUntil', { date: formatShortDate(t.pauseUntil) }))}</span>`
            : '';
        statusBadge = `<span class="recurring-badge recurring-badge--paused">⏸ ${escapeHtml(tr('recurring.paused'))}${resumeNote}</span>`;
    } else if (isSkippedThisMonth) {
        statusBadge = `<span class="recurring-badge recurring-badge--skipped">⏭ ${escapeHtml(tr('recurring.skippedThisMonth'))}</span>`;
    } else if (occurrences.length > 0 && paidBadge) {
        statusBadge = paidBadge;
    } else if (occurrences.length > 0) {
        statusBadge = `<span class="recurring-badge recurring-badge--active">✅ ${escapeHtml(tr('recurring.active'))}</span>`;
    } else {
        statusBadge = `<span class="recurring-badge recurring-badge--pending">⏳ ${escapeHtml(tr('recurring.noHits'))}</span>`;
    }

    const nextDates = occurrences.slice(0, 2)
        .map(d => d.toLocaleDateString(getIntlLocale(), { month: 'short', day: 'numeric' }))
        .join(', ');

    const srcAccount = app.accounts?.find(a => a.id === t.accountId);
    const tgtAccount = t.targetAccountId ? app.accounts?.find(a => a.id === t.targetAccountId) : null;
    const accountLine = srcAccount
        ? tgtAccount
            ? `${escapeHtml(srcAccount.name)} → ${escapeHtml(tgtAccount.name)}`
            : escapeHtml(srcAccount.name)
        : '—';

    const thisMonthLine = (occurrences.length > 0 && !paused && !isSkippedThisMonth)
        ? `<span class="recurring-this-month">${escapeHtml(tr('recurring.thisMonth', { total: `${sign}${formatCurrency(thisMonthTotal)}`, count: occurrences.length, on: nextDates ? ' ' + tr('recurring.onDates', { dates: nextDates }) : '' }))}</span>`
        : '';

    const archivedBadge = t.archived
        ? `<span class="recurring-badge recurring-badge--archived">📦 ${escapeHtml(tr('recurring.archived'))}</span>`
        : '';

    const overdueBadge = isOverdue(t, now)
        ? `<span class="recurring-overdue-badge" role="status" aria-label="${escapeHtml(tr('recurring.overdue'))}">${escapeHtml(tr('recurring.overdue'))}</span>`
        : '';
    const urgencyBadge = (!paused && !t.archived && !isSkippedThisMonth && !isPaidThisMonth && !isOverdue(t, now))
        ? getUrgencyBadge(occurrences, now)
        : '';

    return `<div id="recurring-card-${t.id}" class="recurring-card${paused ? ' recurring-card--paused' : ''}${t.archived ? ' recurring-card--archived' : ''}${isOverdue(t, now) ? ' recurring-card--overdue' : ''}">
        <div class="recurring-card-header">
            <span class="recurring-type-icon">${typeIcon}</span>
            <div class="recurring-card-info">
                <span class="recurring-card-name">${escapeHtml(t.name)}</span>
                <span class="recurring-type-label">${escapeHtml(typeText)}</span>
            </div>
            <div class="recurring-card-right">
                <span class="recurring-amount ${amountClass}">${sign}${formatCurrency(getCurrentAmount(t, dateToISO(now)))}</span>
                <span class="recurring-freq-badge">${escapeHtml(freqText)}</span>
            </div>
        </div>
        ${renderAmountChangeSummary(t, 'recurring')}
        <div class="recurring-card-meta">
            <span class="recurring-meta-item">🏦 ${accountLine}</span>
            <span class="recurring-meta-item">🏷 ${escapeHtml(categoryLabel(t.category || 'Other'))}</span>
            ${t.startDate ? `<span class="recurring-meta-item">📅 ${escapeHtml(tr('recurring.since', { date: t.startDate }))}</span>` : ''}
            ${t.weekendRule && t.weekendRule !== 'none' ? `<span class="recurring-meta-item">🗓 ${escapeHtml(tr('weekend.meta', { rule: weekendRuleLabel(t.weekendRule) }))}</span>` : ''}
            ${t.endDate ? `<span class="recurring-meta-item">🔚 ${escapeHtml(tr('recurring.until', { date: t.endDate }))}</span>` : ''}
        </div>
        <div class="recurring-card-status">
            ${archivedBadge}
            ${t.archived ? '' : overdueBadge}
            ${t.archived ? '' : urgencyBadge}
            ${t.archived ? '' : statusBadge}
            ${t.archived ? '' : thisMonthLine}
        </div>
        <div class="recurring-card-actions">
            ${t.archived
                ? `<button class="btn btn-secondary btn-small" data-recurring-action="unarchive" data-recurring-id="${t.id}" aria-label="${escapeHtml(tr('recurring.unarchiveAria', { name: t.name }))}">↩ ${escapeHtml(tr('recurring.unarchive'))}</button>
                   <button class="btn btn-danger btn-small" data-recurring-action="delete" data-recurring-id="${t.id}" aria-label="${escapeHtml(tr('recurring.deleteAria', { name: t.name }))}">${escapeHtml(tr('common.delete'))}</button>`
                : `<button class="btn btn-secondary btn-small" data-recurring-action="edit" data-recurring-id="${t.id}" aria-label="${escapeHtml(tr('recurring.editAria', { name: t.name }))}">${escapeHtml(tr('common.edit'))}</button>
                   ${paused
                       ? `<button class="btn btn-secondary btn-small" data-recurring-action="unpause" data-recurring-id="${t.id}" aria-label="${escapeHtml(tr('recurring.resumeAria', { name: t.name }))}">▶ ${escapeHtml(tr('recurring.resume'))}</button>`
                       : `<button class="btn btn-secondary btn-small" data-recurring-action="pause" data-recurring-id="${t.id}" aria-label="${escapeHtml(tr('recurring.pauseAria', { name: t.name }))}">⏸ ${escapeHtml(tr('recurring.pause'))}</button>`}
                   ${(!paused && !isSkippedThisMonth && occurrences.length > 0)
                       ? (isPaidThisMonth
                           ? `<button class="btn btn-secondary btn-small" data-recurring-action="unmark-paid" data-recurring-id="${t.id}" data-recurring-monthkey="${monthKey}" aria-label="${escapeHtml(tr('recurring.unmarkPaidAria', { name: t.name }))}">↩ ${escapeHtml(tr('recurring.unmarkPaid'))}</button>`
                           : `<button class="btn btn-secondary btn-small" data-recurring-action="mark-paid" data-recurring-id="${t.id}" data-recurring-monthkey="${monthKey}" aria-label="${escapeHtml(tr('recurring.markPaidAria', { name: t.name }))}">✅ ${escapeHtml(tr('recurring.markPaid'))}</button>`)
                       : ''}
                   ${isSkippedThisMonth
                       ? `<button class="btn btn-secondary btn-small" data-recurring-action="unskip" data-recurring-id="${t.id}" data-recurring-monthkey="${monthKey}" aria-label="${escapeHtml(tr('recurring.unskipAria', { name: t.name }))}">↩ ${escapeHtml(tr('recurring.unskip'))}</button>`
                       : !paused
                           ? `<button class="btn btn-secondary btn-small" data-recurring-action="skip" data-recurring-id="${t.id}" data-recurring-monthkey="${monthKey}" aria-label="${escapeHtml(tr('recurring.skipAria', { name: t.name }))}">⏭ ${escapeHtml(tr('recurring.skip'))}</button>`
                           : ''}
                   <button class="btn btn-secondary btn-small" data-recurring-action="archive" data-recurring-id="${t.id}" aria-label="${escapeHtml(tr('recurring.archiveAria', { name: t.name }))}">${escapeHtml(tr('recurring.archive'))}</button>
                   <button class="btn btn-danger btn-small" data-recurring-action="delete" data-recurring-id="${t.id}" aria-label="${escapeHtml(tr('recurring.deleteAria', { name: t.name }))}">${escapeHtml(tr('common.delete'))}</button>`}
        </div>
    </div>`;
}

function _buildEditCard(app, t) {
    const accountOptions = buildAccountOptionsHtml(app.accounts, t.accountId);
    const targetOptions = buildAccountOptionsHtml(app.accounts, t.targetAccountId, { emptyLabel: escapeHtml(tr('recurring.targetNoneShort')) });

    const typeOpts = TYPES.map(tp =>
        `<option value="${tp}" ${t.type === tp ? 'selected' : ''}>${escapeHtml(typeLabel(tp))}</option>`
    ).join('');
    const freqOpts = FREQUENCIES.map(f =>
        `<option value="${f}" ${t.frequency === f ? 'selected' : ''}>${escapeHtml(freqLabel(f))}</option>`
    ).join('');
    const catOpts = CATEGORIES.map(c =>
        `<option value="${c}" ${t.category === c ? 'selected' : ''}>${escapeHtml(categoryLabel(c))}</option>`
    ).join('');

    return `<div class="recurring-card recurring-card--editing">
        <div class="recurring-edit-grid">
            <div class="form-group recurring-edit-field">
                <label>${escapeHtml(tr('recurring.nameLabel'))}</label>
                <input type="text" id="re-name-${t.id}" value="${escapeHtml(t.name)}" maxlength="80">
            </div>
            <div class="form-group recurring-edit-field">
                <label>${escapeHtml(tr('recurring.editType'))}</label>
                <select id="re-type-${t.id}">${typeOpts}</select>
            </div>
            <div class="form-group recurring-edit-field">
                <label>${escapeHtml(tr('recurring.amountLabel'))}</label>
                <input type="number" id="re-amount-${t.id}" value="${getCurrentAmount(t, dateToISO(new Date()))}" min="0" step="0.01" ${amountInputAttrs('re', t.id, t)}>
            </div>
            <div class="form-group recurring-edit-field recurring-edit-applies">
                ${renderAppliesFromRow('re', t.id, t, 'recurring')}
            </div>
            <div class="form-group recurring-edit-field">
                <label>${escapeHtml(tr('recurring.editFrequency'))}</label>
                <select id="re-freq-${t.id}">${freqOpts}</select>
            </div>
            <div class="form-group recurring-edit-field">
                <label>${escapeHtml(tr('recurring.dayLabel'))}</label>
                <input type="number" id="re-day-${t.id}" value="${t.dayOfMonth || ''}" min="1" max="31">
            </div>
            <div class="form-group recurring-edit-field">
                <label for="re-weekend-${t.id}">${escapeHtml(tr('weekend.label'))}</label>
                <select id="re-weekend-${t.id}">${buildWeekendRuleOptionsHtml(t.weekendRule)}</select>
            </div>
            <div class="form-group recurring-edit-field">
                <label>${escapeHtml(tr('recurring.categoryLabel'))}</label>
                <input type="text" id="re-cat-${t.id}" list="categoryOptions" value="${escapeHtml(t.category || 'Other')}" autocomplete="off">
            </div>
            <div class="form-group recurring-edit-field tag-field" id="re-tags-${t.id}"></div>
            <div class="form-group recurring-edit-field">
                <label>${escapeHtml(tr('recurring.editAccount'))}</label>
                <select id="re-acct-${t.id}">
                    <option value="">${escapeHtml(tr('accounts.noAccount'))}</option>
                    ${accountOptions}
                </select>
            </div>
            <div class="form-group recurring-edit-field">
                <label>${escapeHtml(tr('recurring.targetLabel'))}</label>
                <select id="re-tacct-${t.id}">${targetOptions}</select>
            </div>
            <div class="form-group recurring-edit-field">
                <label>${escapeHtml(tr('recurring.editStart'))}</label>
                <input type="date" id="re-start-${t.id}" value="${t.startDate || ''}">
            </div>
            <div class="form-group recurring-edit-field">
                <label>${escapeHtml(tr('recurring.endLabel'))}</label>
                <input type="date" id="re-end-${t.id}" value="${t.endDate || ''}">
            </div>
            ${t.type === 'subscription' ? _subscriptionFieldsHtml(t) : ''}
        </div>
        <div class="recurring-edit-actions">
            <button class="btn btn-primary btn-small" data-recurring-action="save" data-recurring-id="${t.id}" aria-label="${escapeHtml(tr('recurring.saveAria', { name: t.name }))}">${escapeHtml(tr('common.save'))}</button>
            <button class="btn btn-secondary btn-small" data-recurring-action="cancel" aria-label="${escapeHtml(tr('recurring.cancelAria', { name: t.name }))}">${escapeHtml(tr('common.cancel'))}</button>
        </div>
    </div>`;
}

// #939: subscription review fields, only on Subscription / Expense templates.
function _subscriptionFieldsHtml(t) {
    const opt = (value, key) => `<option value="${value}" ${(t.subscriptionReview || '') === value ? 'selected' : ''}>${escapeHtml(tr(key))}</option>`;
    return `<div class="form-group recurring-edit-field">
                <label for="re-subreview-${t.id}">${escapeHtml(tr('subs.reviewSwitchLabel'))}</label>
                <select id="re-subreview-${t.id}">${opt('', 'subs.reviewFollow')}${opt('always', 'subs.reviewAlways')}${opt('never', 'subs.reviewNever')}</select>
            </div>
            <div class="form-group recurring-edit-field">
                <label for="re-trial-${t.id}">${escapeHtml(tr('subs.trialEndsLabel'))}</label>
                <input type="date" id="re-trial-${t.id}" value="${escapeHtml(t.trialEndsOn || '')}">
            </div>
            <div class="form-group recurring-edit-field">
                <label for="re-cancelby-${t.id}">${escapeHtml(tr('subs.cancelByLabel'))}</label>
                <input type="date" id="re-cancelby-${t.id}" value="${escapeHtml(t.cancelBy || '')}">
            </div>`;
}

// The edited subscription fields, or {} when the form did not show them.
function _readSubscriptionFields(id, type) {
    const sel = document.getElementById(`re-subreview-${id}`);
    if (!sel) return {};
    const choice = sel.value === 'always' || sel.value === 'never' ? sel.value : null;
    return {
        // Same rule as the sanitizer: 'always' only applies to a subscription.
        subscriptionReview: choice === 'always' && type !== 'subscription' ? null : choice,
        trialEndsOn: sanitizeDateISO(document.getElementById(`re-trial-${id}`)?.value) || null,
        cancelBy: sanitizeDateISO(document.getElementById(`re-cancelby-${id}`)?.value) || null
    };
}

// ─── CRUD ─────────────────────────────────────────────────────────────────────

// #412: blank/non-numeric/negative amounts are always rejected; $0 is subject
// to the zeroAmountPolicy setting, except for transfers which require > 0.
async function validateRecurringAmount(app, rawAmount, type, name) {
    const trimmed = String(rawAmount ?? '').trim();
    const n = Number(trimmed);
    if (trimmed === '' || !Number.isFinite(n) || n < 0) {
        await showAlertModal(tr('recurring.errAmount'));
        return false;
    }
    if (n === 0) {
        if (type === 'transfer') {
            await showAlertModal(tr('recurring.errTransferAmount'));
            return false;
        }
        return confirmZeroAmountAllowed(app, name);
    }
    return true;
}

export async function addRecurringTemplate(app) {
    const name = normalizeText(document.getElementById('recurringName')?.value, 80);
    const type = document.getElementById('recurringType')?.value || 'subscription';
    const rawAmount = document.getElementById('recurringAmount')?.value;
    const amount = sanitizeFiniteNumber(String(rawAmount ?? '').trim() === '' ? NaN : rawAmount, NaN, { min: 0 });
    const frequency = document.getElementById('recurringFrequency')?.value || 'monthly';
    const dayOfMonth = sanitizeInteger(document.getElementById('recurringDayOfMonth')?.value, 1, { min: 1, max: 31 });
    const weekendRule = sanitizeWeekendRule(document.getElementById('recurringWeekendRule')?.value);
    const category = normalizeText(document.getElementById('recurringCategory')?.value, 40) || 'Other';
    const accountId = parseInt(document.getElementById('recurringAccount')?.value, 10) || null;
    const targetAccountId = parseInt(document.getElementById('recurringTargetAccount')?.value, 10) || null;
    const startDate = sanitizeDateISO(document.getElementById('recurringStartDate')?.value) || new Date().toISOString().split('T')[0];
    const endDate = sanitizeDateISO(document.getElementById('recurringEndDate')?.value) || null;

    if (!name) { await showAlertModal(tr('recurring.errName')); return; }
    if (!(await validateRecurringAmount(app, rawAmount, type, name))) return;
    if (!accountId) { await showAlertModal(tr('recurring.errAccount')); return; }
    // #569: the server rejects a transfer without a distinct target account.
    if (type === 'transfer' && (!targetAccountId || targetAccountId === accountId)) { await showAlertModal(tr('recurring.errTransferTarget')); return; }

    const tmpl = {
        id: Date.now(),
        name,
        type,
        amount,
        frequency,
        dayOfMonth,
        weekendRule,
        category,
        tags: readTagField(document.getElementById('recurringTags')) || [], // #932
        accountId,
        targetAccountId: targetAccountId && targetAccountId !== accountId ? targetAccountId : null,
        startDate,
        endDate,
        paused: false,
        skippedMonths: [],
        paidMonths: [],
        paidAmounts: {}
    };
    if (!(await pgCreate(app, 'recurringTemplates', '/api/recurring-templates', tmpl))) return null;
    app.renderRecurringPage();
    document.getElementById('recurringForm')?.reset();
    setTagField(app, document.getElementById('recurringTags'), []);
}

export function deleteRecurringTemplate(app, id) {
    if (!app.recurringTemplates) return;
    const index = app.recurringTemplates.findIndex(t => t.id === id);
    const record = app.recurringTemplates[index];
    app.recurringTemplates = app.recurringTemplates.filter(t => t.id !== id);
    const deletion = pgDelete(app, `/api/recurring-templates/${id}`);
    app.renderRecurringPage();
    if (!record) return;
    offerUndo(tr('undo.deleted', { name: record.name || tr('undo.unnamed') }), async () => {
        const restored = await restoreDeletedRecord(app, {
            collection: 'recurringTemplates', path: '/api/recurring-templates', record, index, deletion, ledgerType: 'recurring',
        });
        if (!restored) return false;
        app.renderRecurringPage();
        return true;
    });
}

// #299: pauseUntil is only meaningful while paused=true; unpausing (manual or
// via the auto-resume modal flow) always clears it so a later re-pause starts fresh.
export function pauseRecurringTemplate(app, id, paused, pauseUntil = null) {
    const t = app.recurringTemplates?.find(x => x.id === id);
    if (!t) return;
    t.paused = paused;
    t.pauseUntil = paused ? (pauseUntil || null) : null;
    pgPatch(app, `/api/recurring-templates/${id}`, t);
    app.renderRecurringPage();
}

/**
 * Pause action gains an optional "resume on" date (issue #299) — collected
 * via this modal instead of pausing immediately, mirroring
 * the Mark-as-paid modal's pattern (recurringPaid.js).
 */
export function openRecurringPauseModal(app, id) {
    const tmpl = app.recurringTemplates?.find(x => x.id === id);
    if (!tmpl) return;

    const existing = document.getElementById('recurringPauseModal');
    if (existing) existing.remove();

    const modal = document.createElement('div');
    modal.id = 'recurringPauseModal';
    modal.className = 'modal-overlay flex-visible';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'recurringPauseModalTitle');
    modal.setAttribute('tabindex', '-1');
    modal.innerHTML = `<div class="modal-content">
        <h3 class="modal-subtitle" id="recurringPauseModalTitle">${escapeHtml(tr('recurring.pauseTitle'))}</h3>
        <p class="modal-description">${escapeHtml(tr('recurring.pauseDesc', { name: tmpl.name }))}</p>
        <div class="form-group">
            <label class="label-compact" for="recurringPauseUntilInput">${escapeHtml(tr('recurring.resumeOn'))}</label>
            <input type="date" id="recurringPauseUntilInput" class="form-control">
        </div>
        <div class="modal-actions">
            <button class="btn btn-primary" id="recurringPauseConfirmBtn">⏸ ${escapeHtml(tr('recurring.pause'))}</button>
            <button class="btn btn-secondary" id="recurringPauseCancelBtn">${escapeHtml(tr('common.cancel'))}</button>
        </div>
    </div>`;
    document.body.appendChild(modal);

    const input = modal.querySelector('#recurringPauseUntilInput');
    const lastFocused = document.activeElement;
    const close = () => {
        modal.remove();
        if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
    };

    modal.querySelector('#recurringPauseConfirmBtn').onclick = () => {
        const pauseUntil = sanitizeDateISO(input.value);
        close();
        app.pauseRecurringTemplate(id, true, pauseUntil);
    };
    modal.querySelector('#recurringPauseCancelBtn').onclick = close;
    modal.onclick = (e) => { if (e.target === modal) close(); };
    modal.onkeydown = (e) => {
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
    focusSoon(() => input, 30);
}

export function skipRecurringOccurrence(app, id, monthKey, unskip = false) {
    const t = app.recurringTemplates?.find(x => x.id === id);
    if (!t || !monthKey) return;
    if (!t.skippedMonths) t.skippedMonths = [];
    if (unskip) {
        t.skippedMonths = t.skippedMonths.filter(m => m !== monthKey);
    } else if (!t.skippedMonths.includes(monthKey)) {
        t.skippedMonths.push(monthKey);
    }
    pgPatch(app, `/api/recurring-templates/${id}`, t);
    app.renderRecurringPage();
}

export function startEditRecurring(app, id) {
    app.editingRecurringId = id;
    app.renderRecurringPage();
    setTimeout(() => {
        const el = document.getElementById(`re-name-${id}`);
        if (el) el.focus();
    }, 0);
}

export function cancelEditRecurring(app) {
    app.editingRecurringId = null;
    app.renderRecurringPage();
}

export async function saveEditRecurring(app, id) {
    if (!app.recurringTemplates) return;
    const idx = app.recurringTemplates.findIndex(t => t.id === id);
    if (idx === -1) return;

    const name = normalizeText(document.getElementById(`re-name-${id}`)?.value, 80);
    const type = document.getElementById(`re-type-${id}`)?.value || 'subscription';
    const rawAmount = document.getElementById(`re-amount-${id}`)?.value;
    const amount = sanitizeFiniteNumber(String(rawAmount ?? '').trim() === '' ? NaN : rawAmount, NaN, { min: 0 });
    const frequency = document.getElementById(`re-freq-${id}`)?.value || 'monthly';
    const dayOfMonth = sanitizeInteger(document.getElementById(`re-day-${id}`)?.value, 1, { min: 1, max: 31 });
    const weekendRule = sanitizeWeekendRule(document.getElementById(`re-weekend-${id}`)?.value);
    const category = normalizeText(document.getElementById(`re-cat-${id}`)?.value, 40) || 'Other';
    const accountId = parseInt(document.getElementById(`re-acct-${id}`)?.value, 10) || null;
    const targetAccountId = parseInt(document.getElementById(`re-tacct-${id}`)?.value, 10) || null;
    const startDate = sanitizeDateISO(document.getElementById(`re-start-${id}`)?.value);
    const endDate = sanitizeDateISO(document.getElementById(`re-end-${id}`)?.value) || null;

    if (!name) { await showAlertModal(tr('recurring.errName')); return; }
    if (!(await validateRecurringAmount(app, rawAmount, type, name))) return;
    if (type === 'transfer' && (!accountId || !targetAccountId || targetAccountId === accountId)) { await showAlertModal(tr('recurring.errTransferTarget')); return; }

    // #624: a rule change moves occurrence dates, orphaning Cleared/override entries keyed by the old date.
    // Cancel aborts the whole save (other edited fields stay in the open form) and restores the select.
    const moved = countEntriesMovedByWeekendRule({
        kind: 'recurring', item: app.recurringTemplates[idx], newRule: weekendRule,
        clearedKeys: Object.keys(app.ledgerClearedTransactions || {}),
        overrideKeys: Object.keys(app.ledgerAmountOverrides || {}),
        getRecurringDates: getRecurringOccurrencesInMonth
    });
    if (moved > 0 && !(await showDeleteConfirmModal(plural('weekend.confirmMove', moved), tr('weekend.confirmMoveBtn')))) {
        const ruleEl = document.getElementById(`re-weekend-${id}`);
        if (ruleEl) ruleEl.value = sanitizeWeekendRule(app.recurringTemplates[idx].weekendRule);
        return;
    }

    // #678: a changed amount applies from the chosen date (or to every occurrence).
    const amountEdit = resolveAmountEdit(app.recurringTemplates[idx], amount, 're', id, startDate);
    if (!amountEdit) { await showAlertModal(tr('amounts.errAppliesFrom')); return; }

    app.recurringTemplates[idx] = {
        ...app.recurringTemplates[idx],
        name, type, ...amountEdit, frequency, dayOfMonth, weekendRule, category,
        tags: readTagField(document.getElementById(`re-tags-${id}`)) ?? app.recurringTemplates[idx].tags ?? [], // #932
        accountId, targetAccountId, startDate, endDate,
        ..._readSubscriptionFields(id, type)
    };

    app.editingRecurringId = null;
    pgPatch(app, `/api/recurring-templates/${id}`, app.recurringTemplates[idx]);
    app.renderRecurringPage();
}

// ─── Storage helpers ─────────────────────────────────────────────────────────

/**
 * Populate a recurring template account selector with current app accounts.
 * Pass in the select element's id and optional current value.
 */
export function archiveRecurringTemplate(app, id) {
    setRecurringArchived(app, id, true);
}

export function unarchiveRecurringTemplate(app, id) {
    setRecurringArchived(app, id, false);
}

// Archive or unarchive, then offer Undo (#577), which flips it back.
function setRecurringArchived(app, id, archived, { offer = true } = {}) {
    const t = app.recurringTemplates?.find(x => x.id === id);
    if (!t) return false;
    t.archived = archived;
    pgPatch(app, `/api/recurring-templates/${id}`, { archived });
    app.renderRecurringPage();
    if (offer) {
        offerUndo(tr(archived ? 'undo.archived' : 'undo.unarchived', { name: t.name || tr('undo.unnamed') }),
            async () => setRecurringArchived(app, id, !archived, { offer: false }));
    }
    return true;
}

export function refreshRecurringAccountSelectors(app) {
    const accountSelectors = [
        document.getElementById('recurringAccount'),
        document.getElementById('recurringTargetAccount')
    ];
    for (const sel of accountSelectors) {
        if (!sel) continue;
        const current = sel.value;
        const isTarget = sel.id === 'recurringTargetAccount';
        sel.innerHTML = isTarget
            ? `<option value="">${escapeHtml(tr('recurring.targetNone'))}</option>`
            : `<option value="">${escapeHtml(tr('recurring.selectAccount'))}</option>`;
        for (const acct of app.accounts || []) {
            const opt = document.createElement('option');
            opt.value = acct.id;
            opt.textContent = `${normalizeText(acct.name, 80)} (${accountTypeLabel(acct.type)})`;
            if (String(acct.id) === String(current)) opt.selected = true;
            sel.appendChild(opt);
        }
    }
}

// Lives in recurringCashFlow.js (#713); re-exported so existing imports keep working.
export { computeRecurringCashFlowForMonth } from './recurringCashFlow.js';
