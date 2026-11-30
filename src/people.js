// Family member (person) management
import { normalizeText, escapeHtml, formatCurrency, todayISO, isIncomeEnded } from './utils.js';
import { getCurrentAmount } from './amountSchedule.js';
import { pgCreate, pgPatch, pgDelete } from './postgresSync.js';
import { showDeleteConfirmModal, showAlertModal, showPersonReplacementModal } from './ui.js';
import { renderOwnershipControl, getDebtShare, removePersonFromDebt, removePersonFromOwned, attributeBalances } from './debtOwnership.js';
import { withValidIncomeAccountLink, isValidRetirementLoan } from './sanitizers.js';
import { t, plural } from './i18n.js';
import { debtMinimumPayment } from './retirementLoan.js';

// Cycle member: ui.js → people.js → postgresSync.js → ui.js (safe: all exports are hoisted function declarations)

function _dtiStatus(dtiPct) {
    if (dtiPct < 28) return { cls: 'health-status--green', label: t('health.status.healthy') };
    if (dtiPct < 40) return { cls: 'health-status--yellow', label: t('health.status.moderate') };
    return { cls: 'health-status--red', label: t('health.status.highRisk') };
}

function _utilStatus(utilPct) {
    if (utilPct <= 10) return { cls: 'health-status--green', label: t('debts.utilStatusGood') };
    if (utilPct <= 30) return { cls: 'health-status--yellow', label: t('debts.utilStatusFair') };
    if (utilPct <= 50) return { cls: 'health-status--orange', label: t('debts.utilStatusHigh') };
    return { cls: 'health-status--red', label: utilPct >= 100 ? t('debts.utilStatusMaxed') : t('debts.utilStatusCritical') };
}

export function buildPersonOptionsHtml(persons, selectedId, { emptyLabel } = {}) {
    const empty = emptyLabel ? `<option value="">${emptyLabel}</option>` : '';
    const options = (persons || []).map(p =>
        `<option value="${p.id}"${selectedId === p.id ? ' selected' : ''}>${escapeHtml(p.name)}</option>`
    ).join('');
    return empty + options;
}

export function refreshPersonSelectors(app) {
    // Single-person selects (income form)
    for (const el of document.querySelectorAll('.person-selector')) {
        const val = el.value;
        el.innerHTML = buildPersonOptionsHtml(app.persons, null, { emptyLabel: escapeHtml(t('income.noPerson')) });
        el.value = val;
    }
    // Debt multi-select
    const debtPersonEl = document.getElementById('debtPersons');
    if (debtPersonEl) {
        const selected = new Set(Array.from(debtPersonEl.selectedOptions).map(o => o.value));
        debtPersonEl.innerHTML = (app.persons || []).map(p =>
            `<option value="${p.id}"${selected.has(String(p.id)) ? ' selected' : ''}>${escapeHtml(p.name)}</option>`
        ).join('');
        renderOwnershipControl(app, document.getElementById('debtOwnership'), debtPersonEl);
    }
    // Add Account form: the multi-owner select (with its split) and the single-owner select (Retirement).
    const acctPersonEl = document.getElementById('accountPersons');
    if (acctPersonEl) {
        const selected = new Set(Array.from(acctPersonEl.selectedOptions).map(o => o.value));
        acctPersonEl.innerHTML = (app.persons || []).map(p =>
            `<option value="${p.id}"${selected.has(String(p.id)) ? ' selected' : ''}>${escapeHtml(p.name)}</option>`
        ).join('');
        renderOwnershipControl(app, document.getElementById('accountOwnership'), acctPersonEl);
    }
    const acctOwnerEl = document.getElementById('accountOwnerSingle');
    if (acctOwnerEl) {
        const val = acctOwnerEl.value;
        acctOwnerEl.innerHTML = buildPersonOptionsHtml(app.persons, null, { emptyLabel: escapeHtml(t('accounts.ownerNone')) });
        acctOwnerEl.value = val;
    }
}

function personAnnualIncome(app, personId) {
    return (app.incomes || [])
        .filter(inc => inc.personId === personId && !isIncomeEnded(inc, todayISO())) // #679
        .reduce((s, inc) => {
            const mult = inc.frequency === 'biweekly' ? 26
                : inc.frequency === 'weekly' ? 52
                : inc.frequency === 'twice_monthly' ? 24
                : 12;
            return s + getCurrentAmount(inc, todayISO()) * mult;
        }, 0);
}

