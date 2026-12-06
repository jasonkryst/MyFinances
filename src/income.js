// Income and bonus management
import {
    formatCurrency,
    formatCurrencyAxis,
    countIncomePaydaysInMonth,
    getIncomePaydaysInMonth,
    getNextIncomePayDates,
    computeMonthlyIncomeForMonth,
    computeMonthlyBonusesForMonth,
    getBonusDatesInMonth,
    getNextBonusDate,
    computeNetIncomeAmount,
    normalizeText,
    sanitizeFiniteNumber,
    sanitizeDateISO,
    escapeHtml,
    formatShortDate,
    buildPersonPillsHtml,
    todayISO,
    renderChartDataTable,
    setCollapsibleOpen,
    getIncomeEndDate,
    isIncomeEnded
} from './utils.js';
import { buildAccountOptionsHtml } from './accounts.js';
import { buildPersonOptionsHtml } from './people.js';
import { pgCreate, pgPatch, pgDelete, seedShadowsFor } from './postgresSync.js';
import { offerUndo, restoreDeletedRecord } from './undo.js';
import { showAlertModal } from './ui.js';
import { t, getIntlLocale } from './i18n.js';
import { getCurrentAmount } from './amountSchedule.js';
import { getSetting, setSetting, SHOW_ENDED_INCOMES } from './settings.js';
import { amountInputAttrs, renderAppliesFromRow, renderAmountChangeSummary, resolveAmountEdit } from './amountChangeUi.js';
import { renderPayHistory, installPayHistoryListeners, destroyPayHistoryCharts } from './payHistoryChart.js';
import { lastPayDateOnOrBefore } from './incomeArchive.js';

// #678: a month's net pay, each payday at the amount in effect on it.
function netIncomeForMonth(inc, year, month) {
    return getIncomePaydaysInMonth(inc, year, month).reduce((s, d) => s + computeNetIncomeAmount(inc, d), 0);
}

// Display labels for stored values (the stored English values never change).
const INCOME_FREQ_KEYS = {
    weekly: 'income.freqWeekly',
    biweekly: 'income.freqBiweeklyShort',
    twice_monthly: 'income.freqTwiceMonthly',
    monthly: 'income.freqMonthly'
};
// Paydays per year for each stored frequency (#446). Unknown values count as monthly.
const INCOME_PAYMENTS_PER_YEAR = { weekly: 52, biweekly: 26, twice_monthly: 24, monthly: 12 };
const INCOME_CATEGORY_KEYS = {
    Salary: 'income.catSalary',
    Freelance: 'income.catFreelance',
    Rental: 'income.catRental',
    Investment: 'income.catInvestment',
    Other: 'income.catOther'
};
const BONUS_CATEGORY_KEYS = {
    'Bonus': 'income.bonusCatBonus',
    'Tax Refund': 'income.bonusCatTaxRefund',
    'Cash Deposit': 'income.bonusCatCashDeposit',
    'Check Deposit': 'income.bonusCatCheckDeposit',
    'Other': 'income.bonusCatOther'
};
function labelFor(map, value) {
    const key = map[value];
    return key ? t(key) : String(value ?? '');
}


// Module-level filter state for the bonus list (null = all time).
let _bonusFilterYear = new Date().getFullYear();

