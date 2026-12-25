// Debt management and calculations
import { sanitizeWeekendRule, countEntriesMovedByWeekendRule } from './weekendRule.js';
import { buildWeekendRuleOptionsHtml, weekendRuleLabel } from './weekendRuleUi.js';
import { formatCurrency, getDayOrdinal, computeInterestPaidToDate, dailyCompoundInterest, normalizeText, sanitizeFiniteNumber, sanitizeInteger, sanitizeDateISO, escapeHtml, formatShortDate, formatMonthYear, todayISO, buildPersonPillsHtml, markFieldInvalid } from './utils.js';
import { recalculatePaymentPlan } from './strategyPlanCalculation.js';
import { renderBreakEvenBadge } from './debtBreakEven.js';
import { pgCreate, pgPatch, pgDelete } from './postgresSync.js';
import { offerUndo, restoreDeletedRecord } from './undo.js';
import { makeBackgroundInert, focusSoon } from './overlayFocus.js';
import { showDeleteConfirmModal, showAlertModal, showArchiveConfirmModal } from './ui.js';
import { getSetting, SHOW_ARCHIVED_DEBTS } from './settings.js';
import { recordBalanceHistory, removeHistoryForOwner } from './balanceHistory.js';
import { t, plural, accountTypeLabel, categoryLabel } from './i18n.js';
import { renderOwnershipControl, readOwnershipSplit, buildOwnershipSplitHtml } from './debtOwnership.js';
import { sanitizeOwnershipSplit } from './sanitizers.js';
import { ensureTagField, setTagField, readTagField } from './tags.js';
import { readPromoInputs, renderInlinePromoFields, inlinePromoElements, formPromoElements, renderPromoCardHtml } from './debtPromo.js';
import { getDebtRateOn } from './promoApr.js';
import { nextPaidOffOn, nextBalanceAsOf } from './retirementLoan.js';
import { minPaymentOf, totalMinimumPayment, planStimulus } from './loanEngineInput.js';
import { plannedDebtPayment, isStatementPaid } from './debtPayoffSchedule.js';
import { buildDebtSchedules } from './committedPlan.js';
import { readFormPaymentMethod, readInlinePaymentMethod, readPaymentMethod, renderInlinePaymentFields, wireInlinePaymentFields, renderPlannedPaymentTile } from './debtPaymentMethod.js';
import { readStatementDay, renderInlineStatementDay, renderStatementCloseTile, renderStatementNotes, showStatementField } from './debtStatementDay.js';
import { collectLoanFields, resetLoanForm, offerLoanIncomePrompt, renderLoanTilesHtml, renderLoanPayoffTileHtml, renderLoanWarningsHtml, renderLoanInlineFieldsHtml, readLoanInlineEdit, updateLoanInlineHint } from './retirementLoanForm.js';
import { paginateList, pageContaining, DEFAULT_PAGE_SIZE } from './pagination.js';
import { renderPagerHtml, pagerDirectionFromEvent, afterPagerRender } from './paginationUi.js';
import { attachmentButtonHtml } from './attachments.js';

function utilizationStatus(pct) {
    if (pct <= 10) return { cls: 'health-status--green',  label: t('debts.utilStatusGood') };
    if (pct <= 30) return { cls: 'health-status--yellow', label: t('debts.utilStatusFair') };
    if (pct <= 50) return { cls: 'health-status--orange', label: t('debts.utilStatusHigh') };
    return { cls: 'health-status--red', label: pct >= 100 ? t('debts.utilStatusMaxed') : t('debts.utilStatusCritical') };
}

function debtBalance(d) {
    return d.debtType === 'fixedAmount' ? (d.fixedAmount || 0) : (d.accountBalance || 0);
}

// What a debt adds to a "total debt" figure: a 401(k) loan is owed to yourself
// (it cancels against the plan balance), so it adds nothing.
function countedBalance(d) {
    return d.debtType === 'retirementLoan' ? 0 : debtBalance(d);
}

/**
 * #288: One group per person who appears in any debt's personIds, plus an
 * "Unassigned" group for debts with no linked person. A debt shared across
 * multiple people (personIds.length > 1) appears in each of their groups —
 * there's no single "owner" to pick for a shared debt.
 */
export function groupByPerson(debts, app) {
    const groups = new Map();
    const unassigned = [];
    for (const d of debts) {
        const personIds = d.personIds || [];
        if (personIds.length === 0) {
            unassigned.push(d);
            continue;
        }
        for (const personId of personIds) {
            if (!groups.has(personId)) {
                const person = (app.persons || []).find(p => p.id === personId);
                groups.set(personId, { key: `person-${personId}`, name: person ? person.name : t('debts.unknownPerson'), debts: [] });
            }
            groups.get(personId).debts.push(d);
        }
    }
    const sections = Array.from(groups.values()).sort((a, b) => a.name.localeCompare(b.name));
    if (unassigned.length > 0) sections.push({ key: 'unassigned', name: t('debts.unassigned'), debts: unassigned });
    return sections;
}

/**
 * #288: No dedicated "institution" field exists on debts, so the group key is
 * derived heuristically from the debt name — everything before the first
 * separator (-, –, —, comma, or open-paren), e.g. "Chase - Freedom" and
 * "Chase - Sapphire" both group under "Chase". Falls back to the full name
 * when no separator is present.
 */