export function renderPeopleList(app) {
    const listEl = document.getElementById('peopleList');
    if (!listEl) return;

    if ((app.persons || []).length === 0) {
        listEl.innerHTML = `<p class="empty-income-msg text-muted-secondary">${escapeHtml(t('people.emptyList'))}</p>`;
        return;
    }

    // Account balances are attributed to owners by share; accounts with no owner
    // (or only unknown owners) land in the Unassigned bucket.
    const accounts = app.accounts || [];
    const personIdList = (app.persons || []).map(p => p.id);
    const attribution = attributeBalances(accounts, personIdList, a => app.computeAccountBalance(a.id));
    const unassignedAccounts = accounts.filter(a => !personIdList.some(id => getDebtShare(a, id) > 0)
        && !(a.personIds || []).some(id => personIdList.includes(id)));

    const accountTile = (name, amount) => `<div class="person-kpi-tile" role="group" aria-label="${escapeHtml(t('people.accountBalancesAria', { name, amount: formatCurrency(amount) }))}">
                            <span class="person-kpi-label">${escapeHtml(t('people.accountBalances'))}</span>
                            <span class="person-kpi-value">${formatCurrency(amount)}</span>
                        </div>`;

    const peopleHtml = (app.persons || []).map(p => {
        if (app.editingPersonId === p.id) {
            return `
                <div class="income-card income-card--editing">
                    <div class="income-edit-form">
                        <div class="income-edit-grid">
                            <div class="form-group form-no-margin">
                                <label class="label-compact">${escapeHtml(t('people.nameLabel'))}</label>
                                <input type="text" id="pe-name-${p.id}" value="${escapeHtml(p.name)}" class="form-control form-full-width">
                            </div>
                        </div>
                        <div class="income-edit-actions">
                            <button class="btn btn-primary btn-small" data-person-action="save" data-person-id="${p.id}" aria-label="${escapeHtml(t('entity.saveChangesAria', { name: p.name }))}">${escapeHtml(t('common.save'))}</button>
                            <button class="btn btn-secondary btn-small" data-person-action="cancel" aria-label="${escapeHtml(t('entity.cancelEditAria', { name: p.name }))}">${escapeHtml(t('common.cancel'))}</button>
                        </div>
                    </div>
                </div>`;
        }

        const linkedDebts = (app.debts || []).filter(d => !d.archived && (d.personIds || []).includes(p.id));
        const linkedIncomes = (app.incomes || []).filter(inc => inc.personId === p.id);
        const annualIncome = personAnnualIncome(app, p.id);
        // #272: shared debts are attributed to each person by their ownership share
        // (equal share when the debt has no custom split).
        // A 401(k) loan is owed to yourself, so it adds nothing to total debt
        // (but its repayment counts in the minimum payments and DTI below).
        const totalDebt = linkedDebts.reduce((s, d) => d.debtType === 'retirementLoan' ? s :
            s + getDebtShare(d, p.id) * (d.debtType === 'fixedAmount' ? (d.fixedAmount || 0) : (d.accountBalance || 0)), 0);
        const ccDebts = linkedDebts.filter(d => d.debtType === 'creditCard' && d.creditLimit > 0);
        const totalBalance = ccDebts.reduce((s, d) => s + getDebtShare(d, p.id) * (d.accountBalance || 0), 0);
        const totalLimit = ccDebts.reduce((s, d) => s + getDebtShare(d, p.id) * d.creditLimit, 0);
        const utilPct = totalLimit > 0 ? Math.round((totalBalance / totalLimit) * 100) : 0;
        const monthlyIncome = annualIncome / 12;
        const totalMinPayment = linkedDebts.reduce((s, d) => s + getDebtShare(d, p.id) * debtMinimumPayment(d, app.incomes), 0);
        const dtiPct = monthlyIncome > 0 ? Math.round((totalMinPayment / monthlyIncome) * 100) : null;

        const monthlyNet = monthlyIncome - totalMinPayment;
        const dtiSt = dtiPct !== null ? _dtiStatus(dtiPct) : null;
        const utilSt = totalLimit > 0 ? _utilStatus(utilPct) : null;

        const hasLinked = linkedIncomes.length > 0 || linkedDebts.length > 0;
        const linkedSummary = [
            linkedIncomes.length ? plural('people.linkedIncomes', linkedIncomes.length) : '',
            linkedDebts.length ? plural('people.linkedDebts', linkedDebts.length) : '',
        ].filter(Boolean).join(' · ');

        const utilTile = utilSt
            ? `<div class="person-kpi-tile" role="group" aria-label="${escapeHtml(t('people.creditUtilAria', { name: p.name, pct: utilPct }))}">
                    <span class="person-kpi-label">${escapeHtml(t('people.creditUtil'))}</span>
                    <span class="person-kpi-value health-badge ${utilSt.cls}">${utilPct}% <span class="person-kpi-status-label">${utilSt.label}</span></span>
               </div>`
            : `<div class="person-kpi-tile" role="group" aria-label="${escapeHtml(t('people.creditUtilNaAria', { name: p.name }))}">
                    <span class="person-kpi-label">${escapeHtml(t('people.creditUtil'))}</span>
                    <span class="person-kpi-value person-kpi--na">${escapeHtml(t('people.notAvailable'))}</span>
               </div>`;

        return `
            <div class="income-card">
                <div class="income-card-info">
                    <div class="person-card-header">
                        <span class="income-card-name">${escapeHtml(p.name)}</span>
                        ${dtiSt ? `<span class="health-badge health-badge--sm ${dtiSt.cls}" aria-label="${escapeHtml(t('people.dtiAria', { name: p.name, pct: dtiPct, status: dtiSt.label }))}">${escapeHtml(t('people.dtiBadge', { pct: dtiPct }))}</span>` : ''}
                    </div>
                    <div class="person-summary-card">
                        <div class="person-kpi-tile" role="group" aria-label="${escapeHtml(t('people.annualIncomeAria', { name: p.name, amount: formatCurrency(annualIncome) }))}">
                            <span class="person-kpi-label">${escapeHtml(t('people.annualIncome'))}</span>
                            <span class="person-kpi-value">${formatCurrency(annualIncome)}</span>
                        </div>
                        <div class="person-kpi-tile" role="group" aria-label="${escapeHtml(t('people.totalDebtAria', { name: p.name, amount: formatCurrency(totalDebt) }))}">
                            <span class="person-kpi-label">${escapeHtml(t('people.totalDebt'))}</span>
                            <span class="person-kpi-value">${formatCurrency(totalDebt)}</span>
                        </div>
                        <div class="person-kpi-tile" role="group" aria-label="${escapeHtml(t('people.monthlyNetAria', { name: p.name, amount: formatCurrency(monthlyNet) }))}">
                            <span class="person-kpi-label">${escapeHtml(t('people.monthlyNet'))}</span>
                            <span class="person-kpi-value ${monthlyNet >= 0 ? 'person-kpi--positive' : 'person-kpi--negative'}">${formatCurrency(monthlyNet)}</span>
                        </div>
                        ${utilTile}
                        ${accounts.some(a => (a.personIds || []).includes(p.id)) ? accountTile(p.name, attribution.byPerson[p.id] || 0) : ''}
                    </div>
                    ${hasLinked ? `
                    <details class="person-linked-details">
                        <summary>${linkedSummary}</summary>
                        <div class="person-linked-body">
                            ${linkedIncomes.length ? `
                            <div class="person-linked-section">
                                <div class="person-linked-label">${escapeHtml(t('people.incomeSources'))}</div>
                                ${linkedIncomes.map(inc => `
                                <button class="person-link-btn" data-person-nav="income" data-person-nav-id="${inc.id}">
                                    ${escapeHtml(inc.name)} &mdash; ${formatCurrency(getCurrentAmount(inc, todayISO()))}
                                </button>`).join('')}
                            </div>` : ''}
                            ${linkedDebts.length ? `
                            <div class="person-linked-section">
                                <div class="person-linked-label">${escapeHtml(t('nav.liabilities'))}</div>
                                ${linkedDebts.map(d => `
                                <button class="person-link-btn" data-person-nav="liabilities" data-person-nav-id="${d.id}">
                                    ${escapeHtml(d.name)}${d.debtType === 'retirementLoan' ? ` (${escapeHtml(t('debts.loanBadge'))})` : ''} &mdash; ${formatCurrency(d.debtType === 'fixedAmount' ? (d.fixedAmount || 0) : (d.accountBalance || 0))}
                                </button>`).join('')}
                            </div>` : ''}
                        </div>
                    </details>` : ''}
                </div>
                <div class="debt-actions">
                    <button class="btn-edit" data-person-action="edit" data-person-id="${p.id}" aria-label="${escapeHtml(t('entity.editAria', { name: p.name }))}">${escapeHtml(t('common.edit'))}</button>
                    <button class="btn btn-danger btn-small" data-person-action="delete" data-person-id="${p.id}" aria-label="${escapeHtml(t('entity.deleteAria', { name: p.name }))}">${escapeHtml(t('common.delete'))}</button>
                </div>
            </div>`;
    }).join('');

    const unassignedHtml = unassignedAccounts.length === 0 && attribution.unassigned <= 0 ? '' : `
            <div class="income-card" id="peopleUnassigned">
                <div class="income-card-info">
                    <div class="person-card-header">
                        <span class="income-card-name">${escapeHtml(t('people.unassigned'))}</span>
                    </div>
                    <div class="person-summary-card">
                        ${accountTile(t('people.unassigned'), attribution.unassigned)}
                    </div>
                </div>
            </div>`;
    listEl.innerHTML = peopleHtml + unassignedHtml;

    listEl.onclick = e => {
        const navEl = e.target.closest('[data-person-nav]');
        if (navEl) {
            const page = navEl.getAttribute('data-person-nav');
            const navId = parseInt(navEl.getAttribute('data-person-nav-id'), 10);
            app.switchPage(page);
            requestAnimationFrame(() => {
                const target = page === 'liabilities'
                    ? document.getElementById(`debt-card-${navId}`)
                    : document.getElementById(`income-card-${navId}`);
                if (target) target.scrollIntoView({ behavior: 'smooth', block: 'center' });
            });
            return;
        }
        const el = e.target.closest('[data-person-action]');
        if (!el) return;
        const action = el.getAttribute('data-person-action');
        const id = parseInt(el.getAttribute('data-person-id'), 10);
        if (action === 'cancel') { app.cancelEditPerson(); return; }
        if (Number.isNaN(id)) return;
        if (action === 'save') app.saveEditPerson(id);
        if (action === 'edit') app.startEditPerson(id);
        if (action === 'delete') app.deletePerson(id);
    };
}