// Render the income list and summary panel inside the Income page.
export function renderIncomeList(app) {
    const container = document.getElementById('incomeList');
    const summaryEl = document.getElementById('incomeSummary');
    if (!container) return;
    installPayHistoryListeners(() => app);
    destroyPayHistoryCharts(app); // the cards (and their canvases) are rebuilt below

    if (app.incomes.length === 0) {
        container.innerHTML = `<div class="empty-state">
            <div class="empty-state__icon">💰</div>
            <h3 class="empty-state__heading">${t('income.emptyHeading')}</h3>
            <p class="empty-state__body">${t('income.emptyBody')}</p>
            <button class="btn btn-primary empty-state__cta" id="incomeEmptyStateCta">${t('income.emptyCta')}</button>
        </div>`;
        document.getElementById('incomeEmptyStateCta')?.addEventListener('click', () => {
            setCollapsibleOpen('incomeFormBody', true);
            document.getElementById('incomeForm')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            setTimeout(() => document.getElementById('incomeName')?.focus(), 300);
        });
        if (summaryEl) { summaryEl.classList.add('hidden'); summaryEl.classList.remove('visible'); }
        renderIncomeTrendChart(app);
        return;
    }

    // #679: incomes whose end date has passed hide behind a toggle (always
    // shown while one is being edited, so saving an end date can't lose it).
    const today = todayISO();
    const showEnded = getSetting(app, SHOW_ENDED_INCOMES, false) === true;
    const endedCount = app.incomes.filter(inc => isIncomeEnded(inc, today)).length;
    const visibleIncomes = showEnded
        ? app.incomes
        : app.incomes.filter(inc => !isIncomeEnded(inc, today) || inc.id === app.editingIncomeId);
    const endedToggle = endedCount > 0
        ? `<div class="acct-archived-toggle income-ended-toggle">
               <button class="btn btn-secondary btn-small" id="incomeToggleEnded" aria-pressed="${showEnded ? 'true' : 'false'}">${escapeHtml(showEnded ? t('income.hideEnded') : t('income.showEnded', { count: endedCount }))}</button>
           </div>`
        : '';
    const allEndedNote = visibleIncomes.length === 0
        ? `<p class="empty-state__body income-all-ended">${escapeHtml(t('income.allEnded'))}</p>`
        : '';

    container.innerHTML = allEndedNote + visibleIncomes.map(inc => {
        if (app.editingIncomeId === inc.id) {
            return `
                <div class="income-card income-card--editing">
                    <div class="income-edit-form">
                        <div class="income-edit-grid">
                            <div class="form-group form-no-margin">
                                <label class="label-compact">${t('income.editName')}</label>
                                <input type="text" id="ie-name-${inc.id}" value="${escapeHtml(inc.name)}" class="form-control form-full-width">
                            </div>
                            <div class="form-group form-no-margin">
                                <label class="label-compact">${t('income.editAmount')}</label>
                                <input type="number" id="ie-amount-${inc.id}" value="${getCurrentAmount(inc, todayISO())}" min="0.01" step="0.01" class="form-control form-full-width" ${amountInputAttrs('ie', inc.id, inc)}>
                            </div>
                            <div class="form-group form-no-margin income-edit-applies">
                                ${renderAppliesFromRow('ie', inc.id, inc, 'income')}
                            </div>
                            <div class="form-group form-no-margin">
                                <label class="label-compact">${t('income.editWithholding')}</label>
                                <input type="number" id="ie-withholding-${inc.id}" value="${inc.withholdingPercent || 0}" min="0" max="99.9" step="0.1" class="form-control form-full-width">
                            </div>
                            <div class="form-group form-no-margin">
                                <label class="label-compact">${t('income.editFirstDate')}</label>
                                <input type="date" id="ie-date-${inc.id}" value="${inc.firstPayDate}" class="form-control form-full-width">
                            </div>
                            <div class="form-group form-no-margin">
                                <label class="label-compact" for="ie-end-${inc.id}">${t('income.editEndDate')}</label>
                                <input type="date" id="ie-end-${inc.id}" value="${escapeHtml(getIncomeEndDate(inc) || '')}" class="form-control form-full-width">
                            </div>
                            <div class="form-group form-no-margin">
                                <label class="label-compact">${t('income.editFrequency')}</label>
                                <select id="ie-freq-${inc.id}" class="form-control form-full-width">
                                    ${Object.entries(INCOME_FREQ_KEYS).map(([value, key]) =>
                                        `<option value="${value}" ${inc.frequency === value ? 'selected' : ''}>${escapeHtml(t(key))}</option>`).join('')}
                                </select>
                            </div>
                            <div class="form-group form-no-margin">
                                <label class="label-compact">${t('income.editAccount')}</label>
                                <select id="ie-account-${inc.id}" class="form-control form-full-width">
                                    ${buildAccountOptionsHtml(app.accounts, inc.accountId, { emptyLabel: escapeHtml(t('accounts.noAccount')) })}
                                </select>
                            </div>
                            <div class="form-group form-no-margin">
                                <label class="label-compact">${t('income.editPerson')}</label>
                                <select id="ie-person-${inc.id}" class="form-control form-full-width">
                                    ${buildPersonOptionsHtml(app.persons, inc.personId, { emptyLabel: escapeHtml(t('income.noPerson')) })}
                                </select>
                            </div>
                            <div class="form-group form-no-margin">
                                <label class="label-compact">${t('income.editCategory')}</label>
                                <select id="ie-category-${inc.id}" class="form-control form-full-width">
                                    ${['Salary','Freelance','Rental','Investment','Other'].map(c => `<option value="${c}"${inc.category === c ? ' selected' : ''}>${escapeHtml(labelFor(INCOME_CATEGORY_KEYS, c))}</option>`).join('')}
                                </select>
                            </div>
                            <div class="form-group form-no-margin income-variable-edit-group">
                                <label class="income-variable-label">
                                    <input type="checkbox" id="ie-variable-${inc.id}"${inc.isVariable ? ' checked' : ''}>
                                    ${t('income.variableLabel')}
                                </label>
                            </div>
                        </div>
                        <div class="income-edit-actions">
                            <button class="btn btn-primary btn-small" data-income-action="save" data-income-id="${inc.id}" aria-label="${escapeHtml(t('entity.saveChangesAria', { name: inc.name }))}">${t('common.save')}</button>
                            <button class="btn btn-secondary btn-small" data-income-action="cancel" aria-label="${escapeHtml(t('entity.cancelEditAria', { name: inc.name }))}">${t('common.cancel')}</button>
                        </div>
                    </div>
                </div>`;
        }

        const dateStr = formatShortDate(inc.firstPayDate);
        const now = new Date();
        const pdays = countIncomePaydaysInMonth(inc, now.getFullYear(), now.getMonth());
        const pdayLabel = pdays === 1 ? t('income.paydayOne') : t('income.paydaysMany', { count: pdays });

        const upcomingDates = getNextIncomePayDates(inc, 3);
        const upcomingHTML = upcomingDates.length
            ? upcomingDates.map(d => {
                const label = formatShortDate(d);
                return `<span class="income-upcoming-chip">${label}</span>`;
            }).join('')
            : '';

        // #679: "Ended <date>" once past, "Ends <date>" while still ahead.
        const endDate = getIncomeEndDate(inc);
        const ended = isIncomeEnded(inc, today);
        const endHTML = endDate
            ? `<span class="income-card-detail income-card-end${ended ? ' income-card-end--past' : ''}">${escapeHtml(t(ended ? 'income.ended' : 'income.ends', { date: formatShortDate(endDate) }))}</span>`
            : '';

        const linkedPerson = inc.personId ? (app.persons || []).find(p => p.id === inc.personId) : null;
        // #251: net is the primary displayed amount; gross only shown
        // (as a tooltip + secondary span) when withholding is actually set,
        // so an income record with the default 0% looks exactly as before.
        const netAmount = computeNetIncomeAmount(inc);
        const hasWithholding = (inc.withholdingPercent || 0) > 0;
        const grossNote = hasWithholding
            ? t('income.grossNote', { gross: formatCurrency(getCurrentAmount(inc, todayISO())), pct: inc.withholdingPercent })
            : '';
        return `
            <div class="income-card${ended ? ' income-card--ended' : ''}" id="income-card-${inc.id}">
                <div class="income-card-info">
                    <span class="income-card-name">${escapeHtml(inc.name)}</span>
                    ${inc.isVariable ? `<span class="income-variable-badge" title="${escapeHtml(t('income.estBadgeTitle'))}">${t('income.estBadge')}</span>` : ''}
                    ${inc.category && inc.category !== 'Salary' ? `<span class="income-category-badge">${escapeHtml(labelFor(INCOME_CATEGORY_KEYS, inc.category))}</span>` : ''}
                    ${linkedPerson ? `<span class="income-card-detail"><span class="person-pill">${escapeHtml(linkedPerson.name)}</span></span>` : ''}
                    <span class="income-card-amount"${grossNote ? ` title="${escapeHtml(grossNote)}"` : ''}>${formatCurrency(netAmount)}</span>
                    ${grossNote ? `<span class="income-card-gross-note">${escapeHtml(grossNote)}</span>` : ''}
                    ${(app.debts || []).some(d => d.debtType === 'retirementLoan' && d.incomeId === inc.id && !d.archived) ? `<span class="income-card-loan-note" data-loan-income-note>${escapeHtml(t('debts.loanIncomeNote'))}</span>` : ''}
                    ${renderAmountChangeSummary(inc, 'income')}
                    ${renderPayHistory(inc, todayISO())}
                    <span class="income-card-detail">${escapeHtml(t('income.firstPay', { date: dateStr }))}</span>
                    ${endHTML}
                    ${app.editingIncomeArchiveId === inc.id ? renderArchiveRow(inc, today) : ''}
                    <span class="income-card-freq">${escapeHtml(labelFor(INCOME_FREQ_KEYS, inc.frequency))} &mdash; ${escapeHtml(pdayLabel)}</span>
                    ${upcomingHTML ? `<span class="income-card-upcoming-label">${t('income.nextPaydays')}</span>${upcomingHTML}` : ''}
                </div>
                <div class="debt-actions">
                    <button class="btn-edit" data-income-action="edit" data-income-id="${inc.id}" aria-label="${escapeHtml(t('entity.editAria', { name: inc.name }))}">${t('common.edit')}</button>
                    ${ended
                        ? `<button class="btn btn-secondary btn-small" data-income-action="restore" data-income-id="${inc.id}" aria-label="${escapeHtml(t('income.restoreAria', { name: inc.name }))}">${t('income.restore')}</button>`
                        : `<button class="btn btn-secondary btn-small" data-income-action="archive" data-income-id="${inc.id}" aria-label="${escapeHtml(t('income.archiveAria', { name: inc.name }))}">${t('income.archive')}</button>`}
                    <button class="btn btn-danger btn-small" data-income-action="delete" data-income-id="${inc.id}" aria-label="${escapeHtml(t('entity.deleteAria', { name: inc.name }))}">${t('common.delete')}</button>
                </div>
            </div>`;
    }).join('') + endedToggle;

    container.onclick = event => {
        if (event.target.closest('#incomeToggleEnded')) {
            setSetting(app, SHOW_ENDED_INCOMES, !showEnded);
            app.renderIncomeList();
            return;
        }
        const actionEl = event.target.closest('[data-income-action]');
        if (!actionEl) return;
        const action = actionEl.getAttribute('data-income-action');
        const id = parseInt(actionEl.getAttribute('data-income-id'), 10);
        if (action === 'cancel') {
            app.cancelEditIncome();
            return;
        }
        if (action === 'archive-cancel') {
            app.editingIncomeArchiveId = null;
            app.renderIncomeList();
            return;
        }
        if (Number.isNaN(id)) return;
        if (action === 'archive') { startArchiveIncome(app, id); return; }
        if (action === 'archive-confirm') { confirmArchiveIncome(app, id); return; }
        if (action === 'restore') { restoreIncome(app, id); return; }
        if (action === 'save') app.saveEditIncome(id);
        if (action === 'edit') app.startEditIncome(id);
        if (action === 'delete') app.deleteIncome(id);
    };

    if (summaryEl) {
        const now = new Date();
        const year = now.getFullYear();
        const month = now.getMonth();
        const { monthlyTotal } = computeMonthlyIncomeForMonth(app.incomes, app.bonuses, year, month);
        const bonusThisMonth = computeMonthlyBonusesForMonth(app.bonuses, year, month);
        const regularThisMonth = monthlyTotal - bonusThisMonth;
        // #251: net, matching the net "Expected this month"/"Regular pay" figures above.
        const activeIncomes = app.incomes.filter(i => !isIncomeEnded(i, today));
        const totalAnnual = activeIncomes.reduce((s, i) => {
            const net = computeNetIncomeAmount(i);
            return s + net * (INCOME_PAYMENTS_PER_YEAR[i.frequency] || 12);
        }, 0);

        const bonusRow = bonusThisMonth > 0
            ? `<div class="income-summary-item">
                   <span class="income-summary-label">${t('income.summaryOneTime')}</span>
                   <span class="income-summary-value income-summary-value--bonus">${formatCurrency(bonusThisMonth)}</span>
               </div>`
            : '';

        summaryEl.classList.add('visible'); summaryEl.classList.remove('hidden');
        summaryEl.innerHTML = `
            <h4>📅 ${t('income.summaryTitle')}</h4>
            <div class="income-summary-grid">
                <div class="income-summary-item">
                    <span class="income-summary-label">${t('income.summaryExpected')}</span>
                    <span class="income-summary-value">${formatCurrency(monthlyTotal)}</span>
                </div>
                <div class="income-summary-item">
                    <span class="income-summary-label">${t('income.summaryRegular')}</span>
                    <span class="income-summary-value">${formatCurrency(regularThisMonth)}</span>
                </div>
                ${bonusRow}
                <div class="income-summary-item">
                    <span class="income-summary-label">${t('income.summarySources')}</span>
                    <span class="income-summary-value">${activeIncomes.length}</span>
                </div>
                <div class="income-summary-item">
                    <span class="income-summary-label">${t('income.summaryAnnual')}</span>
                    <span class="income-summary-value">${formatCurrency(totalAnnual)}</span>
                </div>
            </div>`;
    }
    renderIncomeTrendChart(app);
}