export function groupByInstitution(debts) {
    const groups = new Map();
    for (const d of debts) {
        const name = (d.name || '').trim();
        const key = name ? (name.split(/[-–—,(]/)[0].trim() || name) : 'Other';
        if (!groups.has(key)) groups.set(key, { key, name: key, debts: [] });
        groups.get(key).debts.push(d);
    }
    return Array.from(groups.values()).sort((a, b) => a.name.localeCompare(b.name));
}

function recalculateIfConfigured(app) {
    const monthlyPayment = parseFloat(document.getElementById('monthlyPayment').value);
    const strategy = document.getElementById('paymentStrategy').value;
    if (monthlyPayment && !isNaN(monthlyPayment) && monthlyPayment > 0) {
        recalculatePaymentPlan(app, {
            monthlyPayment, strategy,
            stimulus: planStimulus(app),
            onError: (err) => console.error('Error recalculating plan after debt change', err)
        });
    }
}

// The message sits under the field (its id + "Error"), which gets the focus. Typing
// clears the field's invalid state; the next submit or a reset clears the text.
function showDebtFieldError(inputId, message) {
    const input = document.getElementById(inputId);
    const errorEl = document.getElementById(`${inputId}Error`);
    errorEl.textContent = message;
    errorEl.classList.remove('hidden');
    markFieldInvalid(input, errorEl);
    input.focus();
}

export async function addDebt(app) {
    const debtType = document.getElementById('debtType').value;
    const name = normalizeText(document.getElementById('debtName').value, 80);
    const category = normalizeText(document.getElementById('debtCategory').value, 40);
    const priority = sanitizeInteger(document.getElementById('priority').value, null, { min: 1, max: 100 });
    const accountIdValue = document.getElementById('debtAccount').value;
    const accountId = accountIdValue ? parseInt(accountIdValue) : null;

    if (!name) {
        await showAlertModal(t('debts.errName'));
        return;
    }

    const personIdsEl = document.getElementById('debtPersons');
    const personIds = personIdsEl
        ? Array.from(personIdsEl.selectedOptions).map(o => parseInt(o.value, 10)).filter(Number.isFinite)
        : [];

    const notes = normalizeText(document.getElementById('debtNotes')?.value ?? '', 500);
    const nextPaymentDue = sanitizeDateISO(document.getElementById('debtNextPaymentDue')?.value);
    const ownershipSplit = sanitizeOwnershipSplit(readOwnershipSplit(document.getElementById('debtOwnership')), personIds);

    const debt = {
        id: Date.now(),
        name,
        category,
        tags: readTagField(document.getElementById('debtTags')) || [], // #932
        priority,
        debtType,
        accountId,
        personIds,
        ownershipSplit,
        notes,
        nextPaymentDue,
        updatedAt: todayISO(),
        balanceAsOf: todayISO(),
        addedOn: todayISO()
    };

    if (debtType === 'retirementLoan') {
        const loan = collectLoanFields(app);
        if (!loan) return;
        Object.assign(debt, loan);
    } else if (debtType === 'fixedAmount') {
        const rawFixedAmount = document.getElementById('fixedAmount').value;
        const fixedAmount = sanitizeFiniteNumber(rawFixedAmount, NaN, { min: 0.01 });
        const fixedStartDate = sanitizeDateISO(document.getElementById('fixedStartDate').value);
        const fixedEndDate = sanitizeDateISO(document.getElementById('fixedEndDate').value);

        if (!rawFixedAmount || isNaN(Number(rawFixedAmount)) || Number(rawFixedAmount) <= 0 || !fixedStartDate || !fixedEndDate) {
            await showAlertModal(t('debts.errFixedFields'));
            return;
        }

        debt.fixedAmount = fixedAmount;
        debt.fixedStartDate = fixedStartDate;
        debt.fixedEndDate = fixedEndDate;
        debt.minimumPayment = fixedAmount;
    } else {
        const accountBalance = sanitizeFiniteNumber(document.getElementById('accountBalance').value, NaN, { min: 0 });
        const interestRate = sanitizeFiniteNumber(document.getElementById('interestRate').value, NaN, { min: 0, max: 100 });
        const minimumPayment = sanitizeFiniteNumber(document.getElementById('minimumPayment').value, NaN, { min: 0 });
        const dueDate = sanitizeInteger(document.getElementById('dueDate').value, NaN, { min: 1, max: 31 });
        const debtStartDate = sanitizeDateISO(document.getElementById('debtStartDate').value);

        if (isNaN(accountBalance) || isNaN(interestRate) || isNaN(minimumPayment) || isNaN(dueDate)) {
            await showAlertModal(t('debts.errCardFields'));
            return;
        }

        const payment = readFormPaymentMethod(minimumPayment);
        if (payment.error) { showDebtFieldError('debtPaymentAmount', payment.error); return; }
        Object.assign(debt, payment.fields);

        const closing = readStatementDay(document.getElementById('debtStatementDay'));
        if (closing.error) { showDebtFieldError('debtStatementDay', closing.error); return; }
        debt.statementDay = closing.day;

        const creditLimitRaw = document.getElementById('creditLimit').value;
        const creditLimit = creditLimitRaw ? sanitizeFiniteNumber(creditLimitRaw, null, { min: 0 }) : null;

        debt.accountBalance = accountBalance;
        debt.originalBalance = accountBalance;
        debt.interestRate = interestRate;
        debt.minimumPayment = minimumPayment;
        debt.originalMinimumPayment = minimumPayment;
        debt.dueDate = dueDate;
        debt.weekendRule = sanitizeWeekendRule(document.getElementById('debtWeekendRule')?.value);
        debt.debtStartDate = debtStartDate;
        debt.creditLimit = creditLimit;

        // #681: optional promotional APR.
        const promo = readPromoInputs(formPromoElements());
        if (promo.error) { await showAlertModal(t(promo.error)); return; }
        Object.assign(debt, promo.fields);
    }

    if (!(await pgCreate(app, 'debts', '/api/debts', debt))) return null;
    await recordBalanceHistory(app, { kind: 'debt', id: debt.id });
    recalculateIfConfigured(app);
    app.updateUI();
    app.cancelEdit();
    if (debtType === 'retirementLoan') offerLoanIncomePrompt(app, debt);
}

export async function deleteDebt(app, debtId) {
    const confirmed = await showDeleteConfirmModal(t('debts.deleteConfirm'));
    if (!confirmed) return;

    const index = app.debts.findIndex(d => d.id === debtId);
    const record = app.debts[index];
    // The server deletes the debt's balance history with it (ON DELETE
    // CASCADE); keep a copy so Undo can re-create it (#577).
    const history = (app.balanceHistory || []).filter(e => Number(e.debtId) === Number(debtId));
    app.debts = app.debts.filter(d => d.id !== debtId);
    removeHistoryForOwner(app, { kind: 'debt', id: debtId });
    if (app.editingDebtId === debtId) app.editingDebtId = null;

    const deletion = pgDelete(app, `/api/debts/${debtId}`);
    recalculateIfConfigured(app);
    app.updateUI();
    if (!record) return;
    offerUndo(t('undo.deleted', { name: record.name || t('undo.unnamed') }), async () => {
        const restored = await restoreDeletedRecord(app, {
            collection: 'debts', path: '/api/debts', record, index, deletion, ledgerType: 'debt', history,
        });
        if (!restored) return false;
        recalculateIfConfigured(app);
        app.updateUI();
        return true;
    });
}

export function isDebtPaidOff(debt) {
    if (isStatementPaid(debt)) return false; // a $0 balance between statements is not a payoff
    if (debt.debtType === 'fixedAmount') {
        return !!(debt.fixedEndDate && new Date(debt.fixedEndDate) < new Date());
    }
    return (debt.accountBalance || 0) <= 0;
}

/**
 * Open celebration modal for a debt whose balance just reached zero (#294).
 * Mirrors openSinkingCompleteModal's structure/focus-trap in savings.js.
 */
async function openDebtPaidOffModal(app, debtId) {
    const debt = app.debts.find(d => d.id === debtId);
    if (!debt) return;
    const lastFocused = document.activeElement;
    const modal = document.createElement('div');
    // The app's modal classes: a fixed overlay (.modal-overlay) holding a styled card
    // (.modal-content). The old .modal / .modal-card / .modal-title / .modal-message
    // classes have no CSS, so this rendered as bare text at the bottom of the page.
    modal.className = 'modal-overlay flex-visible';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'debtPaidOffTitle');
    modal.tabIndex = -1;  // lets modal.focus() succeed so Escape works before the button focus timer fires
    modal.innerHTML = `
      <div class="modal-content">
        <h3 class="modal-subtitle" id="debtPaidOffTitle">🎉 ${escapeHtml(t('debts.paidOffTitle'))}</h3>
        <p class="modal-description">${escapeHtml(t('debts.paidOffMsg', { name: debt.name }))}</p>
        <p class="modal-description">${escapeHtml(t('debts.paidOffQuestion'))}</p>
        <div class="modal-actions">
          <button class="btn btn-primary" id="dpoArchiveBtn">${escapeHtml(t('debts.archiveDebt'))}</button>
          <button class="btn btn-secondary" id="dpoKeepBtn">${escapeHtml(t('debts.keepActive'))}</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    const releaseInert = makeBackgroundInert(modal);

    const close = () => {
        releaseInert();
        modal.remove();
        if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
    };
    modal.onkeydown = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); close(); return; }
        if (e.key === 'Tab') {
            const focusable = modal.querySelectorAll('button:not([disabled])');
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (!first || !last) return;
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
    };
    modal.onclick = (e) => { if (e.target === modal) close(); };
    modal.querySelector('#dpoArchiveBtn').onclick = () => { close(); app.archiveDebt(debtId); };
    modal.querySelector('#dpoKeepBtn').onclick = close;
    modal.focus();
    focusSoon(() => modal.querySelector('#dpoArchiveBtn'), 30);
}

export async function archiveDebt(app, debtId) {
    const debt = app.debts.find(d => d.id === debtId);
    if (!debt) return;
    const confirmed = await showArchiveConfirmModal(debt.name);
    if (!confirmed) return;
    setDebtArchived(app, debtId, true);
}

export async function unarchiveDebt(app, debtId) {
    setDebtArchived(app, debtId, false);
}

// A loan paid off when its home or vehicle was sold (#936): the balance goes to
// 0 (an archived debt still counts at its balance) and it is archived as of the
// sale. A fixed-amount debt ends on that date and its amount goes to 0 (#947),
// as liabilities count the amount. No Undo toast: the Sold dialog asked first,
// and Undo sale can put it back (#946). Returns the values it replaced (the
// asset keeps them in settledLoans), or null when nothing was settled.
export async function settleDebtAtSale(app, debtId, onDate) {
    const debt = (app.debts || []).find(d => String(d.id) === String(debtId));
    if (!debt || debt.archived || debt.debtType === 'retirementLoan') return null;
    const before = {
        debtId: debt.id,
        accountBalance: debt.debtType === 'fixedAmount' ? null : (Number(debt.accountBalance) || 0),
        fixedAmount: debt.debtType === 'fixedAmount' ? (Number(debt.fixedAmount) || 0) : null,
        fixedEndDate: debt.fixedEndDate ?? null,
        balanceAsOf: debt.balanceAsOf ?? null,
        archivedOn: debt.archivedOn ?? null
    };
    const fields = { archived: true, archivedOn: onDate, updatedAt: todayISO() };
    if (debt.debtType === 'fixedAmount') {
        fields.fixedAmount = 0;
        if (!debt.fixedEndDate || debt.fixedEndDate > onDate) fields.fixedEndDate = onDate;
    } else {
        const previous = debt.accountBalance;
        if (debt.originalBalance == null) fields.originalBalance = previous;
        debt.accountBalance = 0;
        fields.accountBalance = 0;
        fields.balanceAsOf = nextBalanceAsOf(debt, previous, todayISO(), true);
    }
    Object.assign(debt, fields);
    pgPatch(app, `/api/debts/${debt.id}`, fields);
    if (debt.debtType !== 'fixedAmount') await recordBalanceHistory(app, { kind: 'debt', id: debt.id });
    recalculateIfConfigured(app);
    app.updateUI();
    return before;
}

// #946: Undo sale puts a settled loan back as the sale found it (`entry` is
// one of the asset's settledLoans). A loan unarchived or deleted since is left
// alone. Returns true when it restored the loan.
export async function restoreSettledDebt(app, entry) {
    const debt = (app.debts || []).find(d => String(d.id) === String(entry?.debtId));
    if (!debt || !debt.archived) return false;
    const fields = { archived: false, archivedOn: entry.archivedOn ?? null, fixedEndDate: entry.fixedEndDate ?? null, updatedAt: todayISO() };
    if (debt.debtType === 'fixedAmount') {
        fields.fixedAmount = Number(entry.fixedAmount) || 0;
    } else {
        fields.accountBalance = Number(entry.accountBalance) || 0;
        fields.balanceAsOf = entry.balanceAsOf ?? todayISO();
    }
    Object.assign(debt, fields);
    pgPatch(app, `/api/debts/${debt.id}`, fields);
    if (debt.debtType !== 'fixedAmount') await recordBalanceHistory(app, { kind: 'debt', id: debt.id });
    recalculateIfConfigured(app);
    app.updateUI();
    return true;
}

// #946: a corrected sale date moves a settled loan's archive date (and a
// fixed-amount loan's end date) with it, when they still say the old date.
export function moveSettledDebtDate(app, debtId, fromDate, toDate) {
    const debt = (app.debts || []).find(d => String(d.id) === String(debtId));
    if (!debt || !debt.archived || debt.archivedOn !== fromDate || fromDate === toDate) return false;
    const fields = { archivedOn: toDate, updatedAt: todayISO() };
    if (debt.debtType === 'fixedAmount' && debt.fixedEndDate === fromDate) fields.fixedEndDate = toDate;
    Object.assign(debt, fields);
    pgPatch(app, `/api/debts/${debt.id}`, fields);
    return true;
}

// Archive or unarchive, then offer Undo (#577), which flips it back.
function setDebtArchived(app, debtId, archived, { offer = true, archivedOn = todayISO() } = {}) {
    const debt = app.debts.find(d => d.id === debtId);
    if (!debt) return false;
    const wasArchivedOn = debt.archivedOn ?? null;
    debt.archived = archived;
    debt.archivedOn = archived ? archivedOn : null;
    debt.balanceAsOf = nextBalanceAsOf(debt, debt.accountBalance, todayISO());
    debt.updatedAt = todayISO();
    pgPatch(app, `/api/debts/${debtId}`, { archived, archivedOn: debt.archivedOn, balanceAsOf: debt.balanceAsOf, updatedAt: debt.updatedAt });
    recalculateIfConfigured(app);
    app.updateUI();
    if (offer) {
        offerUndo(t(archived ? 'undo.archived' : 'undo.unarchived', { name: debt.name || t('undo.unnamed') }),
            async () => setDebtArchived(app, debtId, !archived, { offer: false, archivedOn: wasArchivedOn }));
    }
    return true;
}

export function showUpdateBalanceModal(app, debtId) {
    const id = typeof debtId === 'string' ? parseInt(debtId, 10) : debtId;
    const debt = app.debts.find(d => Number(d.id) === id);
    if (!debt || debt.debtType === 'fixedAmount') return;
    const modal = document.getElementById('updateBalanceModal');
    if (!modal) return;

    document.getElementById('updateBalanceDebtName').textContent = debt.name;
    document.getElementById('updateBalanceCurrent').textContent = formatCurrency(debt.accountBalance);

    const balInput = document.getElementById('updateBalanceInput');
    balInput.value = debt.accountBalance.toFixed(2);

    const origMin = debt.originalMinimumPayment ?? debt.minimumPayment ?? 0;
    document.getElementById('updateMinPaymentOriginal').textContent = formatCurrency(origMin);
    const minInput = document.getElementById('updateMinPaymentInput');
    minInput.value = (debt.minimumPayment ?? 0).toFixed(2);
    // A 401(k) loan's payment is its paycheck deduction, not a monthly minimum.
    const isLoan = debt.debtType === 'retirementLoan';
    document.getElementById('updateMinPaymentGroup')?.classList.toggle('hidden', isLoan);
    // A fixed or usual statement amount can be corrected in the same monthly visit.
    const hasAmount = !isLoan && (debt.paymentMethod === 'fixed' || debt.paymentMethod === 'statement');
    const amountInput = document.getElementById('updatePaymentAmountInput');
    amountInput.value = hasAmount ? Number(debt.paymentAmount || 0).toFixed(2) : '';
    document.getElementById('updatePaymentAmountGroup').classList.toggle('hidden', !hasAmount);
    const readStatement = showStatementField(debt);

    const lastFocused = document.activeElement;
    modal.classList.add('flex-visible'); modal.classList.remove('hidden');
    focusSoon(() => balInput, 50);

    const close = () => {
        modal.classList.add('hidden'); modal.classList.remove('flex-visible');
        modal.onkeydown = null;
        if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
    };
    document.getElementById('confirmUpdateBalance').onclick = async () => {
        const newBal = parseFloat(balInput.value);
        if (isNaN(newBal) || newBal < 0) { await showAlertModal(t('debts.errBalance')); return; }
        const newMin = isLoan ? undefined : parseFloat(minInput.value);
        if (!isLoan && (isNaN(newMin) || newMin < 0)) { await showAlertModal(t('debts.errMinPayment')); return; }
        // No minimum here: a new minimum may rise past the fixed amount, and the card says so.
        const payment = hasAmount ? readPaymentMethod({ method: debt.paymentMethod, amount: amountInput.value, minimum: 0 }) : null;
        if (payment?.error) { await showAlertModal(payment.error); return; }
        const statement = readStatement();
        if (statement.error) { await showAlertModal(statement.error); return; }
        updateDebtBalance(app, id, newBal, newMin, payment?.fields.paymentAmount, statement.fields);
        close();
    };
    document.getElementById('cancelUpdateBalanceBtn').onclick = close;
    document.getElementById('cancelUpdateBalance').onclick = close;
    modal.onclick = (e) => { if (e.target === modal) close(); };
    modal.onkeydown = (e) => {
        if (e.key === 'Escape') {
            close();
            return;
        }
        if (e.key === 'Tab') {
            const focusable = modal.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])');
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (!first || !last) return;
            if (e.shiftKey && document.activeElement === first) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault();
                first.focus();
            }
        }
    };
}

export async function updateDebtBalance(app, debtId, newBalance, newMinPayment, newPaymentAmount, statement) {
    const idx = app.debts.findIndex(d => Number(d.id) === Number(debtId));
    if (idx === -1) return;

    if (app.debts[idx].originalBalance == null) {
        app.debts[idx].originalBalance = app.debts[idx].accountBalance;
    }
    const previousBalance = app.debts[idx].accountBalance;
    app.debts[idx].accountBalance = newBalance;
    // A 401(k) loan remembers the day its balance reached 0 (its later deductions stop, earlier ones stay).
    if (app.debts[idx].debtType === 'retirementLoan') {
        app.debts[idx].paidOffOn = nextPaidOffOn(app.debts[idx], previousBalance, todayISO());
    }
    app.debts[idx].balanceAsOf = nextBalanceAsOf(app.debts[idx], previousBalance, todayISO(), true);

    if (newMinPayment !== undefined) {
        if (app.debts[idx].originalMinimumPayment === undefined) {
            app.debts[idx].originalMinimumPayment = app.debts[idx].minimumPayment ?? 0;
        }
        app.debts[idx].minimumPayment = newMinPayment;
    }
    if (newPaymentAmount !== undefined) app.debts[idx].paymentAmount = newPaymentAmount;
    if (statement) Object.assign(app.debts[idx], statement); // #874: { statements }
    app.debts[idx].updatedAt = todayISO();
    pgPatch(app, `/api/debts/${app.debts[idx].id}`, app.debts[idx]);
    await recordBalanceHistory(app, { kind: 'debt', id: app.debts[idx].id });
    recalculateIfConfigured(app);
    app.renderDebtsList();
}

export async function saveEdit(app) {
    if (!app.editingDebtId) return;

    const name = normalizeText(document.getElementById('debtName').value, 80);
    const accountBalance = sanitizeFiniteNumber(document.getElementById('accountBalance').value, NaN, { min: 0 });
    const interestRate = sanitizeFiniteNumber(document.getElementById('interestRate').value, NaN, { min: 0, max: 100 });
    const priority = sanitizeInteger(document.getElementById('priority').value, null, { min: 1, max: 100 });
    const minimumPayment = sanitizeFiniteNumber(document.getElementById('minimumPayment').value, NaN, { min: 0 });
    const dueDate = sanitizeInteger(document.getElementById('dueDate').value, NaN, { min: 1, max: 31 });

    if (!name || isNaN(accountBalance) || isNaN(interestRate) || isNaN(minimumPayment) || isNaN(dueDate)) {
        await showAlertModal(t('debts.errRequired'));
        return;
    }

    const promoEls = formPromoElements();
    const promo = promoEls.rateEl ? readPromoInputs(promoEls) : { fields: {} };
    if (promo.error) { await showAlertModal(t(promo.error)); return; }

    const idx = app.debts.findIndex(d => d.id === app.editingDebtId);
    if (idx === -1) return;

    const creditLimitRaw = document.getElementById('creditLimit').value;
    const creditLimit = creditLimitRaw ? sanitizeFiniteNumber(creditLimitRaw, null, { min: 0 }) : null;
    const personIdsEl = document.getElementById('debtPersons');
    const personIds = personIdsEl
        ? Array.from(personIdsEl.selectedOptions).map(o => parseInt(o.value, 10)).filter(Number.isFinite)
        : app.debts[idx].personIds || [];

    const notes = normalizeText(document.getElementById('debtNotes')?.value ?? '', 500);
    const nextPaymentDue = sanitizeDateISO(document.getElementById('debtNextPaymentDue')?.value);

    const previousBalance = app.debts[idx].accountBalance;
    app.debts[idx] = {
        ...app.debts[idx],
        name,
        accountBalance,
        interestRate,
        priority,
        minimumPayment,
        dueDate,
        weekendRule: sanitizeWeekendRule(document.getElementById('debtWeekendRule')?.value ?? app.debts[idx].weekendRule),
        creditLimit,
        personIds,
        ownershipSplit: sanitizeOwnershipSplit(app.debts[idx].ownershipSplit, personIds),
        notes,
        nextPaymentDue,
        ...promo.fields
    };
    // Same payoff-date rule as Update Balance and the inline Save.
    if (app.debts[idx].debtType === 'retirementLoan') {
        app.debts[idx].paidOffOn = nextPaidOffOn(app.debts[idx], previousBalance, todayISO());
    }
    app.debts[idx].balanceAsOf = nextBalanceAsOf(app.debts[idx], previousBalance, todayISO());

    pgPatch(app, `/api/debts/${app.debts[idx].id}`, app.debts[idx]);
    await recordBalanceHistory(app, { kind: 'debt', id: app.debts[idx].id });
    app.updateUI();
    const monthlyPayment = parseFloat(document.getElementById('monthlyPayment').value);
    const strategy = document.getElementById('paymentStrategy').value;
    if (monthlyPayment && !isNaN(monthlyPayment) && monthlyPayment > 0) {
        recalculatePaymentPlan(app, {
            monthlyPayment, strategy,
            stimulus: planStimulus(app),
            onError: (err) => console.error('Error recalculating after saveEdit', err)
        });
    }

    app.cancelEdit();
}

export function cancelEdit(app) {
    app.editingDebtId = null;
    document.getElementById('debtForm').reset();
    setTagField(app, document.getElementById('debtTags'), []);
    resetLoanForm();
    app.updateFormVisibility();
    const submitBtn = document.getElementById('debtFormSubmit');
    if (submitBtn) submitBtn.textContent = t('debts.addBtn');
    const cancelBtn = document.getElementById('cancelEditBtn');
    if (cancelBtn) { cancelBtn.classList.add('hidden'); cancelBtn.classList.remove('visible'); }
    if (typeof window.closeDebtForm === 'function') window.closeDebtForm();
}

// Returns 0–1 payoff progress for a debt, or null if not calculable.
// Credit cards: (limit - balance) / limit. Fixed-amount: elapsed/total time.
// Other installment loans: null (no original balance stored) → sort to bottom.
function _debtPayoffProgress(debt) {
    if (debt.debtType === 'fixedAmount') {
        const start = new Date(debt.fixedStartDate + 'T12:00:00');
        const end = new Date(debt.fixedEndDate + 'T12:00:00');
        const total = end - start;
        if (!total || total <= 0) return null;
        const elapsed = Math.max(0, Math.min(Date.now() - start, total));
        return elapsed / total;
    }
    if (debt.creditLimit && debt.creditLimit > 0) {
        return Math.max(0, (debt.creditLimit - (debt.accountBalance || 0)) / debt.creditLimit);
    }
    return null;
}

// Returns utilization 0–N for a debt, or null if no credit limit.
function _debtUtilization(debt) {
    if (debt.creditLimit && debt.creditLimit > 0) {
        return (debt.accountBalance || 0) / debt.creditLimit;
    }
    return null;
}

/**
 * Render the Debts page list.
 */
// One label-over-value fact tile in a debt card's .debt-details grid.
// `valueHtml` must already be escaped/formatted by the caller.
function debtDetailTile(label, valueHtml, extraCls = '') {
    return `<div class="debt-detail${extraCls ? ' ' + extraCls : ''}"><span class="debt-detail-label">${label}</span><span class="debt-detail-value">${valueHtml}</span></div>`;
}

function renderDebtCategorySummary(app) {
    const categorySummary = document.getElementById('categorySummary');
    if (categorySummary) {
        if (app.debts.length === 0) {
            categorySummary.innerHTML = '';
        } else {
            const activeDebts = app.debts.filter(d => !d.archived);
            const totalDebt = activeDebts.reduce((s, d) => s + countedBalance(d), 0);
            const totalMin = totalMinimumPayment(app, activeDebts);
            const totalInterest = app.lastSummary ? app.lastSummary.totalInterest : null;

            const catMap = {};
            for (const d of activeDebts) {
                const cat = d.category || 'Uncategorized';
                if (!catMap[cat]) catMap[cat] = { count: 0, total: 0, minTotal: 0 };
                catMap[cat].count++;
                catMap[cat].total += countedBalance(d);
                catMap[cat].minTotal += minPaymentOf(app, d);
            }

            const catRows = Object.entries(catMap)
                .sort((a, b) => b[1].total - a[1].total)
                .map(([cat, v]) => `
                    <div class="debt-overview-cat-row">
                        <span class="debt-overview-cat-name">${escapeHtml(categoryLabel(cat))}</span>
                        <span class="debt-overview-cat-count" data-label="${escapeHtml(t('debts.colDebts'))}">${escapeHtml(plural('debts.countLabel', v.count))}</span>
                        <span class="debt-overview-cat-min" data-label="${escapeHtml(t('debts.colMinPerMonth'))}">${escapeHtml(t('debts.perMonth', { amount: formatCurrency(v.minTotal) }))}</span>
                        <span class="debt-overview-cat-total" data-label="${escapeHtml(t('debts.colBalance'))}">${formatCurrency(v.total)}</span>
                    </div>`).join('');

            const interestHTML = totalInterest !== null
                ? `<div class="debt-overview-stat">
                        <span class="debt-overview-stat-label">${escapeHtml(t('debts.overviewInterest'))}</span>
                        <span class="debt-overview-stat-value debt-overview-stat-value--interest">${formatCurrency(totalInterest)}</span>
                    </div>`
                : `<div class="debt-overview-stat">
                        <span class="debt-overview-stat-label">${escapeHtml(t('debts.overviewInterest'))}</span>
                        <span class="debt-overview-stat-value debt-overview-stat-value--muted">${escapeHtml(t('debts.runPlanToSee'))}</span>
                    </div>`;

            categorySummary.innerHTML = `
                <div class="debt-overview-card">
                    <div class="debt-overview-header">📊 ${escapeHtml(t('debts.overviewTitle'))}</div>
                    <div class="debt-overview-stats">
                        <div class="debt-overview-stat">
                            <span class="debt-overview-stat-label">${escapeHtml(t('debts.overviewTotal'))}</span>
                            <span class="debt-overview-stat-value">${formatCurrency(totalDebt)}</span>
                        </div>
                        <div class="debt-overview-stat">
                            <span class="debt-overview-stat-label">${escapeHtml(t('debts.overviewMinimums'))}</span>
                            <span class="debt-overview-stat-value">${formatCurrency(totalMin)}</span>
                        </div>
                        ${interestHTML}
                    </div>
                    <div class="debt-overview-cats">
                        <div class="debt-overview-cats-header">
                            <span>${escapeHtml(t('debts.colCategory'))}</span>
                            <span>${escapeHtml(t('debts.colCount'))}</span>
                            <span>${escapeHtml(t('debts.colMinPerMonth'))}</span>
                            <span>${escapeHtml(t('debts.colBalance'))}</span>
                        </div>
                        ${catRows}
                    </div>
                </div>`;
        }
    }
}

function populateDebtFilters(app, showArchived) {
    const categoryFilter = document.getElementById('categoryFilter');
    if (categoryFilter) {
        const visibleForFilter = showArchived ? app.debts : app.debts.filter(d => !d.archived);
        const categories = Array.from(new Set(visibleForFilter.map(d => d.category).filter(Boolean)));
        const prevValue = categoryFilter.value;
        categoryFilter.innerHTML = `<option value="">${escapeHtml(t('filters.all'))}</option>`;
        categories.forEach(cat => {
            const opt = document.createElement('option');
            opt.value = cat;
            opt.textContent = cat;
            categoryFilter.appendChild(opt);
        });
        if (categories.includes(prevValue)) {
            categoryFilter.value = prevValue;
        }
    }

    // Populate account filter dropdown
    const accountFilter = document.getElementById('debtAccountFilter');
    if (accountFilter) {
        const prevAcct = accountFilter.value;
        accountFilter.innerHTML = `<option value="">${escapeHtml(t('filters.all'))}</option>`;
        const linkedAccounts = Array.from(new Set(
            (showArchived ? app.debts : app.debts.filter(d => !d.archived))
                .map(d => d.accountId).filter(Boolean)
        ));
        linkedAccounts.forEach(id => {
            const acct = app.accounts?.find(a => a.id === id);
            if (!acct) return;
            const opt = document.createElement('option');
            opt.value = String(id);
            opt.textContent = acct.name;
            accountFilter.appendChild(opt);
        });
        if (linkedAccounts.map(String).includes(prevAcct)) accountFilter.value = prevAcct;
    }
    return { categoryFilter, accountFilter };
}

function filterAndSortDebts(app, showArchived, categoryFilter, accountFilter) {
    let filteredDebts = showArchived ? app.debts : app.debts.filter(d => !d.archived);
    if (categoryFilter && categoryFilter.value) {
        filteredDebts = filteredDebts.filter(d => d.category === categoryFilter.value);
    }

    if (accountFilter && accountFilter.value) {
        filteredDebts = filteredDebts.filter(d => String(d.accountId) === accountFilter.value);
    }

    const interestFilter = document.getElementById('debtInterestFilter');
    if (interestFilter && interestFilter.value === 'interestBearing') {
        filteredDebts = filteredDebts.filter(d => (d.interestRate || 0) > 0);
    } else if (interestFilter && interestFilter.value === 'noInterest') {
        filteredDebts = filteredDebts.filter(d => !((d.interestRate || 0) > 0));
    }

    const progressFilter = document.getElementById('debtProgressFilter');
    if (progressFilter && progressFilter.value) {
        filteredDebts = filteredDebts.filter(d => {
            const pct = _debtPayoffProgress(d);
            if (pct === null) return false;
            if (progressFilter.value === 'inprogress') return pct > 0 && pct < 1;
            if (progressFilter.value === 'half') return pct >= 0.5;
            if (progressFilter.value === 'most') return pct >= 0.75;
            if (progressFilter.value === 'paid') return pct >= 1;
            return true;
        });
    }

    const utilizationFilter = document.getElementById('debtUtilizationFilter');
    if (utilizationFilter && utilizationFilter.value) {
        filteredDebts = filteredDebts.filter(d => {
            const util = _debtUtilization(d);
            if (util === null) return false;
            if (utilizationFilter.value === 'low') return util < 0.30;
            if (utilizationFilter.value === 'medium') return util >= 0.30 && util <= 0.70;
            if (utilizationFilter.value === 'high') return util > 0.70;
            return true;
        });
    }

    const sortBy = document.getElementById('debtSortBy')?.value || '';
    if (sortBy) {
        filteredDebts = [...filteredDebts].sort((a, b) => {
            if (sortBy === 'balance-desc' || sortBy === 'balance-asc') {
                const va = a.debtType === 'fixedAmount' ? (a.fixedAmount || 0) : (a.accountBalance || 0);
                const vb = b.debtType === 'fixedAmount' ? (b.fixedAmount || 0) : (b.accountBalance || 0);
                return sortBy === 'balance-desc' ? vb - va : va - vb;
            }
            if (sortBy === 'interest-desc' || sortBy === 'interest-asc') {
                const today = todayISO();
                const va = getDebtRateOn(a, today), vb = getDebtRateOn(b, today);
                return sortBy === 'interest-desc' ? vb - va : va - vb;
            }
            if (sortBy === 'minpay-desc' || sortBy === 'minpay-asc') {
                const va = minPaymentOf(app, a), vb = minPaymentOf(app, b);
                return sortBy === 'minpay-desc' ? vb - va : va - vb;
            }
            if (sortBy === 'progress-desc' || sortBy === 'progress-asc') {
                const va = _debtPayoffProgress(a), vb = _debtPayoffProgress(b);
                if (va === null && vb === null) return 0;
                if (va === null) return 1;
                if (vb === null) return -1;
                return sortBy === 'progress-desc' ? vb - va : va - vb;
            }
            if (sortBy === 'utilization-desc' || sortBy === 'utilization-asc') {
                const va = _debtUtilization(a), vb = _debtUtilization(b);
                if (va === null && vb === null) return 0;
                if (va === null) return 1;
                if (vb === null) return -1;
                return sortBy === 'utilization-desc' ? vb - va : va - vb;
            }
            if (sortBy === 'due-asc') {
                const va = a.dueDate || 32, vb = b.dueDate || 32;
                return va - vb;
            }
            return 0;
        });
    }
    return filteredDebts;
}

function groupDebtSections(app, filteredDebts) {
    const groupBy = document.getElementById('debtGroupBy')?.value || '';
    let sections;
    if (groupBy === 'person') {
        sections = groupByPerson(filteredDebts, app);
    } else if (groupBy === 'institution') {
        sections = groupByInstitution(filteredDebts);
    } else {
        sections = [{ key: null, name: null, debts: filteredDebts }];
    }
    return sections;
}

function appendDebtBulkBar(debtsList, filteredDebts) {
    if (filteredDebts.length > 0) {
        const bulkBar = document.createElement('div');
        bulkBar.id = 'debtBulkBar';
        bulkBar.className = 'debt-bulk-bar';
        bulkBar.innerHTML = `<span id="debtBulkCount" class="debt-bulk-count" aria-live="polite"></span>
            <button id="debtBulkArchiveBtn" class="btn btn-secondary btn-small">📦 ${escapeHtml(t('debts.bulkArchive'))}</button>
            <button id="debtBulkExportBtn" class="btn btn-secondary btn-small">⬇️ ${escapeHtml(t('debts.bulkExport'))}</button>
            <button id="debtBulkDeleteBtn" class="btn btn-danger btn-small">🗑️ ${escapeHtml(t('common.delete'))}</button>`;
        debtsList.appendChild(bulkBar);
    }
}

function paginateDebtSections(app, sections) {
    // #330: paginate the flat sorted+grouped order. A group that spans a page
    // boundary shows its heading on both pages (totals stay the whole group's).
    const flatOrder = [];
    for (const section of sections) for (const d of section.debts) flatOrder.push({ section, debt: d });
    // #686: the command palette asks for the page holding one debt.
    if (app._revealDebtId != null) {
        const p = pageContaining(flatOrder, e => String(e.debt.id) === String(app._revealDebtId), DEFAULT_PAGE_SIZE);
        if (p) app._debtListPage = p;
    }
    const debtPage = paginateList(flatOrder, app._debtListPage, DEFAULT_PAGE_SIZE);
    app._debtListPage = debtPage.page;
    const pageSections = [];
    for (const entry of debtPage.items) {
        const last = pageSections[pageSections.length - 1];
        if (last && last.full === entry.section) last.debts.push(entry.debt);
        else pageSections.push({ full: entry.section, name: entry.section.name, debts: [entry.debt] });
    }
    return { debtPage, pageSections };
}

function buildDebtGroupHeader(app, section) {
    const groupTotal = section.full.debts.reduce((s, d) => s + countedBalance(d), 0);
    const groupMin = totalMinimumPayment(app, section.full.debts);
    const header = document.createElement('div');
    header.className = 'debt-group-header';
    header.innerHTML = `
        <span class="debt-group-header-name">${escapeHtml(section.name)}</span>
        <span class="debt-group-header-summary">
            ${escapeHtml(t('debts.groupSummary', { count: plural('debts.countLabel', section.full.debts.length), balance: formatCurrency(groupTotal), min: formatCurrency(groupMin) }))}
        </span>`;
    return header;
}

function buildDebtEditCard(app, debt, card) {
    let editHTML = `
        <div class="debt-info">
            <div class="debt-name"><input id="inline-name-${debt.id}" type="text" value="${escapeHtml(debt.name)}"></div>
            <div class="debt-details">`;

    if (debt.debtType === 'retirementLoan') {
        editHTML += renderLoanInlineFieldsHtml(app, debt);
    } else if (debt.debtType === 'fixedAmount') {
        editHTML += `
                <div class="debt-detail"><strong>${escapeHtml(t('debts.editAmount'))}</strong> <input id="inline-fixed-amount-${debt.id}" type="number" step="0.01" value="${debt.fixedAmount}"></div>
                <div class="debt-detail"><strong>${escapeHtml(t('debts.editStartDate'))}</strong> <input id="inline-start-date-${debt.id}" type="date" value="${debt.fixedStartDate}"></div>
                <div class="debt-detail"><strong>${escapeHtml(t('debts.editEndDate'))}</strong> <input id="inline-end-date-${debt.id}" type="date" value="${debt.fixedEndDate}"></div>
                <div class="debt-detail"><strong>${escapeHtml(t('debts.editPriority'))}</strong> <input id="inline-priority-${debt.id}" type="number" min="1" max="100" value="${debt.priority || ''}"></div>`;
    } else {
        editHTML += `
                <div class="debt-detail"><strong>${escapeHtml(t('debts.editBalance'))}</strong> <input id="inline-balance-${debt.id}" type="number" step="0.01" value="${debt.accountBalance}"></div>
                <div class="debt-detail"><strong>${escapeHtml(t('debts.editInterest'))}</strong> <input id="inline-interest-${debt.id}" type="number" step="0.01" value="${debt.interestRate}">% </div>
                <div class="debt-detail"><strong>${escapeHtml(t('debts.editMinPayment'))}</strong> <input id="inline-min-${debt.id}" type="number" step="0.01" value="${debt.minimumPayment}"></div>
                ${renderInlinePaymentFields(debt)}
                <div class="debt-detail"><strong>${escapeHtml(t('debts.editDueDate'))}</strong> <input id="inline-due-${debt.id}" type="number" min="1" max="31" value="${debt.dueDate}"></div>
                <div class="debt-detail"><strong>${escapeHtml(t('weekend.label'))}</strong> <select id="inline-weekend-${debt.id}">${buildWeekendRuleOptionsHtml(debt.weekendRule)}</select></div>
                <div class="debt-detail"><strong>${escapeHtml(t('debts.editPriority'))}</strong> <input id="inline-priority-${debt.id}" type="number" min="1" max="100" value="${debt.priority || ''}"></div>
                <div class="debt-detail"><strong>${escapeHtml(t('debts.editDateOpened'))}</strong> <input id="inline-start-date-cc-${debt.id}" type="date" value="${debt.debtStartDate || ''}"></div>
                <div class="debt-detail"><strong>${escapeHtml(t('debts.editCreditLimit'))}</strong> <input id="inline-credit-limit-${debt.id}" type="number" step="0.01" min="0" placeholder="${escapeHtml(t('debts.creditLimitOptional'))}" value="${debt.creditLimit != null ? debt.creditLimit : ''}"></div>
                ${renderInlineStatementDay(debt)}
                ${renderInlinePromoFields(debt)}`;
    }

    editHTML += `
                <div class="debt-detail"><strong>${escapeHtml(t('debts.editCategory'))}</strong> <input id="inline-category-${debt.id}" type="text" value="${escapeHtml(debt.category || '')}"></div>
                <div class="debt-detail tag-field" id="inline-tags-${debt.id}"></div>
                ${debt.debtType === 'retirementLoan' ? '' : `<div class="debt-detail"><strong>${escapeHtml(t('debts.editAccount'))}</strong>
                    <select id="inline-account-${debt.id}">
                        <option value="">${escapeHtml(t('accounts.noAccount'))}</option>
                        ${app.accounts.map(a => `<option value="${a.id}" ${debt.accountId === a.id ? 'selected' : ''}>${escapeHtml(a.name)} (${escapeHtml(accountTypeLabel(a.type))})</option>`).join('')}
                    </select>
                </div>`}
                ${(app.persons || []).length > 0 && debt.debtType !== 'retirementLoan' ? `
                <div class="debt-detail"><strong>${escapeHtml(t('debts.editPeople'))}</strong>
                    <select id="inline-persons-${debt.id}" multiple data-ownership-for="inline-ownership-${debt.id}">
                        ${(app.persons).map(p => `<option value="${p.id}"${(debt.personIds || []).includes(p.id) ? ' selected' : ''}>${escapeHtml(p.name)}</option>`).join('')}
                    </select>
                    <div id="inline-ownership-${debt.id}" class="ownership-control hidden"></div>
                </div>` : ''}
                <div class="debt-detail debt-detail--notes"><strong>${escapeHtml(t('debts.editNotes'))}</strong>
                    <textarea id="inline-notes-${debt.id}" rows="2" maxlength="500" placeholder="${escapeHtml(t('debts.notesPlaceholder'))}">${escapeHtml(debt.notes || '')}</textarea>
                </div>
                ${debt.debtType === 'retirementLoan' ? '' : `<div class="debt-detail"><strong>${escapeHtml(t('debts.editNextDue'))}</strong> <input id="inline-next-due-${debt.id}" type="date" value="${debt.nextPaymentDue || ''}"></div>`}
            </div>
        </div>
        <div class="debt-actions">
            <button class="btn btn-success btn-save" data-debt-action="save-inline" data-debt-id="${debt.id}" aria-label="${escapeHtml(t('debts.saveAria', { name: debt.name }))}">${escapeHtml(t('common.save'))}</button>
            <button class="btn btn-secondary btn-cancel" data-debt-action="cancel-inline" aria-label="${escapeHtml(t('debts.cancelAria', { name: debt.name }))}">${escapeHtml(t('common.cancel'))}</button>
        </div>
    `;
    card.innerHTML = editHTML;
    setTagField(app, card.querySelector(`#inline-tags-${debt.id}`), debt.tags || []); // #932
    wireInlinePaymentFields(card, debt.id);
    renderOwnershipControl(app, card.querySelector(`#inline-ownership-${debt.id}`), card.querySelector(`#inline-persons-${debt.id}`), debt.ownershipSplit || null);
}