export async function addPerson(app) {
    const name = normalizeText(document.getElementById('personName')?.value, 80);
    if (!name) { await showAlertModal(t('people.errName')); return; }

    const person = { id: Date.now(), name };
    if (!(await pgCreate(app, 'persons', '/api/persons', person))) return null;
    refreshPersonSelectors(app);
    app.renderPeopleList();
    document.getElementById('personForm')?.reset();
}

// The first active 401(k) loan of the person that the server would reject once the
// person is gone (no resolvable income, account or term): saving it would 400 after the
// accounts and incomes were already saved, so the delete is refused up front.
function findBlockingLoan(app, personId) {
    const accounts = (app.accounts || []).map(a => ((a.personIds || []).includes(personId) ? removePersonFromOwned(a, personId, null) : a));
    const incomes = (app.incomes || []).map(i => (i.personId === personId ? { ...i, personId: null } : i));
    return (app.debts || []).find(d => d.debtType === 'retirementLoan' && !d.archived
        && (d.personIds || []).includes(personId)
        && !isValidRetirementLoan(removePersonFromDebt(d, personId, null), accounts, incomes));
}

export async function deletePerson(app, personId) {
    const blocking = findBlockingLoan(app, personId);
    if (blocking) {
        const person = (app.persons || []).find(p => p.id === personId);
        await showAlertModal(t('people.deleteBlockedLoanIncome', { loan: blocking.name, person: person ? person.name : '' }));
        return;
    }
    const linkedDebts = (app.debts || []).filter(d => (d.personIds || []).includes(personId));
    const linkedAccounts = (app.accounts || []).filter(a => (a.personIds || []).includes(personId));

    let replacementId = null;
    if (linkedDebts.length > 0 || linkedAccounts.length > 0) {
        const otherPersons = (app.persons || []).filter(p => p.id !== personId);
        replacementId = await showPersonReplacementModal(app, personId, otherPersons, [...linkedDebts, ...linkedAccounts]);
        if (replacementId === undefined) return; // cancelled
    }

    const confirmed = await showDeleteConfirmModal(t('people.deleteConfirm', { name: (app.persons.find(p => p.id === personId) || {}).name }));
    if (!confirmed) return;

    const patches = [];
    const loanPatchIndexes = [];
    for (let i = 0; i < app.debts.length; i++) {
        if (!(app.debts[i].personIds || []).includes(personId)) continue;
        // #272: also moves/renormalizes the removed person's ownership share.
        app.debts[i] = removePersonFromDebt(app.debts[i], personId, replacementId);
        // A 401(k) loan follows its account's owner and the server checks that against the
        // saved account and income, so loans are saved last (below), never alongside them.
        if (app.debts[i].debtType === 'retirementLoan') loanPatchIndexes.push(i);
        else patches.push(pgPatch(app, `/api/debts/${app.debts[i].id}`, app.debts[i]));
    }

    // Accounts: the person's share moves to the replacement or the rest renormalize;
    // a sole owner of a Retirement account leaves it unassigned (no replacement).
    for (let i = 0; i < (app.accounts || []).length; i++) {
        if (!(app.accounts[i].personIds || []).includes(personId)) continue;
        app.accounts[i] = removePersonFromOwned(app.accounts[i], personId, replacementId);
        patches.push(pgPatch(app, `/api/accounts/${app.accounts[i].id}`, app.accounts[i]));
    }

    // Accounts are saved before incomes: the server checks an income's 401(k) link against the saved account owners.
    const reloadAfterFailure = async () => {
        const { loadFromPostgres } = await import('./storage.js');
        await loadFromPostgres(app);
        refreshPersonSelectors(app);
        app.renderPeopleList();
    };
    const allSaved = async list => {
        try { return (await Promise.all(list)).every(r => r != null); } catch { return false; }
    };
    if (!(await allSaved(patches))) { await reloadAfterFailure(); return; }
    patches.length = 0;

    for (let i = 0; i < app.incomes.length; i++) {
        if (app.incomes[i].personId !== personId) continue;
        // A 401(k) link needs an owner match (or an unassigned account): drop a link the change broke.
        const next = withValidIncomeAccountLink({ ...app.incomes[i], personId: null }, app.accounts);
        app.incomes[i] = next;
        patches.push(pgPatch(app, `/api/incomes/${next.id}`, next));
    }
    if (!(await allSaved(patches))) { await reloadAfterFailure(); return; }
    patches.length = 0;

    // Loans last: the account owner and the income are saved now, so the server's loan check
    // (owner of the account vs person of the income) sees the final state and agrees with the
    // owner computed locally (the same removal as its account).
    for (const i of loanPatchIndexes) patches.push(pgPatch(app, `/api/debts/${app.debts[i].id}`, app.debts[i]));
    // A failed save leaves the local copy ahead of the server: reload it instead.
    if (!(await allSaved(patches))) { await reloadAfterFailure(); return; }

    app.persons = app.persons.filter(p => p.id !== personId);
    pgDelete(app, `/api/persons/${personId}`);
    refreshPersonSelectors(app);
    app.renderPeopleList();
    app.renderIncomeList();
    app.renderHealthDashboard();
}

export function startEditPerson(app, personId) {
    app.editingPersonId = personId;
    app.renderPeopleList();
    setTimeout(() => document.getElementById(`pe-name-${personId}`)?.focus(), 0);
}

export function cancelEditPerson(app) {
    app.editingPersonId = null;
    app.renderPeopleList();
}

export async function saveEditPerson(app, personId) {
    const nameEl = document.getElementById(`pe-name-${personId}`);
    if (!nameEl) return;
    const name = normalizeText(nameEl.value, 80);
    if (!name) { await showAlertModal(t('people.errName')); return; }

    const idx = app.persons.findIndex(p => p.id === personId);
    if (idx === -1) return;

    app.persons[idx] = { ...app.persons[idx], name };
    app.editingPersonId = null;
    pgPatch(app, `/api/persons/${personId}`, app.persons[idx]);
    refreshPersonSelectors(app);
    app.renderPeopleList();
}