// Add a new income source
export async function addIncome(app) {
    const name = normalizeText(document.getElementById('incomeName').value, 80);
    const rawAmount = document.getElementById('incomeAmount').value;
    const amount = sanitizeFiniteNumber(rawAmount, NaN, { min: 0.01 });
    const firstPayDate = sanitizeDateISO(document.getElementById('incomeFirstDate').value);
    const endDate = sanitizeDateISO(document.getElementById('incomeEndDate')?.value);
    const frequency = document.getElementById('incomeFrequency').value;
    const accountId = parseInt(document.getElementById('incomeAccount')?.value);
    const personIdRaw = document.getElementById('incomePerson')?.value;
    const personId = personIdRaw ? parseInt(personIdRaw, 10) : null;
    const category = document.getElementById('incomeCategory')?.value || 'Salary';
    const isVariable = Boolean(document.getElementById('incomeIsVariable')?.checked);
    const rawWithholding = document.getElementById('incomeWithholding')?.value;
    const withholdingPercent = sanitizeFiniteNumber(rawWithholding, 0, { min: 0, max: 99.9 });

    if (!name) { await showAlertModal(t('income.errName')); return; }
    if (!rawAmount || isNaN(Number(rawAmount)) || Number(rawAmount) <= 0) { await showAlertModal(t('income.errAmountGreater')); return; }
    if (!firstPayDate) { await showAlertModal(t('income.errFirstDate')); return; }
    if (endDate && endDate < firstPayDate) { await showAlertModal(t('income.errEndBeforeFirst')); return; }
    if (!accountId || isNaN(accountId)) { await showAlertModal(t('income.errAccount')); return; }
    if (rawWithholding && (isNaN(Number(rawWithholding)) || Number(rawWithholding) < 0 || Number(rawWithholding) > 99.9)) {
        await showAlertModal(t('income.errWithholding')); return;
    }

    const income = { id: Date.now(), name, amount, firstPayDate, endDate, frequency, accountId, personId, category, isVariable, withholdingPercent, updatedAt: todayISO() };
    if (!(await pgCreate(app, 'incomes', '/api/incomes', income))) return null;
    app.renderIncomeList();
    document.getElementById('incomeForm').reset();
}

