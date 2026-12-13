// The 401(k) loan's user interface: the debt form's loan section, the card's
// tiles and warnings, the inline editor's fields and the "raise this income"
// prompt. The maths is pure (retirementLoan.js, recurringOccurrences.js); this
// file only reads and writes the DOM and the app's state. Lazy-loaded with
// debts.js (never a static import of app.js or ui.js).

import {
    escapeHtml, formatCurrency, formatShortDate, todayISO, sanitizeDateISO, sanitizeFiniteNumber, sanitizeInteger,
    markFieldInvalid, clearFieldInvalid
} from './utils.js';
import { t, plural } from './i18n.js';
import { pgPatch } from './postgresSync.js';
import { getAmountOn, applyAmountChange } from './amountSchedule.js';
import { paychecksPerYear, isValidLoanTerms, computeInstallment, loanFormErrors, loanRaiseAmount, paymentBelowInterest } from './retirementLoan.js';
import { getLoanPlanSummary, getLoanBalanceOn, loanWarnings } from './recurringOccurrences.js';
import { withLoanOwner } from './sanitizers.js';

const el = id => document.getElementById(id);
const round2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

// Every control the form's validation can name.
const FIELD_IDS = ['loanAccount', 'loanIncome', 'accountBalance', 'interestRate', 'loanPayments', 'debtStartDate', 'loanInstallment', 'loanCurrentBalance'];

function personName(app, id) {
    return (app.persons || []).find(p => p.id === id)?.name || '';
}

function accountOwnerLabel(app, account) {
    const names = (account.personIds || []).map(id => personName(app, id)).filter(Boolean);
    return names.length ? names.join(', ') : t('debts.loanOwnerNone');
}

export function retirementAccounts(app) {
    return (app.accounts || []).filter(a => a.type === 'Retirement' && a.retirementSubtype === '401k' && !a.archived);
}

// The income linked to a 401(k) when exactly one is, else null.
export function linkedIncomeOf(app, accountId) {
    const linked = (app.incomes || []).filter(i => i.retirementAccountId === accountId);
    return linked.length === 1 ? linked[0] : null;
}

function incomeOptionLabel(app, income) {
    const who = income.personId != null ? personName(app, income.personId) : '';
    return t('debts.loanIncomeOption', { name: income.name, person: who || t('debts.loanIncomeUnassigned') });
}

function setOptions(select, html) {
    if (select.dataset.sig === html) return;
    const prev = select.value;
    select.innerHTML = html;
    select.dataset.sig = html;
    if (prev && Array.from(select.options).some(o => o.value === prev)) select.value = prev;
}

function populateSelects(app, changed) {
    const accountSel = el('loanAccount');
    const incomeSel = el('loanIncome');
    if (!accountSel || !incomeSel) return;
    const accounts = retirementAccounts(app);
    setOptions(accountSel, `<option value="">${escapeHtml(t('debts.loanAccountNone'))}</option>`
        + accounts.map(a => `<option value="${a.id}">${escapeHtml(t('debts.loanAccountOption', { name: a.name, owner: accountOwnerLabel(app, a) }))}</option>`).join(''));
    if (!accountSel.value && accounts.length === 1) accountSel.value = String(accounts[0].id);
    setOptions(incomeSel, `<option value="">${escapeHtml(t('debts.loanIncomeNone'))}</option>`
        + (app.incomes || []).map(i => `<option value="${i.id}">${escapeHtml(incomeOptionLabel(app, i))}</option>`).join(''));
    if (changed === 'loanIncome') incomeSel.dataset.touched = '1';
    // Default to the income linked to the chosen 401(k) until the user picks one.
    if (incomeSel.dataset.touched !== '1' && accountSel.value) {
        const linked = linkedIncomeOf(app, Number(accountSel.value));
        if (linked) incomeSel.value = String(linked.id);
    }
}

