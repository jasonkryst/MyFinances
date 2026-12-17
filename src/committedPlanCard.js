// Plan page: committing to a payoff plan (#853). Calculating only shows a plan;
// committing makes future months (Ledger, Reports, Forecast, calendar) use it.
// Loaded with the Plan page; what the plan pays is worked out in committedPlan.js.

import { alignStimulus, committedPlanStatus, makeCommittedPlan } from './committedPlan.js';
import { plural, t } from './i18n.js';
import { makeBackgroundInert } from './overlayFocus.js';
import { strategyLabel } from './strategy.js';
import { showAlertModal } from './ui.js';
import { escapeHtml, formatCurrency, formatMonthYear, formatShortDate, todayISO, withBusy } from './utils.js';

const monthName = month => formatMonthYear(`${month}-01`);
const planSummary = plan => t('strategy.committedSummary', { strategy: strategyLabel(plan.strategy), amount: formatCurrency(plan.monthlyPayment) });

// The plan on screen as it would be committed today, or null when there is none.
function planOnScreen(app) {
    const inputs = app._planInputs;
    if (!app.lastPaymentPlan || !inputs) return null;
    const today = todayISO();
    return makeCommittedPlan(app, { ...inputs, stimulus: alignStimulus(inputs.stimulus, inputs.month, today.slice(0, 7)) }, today);
}

// Same strategy, amount and lump sums still to come: nothing to replace.
function isSamePlan(a, b) {
    const from = [a.startMonth, b.startMonth, todayISO().slice(0, 7)].sort().at(-1);
    const ahead = plan => JSON.stringify(plan.lumpSums.filter(l => l.month >= from).map(l => [l.month, l.amount]));
    return a.strategy === b.strategy && a.monthlyPayment === b.monthlyPayment && ahead(a) === ahead(b);
}

// Why a plan is not used, or '' when it works.
function brokenText(plan, state) {
    if (state.status !== 'broken') return '';
    const amount = formatCurrency(plan.monthlyPayment);
    return state.reason === 'belowRequired'
        ? t('strategy.committedBelow', { required: formatCurrency(state.required), amount })
        : t('strategy.committedTooLong', { amount });
}

function planNotes(state) {
    const notes = [];
    if (state.loanCount > 0) notes.push(t('strategy.committedLoan'));
    if (state.noDueDateCount > 0) notes.push(plural('strategy.committedNoDueDate', state.noDueDateCount));
    return notes;
}

function cardHtml(plan, state) {
    const broken = brokenText(plan, state);
    let status = broken;
    if (state.status === 'finished') status = t('strategy.committedFinished');
    if (state.status === 'active') status = t('strategy.committedUsed');
    const facts = [planSummary(plan), t('strategy.committedStarts', { month: monthName(plan.startMonth) })];
    if (state.debtFreeMonth) facts.push(t('strategy.committedDebtFree', { month: monthName(state.debtFreeMonth) }));
    const notes = state.status === 'active' ? planNotes(state) : [];
    return `
        <div class="committed-plan-body">
            <h3 class="committed-plan-title">${escapeHtml(t('strategy.committedTitle'))}</h3>
            <p class="committed-plan-since">${escapeHtml(t('strategy.committedSince', { date: formatShortDate(plan.committedOn) }))}</p>
            <ul class="committed-plan-facts">${facts.map(f => `<li>${escapeHtml(f)}</li>`).join('')}</ul>
            <p class="committed-plan-status"${broken ? ' role="status"' : ''}>${broken ? '<span aria-hidden="true">⚠️</span> ' : ''}${escapeHtml(status)}</p>
            ${notes.map(n => `<p class="committed-plan-note">${escapeHtml(n)}</p>`).join('')}
        </div>
        <button type="button" class="btn btn-secondary" id="stopPlanBtn">${escapeHtml(t('strategy.stopPlanBtn'))}</button>`;
}

export function renderCommittedPlanCard(app) {
    const card = document.getElementById('committedPlanCard');
    const row = document.getElementById('commitPlanRow');
    if (!card || !row) return;
    const plan = app.committedPlan;
    card.hidden = !plan;
    card.innerHTML = '';
    if (plan) {
        const state = committedPlanStatus(app, todayISO());
        card.classList.toggle('committed-plan-card--broken', state.status === 'broken');
        card.innerHTML = cardHtml(plan, state);
        card.querySelector('#stopPlanBtn').addEventListener('click', () => stopCommittedPlan(app));
    }

    const onScreen = planOnScreen(app);
    row.hidden = !onScreen || Boolean(plan && isSamePlan(plan, onScreen));
    const button = document.getElementById('commitPlanBtn');
    button.textContent = t(plan ? 'strategy.commitReplaceBtn' : 'strategy.commitBtn');
    button.onclick = () => commitPlan(app);
}