function fixedDebtViewHtml(debt, cardHTML, payoffDetailHTML) {
    const start = new Date(debt.fixedStartDate);
    const end = new Date(debt.fixedEndDate);
    const now = new Date();
    const total = end - start;
    const elapsed = Math.max(0, Math.min(now - start, total));
    const fixedPct = total > 0 ? Math.min(100, Math.round(elapsed / total * 100)) : 0;

    cardHTML += `
            ${debtDetailTile(escapeHtml(t('debts.tileMonthlyAmount')), formatCurrency(debt.fixedAmount), 'debt-detail--primary')}
            ${debtDetailTile(escapeHtml(t('debts.tilePeriod')), `${formatShortDate(debt.fixedStartDate)} – ${formatShortDate(debt.fixedEndDate)}`)}
            ${payoffDetailHTML}
            ${debt.priority ? debtDetailTile(escapeHtml(t('debts.tilePriority')), `${debt.priority}/100`) : ''}`;
    cardHTML += `</div>
        <div class="debt-progress-group">
        <div class="debt-progress-wrap">
            <div class="debt-progress-label"><span>${escapeHtml(t('debts.timeElapsed'))}</span><span>${fixedPct}%</span></div>
            <div class="debt-progress-bar"><div class="debt-progress-fill${fixedPct >= 100 ? ' debt-progress-fill--complete' : ''}" data-progress-width="${fixedPct}"></div></div>
        </div>
        </div>`;
    return cardHTML;
}