const numberOrNaN = raw => (raw === '' || raw == null ? NaN : Number(raw));

// The form's parsed values plus the figures derived from them.
export function readLoanForm(app) {
    const account = (app.accounts || []).find(a => String(a.id) === el('loanAccount')?.value) || null;
    const income = (app.incomes || []).find(i => String(i.id) === el('loanIncome')?.value) || null;
    const principal = numberOrNaN(el('accountBalance')?.value);
    const ratePct = numberOrNaN(el('interestRate')?.value);
    const payments = numberOrNaN(el('loanPayments')?.value);
    const startDate = sanitizeDateISO(el('debtStartDate')?.value) || null;
    const overrideRaw = el('loanInstallment')?.value ?? '';
    const installment = overrideRaw === '' ? null : Number(overrideRaw);
    const balanceRaw = el('loanCurrentBalance')?.value ?? '';
    const currentBalance = balanceRaw === '' ? null : Number(balanceRaw);
    const perYear = income ? paychecksPerYear(income.frequency) : 0;
    const computed = isValidLoanTerms(principal, ratePct, payments, perYear) ? computeInstallment(principal, ratePct, payments, perYear) : 0;
    return { account, income, principal, ratePct, payments, startDate, installment, currentBalance, perYear, computed };
}

function summaryDebt(v, installment) {
    return {
        debtType: 'retirementLoan', accountBalance: v.principal, originalBalance: v.principal, interestRate: v.ratePct,
        loanPayments: v.payments, paycheckPayment: installment, debtStartDate: v.startDate, incomeId: v.income?.id
    };
}

function renderDerived(app, v) {
    const computedEl = el('loanComputed');
    const hintEl = el('loanOverrideHint');
    const summaryEl = el('loanSummary');
    if (!computedEl || !hintEl || !summaryEl) return;
    if (v.computed > 0) {
        computedEl.textContent = t('debts.loanComputed', { amount: formatCurrency(v.computed), perYear: v.perYear });
    } else {
        computedEl.textContent = t('debts.loanComputedNone');
    }
    const used = v.installment != null && Number.isFinite(v.installment) && v.installment >= 0.01 ? v.installment : v.computed;
    hintEl.textContent = v.computed > 0 && used !== v.computed
        ? t('debts.loanOverrideDiffers', { amount: formatCurrency(v.computed) }) : '';
    // A typed payment under the first period's interest: the balance would grow.
    const balloonEl = el('loanBalloonWarn');
    if (balloonEl) {
        balloonEl.textContent = v.installment != null && paymentBelowInterest(v.principal, v.ratePct, v.perYear, v.installment)
            ? t('debts.loanBalloonWarn') : '';
    }
    // The balance the schedule leaves today (a loan started in the past has
    // already made some paychecks): what an empty Current balance field uses.
    const scheduled = used > 0 && v.income ? getLoanBalanceOn(summaryDebt(v, used), app.incomes, todayISO()) : null;
    const balanceField = el('loanCurrentBalance');
    const balanceHint = el('loanCurrentBalanceHint');
    if (balanceField) balanceField.placeholder = scheduled != null ? scheduled.toFixed(2) : '0.00';
    if (balanceHint) balanceHint.textContent = scheduled != null ? t('debts.loanCurrentBalanceHint', { amount: formatCurrency(scheduled) }) : '';
    const summary = used > 0 && v.income ? getLoanPlanSummary(summaryDebt(v, used), app.incomes, todayISO()) : null;
    if (!summary) { summaryEl.textContent = ''; return; }
    const lines = [
        t('debts.loanSummaryFirst', { date: formatShortDate(summary.first) }),
        summary.last ? t('debts.loanSummaryLast', { date: formatShortDate(summary.last) }) : t('debts.loanSummaryEnds'),
        t('debts.loanSummaryInterest', { amount: formatCurrency(summary.totalInterest) })
    ];
    summaryEl.innerHTML = lines.map(l => `<span class="loan-summary-line">${escapeHtml(l)}</span>`).join('');
}