// Delete an income source
export function deleteIncome(app, incomeId) {
    const index = app.incomes.findIndex(i => i.id === incomeId);
    const record = app.incomes[index];
    app.incomes = app.incomes.filter(i => i.id !== incomeId);
    const deletion = pgDelete(app, `/api/incomes/${incomeId}`);
    // The server clears the link of every 401(k) loan repaid from this income
    // (ON DELETE SET NULL); mirror that here so the loan shows its warning, and
    // remember them so Undo can link them to the re-created income.
    const loanIds = (app.debts || []).filter(d => d.debtType === 'retirementLoan' && d.incomeId === incomeId).map(d => d.id);
    if (loanIds.length > 0) {
        for (const d of app.debts) if (loanIds.includes(d.id)) d.incomeId = null;
        seedShadowsFor(app, 'debts', loanIds);
        app.renderDebtsList?.();
    }
    app.renderIncomeList();
    app.renderStrategyIncomeWidget();
    if (!record) return;
    offerUndo(t('undo.deleted', { name: record.name || t('undo.unnamed') }), async () => {
        const restored = await restoreDeletedRecord(app, {
            collection: 'incomes', path: '/api/incomes', record, index, deletion, ledgerType: 'income',
        });
        if (!restored) return false;
        // The income is back under a new id: link its loans to it again (the
        // income is created first, so the link can be saved).
        let relinked = false;
        for (const id of loanIds) {
            const loan = (app.debts || []).find(d => d.id === id);
            if (!loan || loan.incomeId != null) continue;
            loan.incomeId = restored.id;
            relinked = true;
            await pgPatch(app, `/api/debts/${id}`, loan);
        }
        if (relinked) { app.renderDebtsList?.(); app.updateUI?.(); }
        app.renderIncomeList();
        app.renderStrategyIncomeWidget();
        return true;
    });
}

// Enter inline-edit mode for an income card
export function startEditIncome(app, incomeId) {
    app.editingIncomeId = incomeId;
    app.renderIncomeList();
    setTimeout(() => {
        const el = document.getElementById(`ie-name-${incomeId}`);
        if (el) el.focus();
    }, 0);
}

// Cancel inline-edit without saving
export function cancelEditIncome(app) {
    app.editingIncomeId = null;
    app.renderIncomeList();
}

// Validate and save the inline-edit form for an income card
export async function saveEditIncome(app, incomeId) {
    const nameEl      = document.getElementById(`ie-name-${incomeId}`);
    const amountEl    = document.getElementById(`ie-amount-${incomeId}`);
    const dateEl      = document.getElementById(`ie-date-${incomeId}`);
    const freqEl      = document.getElementById(`ie-freq-${incomeId}`);
    const accountEl   = document.getElementById(`ie-account-${incomeId}`);
    const personEl    = document.getElementById(`ie-person-${incomeId}`);
    const categoryEl  = document.getElementById(`ie-category-${incomeId}`);
    const withholdingEl = document.getElementById(`ie-withholding-${incomeId}`);

    if (!nameEl || !amountEl || !dateEl || !freqEl) return;

    const name        = normalizeText(nameEl.value, 80);
    const rawAmount   = amountEl.value;
    const amount      = sanitizeFiniteNumber(rawAmount, NaN, { min: 0.01 });
    const firstPayDate = sanitizeDateISO(dateEl.value);
    const endDate = sanitizeDateISO(document.getElementById(`ie-end-${incomeId}`)?.value);
    // Never silently rewrite the frequency: an unexpected select value keeps the stored one (#446).
    const frequency   = Object.hasOwn(INCOME_FREQ_KEYS, freqEl.value)
        ? freqEl.value
        : app.incomes.find(i => i.id === incomeId)?.frequency;
    const accountId   = accountEl?.value ? parseInt(accountEl.value) : null;
    const personId    = personEl?.value ? parseInt(personEl.value, 10) : null;
    const category    = categoryEl?.value || 'Salary';
    const isVariable  = Boolean(document.getElementById(`ie-variable-${incomeId}`)?.checked);
    const rawWithholding = withholdingEl?.value;
    const withholdingPercent = sanitizeFiniteNumber(rawWithholding, 0, { min: 0, max: 99.9 });

    if (!name)                        { await showAlertModal(t('income.errEditName'));            return; }
    if (!rawAmount || isNaN(Number(rawAmount)) || Number(rawAmount) <= 0) { await showAlertModal(t('income.errEditAmount'));     return; }
    if (!firstPayDate)                { await showAlertModal(t('income.errEditDate'));  return; }
    if (endDate && endDate < firstPayDate) { await showAlertModal(t('income.errEndBeforeFirst')); return; }
    if (rawWithholding && (isNaN(Number(rawWithholding)) || Number(rawWithholding) < 0 || Number(rawWithholding) > 99.9)) {
        await showAlertModal(t('income.errWithholding')); return;
    }

    const idx = app.incomes.findIndex(i => i.id === incomeId);
    if (idx === -1) return;

    // A 401(k) loan repaid from this income belongs to its 401(k)'s owner: the
    // income may not move to another person while such a loan uses it.
    const strandsLoan = personId != null && personId !== app.incomes[idx].personId && (app.debts || []).some(d => {
        if (d.debtType !== 'retirementLoan' || d.incomeId !== incomeId) return false;
        const owners = (app.accounts || []).find(a => a.id === d.retirementAccountId)?.personIds || [];
        return owners.length > 0 && !owners.includes(personId);
    });
    if (strandsLoan) { await showAlertModal(t('income.personBlockedByLoan')); return; }

    // #678: a changed amount applies from the chosen date (or to every occurrence).
    const amountEdit = resolveAmountEdit(app.incomes[idx], amount, 'ie', incomeId, firstPayDate);
    if (!amountEdit) { await showAlertModal(t('amounts.errAppliesFrom')); return; }

    app.incomes[idx] = { ...app.incomes[idx], name, ...amountEdit, firstPayDate, endDate, frequency, accountId, personId, category, isVariable, withholdingPercent, updatedAt: todayISO() };
    app.editingIncomeId = null;
    pgPatch(app, `/api/incomes/${app.incomes[idx].id}`, app.incomes[idx]);
    app.renderIncomeList();
    app.renderStrategyIncomeWidget();
}