function loanDebtViewHtml(app, debt, cardHTML, payoffDetailHTML) {
    const loanOrig = Number(debt.originalBalance) > 0 ? Number(debt.originalBalance) : debt.accountBalance;
    const loanPct = loanOrig > 0 ? Math.max(0, Math.min(100, Math.round((loanOrig - debt.accountBalance) / loanOrig * 100))) : 0;
    cardHTML += `
            ${renderLoanTilesHtml(app, debt, debtDetailTile)}
            ${payoffDetailHTML}
            ${debt.priority ? debtDetailTile(escapeHtml(t('debts.tilePriority')), `${debt.priority}/100`) : ''}`;
    cardHTML += `</div>
        ${renderLoanWarningsHtml(app, debt)}
        <div class="debt-progress-group">
        <div class="debt-progress-wrap">
            <div class="debt-progress-label"><span>${escapeHtml(t('debts.payoffProgress'))}</span><span>${loanPct}%</span></div>
            <div class="debt-progress-bar"><div class="debt-progress-fill${loanPct >= 100 ? ' debt-progress-fill--complete' : ''}" data-progress-width="${loanPct}"></div></div>
        </div>
        </div>`;
    return cardHTML;
}

// #854: when the planned payments clear the balance (the same schedule Forecast,
// Reports, the Ledger and the .ics feed use), or that they never do. A card paid
// by statement balance is never paid down, so it has no payoff.
function estPayoffTileHtml(debt, schedule) {
    const planned = plannedDebtPayment(debt, []);
    if (schedule?.fromPlan && schedule.paidOffOn && debt.dueDate && debt.accountBalance > 0) {
        return debtDetailTile(escapeHtml(t('debts.tileEstPayoffPlan')), formatShortDate(schedule.paidOffOn), 'debt-est-payoff');
    }
    if (!schedule || isStatementPaid(debt) || !(debt.accountBalance > 0) || !(planned > 0) || !debt.dueDate) return '';
    const aboveMinimum = planned > (Number(debt.minimumPayment) || 0);
    const value = schedule.neverPaysOff || !schedule.paidOffOn
        ? `<span class="text-muted">${escapeHtml(t(aboveMinimum ? 'debts.estPayoffNeverPlanned' : 'debts.estPayoffNever'))}</span>`
        : formatShortDate(schedule.paidOffOn);
    return debtDetailTile(escapeHtml(t(aboveMinimum ? 'debts.tileEstPayoffPlanned' : 'debts.tileEstPayoff')), value, 'debt-est-payoff');
}

