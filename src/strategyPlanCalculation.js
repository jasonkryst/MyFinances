// Payment plan calculation: DOM-input-driven entry points plus a shared recalculate core.

import { formatCurrency, formatLongDate, escapeHtml, todayISO } from './utils.js';
import { t, plural } from './i18n.js';
import { showAlertModal } from './ui.js';
import { buildPlanDebtSnapshot, computeDebtFingerprint } from './planHistoryCompare.js';
import { pgCreate, pgDelete } from './postgresSync.js';
import { engineDebts, planStimulus } from './loanEngineInput.js';

// Plan History keeps only the most recent submissions -- older entries are
// trimmed (and, on the Postgres backend, deleted server-side) past this cap.
export const PLAN_HISTORY_CAP = 20;

// Append a Plan History entry for a just-submitted "Calculate Payment Plan"
// run (issue #162). Only called from the main Calculate flow, not the
// Target Payoff Date back-calculator, so history reflects deliberate plan
// submissions rather than every exploratory calculation.
export async function recordPlanHistoryEntry(app, monthlyPayment, strategy) {
    if (!app.lastSummary) return;

    const entry = {
        id: Date.now(),
        monthlyPayment,
        strategy,
        totalInterest: app.lastSummary.totalInterest,
        monthsToPayOff: app.lastSummary.monthsToPayOff,
        payoffDate: app.lastSummary.payOffDate ? app.lastSummary.payOffDate.toISOString() : null,
        totalDebt: app.lastSummary.totalDebt,
        debts: buildPlanDebtSnapshot(app.lastWorkingDebts, app.lastPaymentPlan),
        createdAt: new Date().toISOString()
    };

    // Only a saved entry joins the history (#460); a failed save already
    // showed the sync-error banner, and the plan itself still renders.
    if (!(await pgCreate(app, 'planHistory', '/api/plan-history', entry))) return;

    const overflow = app.planHistory.length - PLAN_HISTORY_CAP;
    if (overflow > 0) {
        const trimmed = app.planHistory.splice(0, overflow);
        trimmed.forEach(t => pgDelete(app, `/api/plan-history/${t.id}`));
    }
}

// Silently restore and display the last-submitted plan on load (issue #162)
// so the user sees their previous results without re-clicking Calculate.
// Guarded by the caller to only run once per load (before any plan exists).
export function restoreLastPlan(app, { display = true } = {}) {
    if (app.lastPaymentPlan) return;
    if (!app._savedMonthlyPayment || !app._savedStrategy) return;
    const activeDebtsForRestore = app.debts.filter(d => !d.archived);
    if (!activeDebtsForRestore.length) return;

    const stimulus = planStimulus(app);

    recalculatePaymentPlan(app, {
        monthlyPayment: app._savedMonthlyPayment,
        strategy: app._savedStrategy,
        stimulus,
        onSuccess: () => {
            // #525: a boot that lands on another page keeps the computed plan
            // (Health and the debt cards read lastSummary) but defers the Plan
            // page's DOM work to its first visit (renderPageData 'strategy').
            if (!display) { app._planDisplayPending = true; return; }
            const resultsSection = document.getElementById('resultsSection');
            if (resultsSection) {
                resultsSection.classList.add('visible'); resultsSection.classList.remove('hidden');
            }
            app.displayPaymentPlan();
        },
        onError: () => { /* saved values no longer produce a valid plan (e.g. debts changed) -- leave Results hidden */ }
    });
}

// #853: what the plan on screen was worked out from, which is what committing to it
// stores, whatever has been typed into the form since.
function rememberPlanInputs(app, monthlyPayment, strategy, stimulus) {
    app._planInputs = { monthlyPayment, strategy, stimulus: Array.from(Array.isArray(stimulus) ? stimulus : []), month: todayISO().slice(0, 7) };
}