// Archive: end an income on the date of its last paycheck (its `endDate`), so past
// paychecks stay in the history and future ones stop. Restore clears the end date.
// While the inline form is open `editingIncomeArchiveId` is set, which a background
// refresh treats as an open edit (it waits instead of re-rendering the form away).
function renderArchiveRow(inc, todayIso) {
    const id = escapeHtml(String(inc.id));
    const name = escapeHtml(inc.name);
    return `<div class="income-archive-row" id="income-archive-${id}">
        <p class="income-archive-help">${escapeHtml(t('income.archiveHelp'))}</p>
        <label for="ia-date-${id}">${escapeHtml(t('income.archiveDateLabel'))}</label>
        <input type="date" id="ia-date-${id}" value="${escapeHtml(lastPayDateOnOrBefore(inc, todayIso))}" class="form-control">
        <button type="button" class="btn btn-primary btn-small" data-income-action="archive-confirm" data-income-id="${id}" aria-label="${escapeHtml(t('income.archiveAria', { name: inc.name }))}">${escapeHtml(t('income.archive'))}</button>
        <button type="button" class="btn btn-secondary btn-small" data-income-action="archive-cancel" aria-label="${escapeHtml(t('income.archiveCancelAria', { name: inc.name }))}">${escapeHtml(t('common.cancel'))}</button>
    </div>`;
}

function startArchiveIncome(app, id) {
    app.editingIncomeArchiveId = id;
    app.renderIncomeList();
    document.getElementById(`ia-date-${id}`)?.focus();
}

// Sets (or clears) an income's end date and saves it.
function setIncomeEndDate(app, id, endDate) {
    const idx = app.incomes.findIndex(i => i.id === id);
    if (idx === -1) return;
    app.incomes[idx] = { ...app.incomes[idx], endDate, updatedAt: todayISO() };
    app.editingIncomeArchiveId = null;
    pgPatch(app, `/api/incomes/${app.incomes[idx].id}`, app.incomes[idx]);
    app.renderIncomeList();
    app.renderStrategyIncomeWidget();
}

async function confirmArchiveIncome(app, id) {
    const inc = app.incomes.find(i => i.id === id);
    if (!inc) return;
    const endDate = sanitizeDateISO(document.getElementById(`ia-date-${id}`)?.value);
    if (!endDate) { await showAlertModal(t('income.errArchiveDate')); return; }
    if (inc.firstPayDate && endDate < inc.firstPayDate) { await showAlertModal(t('income.errEndBeforeFirst')); return; }
    const previous = getIncomeEndDate(inc);
    setIncomeEndDate(app, id, endDate);
    offerUndo(t('undo.archived', { name: inc.name || t('undo.unnamed') }), async () => setIncomeEndDate(app, id, previous));
}

function restoreIncome(app, id) {
    const inc = app.incomes.find(i => i.id === id);
    if (!inc) return;
    const previous = getIncomeEndDate(inc);
    setIncomeEndDate(app, id, null);
    offerUndo(t('undo.unarchived', { name: inc.name || t('undo.unnamed') }), async () => setIncomeEndDate(app, id, previous));
}

// Bonus CRUD
export async function addBonus(app) {
    const name      = normalizeText(document.getElementById('bonusName').value, 80);
    const rawAmount = document.getElementById('bonusAmount').value;
    const amount    = sanitizeFiniteNumber(rawAmount, NaN, { min: 0.01 });
    const date      = sanitizeDateISO(document.getElementById('bonusDate').value);
    const category  = normalizeText(document.getElementById('bonusCategory').value, 40);
    const accountId = parseInt(document.getElementById('bonusAccount')?.value) || null;
    const rawPurpose = document.getElementById('bonusPurpose')?.value;
    const purpose   = (rawPurpose === 'cashFlow' || rawPurpose === 'savings') ? rawPurpose : null;
    const recurringAnnually = !!document.getElementById('bonusRecurring')?.checked;
    const recurUntil = recurringAnnually ? sanitizeDateISO(document.getElementById('bonusUntil')?.value) : null;

    if (!name)                        { await showAlertModal(t('income.bonusErrName')); return; }
    if (!rawAmount || isNaN(Number(rawAmount)) || Number(rawAmount) <= 0) { await showAlertModal(t('income.errAmountGreater')); return; }
    if (!date)                        { await showAlertModal(t('income.bonusErrDate')); return; }
    if (recurUntil && recurUntil < date) { await showAlertModal(t('income.bonusErrUntil')); return; }

    const bonus = { id: Date.now(), name, amount, date, category, accountId, purpose, recurringAnnually, recurUntil };
    if (!(await pgCreate(app, 'bonuses', '/api/bonuses', bonus))) return null;
    app.renderBonusList();
    app.renderStrategyIncomeWidget();
    document.getElementById('bonusForm').reset();
    const adviceEl = document.getElementById('bonusAdviceResult');
    if (adviceEl) adviceEl.innerHTML = '';
}

export function deleteBonus(app, bonusId) {
    const index = app.bonuses.findIndex(b => b.id === bonusId);
    const record = app.bonuses[index];
    app.bonuses = app.bonuses.filter(b => b.id !== bonusId);
    const deletion = pgDelete(app, `/api/bonuses/${bonusId}`);
    app.renderBonusList();
    app.renderStrategyIncomeWidget();
    if (!record) return;
    offerUndo(t('undo.deleted', { name: record.name || t('undo.unnamed') }), async () => {
        const restored = await restoreDeletedRecord(app, {
            collection: 'bonuses', path: '/api/bonuses', record, index, deletion, ledgerType: 'bonus',
        });
        if (!restored) return false;
        app.renderBonusList();
        app.renderStrategyIncomeWidget();
        return true;
    });
}

export function startEditBonus(app, bonusId) {
    app.editingBonusId = bonusId;
    app.renderBonusList();
    setTimeout(() => {
        const el = document.getElementById(`be-name-${bonusId}`);
        if (el) el.focus();
    }, 0);
}

export function cancelEditBonus(app) {
    app.editingBonusId = null;
    app.renderBonusList();
}