function showErrors(errors) {
    const box = el('loanFormErrors');
    if (!box) return;
    for (const id of FIELD_IDS) clearFieldInvalid(el(id), box);
    box.innerHTML = errors.map(e => `<p class="loan-form-error">${escapeHtml(t(e.key))}</p>`).join('');
    for (const e of errors) markFieldInvalid(el(e.field), box);
}

function validate(v) {
    return loanFormErrors({
        account: v.account, income: v.income, principal: v.principal, ratePct: v.ratePct,
        payments: v.payments, startDate: v.startDate, installment: v.installment, currentBalance: v.currentBalance
    });
}

// Re-renders the loan section (options, calculated payment, dates, live
// messages). Only the account/income problems show while typing; a failed
// submit switches every message on until the form is reset.
export function refreshLoanForm(app, { changed = '', showAll = false, announce = false } = {}) {
    if (el('debtType')?.value !== 'retirementLoan') return;
    const form = el('debtForm');
    populateSelects(app, changed);
    const v = readLoanForm(app);
    renderDerived(app, v);
    if (showAll && form) form.dataset.loanValidated = '1';
    const all = form?.dataset.loanValidated === '1';
    const errors = validate(v);
    showErrors(all ? errors : errors.filter(e => e.key === 'debts.loanErrOwner'));
    // One polite announcement per committed change (not per keystroke).
    if (announce) {
        const spoken = ['loanComputed', 'loanOverrideHint', 'loanBalloonWarn', 'loanCurrentBalanceHint', 'loanSummary'].map(id => el(id)?.textContent.trim()).filter(Boolean);
        const region = el('loanAnnounce');
        if (region) region.textContent = spoken.join(' ');
    }
}

// Clears the loan section's own state after the form is reset.
export function resetLoanForm() {
    const form = el('debtForm');
    if (form) delete form.dataset.loanValidated;
    const incomeSel = el('loanIncome');
    if (incomeSel) delete incomeSel.dataset.touched;
    const box = el('loanFormErrors');
    if (box) box.innerHTML = '';
    for (const id of FIELD_IDS) clearFieldInvalid(el(id), box);
    for (const id of ['loanComputed', 'loanOverrideHint', 'loanBalloonWarn', 'loanSummary', 'loanAnnounce', 'loanCurrentBalanceHint']) { const n = el(id); if (n) n.textContent = ''; }
    const balanceField = el('loanCurrentBalance');
    if (balanceField) balanceField.placeholder = '0.00';
}

// Validates the form for a save. Returns the loan fields to merge into the new
// debt, or null after showing every message and focusing the first bad control.
export function collectLoanFields(app) {
    const v = readLoanForm(app);
    const errors = validate(v);
    if (errors.length) {
        refreshLoanForm(app, { showAll: true });
        el(errors[0].field)?.focus();
        return null;
    }
    const paycheckPayment = v.installment != null ? round2(v.installment) : v.computed;
    const owner = withLoanOwner({ personIds: [], ownershipSplit: null }, v.account);
    // The balance starts from what the schedule still leaves today (a loan
    // entered after its start date has made paychecks already), unless the
    // Current balance field says otherwise. The principal stays the amount borrowed.
    const scheduled = getLoanBalanceOn(summaryDebt(v, paycheckPayment), app.incomes, todayISO());
    const accountBalance = v.currentBalance != null ? round2(v.currentBalance) : (scheduled != null ? scheduled : round2(v.principal));
    return {
        accountBalance,
        // A loan entered already paid off stops its later deductions from today.
        paidOffOn: accountBalance > 0 ? null : todayISO(),
        // #851: the balance above is today's; later paydays deduct from it.
        balanceAsOf: todayISO(),
        originalBalance: round2(v.principal),
        interestRate: v.ratePct,
        debtStartDate: v.startDate,
        retirementAccountId: v.account.id,
        incomeId: v.income.id,
        loanPayments: v.payments,
        paycheckPayment,
        minimumPayment: 0,
        originalMinimumPayment: 0,
        accountId: null,
        personIds: owner.personIds,
        ownershipSplit: owner.ownershipSplit
    };
}