export function recalculatePaymentPlan(app, { monthlyPayment, strategy, stimulus, onSuccess, onError } = {}) {
    try {
        const activeDebts = engineDebts(app, app.debts.filter(d => !d.archived));
        const result = DebtCalculator.calculatePaymentPlan(activeDebts, monthlyPayment, strategy, stimulus);
        app.lastPaymentPlan = result.paymentPlan;
        app.lastWorkingDebts = result.workingDebts; // #312: per-debt results for Plan History
        app.lastSummary = DebtCalculator.generateSummary(result.workingDebts, result.paymentPlan);
        app._planFingerprint = computeDebtFingerprint(app.debts);
        rememberPlanInputs(app, monthlyPayment, strategy, stimulus);
        if (onSuccess) onSuccess();
    } catch (err) {
        if (onError) onError(err);
    }
}

// The ranking setting changes the avalanche order, so a plan that is already
// computed (and any loan is in it) is recalculated with its own inputs and
// redisplayed. No-op without a plan or without a 401(k) loan.
export function recalculateLoanRankedPlan(app) {
    if (!app.lastPaymentPlan) return;
    if (!app.debts.some(d => !d.archived && d.debtType === 'retirementLoan')) return;
    const paymentEl = document.getElementById('monthlyPayment');
    const strategyEl = document.getElementById('paymentStrategy');
    const monthlyPayment = parseFloat(paymentEl ? paymentEl.value : '') || app._savedMonthlyPayment;
    const strategy = (strategyEl && strategyEl.value) || app._savedStrategy;
    if (!monthlyPayment || !strategy) return;
    const stimulus = planStimulus(app);
    recalculatePaymentPlan(app, {
        monthlyPayment, strategy, stimulus,
        // The in-place page refresh that follows redisplays the new plan.
        onSuccess: () => {},
        onError: () => { /* keep the previous plan */ }
    });
}

// Nothing is left to plan: take the old plan off the screen too (#876).
function clearPaymentPlan(app) {
    app.lastPaymentPlan = null;
    app.lastSummary = null;
    app.lastWorkingDebts = null;
    app._planInputs = null;
    app._planFingerprint = null;
    app._planDisplayPending = false;
    const resultsSection = document.getElementById('resultsSection');
    if (resultsSection) {
        resultsSection.classList.add('hidden');
        resultsSection.classList.remove('visible');
    }
    const staleWarning = document.getElementById('planStaleWarning');
    if (staleWarning) staleWarning.hidden = true;
}

/**
 * Run the main payment-plan calculation from the Plan section inputs.
 * Stores results and reveals the Results panel when successful.
 */
export async function calculatePaymentPlanFromInputs(app) {
    const monthlyPayment = parseFloat(document.getElementById('monthlyPayment').value);
    const strategy = document.getElementById('paymentStrategy').value;

    if (!monthlyPayment || isNaN(monthlyPayment) || monthlyPayment <= 0) {
        await showAlertModal(t('strategy.alertInvalidPayment'));
        return;
    }

    const activeDebts = app.debts.filter(d => !d.archived);
    if (!activeDebts.length) {
        clearPaymentPlan(app);
        await showAlertModal(t('strategy.alertNoDebts'));
        return;
    }
    if (!engineDebts(app, activeDebts).length) {
        clearPaymentPlan(app);
        await showAlertModal(t('strategy.alertOnlyStatementDebts'));
        return;
    }

    const stimulus = planStimulus(app);
    recalculatePaymentPlan(app, {
        monthlyPayment, strategy, stimulus,
        onSuccess: async () => {
            const resultsSection = document.getElementById('resultsSection');
            if (resultsSection) {
                resultsSection.classList.add('visible'); resultsSection.classList.remove('hidden');
            }
            app.displayPaymentPlan();
            await recordPlanHistoryEntry(app, monthlyPayment, strategy);
            app.renderPlanHistory();
            app.saveToStorage(['monthlyPayment', 'strategy']);
        },
        onError: (err) => {
            showAlertModal(err && err.message ? err.message : t('strategy.alertCalcFailed'));
        }
    });
}

/**
 * Use binary search to find the minimum monthly payment needed to pay off all
 * interest-bearing debts by the user's chosen target date.
 */