function standardDebtViewHtml(debt, cardHTML, payoffDetailHTML, schedule) {
    // #681: the rate in effect today (a promo rate while one runs).
    const currentRate = getDebtRateOn(debt, todayISO());
    const monthlyInterest = dailyCompoundInterest(debt.accountBalance, currentRate, 30);
    // What will really be paid decides the payoff warnings; a card paid in full has none.
    const statementPaid = isStatementPaid(debt);
    const planned = plannedDebtPayment(debt, []);
    const aboveMinimum = planned > (Number(debt.minimumPayment) || 0);
    const negAmortRisk = !statementPaid && planned <= monthlyInterest && planned > 0;
    const origBal = debt.originalBalance || debt.accountBalance;

    const minPayMonths = (() => {
        const P = debt.accountBalance, r = currentRate / 100 / 12, M = planned;
        if (statementPaid || !P || !r || !M || M <= P * r) return null;
        return Math.ceil(-Math.log(1 - (r * P) / M) / Math.log(1 + r));
    })();
    const minPayTrapMonths = (minPayMonths !== null && minPayMonths > 36) ? minPayMonths : null;
    const minPayTrapInterest = minPayTrapMonths
        ? (() => {
            const totalPaid = planned * minPayTrapMonths;
            return Math.max(0, totalPaid - debt.accountBalance);
        })()
        : null;
    const rawProgressPct = origBal > 0 ? Math.round((origBal - debt.accountBalance) / origBal * 100) : 0;
    const progressPct = Math.max(0, Math.min(100, rawProgressPct));
    const balanceGrowthPct = rawProgressPct < 0 ? -rawProgressPct : 0;
    const iptd = statementPaid ? null : computeInterestPaidToDate(debt); // paid in full: no interest to estimate

    cardHTML += `
            ${debtDetailTile(escapeHtml(t('debts.tileBalance')), `${formatCurrency(debt.accountBalance)}
                ${origBal > debt.accountBalance ? `<span class="amount-secondary">${escapeHtml(t('debts.was', { amount: formatCurrency(origBal) }))}</span>` : ''}`, 'debt-detail--primary')}
            ${debtDetailTile(escapeHtml(t('debts.tileMinPayment')), `${formatCurrency(debt.minimumPayment)}
                ${debt.originalMinimumPayment !== undefined && debt.originalMinimumPayment !== debt.minimumPayment
                    ? `<span class="amount-secondary">${escapeHtml(t('debts.originally', { amount: formatCurrency(debt.originalMinimumPayment) }))}</span>`
                    : ''}
                ${negAmortRisk ? `<span class="neg-amort-badge" title="${escapeHtml(t(aboveMinimum ? 'debts.negAmortTitlePlanned' : 'debts.negAmortTitle'))}">⚠️ ${escapeHtml(t('debts.negAmortBadge'))}</span>` : ''}`, 'debt-detail--primary')}
            ${renderPlannedPaymentTile(debt, debtDetailTile)}
            ${debtDetailTile(escapeHtml(t('debts.tileInterest')), `${currentRate.toFixed(2)}%
                ${statementPaid ? '' : `<span class="text-monthly-interest">≈ ${escapeHtml(t('debts.perMonth', { amount: formatCurrency(monthlyInterest) }))}</span>`}`)}
            ${debtDetailTile(escapeHtml(t('debts.tileDueDate')), escapeHtml(t('debts.dueDayValue', { day: getDayOrdinal(debt.dueDate) })))}
            ${renderStatementCloseTile(debt, debtDetailTile)}
            ${estPayoffTileHtml(debt, schedule)}
            ${debt.weekendRule && debt.weekendRule !== 'none' ? debtDetailTile(escapeHtml(t('weekend.tile')), escapeHtml(weekendRuleLabel(debt.weekendRule))) : ''}
            ${debt.nextPaymentDue ? debtDetailTile(escapeHtml(t('debts.tileNextDue')), formatShortDate(debt.nextPaymentDue)) : ''}
            ${debt.debtStartDate ? debtDetailTile(escapeHtml(t('debts.tileOpened')), formatShortDate(debt.debtStartDate)) : ''}
            ${renderPromoCardHtml(debt)}
            ${iptd ? `
            <div class="debt-detail iptd-detail">
                <strong>${escapeHtml(t('debts.iptdLabel'))}</strong>
                <span class="iptd-value">${formatCurrency(iptd.interestPaid)}</span>
                <span class="iptd-sub">${escapeHtml(t('debts.iptdSub', { days: iptd.days, date: formatMonthYear(iptd.start) }))}</span>
            </div>` : ''}
            ${payoffDetailHTML}
            ${minPayTrapMonths ? `
            <div class="debt-detail debt-min-trap-warn">
                <span class="debt-min-trap-badge">⚠️ ${escapeHtml(t(aboveMinimum ? 'debts.trapBadgePlanned' : 'debts.trapBadge'))}</span>
                ${escapeHtml(t('debts.trapText', { years: t('debts.trapYears', { years: (minPayTrapMonths / 12).toFixed(1) }) }))}
                ${minPayTrapInterest !== null ? escapeHtml(t('debts.trapCost', { amount: formatCurrency(minPayTrapInterest) })) : ''}
            </div>` : ''}
            ${debt.priority ? debtDetailTile(escapeHtml(t('debts.tilePriority')), `${debt.priority}/100`) : ''}`;
    let utilHTML = '';
    if (debt.creditLimit != null && debt.creditLimit > 0) {
        const rawUtilPct = Math.round((debt.accountBalance / debt.creditLimit) * 100);
        const utilPct = Math.min(rawUtilPct, 100);
        const utilSt = utilizationStatus(rawUtilPct);
        const fillCls = utilSt.cls === 'health-status--green' ? 'util-fill--green'
            : utilSt.cls === 'health-status--yellow' ? 'util-fill--yellow'
            : utilSt.cls === 'health-status--orange' ? 'util-fill--orange'
            : 'util-fill--red';
        utilHTML = `
        <div class="debt-progress-wrap">
            <div class="debt-progress-label">
                <span>${escapeHtml(t('debts.creditUtilization'))}</span>
                <span class="debt-util-badge health-badge ${utilSt.cls}">${escapeHtml(utilSt.label)} &mdash; ${rawUtilPct}%${rawUtilPct >= 100 ? ' ⚠' : ''}</span>
            </div>
            <div class="debt-progress-bar"><div class="debt-progress-fill ${fillCls}" data-progress-width="${utilPct}"></div></div>
            <div class="debt-util-detail">${escapeHtml(t('debts.utilDetail', { balance: formatCurrency(debt.accountBalance), limit: formatCurrency(debt.creditLimit) }))}</div>
        </div>`;
    }

    cardHTML += `</div>
        <div class="debt-progress-group">
        ${statementPaid ? '' : `<div class="debt-progress-wrap">
            <div class="debt-progress-label"><span>${escapeHtml(t('debts.payoffProgress'))}</span><span>${progressPct}%</span></div>
            <div class="debt-progress-bar"><div class="debt-progress-fill${progressPct >= 100 ? ' debt-progress-fill--complete' : ''}" data-progress-width="${progressPct}"></div></div>
            ${balanceGrowthPct > 0 ? `<div class="debt-progress-note">${escapeHtml(t('debts.balanceUp', { pct: balanceGrowthPct, amount: formatCurrency(origBal) }))}</div>` : ''}
        </div>`}${utilHTML}${renderStatementNotes(debt)}
        </div>`;
    return cardHTML;
}