// ---- Card ------------------------------------------------------------------

// Locale key of each warning the card shows as a problem. `installmentMismatch`
// is not one: a hand-set payment is allowed, so it shows as a quiet note beside
// the payment instead.
const WARNING_KEYS = {
    incomeMissing: 'debts.loanWarnIncomeMissing',
    incomeEnded: 'debts.loanWarnIncomeEnded',
    termOutlivesIncome: 'debts.loanWarnTermOutlivesIncome'
};

export function renderLoanTilesHtml(app, debt, tile) {
    const income = (app.incomes || []).find(i => i.id === debt.incomeId);
    const account = (app.accounts || []).find(a => a.id === debt.retirementAccountId);
    const perYear = income ? paychecksPerYear(income.frequency) : 0;
    const expected = perYear ? computeInstallment(Number(debt.originalBalance) > 0 ? Number(debt.originalBalance) : Number(debt.accountBalance),
        Number(debt.interestRate) || 0, Number(debt.loanPayments), perYear) : 0;
    const differs = expected > 0 && Math.abs(expected - (Number(debt.paycheckPayment) || 0)) > 0.011;
    const summary = getLoanPlanSummary(debt, app.incomes, todayISO());
    const tiles = [
        tile(escapeHtml(t('debts.tileBalance')), formatCurrency(debt.accountBalance), 'debt-detail--primary'),
        tile(escapeHtml(t('debts.tilePerPaycheck')), `${escapeHtml(t('debts.loanPerPaycheck', { amount: formatCurrency(debt.paycheckPayment) }))}${differs
            ? `<span class="amount-secondary">${escapeHtml(t('debts.loanDiffersNote', { amount: formatCurrency(expected) }))}</span>` : ''}`, 'debt-detail--primary'),
        tile(escapeHtml(t('debts.tileInterest')), `${Number(debt.interestRate || 0).toFixed(2)}%`)
    ];
    if (summary) {
        tiles.push(tile(escapeHtml(t('debts.tilePaychecksLeft')), escapeHtml(plural('debts.loanRemaining', summary.remaining))));
        if (summary.last) tiles.push(tile(escapeHtml(t('debts.tileLastPayment')), escapeHtml(formatShortDate(summary.last))));
    }
    if (account) tiles.push(tile(escapeHtml(t('debts.tileLoanAccount')), escapeHtml(account.name)));
    if (income) tiles.push(tile(escapeHtml(t('debts.tileLoanIncome')), escapeHtml(income.name)));
    if (debt.debtStartDate) tiles.push(tile(escapeHtml(t('debts.tileStarted')), escapeHtml(formatShortDate(debt.debtStartDate))));
    return tiles.join('');
}

// #851: the Payoff Date tile of a 401(k) loan. Its value is the last payday
// of the payroll schedule; the note under it is the plan's payoff date once a
// plan has run (an early payoff shows beside the schedule) or says the date is
// the schedule's. '' when the schedule has no last payday (no income, or the
// income ends first): the caller then shows the ordinary plan tile.
export function renderLoanPayoffTileHtml(app, debt, tile, planPayoffDate = null) {
    const summary = getLoanPlanSummary(debt, app.incomes, todayISO());
    if (!summary?.last) return '';
    const note = planPayoffDate
        ? t('debts.loanPayoffPlanNote', { date: String(planPayoffDate) })
        : t('debts.loanPayoffScheduleNote');
    return tile(`📅 ${escapeHtml(t('debts.tilePayoffDate'))}`,
        `${escapeHtml(formatShortDate(summary.last))}<span class="amount-secondary">${escapeHtml(note)}</span>`,
        'debt-payoff-detail');
}