export async function saveEditBonus(app, bonusId) {
    const nameEl      = document.getElementById(`be-name-${bonusId}`);
    const amtEl       = document.getElementById(`be-amount-${bonusId}`);
    const dateEl      = document.getElementById(`be-date-${bonusId}`);
    const catEl       = document.getElementById(`be-category-${bonusId}`);
    const accountEl   = document.getElementById(`be-account-${bonusId}`);
    const purposeEl   = document.getElementById(`be-purpose-${bonusId}`);
    const recurEl     = document.getElementById(`be-recurring-${bonusId}`);
    const untilEl     = document.getElementById(`be-until-${bonusId}`);
    if (!nameEl || !amtEl || !dateEl || !catEl) return;

    const name = normalizeText(nameEl.value, 80);
    const rawAmount = amtEl.value;
    const amount = sanitizeFiniteNumber(rawAmount, NaN, { min: 0.01 });
    const date = sanitizeDateISO(dateEl.value);
    const category = normalizeText(catEl.value, 40);
    const accountId = accountEl && accountEl.value ? parseInt(accountEl.value) : null;
    const rawPurpose = purposeEl?.value;
    const purpose = (rawPurpose === 'cashFlow' || rawPurpose === 'savings') ? rawPurpose : null;
    const recurringAnnually = !!recurEl?.checked;
    const recurUntil = recurringAnnually ? sanitizeDateISO(untilEl?.value) : null;

    if (!name) { await showAlertModal(t('income.bonusErrName')); return; }
    if (!rawAmount || isNaN(Number(rawAmount)) || Number(rawAmount) <= 0) { await showAlertModal(t('income.errAmountGreater')); return; }
    if (!date) { await showAlertModal(t('income.bonusErrDate')); return; }
    if (recurUntil && recurUntil < date) { await showAlertModal(t('income.bonusErrUntil')); return; }

    const idx = app.bonuses.findIndex(b => b.id === bonusId);
    if (idx === -1) return;
    app.bonuses[idx] = { ...app.bonuses[idx], name, amount, date, category, accountId, purpose, recurringAnnually, recurUntil };
    app.editingBonusId = null;
    pgPatch(app, `/api/bonuses/${app.bonuses[idx].id}`, app.bonuses[idx]);
    app.renderBonusList();
    app.renderStrategyIncomeWidget();
}