function debtViewFooterHtml(app, debt) {
    return `
                ${debt.notes ? `
                    <div class="debt-detail debt-notes-display">
                        ${escapeHtml(debt.notes)}
                    </div>
                ` : ''}
                ${debt.category || debt.updatedAt ? `
                <div class="debt-meta">
                    ${debt.category ? `<span class="debt-meta-item"><span class="debt-meta-label">${escapeHtml(t('debts.metaCategory'))}</span> ${escapeHtml(debt.category)}</span>` : ''}
                    ${debt.updatedAt ? `<span class="debt-meta-item"><span class="debt-meta-label">${escapeHtml(t('debts.metaLastUpdated'))}</span> ${formatShortDate(debt.updatedAt)}</span>` : ''}
                </div>` : ''}
        </div>
        <div class="debt-actions">
            ${debt.archived
                ? `<span class="debt-archived-badge">${escapeHtml(t('debts.archivedBadge'))}</span>
                   <button class="btn btn-secondary btn-small" data-debt-action="history" data-debt-id="${debt.id}" aria-label="${escapeHtml(t('debts.historyAria', { name: debt.name }))}">${escapeHtml(t('debts.history'))}</button>
                   ${attachmentButtonHtml(app, 'debt', debt.id, debt.name)}
                   <button class="btn btn-secondary btn-small" data-debt-action="unarchive" data-debt-id="${debt.id}" aria-label="${escapeHtml(t('debts.unarchiveAria', { name: debt.name }))}">${escapeHtml(t('debts.unarchive'))}</button>`
                : `<button class="btn-edit" data-debt-action="edit" data-debt-id="${debt.id}" aria-label="${escapeHtml(t('debts.editAria', { name: debt.name }))}">${escapeHtml(t('common.edit'))}</button>
                   ${debt.debtType !== 'fixedAmount' ? `<button class="btn btn-secondary btn-small" data-debt-action="update-balance" data-debt-id="${debt.id}" aria-label="${escapeHtml(t('debts.updateBalanceAria', { name: debt.name }))}">${escapeHtml(t('debts.updateBalance'))}</button>` : ''}
                   <button class="btn btn-secondary btn-small" data-debt-action="history" data-debt-id="${debt.id}" aria-label="${escapeHtml(t('debts.historyAria', { name: debt.name }))}">${escapeHtml(t('debts.history'))}</button>
                   ${attachmentButtonHtml(app, 'debt', debt.id, debt.name)}
                   ${debt.debtType !== 'fixedAmount' && debt.debtType !== 'retirementLoan' && !isStatementPaid(debt) && debt.accountBalance > 0 && debt.interestRate > 0 ? `<button class="btn btn-secondary btn-small debt-breakeven-btn" data-be-shortcut="${debt.id}" aria-label="${escapeHtml(t('debts.breakEvenAria', { name: debt.name }))}">${escapeHtml(t('debts.breakEven'))}</button>` : ''}
                   ${isDebtPaidOff(debt) ? `<button class="btn btn-primary btn-small debt-paid-off-btn" data-debt-action="celebrate" data-debt-id="${debt.id}" aria-label="${escapeHtml(t('debts.paidOffAria', { name: debt.name }))}">🎉 ${escapeHtml(t('debts.paidOffBtn'))}</button>` : ''}
                   <button class="btn-delete" data-debt-action="delete" data-debt-id="${debt.id}" aria-label="${escapeHtml(t('debts.deleteAria', { name: debt.name }))}">${escapeHtml(t('common.delete'))}</button>`
            }
        </div>
    `;
}