// The warnings as plain text with a button that opens the editor.
export function renderLoanWarningsHtml(app, debt) {
    const keys = loanWarnings(debt, app.incomes, todayISO()).filter(k => WARNING_KEYS[k]);
    if (!keys.length) return '';
    return `<div class="loan-warnings">${keys.map(k => `
        <p class="loan-warning" data-loan-warning="${k}"><span class="loan-warning-text">${escapeHtml(t(WARNING_KEYS[k]))}</span>
        <button type="button" class="btn btn-secondary btn-small" data-debt-action="edit" data-debt-id="${debt.id}" aria-label="${escapeHtml(t('debts.loanFixAria', { name: debt.name }))}">${escapeHtml(t('debts.loanFixBtn'))}</button></p>`).join('')}</div>`;
}

// ---- Inline editor ---------------------------------------------------------

export function renderLoanInlineFieldsHtml(app, debt) {
    const id = debt.id;
    const principal = Number(debt.originalBalance) > 0 ? Number(debt.originalBalance) : Number(debt.accountBalance);
    return `
        <div class="debt-detail"><label for="inline-loan-principal-${id}"><strong>${escapeHtml(t('debts.editLoanPrincipal'))}</strong></label> <input id="inline-loan-principal-${id}" type="number" step="0.01" min="0" value="${principal}" data-loan-inline="${id}"></div>
        <div class="debt-detail"><label for="inline-balance-${id}"><strong>${escapeHtml(t('debts.editBalance'))}</strong></label> <input id="inline-balance-${id}" type="number" step="0.01" min="0" value="${debt.accountBalance}"></div>
        <div class="debt-detail"><label for="inline-interest-${id}"><strong>${escapeHtml(t('debts.editInterest'))}</strong></label> <input id="inline-interest-${id}" type="number" step="0.01" min="0" max="100" value="${debt.interestRate}" data-loan-inline="${id}">% </div>
        <div class="debt-detail"><label for="inline-loan-payments-${id}"><strong>${escapeHtml(t('debts.editLoanPayments'))}</strong></label> <input id="inline-loan-payments-${id}" type="number" step="1" min="1" max="1200" value="${debt.loanPayments}" data-loan-inline="${id}"></div>
        <div class="debt-detail"><label for="inline-loan-installment-${id}"><strong>${escapeHtml(t('debts.editLoanInstallment'))}</strong></label> <input id="inline-loan-installment-${id}" type="number" step="0.01" min="0.01" value="${debt.paycheckPayment}" data-loan-inline="${id}" aria-describedby="inline-loan-hint-${id}">
            <p class="form-hint" id="inline-loan-hint-${id}"></p></div>
        <div class="debt-detail"><label for="inline-loan-income-${id}"><strong>${escapeHtml(t('debts.editLoanIncome'))}</strong></label>
            <select id="inline-loan-income-${id}" data-loan-inline="${id}">
                ${(app.incomes || []).map(i => `<option value="${i.id}"${i.id === debt.incomeId ? ' selected' : ''}>${escapeHtml(incomeOptionLabel(app, i))}</option>`).join('')}
                ${(app.incomes || []).some(i => i.id === debt.incomeId) ? '' : `<option value="" selected>${escapeHtml(t('debts.loanIncomeNone'))}</option>`}
            </select></div>
        <div class="debt-detail"><label for="inline-start-date-cc-${id}"><strong>${escapeHtml(t('debts.editDateOpened'))}</strong></label> <input id="inline-start-date-cc-${id}" type="date" value="${debt.debtStartDate || ''}"></div>
        <div class="debt-detail"><label for="inline-priority-${id}"><strong>${escapeHtml(t('debts.editPriority'))}</strong></label> <input id="inline-priority-${id}" type="number" min="1" max="100" value="${debt.priority || ''}"></div>
        <p class="form-hint loan-inline-note">${escapeHtml(t('debts.loanIncomeNote'))}</p>`;
}