export function renderBonusList(app) {
    const container = document.getElementById('bonusList');
    if (!container) return;
    if (!app.bonuses || app.bonuses.length === 0) {
        container.innerHTML = '';
        renderIncomeTrendChart(app);
        return;
    }

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();

    // The occurrence of a bonus in `year` (null when none). An annual bonus (#290)
    // has one in every year from its first date through its end date (or, with no
    // end, through this year), so it is listed under each of those years.
    const occurrenceInYear = (b, year) =>
        getBonusDatesInMonth(b, year, new Date(b.date + 'T12:00:00').getMonth())[0] || null;
    const bonusYears = b => {
        const firstYear = new Date(b.date + 'T12:00:00').getFullYear();
        if (!b.recurringAnnually) return [firstYear];
        const years = [];
        for (let y = firstYear; y <= Math.max(firstYear, currentYear); y++) {
            if (occurrenceInYear(b, y)) years.push(y);
        }
        return years.length ? years : [firstYear];
    };

    // Build sorted list of years that have at least one bonus entry
    const availableYears = [...new Set(app.bonuses.flatMap(bonusYears))].sort((a, b) => a - b);

    // Clamp filter to an actually-present year when navigating
    if (_bonusFilterYear !== null && !availableYears.includes(_bonusFilterYear)) {
        _bonusFilterYear = availableYears[availableYears.length - 1] ?? currentYear;
    }

    const filtered = _bonusFilterYear === null
        ? app.bonuses
        : app.bonuses.filter(b => bonusYears(b).includes(_bonusFilterYear));

    const yearIdx = _bonusFilterYear !== null ? availableYears.indexOf(_bonusFilterYear) : -1;
    const prevYear = yearIdx > 0 ? availableYears[yearIdx - 1] : null;
    const nextYear = yearIdx !== -1 && yearIdx < availableYears.length - 1 ? availableYears[yearIdx + 1] : null;

    const catBadgeClass = {
        Bonus: 'bonus-cat--bonus',
        'Tax Refund': 'bonus-cat--tax',
        'Cash Deposit': 'bonus-cat--bonus',
        'Check Deposit': 'bonus-cat--tax',
        Other: 'bonus-cat--other'
    };
    const purposeBadgeMeta = {
        cashFlow: { cls: 'bonus-purpose--cashflow', label: `💳 ${t('income.bonusPurposeCashFlow')}` },
        savings:  { cls: 'bonus-purpose--savings',  label: `🏦 ${t('income.bonusPurposeSavings')}` }
    };

    const filterHtml = `
        <div class="bonus-filter-row">
            <button class="bonus-filter-nav" data-bonus-year-nav="prev"
                aria-label="${prevYear === null ? t('income.bonusPrevNone') : t('income.bonusShowYear', { year: prevYear })}"${prevYear === null ? ' disabled aria-disabled="true"' : ''}>&#8249;</button>
            <span class="bonus-filter-label">${_bonusFilterYear ?? t('income.bonusAllTime')}</span>
            <button class="bonus-filter-nav" data-bonus-year-nav="next"
                aria-label="${nextYear === null ? t('income.bonusNextNone') : t('income.bonusShowYear', { year: nextYear })}"${nextYear === null ? ' disabled aria-disabled="true"' : ''}>&#8250;</button>
            ${_bonusFilterYear !== null
                ? `<button class="bonus-filter-all" data-bonus-show-all>${t('income.bonusAllTime')}</button>`
                : `<button class="bonus-filter-all" data-bonus-show-year="${currentYear}">${t('income.bonusThisYear')}</button>`
            }
        </div>`;

    const cardsHtml = filtered.length === 0
        ? `<p class="text-muted-secondary" style="padding:12px 0;font-size:0.9rem;">${_bonusFilterYear !== null ? t('income.bonusNoEntriesYear', { year: _bonusFilterYear }) : t('income.bonusNoEntriesPeriod')}</p>`
        : filtered.map(b => {
            // The shown date is the occurrence in the year being viewed for an annual
            // bonus (its first date under All time); isThisMonth uses the shared rule.
            const shown = (b.recurringAnnually && _bonusFilterYear !== null && occurrenceInYear(b, _bonusFilterYear)) || new Date(b.date + 'T12:00:00');
            const isThisMonth = getBonusDatesInMonth(b, currentYear, currentMonth).length > 0;
            const dateStr = formatShortDate(shown);
            const badgeCls = catBadgeClass[b.category] || 'bonus-cat--other';

            if (app.editingBonusId === b.id) {
                return `
                <div class="bonus-card bonus-card--editing">
                    <div class="bonus-edit-grid">
                        <div class="form-group form-no-margin">
                            <label class="label-compact">${t('income.bonusEditLabel')}</label>
                            <input type="text" id="be-name-${b.id}" value="${escapeHtml(b.name)}" class="form-full-width">
                        </div>
                        <div class="form-group form-no-margin">
                            <label class="label-compact">${t('income.bonusEditAmount')}</label>
                            <input type="number" id="be-amount-${b.id}" value="${b.amount}" min="0.01" step="0.01" class="form-full-width">
                        </div>
                        <div class="form-group form-no-margin">
                            <label class="label-compact">${t('income.bonusEditDate')}</label>
                            <input type="date" id="be-date-${b.id}" value="${b.date}" class="form-full-width">
                        </div>
                        <div class="form-group form-no-margin">
                            <label class="label-compact">${t('income.bonusEditCategory')}</label>
                            <select id="be-category-${b.id}" class="form-full-width">
                                <option value="Bonus"        ${b.category==='Bonus'        ?'selected':''}>${t('income.bonusCatBonus')}</option>
                                <option value="Tax Refund"   ${b.category==='Tax Refund'   ?'selected':''}>${t('income.bonusCatTaxRefund')}</option>
                                <option value="Cash Deposit" ${b.category==='Cash Deposit' ?'selected':''}>${t('income.bonusCatCashDeposit')}</option>
                                <option value="Check Deposit"${b.category==='Check Deposit'?'selected':''}>${t('income.bonusCatCheckDeposit')}</option>
                                <option value="Other"        ${b.category==='Other'        ?'selected':''}>${t('income.bonusCatOther')}</option>
                            </select>
                        </div>
                        <div class="form-group form-no-margin">
                            <label class="label-compact">${t('income.bonusEditAccount')}</label>
                            <select id="be-account-${b.id}" class="form-full-width">
                                ${buildAccountOptionsHtml(app.accounts, b.accountId, { emptyLabel: escapeHtml(t('accounts.noAccount')) })}
                            </select>
                        </div>
                        <div class="form-group form-no-margin">
                            <label class="label-compact">${t('income.bonusEditPurpose')}</label>
                            <select id="be-purpose-${b.id}" class="form-full-width">
                                <option value=""         ${!b.purpose             ?'selected':''}>${t('income.bonusPurposeNone')}</option>
                                <option value="cashFlow" ${b.purpose==='cashFlow' ?'selected':''}>💳 ${t('income.bonusPurposeCashFlow')}</option>
                                <option value="savings"  ${b.purpose==='savings'  ?'selected':''}>🏦 ${t('income.bonusPurposeSavings')}</option>
                            </select>
                        </div>
                        <div class="form-group form-no-margin">
                            <label class="label-compact bonus-recur-toggle" for="be-recurring-${b.id}">
                                <input type="checkbox" id="be-recurring-${b.id}" data-bonus-recur-toggle="${b.id}" ${b.recurringAnnually ? 'checked' : ''}>
                                <span>${t('income.bonusRecurLabel')}</span>
                            </label>
                        </div>
                        <div class="form-group form-no-margin" id="be-until-group-${b.id}"${b.recurringAnnually ? '' : ' hidden'}>
                            <label class="label-compact" for="be-until-${b.id}">${t('income.bonusUntilLabel')}</label>
                            <input type="date" id="be-until-${b.id}" value="${escapeHtml(b.recurUntil || '')}" class="form-full-width">
                        </div>
                    </div>
                    <div class="income-edit-actions margin-top-auto">
                        <button class="btn btn-primary btn-small" data-bonus-action="save" data-bonus-id="${b.id}" aria-label="${escapeHtml(t('entity.saveChangesAria', { name: b.name }))}">${t('common.save')}</button>
                        <button class="btn btn-secondary btn-small" data-bonus-action="cancel" aria-label="${escapeHtml(t('entity.cancelEditAria', { name: b.name }))}">${t('common.cancel')}</button>
                    </div>
                </div>`;
            }

            const purposeMeta = purposeBadgeMeta[b.purpose];
            const purposeBadge = purposeMeta
                ? `<span class="bonus-purpose-badge ${purposeMeta.cls}">${escapeHtml(purposeMeta.label)}</span>`
                : '';

            let recurBadge = '';
            if (b.recurringAnnually) {
                const next = getNextBonusDate(b, now);
                const untilText = b.recurUntil ? ' ' + t('income.bonusBadgeUntil', { date: formatShortDate(new Date(b.recurUntil + 'T12:00:00')) }) : '';
                const nextText = next
                    ? t('income.bonusNextOccurrence', { date: formatShortDate(next) })
                    : t('income.bonusSeriesEnded');
                recurBadge = `<span class="bonus-recur-badge" data-bonus-recur-badge>🔁 ${escapeHtml(t('income.bonusBadgeEveryYear'))}${escapeHtml(untilText)}</span>`
                    + ` <span class="bonus-next-occurrence">${escapeHtml(nextText)}</span>`;
            }

            return `
            <div class="bonus-card${isThisMonth ? ' bonus-card--current' : ''}">
                <div class="bonus-card-info">
                    <span class="bonus-card-name">${escapeHtml(b.name)}</span>
                    <span class="bonus-card-amount">${formatCurrency(b.amount)}</span>
                    <span class="bonus-card-meta">${escapeHtml(dateStr)} &nbsp;·&nbsp; <span class="bonus-cat-badge ${badgeCls}">${escapeHtml(labelFor(BONUS_CATEGORY_KEYS, b.category))}</span>${purposeBadge ? ' ' + purposeBadge : ''}${recurBadge ? ' ' + recurBadge : ''}</span>
                    ${isThisMonth ? `<span class="bonus-this-month-tag">✅ ${t('income.bonusIncludedThisMonth')}</span>` : ''}
                </div>
                <div class="debt-actions">
                    <button class="btn-edit" data-bonus-action="edit" data-bonus-id="${b.id}" aria-label="${escapeHtml(t('entity.editAria', { name: b.name }))}">${t('common.edit')}</button>
                    <button class="btn btn-danger btn-small" data-bonus-action="delete" data-bonus-id="${b.id}" aria-label="${escapeHtml(t('entity.deleteAria', { name: b.name }))}">${t('common.delete')}</button>
                </div>
            </div>`;
        }).join('');

    container.innerHTML = `
        <div class="bonus-list-wrap">
            <h4 class="bonus-list-title">${t('income.bonusListTitle')}</h4>
            ${filterHtml}
            ${cardsHtml}
        </div>`;

    container.onchange = event => {
        const toggle = event.target.closest('[data-bonus-recur-toggle]');
        if (!toggle) return;
        const group = document.getElementById(`be-until-group-${toggle.getAttribute('data-bonus-recur-toggle')}`);
        if (group) group.hidden = !toggle.checked;
    };

    container.onclick = event => {
        const navEl = event.target.closest('[data-bonus-year-nav]');
        if (navEl) {
            const dir = navEl.getAttribute('data-bonus-year-nav');
            if (dir === 'prev' && prevYear !== null) _bonusFilterYear = prevYear;
            if (dir === 'next' && nextYear !== null) _bonusFilterYear = nextYear;
            renderBonusList(app);
            return;
        }
        if (event.target.closest('[data-bonus-show-all]')) {
            _bonusFilterYear = null;
            renderBonusList(app);
            return;
        }
        const showYearEl = event.target.closest('[data-bonus-show-year]');
        if (showYearEl) {
            _bonusFilterYear = parseInt(showYearEl.getAttribute('data-bonus-show-year'), 10);
            renderBonusList(app);
            return;
        }
        const actionEl = event.target.closest('[data-bonus-action]');
        if (!actionEl) return;
        const action = actionEl.getAttribute('data-bonus-action');
        const id = parseInt(actionEl.getAttribute('data-bonus-id'), 10);
        if (action === 'cancel') { app.cancelEditBonus(); return; }
        if (Number.isNaN(id)) return;
        if (action === 'save') app.saveEditBonus(id);
        if (action === 'edit') app.startEditBonus(id);
        if (action === 'delete') app.deleteBonus(id);
    };
    renderIncomeTrendChart(app);
}