// The dialog: label and value rows, then notes. Resolves true when confirmed.
function confirmPlanDialog({ title, rows = [], notes = [], confirmLabel }) {
    const modal = document.getElementById('commitPlanModal');
    const confirmBtn = document.getElementById('commitPlanConfirmBtn');
    const cancelBtn = document.getElementById('commitPlanCancelBtn');
    document.getElementById('commitPlanTitle').textContent = title;
    document.getElementById('commitPlanDetails').innerHTML = rows
        .map(([label, value]) => `<div><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}</dd></div>`).join('');
    document.getElementById('commitPlanNotes').innerHTML = notes.map(n => `<p>${escapeHtml(n)}</p>`).join('');
    confirmBtn.textContent = confirmLabel;
    const lastFocused = document.activeElement;
    return new Promise(resolve => {
        const release = makeBackgroundInert(modal);
        const dismiss = result => {
            confirmBtn.onclick = null;
            cancelBtn.onclick = null;
            modal.onkeydown = null;
            modal.classList.add('hidden');
            modal.classList.remove('flex-visible');
            release();
            lastFocused?.focus?.();
            resolve(result);
        };
        confirmBtn.onclick = () => dismiss(true);
        cancelBtn.onclick = () => dismiss(false);
        modal.onkeydown = event => {
            if (event.key === 'Escape') {
                event.preventDefault();
                dismiss(false);
            } else if (event.key === 'Tab') {
                // Two buttons: Tab and Shift+Tab both go to the other one.
                event.preventDefault();
                (document.activeElement === confirmBtn ? cancelBtn : confirmBtn).focus();
            }
        };
        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        cancelBtn.focus();
    });
}

// Save `plan` (null ends the commitment). A failed save keeps the old one; the
// sync banner is already showing.
async function saveCommittedPlan(app, plan) {
    const previous = app.committedPlan;
    app.committedPlan = plan;
    const saved = await withBusy(document.getElementById('strategySection'), () => app.saveToStorage(['committedPlan']));
    if (!saved) app.committedPlan = previous;
    app.refreshCurrentPageData();
    renderCommittedPlanCard(app);
    // The button that opened the dialog may be gone now.
    const target = ['stopPlanBtn', 'commitPlanBtn', 'calculateBtn'].map(id => document.getElementById(id)).find(el => el?.offsetParent);
    target?.focus();
    return saved;
}

export async function commitPlan(app) {
    const plan = planOnScreen(app);
    if (!plan) return false;
    const state = committedPlanStatus(app, todayISO(), plan);
    if (state.status !== 'active') {
        await showAlertModal(brokenText(plan, state) || t('strategy.committedFinished'));
        return false;
    }
    const rows = [
        [t('strategy.commitRowPlan'), planSummary(plan)],
        [t('strategy.commitRowStart'), monthName(plan.startMonth)],
        [t('strategy.commitRowDebtFree'), monthName(state.debtFreeMonth)]
    ];
    if (plan.lumpSums.length > 0) {
        rows.push([t('strategy.commitRowLumpSums'), plan.lumpSums.map(l => `${monthName(l.month)}: ${formatCurrency(l.amount)}`).join(', ')]);
    }
    if (app.committedPlan) rows.push([t('strategy.commitRowCurrent'), planSummary(app.committedPlan)]);
    const confirmed = await confirmPlanDialog({
        title: t(app.committedPlan ? 'strategy.replaceTitle' : 'strategy.commitTitle'),
        rows,
        notes: [t('strategy.commitExplain'), ...planNotes(state)],
        confirmLabel: t(app.committedPlan ? 'strategy.commitReplaceBtn' : 'strategy.commitBtn')
    });
    return confirmed ? saveCommittedPlan(app, plan) : false;
}

export async function stopCommittedPlan(app) {
    if (!app.committedPlan) return false;
    const confirmed = await confirmPlanDialog({
        title: t('strategy.stopTitle'),
        rows: [[t('strategy.commitRowPlan'), planSummary(app.committedPlan)]],
        notes: [t('strategy.stopExplain')],
        confirmLabel: t('strategy.stopPlanBtn')
    });
    return confirmed ? saveCommittedPlan(app, null) : false;
}