function readInline(app, debt) {
    const id = debt.id;
    const income = (app.incomes || []).find(i => String(i.id) === el(`inline-loan-income-${id}`)?.value) || null;
    const account = (app.accounts || []).find(a => a.id === debt.retirementAccountId) || null;
    const principal = numberOrNaN(el(`inline-loan-principal-${id}`)?.value);
    const ratePct = numberOrNaN(el(`inline-interest-${id}`)?.value);
    const payments = numberOrNaN(el(`inline-loan-payments-${id}`)?.value);
    const installmentRaw = el(`inline-loan-installment-${id}`)?.value ?? '';
    const typed = installmentRaw === '' ? NaN : Number(installmentRaw);
    const perYear = income ? paychecksPerYear(income.frequency) : 0;
    const computed = isValidLoanTerms(principal, ratePct, payments, perYear) ? computeInstallment(principal, ratePct, payments, perYear) : 0;
    return { income, account, principal, ratePct, payments, typed, perYear, computed };
}

// Shows the calculated payment (and that a typed one differs) under the field.
export function updateLoanInlineHint(app, debtId) {
    const debt = (app.debts || []).find(d => d.id === debtId);
    const hint = el(`inline-loan-hint-${debtId}`);
    if (!debt || !hint) return;
    const v = readInline(app, debt);
    if (!(v.computed > 0)) { hint.textContent = ''; return; }
    hint.textContent = Number.isFinite(v.typed) && Math.abs(v.typed - v.computed) > 0.011
        ? t('debts.loanOverrideDiffers', { amount: formatCurrency(v.computed) })
        : t('debts.loanComputed', { amount: formatCurrency(v.computed), perYear: v.perYear });
}

// Validates the inline editor. Returns { error } (a locale key) or { fields }.
// When the amount, rate, term or income changed and the payment was left as it
// was, the payment is recalculated; a payment the user typed is kept.
export function readLoanInlineEdit(app, debt) {
    const v = readInline(app, debt);
    const startDate = sanitizeDateISO(el(`inline-start-date-cc-${debt.id}`)?.value) || null;
    const errors = loanFormErrors({
        account: v.account, income: v.income, principal: v.principal, ratePct: v.ratePct, payments: v.payments, startDate,
        installment: Number.isFinite(v.typed) ? v.typed : null
    });
    if (errors.length) return { error: errors[0].key };
    const oldPrincipal = Number(debt.originalBalance) > 0 ? Number(debt.originalBalance) : Number(debt.accountBalance);
    const oldIncome = (app.incomes || []).find(i => i.id === debt.incomeId);
    const termsChanged = v.principal !== oldPrincipal || v.ratePct !== Number(debt.interestRate) || v.payments !== debt.loanPayments
        || paychecksPerYear(oldIncome?.frequency) !== v.perYear;
    const untouched = Math.abs(v.typed - (Number(debt.paycheckPayment) || 0)) < 0.005;
    const paycheckPayment = termsChanged && untouched ? v.computed : round2(v.typed);
    const balance = sanitizeFiniteNumber(el(`inline-balance-${debt.id}`)?.value, NaN, { min: 0 });
    if (Number.isNaN(balance)) return { error: 'debts.loanErrAmount' };
    const owner = withLoanOwner({ personIds: debt.personIds || [], ownershipSplit: debt.ownershipSplit ?? null }, v.account);
    return {
        fields: {
            originalBalance: round2(v.principal), accountBalance: balance, interestRate: v.ratePct, loanPayments: v.payments,
            paycheckPayment, incomeId: v.income.id, debtStartDate: startDate,
            priority: sanitizeInteger(el(`inline-priority-${debt.id}`)?.value, null, { min: 1, max: 100 }),
            personIds: owner.personIds, ownershipSplit: owner.ownershipSplit
        }
    };
}