function buildDebtViewCard(app, debt, card, payoffDetailHTML, schedule) {
    let cardHTML = `<label class="debt-select-label"><input type="checkbox" class="debt-row-select" data-debt-select="${debt.id}" aria-label="${escapeHtml(t('debts.selectAria', { name: debt.name }))}"></label>
        <div class="debt-info">
            <div class="debt-name">${escapeHtml(debt.name)}`;
    if (debt.debtType === 'fixedAmount') {
        cardHTML += ` <span class="debt-type-badge">${escapeHtml(t('debts.fixedBadge'))}</span>`;
    } else if (debt.debtType === 'retirementLoan') {
        cardHTML += ` <span class="debt-type-badge debt-loan-badge">${escapeHtml(t('debts.loanBadge'))}</span>`;
    }
    const personPills = buildPersonPillsHtml(debt.personIds, app.persons);
    const splitHtml = buildOwnershipSplitHtml(debt, app.persons);
    cardHTML += `</div>
            ${personPills ? `<div class="person-pills debt-person-pills">${personPills}</div>` : ''}
            ${splitHtml ? `<div class="debt-ownership-split text-muted-secondary" data-ownership-split>${escapeHtml(t('debts.ownershipPrefix'))} ${splitHtml}</div>` : ''}
            <div class="debt-details debt-details--tiles">`;
    if (debt.debtType === 'fixedAmount') cardHTML = fixedDebtViewHtml(debt, cardHTML, payoffDetailHTML);
    else if (debt.debtType === 'retirementLoan') cardHTML = loanDebtViewHtml(app, debt, cardHTML, payoffDetailHTML);
    else cardHTML = standardDebtViewHtml(debt, cardHTML, payoffDetailHTML, schedule);

    cardHTML += debtViewFooterHtml(app, debt);
    card.innerHTML = cardHTML;
    card.querySelectorAll('[data-progress-width]').forEach(el =>
        el.style.setProperty('--progress-width', el.dataset.progressWidth + '%'));
}

function renderDebtCard(app, debt, debtsList, _cardIdCounts, schedules) {
    const card = document.createElement('div');
    card.className = 'debt-card';
    // A debt shared across multiple people (personIds.length > 1) renders once per
    // group under Person grouping — keep DOM ids unique so #debt-card-<id> lookups
    // (ledger/people-page "jump to debt" links) still resolve to a real element.
    const baseCardId = `debt-card-${debt.id}`;
    const seenCount = _cardIdCounts.get(baseCardId) || 0;
    card.id = seenCount === 0 ? baseCardId : `${baseCardId}-dup${seenCount}`;
    _cardIdCounts.set(baseCardId, seenCount + 1);

    const summaryRow = app._debtSummaryRows?.find(r => r.name === debt.name);
    // #851: a 401(k) loan's last scheduled payday is known without a plan; the
    // plan's (possibly earlier) payoff is shown beside it once one has run.
    const loanPayoffHTML = debt.debtType === 'retirementLoan'
        ? renderLoanPayoffTileHtml(app, debt, debtDetailTile, summaryRow?.payoffDate || null) : '';
    const payoffDetailHTML = isStatementPaid(debt) ? '' : loanPayoffHTML || ((summaryRow && summaryRow.payoffDate)
        ? debtDetailTile(`📅 ${escapeHtml(t('debts.tilePayoffDate'))}`, escapeHtml(String(summaryRow.payoffDate)), 'debt-payoff-detail')
        : debtDetailTile(`📅 ${escapeHtml(t('debts.tilePayoffDate'))}`, `<span class="text-muted">${escapeHtml(t('debts.runPlanToSee'))}</span>`, 'debt-payoff-detail debt-payoff-detail--muted'));

    if (app.editingDebtId === debt.id) buildDebtEditCard(app, debt, card);
    else buildDebtViewCard(app, debt, card, payoffDetailHTML, schedules.get(debt));

    debtsList.appendChild(card);
    if (app.editingDebtId === debt.id && debt.debtType === 'retirementLoan') updateLoanInlineHint(app, debt.id);

    // Render break-even badge for credit-card debts
    if (debt.debtType !== 'fixedAmount' && app.editingDebtId !== debt.id) {
        renderBreakEvenBadge(app, debt, card);
    }
}

function renderDebtPager(app, debtsList, debtPage) {
    if (debtPage.totalPages > 1) {
        debtsList.insertAdjacentHTML('beforeend', renderPagerHtml('debts', debtPage, 'pager.debts'));
        if (app._debtPagerFocusDir) {
            afterPagerRender(debtsList, 'debts', app._debtPagerFocusDir);
        }
    }
    app._debtPagerFocusDir = null;
}

function appendDebtEmptyState(app, debtsList, filteredDebts) {
    if (filteredDebts.length === 0) {
        const emptyDiv = document.createElement('div');
        emptyDiv.className = 'empty-state';
        if (app.debts.length === 0) {
            emptyDiv.innerHTML = `<div class="empty-state__icon">💳</div>
                <h3 class="empty-state__heading">${escapeHtml(t('debts.emptyHeading'))}</h3>
                <p class="empty-state__body">${escapeHtml(t('debts.emptyBody'))}</p>
                <button class="btn btn-primary empty-state__cta" id="debtEmptyStateCta">${escapeHtml(t('debts.emptyCta'))}</button>`;
        } else {
            emptyDiv.innerHTML = `<div class="empty-state__icon">🔍</div>
                <h3 class="empty-state__heading">${escapeHtml(t('debts.noMatchHeading'))}</h3>
                <p class="empty-state__body">${escapeHtml(t('debts.noMatchBody'))}</p>`;
        }
        debtsList.appendChild(emptyDiv);
        document.getElementById('debtEmptyStateCta')?.addEventListener('click', () => {
            const toggle = document.getElementById('debtFormToggle');
            if (toggle) toggle.click();
        });
    }
}