function _isDarkMode() { return document.body.classList.contains('dark-mode'); }

function _incomeTrendChartColors() {
    const dark = _isDarkMode();
    return { grid: dark ? '#374151' : '#e5e7eb', label: dark ? '#d1d5db' : '#374151' };
}

// Renders the "Income Trend" chart (issue #262): a stacked bar of regular
// income vs. one-time bonuses over a trailing 12/24-month range, with an
// optional dashed overlay line comparing each month against the same
// calendar month one year prior.
export function renderIncomeTrendChart(app) {
    const canvas = document.getElementById('incomeTrendChart');
    const card = document.getElementById('incomeTrendCard');
    if (!canvas || !card) return;
    if (app._incomeTrendChart) { app._incomeTrendChart.destroy(); app._incomeTrendChart = null; }

    if (app.incomes.length === 0 && app.bonuses.length === 0) {
        card.classList.add('hidden');
        return;
    }
    card.classList.remove('hidden');

    const rangeMonths = [12, 24].includes(app._incomeTrendRangeMonths) ? app._incomeTrendRangeMonths : 12;
    const showYoY = !!app._incomeTrendShowYoY;

    const rangeSelect = document.getElementById('incomeTrendRangeSelect');
    const yoyToggle = document.getElementById('incomeTrendYoYToggle');
    if (rangeSelect) rangeSelect.value = String(rangeMonths);
    if (yoyToggle) yoyToggle.checked = showYoY;

    const now = new Date();
    const months = [];
    for (let i = rangeMonths - 1; i >= 0; i--) {
        let m = now.getMonth() - i, y = now.getFullYear();
        while (m < 0) { m += 12; y--; }
        months.push({ year: y, month: m, label: new Date(y, m, 1).toLocaleDateString(getIntlLocale(), { month: 'short', year: '2-digit' }) });
    }

    // #251: net, consistent with the net figures shown everywhere else on this page.
    const regularTotals = months.map(({ year, month }) =>
        app.incomes.reduce((sum, inc) => sum + netIncomeForMonth(inc, year, month), 0));
    const bonusTotals = months.map(({ year, month }) => computeMonthlyBonusesForMonth(app.bonuses, year, month));
    const priorYearTotals = months.map(({ year, month }) =>
        app.incomes.reduce((sum, inc) => sum + netIncomeForMonth(inc, year - 1, month), 0)
        + computeMonthlyBonusesForMonth(app.bonuses, year - 1, month));

    const { grid, label } = _incomeTrendChartColors();
    const datasets = [
        { label: t('income.chartRegular'), data: regularTotals, backgroundColor: '#2563eb', stack: 'income', borderRadius: 4 },
        { label: t('income.chartBonuses'), data: bonusTotals, backgroundColor: '#f59e0b', stack: 'income', borderRadius: 4 }
    ];
    if (showYoY) {
        datasets.push({
            type: 'line', label: t('income.chartLastYear'), data: priorYearTotals,
            borderColor: '#64748b', borderDash: [5, 5], borderWidth: 2, pointRadius: 2,
            backgroundColor: 'transparent', fill: false
        });
    }

    app._incomeTrendChart = new Chart(canvas, {
        type: 'bar',
        data: { labels: months.map(m => m.label), datasets },
        options: {
            responsive: true, maintainAspectRatio: false,
            scales: {
                x: { stacked: true, ticks: { color: label }, grid: { color: grid } },
                y: { stacked: true, ticks: { color: label, callback: v => formatCurrencyAxis(v) }, grid: { color: grid } }
            },
            plugins: {
                legend: { position: 'bottom', labels: { color: label, boxWidth: 12, font: { size: 11 } } },
                tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}` } }
            }
        }
    });

    const columns = [t('income.chartMonth'), t('income.chartRegular'), t('income.chartBonuses')];
    const rows = months.map((m, i) => [m.label, formatCurrency(regularTotals[i]), formatCurrency(bonusTotals[i])]);
    if (showYoY) {
        columns.push(t('income.chartLastYear'));
        rows.forEach((row, i) => row.push(formatCurrency(priorYearTotals[i])));
    }
    renderChartDataTable('incomeTrendChart', {
        caption: t('income.chartCaption', { months: rangeMonths }),
        columns, rows
    });

    if (rangeSelect) {
        rangeSelect.onchange = () => {
            app._incomeTrendRangeMonths = parseInt(rangeSelect.value, 10);
            app.renderIncomeTrendChart();
        };
    }
    if (yoyToggle) {
        yoyToggle.onchange = () => {
            app._incomeTrendShowYoY = yoyToggle.checked;
            app.renderIncomeTrendChart();
        };
    }
}