// ---- "Raise this income" prompt --------------------------------------------

let pending = null;

function promptEls() {
    return { box: el('loanIncomePrompt'), text: el('loanIncomePromptText'), accept: el('loanRaiseAccept'), decline: el('loanRaiseDecline') };
}

// Applies the raise to the income: from `start` on, every amount (a later
// scheduled change too) is higher by `raise`, through the effective-dated
// amount mechanism so earlier pay history is untouched.
export function raisedIncome(income, raise, start) {
    const first = income.firstPayDate || income.firstDate || start;
    const edit = applyAmountChange(income, round2(getAmountOn(income, start) + raise), start, first);
    const amountChanges = edit.amountChanges.map(c => (c.from > start ? { ...c, amount: round2(c.amount + raise) } : c));
    return { ...income, amount: edit.amount, amountChanges };
}

export function offerLoanIncomePrompt(app, debt) {
    const { box, text, accept, decline } = promptEls();
    const income = (app.incomes || []).find(i => i.id === debt.incomeId);
    const start = debt.debtStartDate;
    const raise = loanRaiseAmount(Number(debt.paycheckPayment), income?.withholdingPercent);
    if (!box || !income || !start || !(raise > 0)) return;
    pending = { incomeId: income.id, raise, start, installment: Number(debt.paycheckPayment) };
    const vars = { income: income.name, amount: formatCurrency(pending.installment), date: formatShortDate(start) };
    accept.setAttribute('aria-label', t('debts.loanRaiseAria', vars));
    decline.setAttribute('aria-label', t('debts.loanRaiseDeclineAria', { income: income.name }));
    accept.classList.remove('hidden');
    decline.textContent = t('debts.loanRaiseDecline');
    // Show the region first and fill it after, so the status text is announced;
    // focus moves to the first button (no focus trap: Tab leaves, Escape closes).
    text.textContent = '';
    box.classList.remove('hidden');
    text.textContent = t('debts.loanRaisePrompt', vars);
    wirePrompt(app);
    accept.focus({ preventScroll: false });
}

function wirePrompt(app) {
    const { box, accept, decline } = promptEls();
    if (box.dataset.wired) return;
    box.dataset.wired = 'true';
    accept.addEventListener('click', () => acceptLoanRaise(app));
    const close = () => {
        pending = null;
        const hadFocus = box.contains(document.activeElement);
        box.classList.add('hidden');
        if (hadFocus) el('debtFormToggle')?.focus();
    };
    decline.addEventListener('click', close);
    box.addEventListener('keydown', e => {
        if (e.key === 'Escape') { e.stopPropagation(); close(); }
    });
}

export async function acceptLoanRaise(app) {
    const { text, accept, decline } = promptEls();
    if (!pending) return;
    const { incomeId, raise, start, installment } = pending;
    const idx = (app.incomes || []).findIndex(i => i.id === incomeId);
    if (idx === -1) { pending = null; return; }
    const next = { ...raisedIncome(app.incomes[idx], raise, start), updatedAt: todayISO() };
    accept.disabled = true;
    const saved = await pgPatch(app, `/api/incomes/${incomeId}`, next);
    accept.disabled = false;
    if (!saved) { text.textContent = t('debts.loanRaiseFailed'); return; }
    const i = app.incomes.findIndex(x => x.id === incomeId);
    if (i !== -1) app.incomes[i] = { ...next, rowVersion: saved.rowVersion ?? app.incomes[i].rowVersion };
    pending = null;
    text.textContent = t('debts.loanRaiseDone', { income: next.name, amount: formatCurrency(installment), date: formatShortDate(start) });
    accept.classList.add('hidden');
    decline.textContent = t('common.close');
    decline.setAttribute('aria-label', t('debts.loanRaiseCloseAria'));
    decline.focus();
    app.renderIncomeList?.();
    app.updateUI?.();
}