function wireDebtBulkActions(app, debtsList) {
    function _updateDebtBulkBar() {
        const checked = debtsList.querySelectorAll('.debt-row-select:checked');
        const n = checked.length;
        const bar = document.getElementById('debtBulkBar');
        if (bar) bar.classList.toggle('debt-bulk-bar--visible', n > 0);
        const countEl = document.getElementById('debtBulkCount');
        if (countEl) countEl.textContent = n > 0 ? plural('debts.selectedCount', n) : '';
    }
    debtsList.querySelectorAll('.debt-row-select').forEach(cb => { cb.onchange = _updateDebtBulkBar; });

    document.getElementById('debtBulkArchiveBtn')?.addEventListener('click', async () => {
        const ids = Array.from(debtsList.querySelectorAll('.debt-row-select:checked'))
            .map(cb => parseInt(cb.dataset.debtSelect, 10));
        if (!ids.length) return;
        const ok = await showDeleteConfirmModal(plural('debts.bulkArchiveConfirm', ids.length));
        if (!ok) return;
        for (const id of ids) {
            const d = app.debts.find(x => x.id === id);
            if (d) { Object.assign(d, { archived: true, archivedOn: todayISO() }); pgPatch(app, `/api/debts/${id}`, d); }
        }
        renderDebtsList(app);
    });

    document.getElementById('debtBulkExportBtn')?.addEventListener('click', () => {
        const ids = Array.from(debtsList.querySelectorAll('.debt-row-select:checked'))
            .map(cb => parseInt(cb.dataset.debtSelect, 10));
        if (!ids.length) return;
        const rows = app.debts.filter(d => ids.includes(d.id)).map(d => [
            JSON.stringify(d.name || ''), JSON.stringify(d.debtType || ''),
            d.accountBalance ?? d.fixedAmount ?? 0, d.interestRate ?? 0,
            d.minimumPayment ?? 0, d.dueDate ?? '', JSON.stringify(d.category || '')
        ].join(','));
        const csv = ['Name,Type,Balance,Rate,MinPayment,DueDate,Category', ...rows].join('\n');
        const blob = new Blob([csv], { type: 'text/csv' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `debts-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(a.href);
    });

    document.getElementById('debtBulkDeleteBtn')?.addEventListener('click', async () => {
        const ids = Array.from(debtsList.querySelectorAll('.debt-row-select:checked'))
            .map(cb => parseInt(cb.dataset.debtSelect, 10));
        if (!ids.length) return;
        const ok = await showDeleteConfirmModal(plural('debts.bulkDeleteConfirm', ids.length));
        if (!ok) return;
        for (const id of ids) pgDelete(app, `/api/debts/${id}`);
        app.debts = app.debts.filter(d => !ids.includes(d.id));
        renderDebtsList(app);
        app.refreshCurrentPageData?.();
    });
}

function wireDebtListEvents(app, debtsList) {
    debtsList.onclick = (event) => {
        const pagerDir = pagerDirectionFromEvent(event, 'debts');
        if (pagerDir) {
            app._debtListPage = (app._debtListPage || 1) + (pagerDir === 'next' ? 1 : -1);
            app._debtPagerFocusDir = pagerDir;
            renderDebtsList(app);
            return;
        }
        // D-03: Break-even shortcut button in the debt actions row
        const shortcutEl = event.target.closest('[data-be-shortcut]');
        if (shortcutEl) {
            const id = parseInt(shortcutEl.getAttribute('data-be-shortcut'), 10);
            const debt = app.debts.find(d => d.id === id);
            const card = shortcutEl.closest('.debt-card');
            if (debt && card) {
                const s = card.querySelector('.break-even-section');
                if (s) s.dataset.revealed = 'true';
                renderBreakEvenBadge(app, debt, card);
                card.querySelector('.break-even-section')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
            return;
        }

        // Break-even "Show payoff estimate" inline link
        const showEl = event.target.closest('[data-be-show]');
        if (showEl) {
            const id = parseInt(showEl.getAttribute('data-be-show'), 10);
            const debt = app.debts.find(d => d.id === id);
            const card = showEl.closest('.debt-card');
            if (debt && card) {
                const s = card.querySelector('.break-even-section');
                if (s) s.dataset.revealed = 'true';
                renderBreakEvenBadge(app, debt, card);
                card.querySelector('.break-even-section')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
            }
            return;
        }

        // Break-even toggle (min type or pct)
        const toggleEl = event.target.closest('.be-min-type, .be-min-pct');
        if (toggleEl) return; // handled by change event below

        // Accelerate button
        const accEl = event.target.closest('[data-be-accelerate]');
        if (accEl) {
            const id = parseInt(accEl.getAttribute('data-be-accelerate'), 10);
            app.showAccelerateModal(id);
            return;
        }

        const actionEl = event.target.closest('[data-debt-action]');
        if (!actionEl) return;
        const action = actionEl.getAttribute('data-debt-action');
        const id = parseInt(actionEl.getAttribute('data-debt-id'), 10);

        if (action === 'cancel-inline') {
            app.cancelInlineEdit();
            return;
        }

        if (Number.isNaN(id)) return;
        if (action === 'save-inline') app.saveInlineEdit(id);
        if (action === 'edit') app.startEdit(id);
        if (action === 'update-balance') app.showUpdateBalanceModal(id);
        if (action === 'history') app.showBalanceHistoryModal({ kind: 'debt', id });
        if (action === 'delete') app.deleteDebt(id);
        if (action === 'archive') app.archiveDebt(id);
        if (action === 'unarchive') app.unarchiveDebt(id);
        if (action === 'celebrate') openDebtPaidOffModal(app, id);
    };

    // A 401(k) loan's editor shows the calculated payment as its fields change.
    debtsList.oninput = (event) => {
        const loanId = parseInt(event.target.closest?.('[data-loan-inline]')?.getAttribute('data-loan-inline'), 10);
        if (!Number.isNaN(loanId)) updateLoanInlineHint(app, loanId);
    };

    debtsList.onchange = (event) => {
        const loanId = parseInt(event.target.closest?.('[data-loan-inline]')?.getAttribute('data-loan-inline'), 10);
        if (!Number.isNaN(loanId)) updateLoanInlineHint(app, loanId);
        const toggleEl = event.target.closest('.be-min-type, .be-min-pct');
        if (!toggleEl) return;
        const card = toggleEl.closest('.debt-card');
        if (!card) return;
        const debtId = parseInt(card.querySelector('[data-debt-action="delete"]')?.getAttribute('data-debt-id'), 10);
        const debt = app.debts.find(d => d.id === debtId);
        if (debt) renderBreakEvenBadge(app, debt, card);
    };
}

export function renderDebtsList(app) {
    renderDebtCategorySummary(app);
    ensureTagField(app, document.getElementById('debtTags')); // #932

    const debtsList = document.getElementById('debtsList');
    debtsList.innerHTML = '';

    const showArchived = getSetting(app, SHOW_ARCHIVED_DEBTS, false);
    const { categoryFilter, accountFilter } = populateDebtFilters(app, showArchived);
    const filteredDebts = filterAndSortDebts(app, showArchived, categoryFilter, accountFilter);
    const sections = groupDebtSections(app, filteredDebts);

    appendDebtBulkBar(debtsList, filteredDebts);
    const { debtPage, pageSections } = paginateDebtSections(app, sections);

    const _cardIdCounts = new Map();
    const schedules = buildDebtSchedules(app, todayISO());
    for (const section of pageSections) {
        if (section.name) debtsList.appendChild(buildDebtGroupHeader(app, section));
        for (const debt of section.debts) renderDebtCard(app, debt, debtsList, _cardIdCounts, schedules);
    }

    renderDebtPager(app, debtsList, debtPage);
    appendDebtEmptyState(app, debtsList, filteredDebts);
    wireDebtBulkActions(app, debtsList);
    wireDebtListEvents(app, debtsList);
}

export function startEdit(app, debtId) {
    app.editingDebtId = debtId;
    app.updateUI();
}

export function cancelInlineEdit(app) {
    app.editingDebtId = null;
    app.updateUI();
}

export async function saveInlineEdit(app, debtId) {
    const debt = app.debts.find(d => d.id === debtId);
    if (!debt) return;

    // #624: confirm before a rule change orphans Cleared/override entries keyed by the old date.
    // Runs before any field is applied, so Cancel aborts the whole save and restores the select.
    const ruleEl = document.getElementById(`inline-weekend-${debtId}`);
    if (ruleEl) {
        const moved = countEntriesMovedByWeekendRule({
            kind: 'debt', item: debt, newRule: ruleEl.value,
            clearedKeys: Object.keys(app.ledgerClearedTransactions || {}),
            overrideKeys: Object.keys(app.ledgerAmountOverrides || {})
        });
        if (moved > 0 && !(await showDeleteConfirmModal(plural('weekend.confirmMove', moved), t('weekend.confirmMoveBtn')))) {
            ruleEl.value = sanitizeWeekendRule(debt.weekendRule);
            return;
        }
    }

    // #681: a half-filled promo is rejected before anything is applied.
    const promoEls = inlinePromoElements(debtId);
    const promo = debt.debtType !== 'fixedAmount' && promoEls.rateEl ? readPromoInputs(promoEls) : null;
    if (promo?.error) { await showAlertModal(t(promo.error)); return; }

    const inlineMinimum = sanitizeFiniteNumber(document.getElementById(`inline-min-${debtId}`)?.value, 0, { min: 0 });
    const payment = readInlinePaymentMethod(debt, inlineMinimum);
    if (payment?.error) { await showAlertModal(payment.error); return; }

    const closingEl = document.getElementById(`inline-statement-day-${debtId}`);
    const closing = closingEl ? readStatementDay(closingEl) : null;
    if (closing?.error) { await showAlertModal(closing.error); return; }

    try {
        const previousBalance = debt.accountBalance;
        const nameEl = document.getElementById(`inline-name-${debtId}`);
        if (nameEl) debt.name = normalizeText(nameEl.value, 80);

        const categoryEl = document.getElementById(`inline-category-${debtId}`);
        if (categoryEl) debt.category = normalizeText(categoryEl.value, 40);
        const tags = readTagField(document.getElementById(`inline-tags-${debtId}`)); // #932
        if (tags) debt.tags = tags;

        const accountEl = document.getElementById(`inline-account-${debtId}`);
        if (accountEl) debt.accountId = accountEl.value ? parseInt(accountEl.value) : null;

        const personsEl = document.getElementById(`inline-persons-${debtId}`);
        if (personsEl) {
            debt.personIds = Array.from(personsEl.selectedOptions).map(o => parseInt(o.value, 10)).filter(Number.isFinite);
            debt.ownershipSplit = sanitizeOwnershipSplit(readOwnershipSplit(document.getElementById(`inline-ownership-${debtId}`)), debt.personIds);
        }

        if (debt.debtType === 'retirementLoan') {
            const edit = readLoanInlineEdit(app, debt);
            if (edit.error) { await showAlertModal(t(edit.error)); return; }
            Object.assign(debt, edit.fields);
        } else if (debt.debtType === 'fixedAmount') {
            const fixedAmtEl = document.getElementById(`inline-fixed-amount-${debtId}`);
            const startEl = document.getElementById(`inline-start-date-${debtId}`);
            const endEl = document.getElementById(`inline-end-date-${debtId}`);
            const priorityEl = document.getElementById(`inline-priority-${debtId}`);

            if (fixedAmtEl) debt.fixedAmount = sanitizeFiniteNumber(fixedAmtEl.value, 0, { min: 0 });
            if (startEl) debt.fixedStartDate = sanitizeDateISO(startEl.value);
            if (endEl) debt.fixedEndDate = sanitizeDateISO(endEl.value);
            if (priorityEl) debt.priority = sanitizeInteger(priorityEl.value, null, { min: 1, max: 100 });
        } else {
            const balEl = document.getElementById(`inline-balance-${debtId}`);
            const intEl = document.getElementById(`inline-interest-${debtId}`);
            const minEl = document.getElementById(`inline-min-${debtId}`);
            const dueEl = document.getElementById(`inline-due-${debtId}`);
            const priorityEl = document.getElementById(`inline-priority-${debtId}`);
            const startDateEl = document.getElementById(`inline-start-date-cc-${debtId}`);

            const limitEl = document.getElementById(`inline-credit-limit-${debtId}`);

            if (balEl) debt.accountBalance = sanitizeFiniteNumber(balEl.value, 0, { min: 0 });
            if (intEl) debt.interestRate = sanitizeFiniteNumber(intEl.value, 0, { min: 0, max: 100 });
            if (minEl) debt.minimumPayment = sanitizeFiniteNumber(minEl.value, 0, { min: 0 });
            if (dueEl) debt.dueDate = sanitizeInteger(dueEl.value, null, { min: 1, max: 31 });
            const weekendEl = document.getElementById(`inline-weekend-${debtId}`);
            if (weekendEl) debt.weekendRule = sanitizeWeekendRule(weekendEl.value);
            if (priorityEl) debt.priority = sanitizeInteger(priorityEl.value, null, { min: 1, max: 100 });
            if (startDateEl) debt.debtStartDate = sanitizeDateISO(startDateEl.value);
            if (limitEl) debt.creditLimit = limitEl.value ? sanitizeFiniteNumber(limitEl.value, null, { min: 0 }) : null;
            if (promo) Object.assign(debt, promo.fields);
            if (payment) Object.assign(debt, payment.fields);
            if (closing) debt.statementDay = closing.day;
        }

        const notesEl = document.getElementById(`inline-notes-${debtId}`);
        if (notesEl) debt.notes = normalizeText(notesEl.value, 500);

        const nextDueEl = document.getElementById(`inline-next-due-${debtId}`);
        if (nextDueEl) debt.nextPaymentDue = sanitizeDateISO(nextDueEl.value);

        if (!debt.name) {
            await showAlertModal(t('debts.errInlineName'));
            return;
        }

        if (debt.debtType === 'retirementLoan') {
            debt.paidOffOn = nextPaidOffOn(debt, previousBalance, todayISO());
        }
        debt.balanceAsOf = nextBalanceAsOf(debt, previousBalance, todayISO());
        debt.updatedAt = todayISO();
        pgPatch(app, `/api/debts/${debt.id}`, debt);
        await recordBalanceHistory(app, { kind: 'debt', id: debt.id });
        app.editingDebtId = null;
        app.renderDebtsList();
        app.updateUI();
    } catch (err) {
        console.error('saveInlineEdit error', err);
        showAlertModal(t('debts.errSaving', { message: err && err.message ? err.message : String(err) }));
    }
}