export function calculateRequiredPayment(app) {
    const resultEl = document.getElementById('targetPayoffResult');

    if (!resultEl) {
        console.error('targetPayoffResult element not found!');
        return;
    }

    const dateVal = document.getElementById('targetPayoffDate').value;
    const strategy = document.getElementById('targetPayoffStrategy').value;
    const monthlyPayment = parseFloat(document.getElementById('monthlyPayment').value) || 0;
    const activeDebts = engineDebts(app, app.debts.filter(d => !d.archived));

    // If no date provided, just calculate plan with current payment and show results
    if (!dateVal) {
        if (activeDebts.filter(d => d.debtType !== 'fixedAmount').length === 0) {
            resultEl.innerHTML = `<div class="target-result target-result--error"><div class="target-result-headline">${escapeHtml(t('strategy.noInterestDebts'))}</div></div>`;
            return;
        }

        try {
            const r = DebtCalculator.calculatePaymentPlan(activeDebts, monthlyPayment, strategy, 0);
            const summary = DebtCalculator.generateSummary(r.workingDebts, r.paymentPlan);

            // Store for the full plan display
            app.lastPaymentPlan = r.paymentPlan;
            app.lastWorkingDebts = r.workingDebts;
            app.lastSummary = summary;
            app._planFingerprint = computeDebtFingerprint(app.debts);
            rememberPlanInputs(app, monthlyPayment, strategy, 0);

            const actualMonths = r.paymentPlan.length;
            const payoffDateStr = summary ? formatLongDate(summary.payOffDate) : '—';
            const interestStr = summary ? formatCurrency(summary.totalInterest) : '—';

            resultEl.innerHTML = `<div class="target-result">
                <div class="target-result-headline">✅ ${escapeHtml(t('strategy.title'))}</div>
                <span class="target-result-payment">${formatCurrency(monthlyPayment)}<span class="result-payment"> ${escapeHtml(t('strategy.perMonth'))}</span></span>
                <div class="target-result-meta">
                    <span>📅 ${escapeHtml(t('strategy.payoffBy', { date: payoffDateStr }))}</span>
                    <span>⏱ ${escapeHtml(plural('strategy.months', actualMonths))}</span>
                    <span>💸 ${escapeHtml(t('strategy.totalInterestIs', { amount: interestStr }))}</span>
                </div>
            </div>`;

            // Display the full payment plan tabs and switch to the Plan page
            app.displayPaymentPlan();
            app.switchPage('strategy');
        } catch (e) {
            console.error('calculateRequiredPayment: ERROR', e);
            resultEl.innerHTML = `<div class="target-result target-result--error"><div class="target-result-headline">${escapeHtml(t('strategy.errorCalculating', { message: e && e.message ? e.message : String(e) }))}</div></div>`;
        }
        return;
    }

    const targetDate = new Date(dateVal + 'T12:00:00');
    const today = new Date();
    if (targetDate <= today) {
        resultEl.innerHTML = `<div class="target-result target-result--error"><div class="target-result-headline">${escapeHtml(t('strategy.targetFuture'))}</div></div>`;
        return;
    }

    if (activeDebts.filter(d => d.debtType !== 'fixedAmount').length === 0) {
        console.warn('No interest-bearing debts found');
        resultEl.innerHTML = `<div class="target-result target-result--error"><div class="target-result-headline">${escapeHtml(t('strategy.noInterestDebts'))}</div></div>`;
        return;
    }

    // How many months until target date?
    const targetMonths = (targetDate.getFullYear() - today.getFullYear()) * 12
        + (targetDate.getMonth() - today.getMonth());

    if (targetMonths < 1) {
        resultEl.innerHTML = `<div class="target-result target-result--error"><div class="target-result-headline">${escapeHtml(t('strategy.targetOneMonth'))}</div></div>`;
        return;
    }

    // Minimum required payment (sum of minimums)
    // activeDebts already carries each 401(k) loan's monthly minimum.
    const totalMinimum = activeDebts.reduce((s, d) => s + (d.minimumPayment || 0), 0);

    // Binary search: find the smallest payment that pays off all debts within targetMonths
    let lo = totalMinimum;
    let hi = activeDebts.reduce((s, d) => s + (d.accountBalance || 0), 0) * 2 + 10000;
    let found = null;

    for (let iter = 0; iter < 60; iter++) {
        const mid = (lo + hi) / 2;
        try {
            const r = DebtCalculator.calculatePaymentPlan(activeDebts, mid, strategy, 0);
            if (r.paymentPlan.length <= targetMonths) {
                found = mid;
                hi = mid;
            } else {
                lo = mid;
            }
        } catch (e) {
            lo = mid;
        }
    }

    if (!found) {
        resultEl.innerHTML = `<div class="target-result target-result--error">
            <div class="target-result-headline">❌ ${escapeHtml(t('strategy.unableToCalculate'))}</div>
            <p class="margin-bottom-6">${escapeHtml(t('strategy.targetUnreachable'))}</p>
        </div>`;
        return;
    }

    // Round up to nearest dollar for a clean "safe" number
    const requiredPayment = Math.ceil(found);

    // Run once more at the clean number to get summary stats
    let summary;
    let actualMonths;
    try {
        const r = DebtCalculator.calculatePaymentPlan(activeDebts, requiredPayment, strategy, 0);
        summary = DebtCalculator.generateSummary(r.workingDebts, r.paymentPlan);
        actualMonths = r.paymentPlan.length;
    } catch (e) {
        summary = null;
        actualMonths = targetMonths;
    }

    const currentPayment = parseFloat(document.getElementById('monthlyPayment').value) || 0;
    const extraNeeded = requiredPayment - currentPayment;
    const isHigher = requiredPayment > currentPayment + 0.5;
    const panelClass = isHigher ? 'target-result--warn' : 'target-result';
    const headline = isHigher
        ? `⚠️ ${escapeHtml(t('strategy.needMore', { amount: formatCurrency(extraNeeded) }))}`
        : `✅ ${escapeHtml(t('strategy.currentCovers'))}`;

    // Fallback formats the parsed target date, never the raw <input> text
    // (CodeQL js/xss-through-dom, #380), and is escaped like any other value.
    const payoffDateStr = formatLongDate(summary ? summary.payOffDate : targetDate);
    const interestStr = summary ? formatCurrency(summary.totalInterest) : '—';

    resultEl.innerHTML = `<div class="target-result ${panelClass}">
        <div class="target-result-headline">${headline}</div>
        <span class="target-result-payment">${formatCurrency(requiredPayment)}<span class="result-payment"> ${escapeHtml(t('strategy.perMonth'))}</span></span>
        <div class="target-result-meta">
            <span>📅 ${escapeHtml(t('strategy.payoffBy', { date: payoffDateStr }))}</span>
            <span>⏱ ${escapeHtml(plural('strategy.months', actualMonths))}</span>
            <span>💸 ${escapeHtml(t('strategy.totalInterestIs', { amount: interestStr }))}</span>
        </div>
        ${isHigher ? `<div class="target-result-action">
            <button class="btn btn-primary btn-small" id="applyTargetPayment">${escapeHtml(t('strategy.useAmount'))} ↗</button>
        </div>` : ''}
    </div>`;

    if (isHigher) {
        document.getElementById('applyTargetPayment').addEventListener('click', () => {
            document.getElementById('monthlyPayment').value = requiredPayment;
            document.getElementById('paymentStrategy').value = strategy;
            app.saveToStorage(['monthlyPayment', 'strategy']);

            // Recalculate and display the full plan
            recalculatePaymentPlan(app, {
                monthlyPayment: requiredPayment, strategy, stimulus: 0,
                onSuccess: () => {
                    app.displayPaymentPlan();
                    app.switchPage('strategy');
                },
                onError: (err) => console.error('Error recalculating plan:', err)
            });
        });
    }
}
