// Bonus advisor: compares putting a one-time bonus toward debt payoff
// (cash flow) vs. leaving it to grow in a savings account (long-term
// savings). Reuses the existing debt payoff engine and account-interest
// helper rather than introducing new calculation logic.

import { dailyCompoundInterest, formatCurrency, escapeHtml, sanitizeFiniteNumber } from './utils.js';
import { showAlertModal } from './ui.js';
import { t } from './i18n.js';
import { LOAN_BASIS_LABEL_KEYS } from './retirementLoan.js';
import { engineDebts, totalMinimumPayment } from './loanEngineInput.js';

/**
 * Pure calculation — no DOM/app access.
 * @param {object} params
 * @param {number} params.bonusAmount
 * @param {object[]} params.debts
 * @param {number} params.monthlyPayment
 * @param {string} params.strategy
 * @param {number} params.accountRate - annual APY percent, 0 if none available
 * @param {string} [params.eliminationFilter] - '' (any), 'interestBearing', or
 *   'noInterest' — narrows which debts the "Pay Off Debts Now" plan considers.
 * @returns {{ cashFlow: object, savings: object }}
 */
export function calculateBonusAdvice({ bonusAmount, debts, monthlyPayment, strategy, accountRate, eliminationFilter }) {
    return {
        cashFlow: calculateCashFlowAdvice(bonusAmount, debts, monthlyPayment, strategy, eliminationFilter),
        savings: calculateSavingsAdvice(bonusAmount, accountRate)
    };
}

function calculateCashFlowAdvice(bonusAmount, debts, monthlyPayment, strategy, eliminationFilter) {
    const hasDebts = Array.isArray(debts) && debts.length > 0;
    const hasInterestBearingDebt = hasDebts && debts.some(d => d.debtType !== 'fixedAmount');

    if (!hasDebts) {
        return { applicable: false, reason: t('bonusAdvisor.reasonNoDebt') };
    }
    if (!hasInterestBearingDebt) {
        return { applicable: false, reason: t('bonusAdvisor.reasonAllFixed') };
    }
    if (!(bonusAmount > 0)) {
        return { applicable: false, reason: t('bonusAdvisor.reasonEnterAmount') };
    }

    try {
        const baseline = DebtCalculator.calculatePaymentPlan(debts, monthlyPayment, strategy, 0);
        const withBonus = DebtCalculator.calculatePaymentPlan(debts, monthlyPayment, strategy, [bonusAmount]);
        const baselineSummary = DebtCalculator.generateSummary(baseline.workingDebts, baseline.paymentPlan);
        const withBonusSummary = DebtCalculator.generateSummary(withBonus.workingDebts, withBonus.paymentPlan);

        const interestSaved = Math.max(0, parseFloat((baselineSummary.totalInterest - withBonusSummary.totalInterest).toFixed(2)));
        const monthsSaved = Math.max(0, baseline.paymentPlan.length - withBonus.paymentPlan.length);

        let freedMonthly = 0;
        for (const debt of withBonus.workingDebts) {
            const baselineDebt = baseline.workingDebts.find(d => d.id === debt.id);
            if (baselineDebt && debt.paidOffMonth && baselineDebt.paidOffMonth
                && debt.paidOffMonth < baselineDebt.paidOffMonth) {
                freedMonthly += debt.minimumPayment || 0;
            }
        }

        return {
            applicable: true,
            interestSaved,
            monthsSaved,
            freedMonthly: parseFloat(freedMonthly.toFixed(2)),
            eliminationPlan: calculateEliminationPlan(bonusAmount, debts, eliminationFilter)
        };
    } catch (err) {
        return { applicable: false, reason: t('bonusAdvisor.reasonUnable') };
    }
}

/**
 * "Pay off debts now" pass: greedily eliminate interest-bearing debts
 * smallest-balance-first with the bonus, then apply whatever's left as
 * extra principal to the highest-interest-rate debt still standing.
 * Deliberately not the interest-optimal use of the money (that's
 * calculateCashFlowAdvice's avalanche/snowball-strategy result above) — this
 * answers "how much can I stop paying every month, right now."
 * @param {string} [interestFilter] - '' (any), 'interestBearing' (rate > 0
 *   only), or 'noInterest' (rate === 0 only, e.g. a 0%-promo card) — narrows
 *   the candidate pool before the smallest-balance-first elimination pass.
 */
function calculateEliminationPlan(bonusAmount, debts, interestFilter) {
    // A 401(k) loan arrives with a `rankingRate` (see loanEngineInput.js); it
    // decides the filter and the leftover target. Interest actually paid
    // still uses the stated rate.
    const rankOf = d => (Number.isFinite(d.rankingRate) ? d.rankingRate : (d.interestRate || 0));
    let candidates = debts.filter(d => d.debtType !== 'fixedAmount');
    if (interestFilter === 'interestBearing') {
        candidates = candidates.filter(d => rankOf(d) > 0);
    } else if (interestFilter === 'noInterest') {
        candidates = candidates.filter(d => !(rankOf(d) > 0));
    }

    if (candidates.length === 0) {
        return {
            noCandidates: true,
            eliminatedDebts: [],
            remainderApplied: 0,
            remainderTargetName: null,
            remainderTargetBasis: null,
            monthlyInterestReduction: 0,
            freedMonthly: 0
        };
    }

    candidates = candidates.slice().sort((a, b) => (a.accountBalance || 0) - (b.accountBalance || 0));

    let remaining = bonusAmount;
    const eliminatedDebts = [];
    const surviving = [];
    for (const debt of candidates) {
        const balance = debt.accountBalance || 0;
        if (remaining >= balance) {
            remaining -= balance;
            eliminatedDebts.push({ name: debt.name, minimumPayment: debt.minimumPayment || 0 });
        } else {
            surviving.push(debt);
        }
    }

    const remainderApplied = parseFloat(remaining.toFixed(2));
    const remainderTarget = surviving.length > 0
        ? surviving.reduce((best, d) => rankOf(d) > rankOf(best) ? d : best)
        : null;

    const monthlyInterestReduction = remainderTarget
        ? parseFloat((remainderApplied * ((remainderTarget.interestRate || 0) / 100 / 12)).toFixed(2))
        : 0;

    const eliminatedMinPayments = eliminatedDebts.reduce((s, d) => s + d.minimumPayment, 0);

    return {
        eliminatedDebts,
        remainderApplied: remainderTarget ? remainderApplied : 0,
        remainderTargetName: remainderTarget ? remainderTarget.name : null,
        remainderTargetBasis: remainderTarget && remainderTarget.debtType === 'retirementLoan'
            ? (remainderTarget.rankingBasis || 'stated') : null,
        monthlyInterestReduction,
        freedMonthly: parseFloat((eliminatedMinPayments + monthlyInterestReduction).toFixed(2))
    };
}

function calculateSavingsAdvice(bonusAmount, accountRate) {
    const rate = accountRate > 0 ? accountRate : 0;
    return {
        applicable: true,
        rate,
        growth1yr: parseFloat(dailyCompoundInterest(bonusAmount || 0, rate, 365).toFixed(2)),
        growth5yr: parseFloat(dailyCompoundInterest(bonusAmount || 0, rate, 365 * 5).toFixed(2))
    };
}

/**
 * Read the live bonus form + Plan page settings, compute advice, and render
 * the result panel. DOM-input-driven entry point, called from the "What
 * should I do with this?" button in the bonus form.
 */
export async function showBonusAdvice(app) {
    const resultEl = document.getElementById('bonusAdviceResult');
    if (!resultEl) return;

    const rawAmount = document.getElementById('bonusAmount')?.value;
    const bonusAmount = sanitizeFiniteNumber(rawAmount, NaN, { min: 0.01 });
    if (!rawAmount || isNaN(Number(rawAmount)) || Number(rawAmount) <= 0) {
        await showAlertModal(t('bonusAdvisor.errAmount'));
        return;
    }

    const accountId = parseInt(document.getElementById('bonusAccount')?.value) || null;
    const advice = calculateBonusAdvice({
        bonusAmount,
        debts: engineDebts(app, app.debts || []),
        monthlyPayment: getConfiguredMonthlyPayment(app),
        strategy: document.getElementById('paymentStrategy')?.value || 'avalanche',
        accountRate: getAccountRate(app, accountId),
        eliminationFilter: document.getElementById('bonusAdviceInterestFilter')?.value || ''
    });

    resultEl.innerHTML = renderAdviceHtml(advice);
}

function getConfiguredMonthlyPayment(app) {
    const totalMinimum = totalMinimumPayment(app);
    const configured = parseFloat(document.getElementById('monthlyPayment')?.value);
    return (configured && configured >= totalMinimum) ? configured : totalMinimum;
}

function getAccountRate(app, accountId) {
    const accounts = app.accounts || [];
    if (accountId) {
        const linked = accounts.find(a => a.id === accountId);
        if (linked && linked.interestRate > 0) return linked.interestRate;
    }
    return accounts.reduce((max, a) => Math.max(max, a.interestRate || 0), 0);
}

function renderEliminationPlanHtml(plan) {
    if (plan.noCandidates) {
        return `
        <div class="bonus-advice-subsection">
            <h6 class="bonus-advice-subtitle">🎯 ${t('bonusAdvisor.payOffTitle')}</h6>
            <div class="bonus-advice-stat">${t('bonusAdvisor.noMatch')}</div>
        </div>`;
    }

    const eliminatedNames = plan.eliminatedDebts.map(d => escapeHtml(d.name));
    const eliminatedLine = eliminatedNames.length > 0
        ? `<div class="bonus-advice-stat">✅ ${t('bonusAdvisor.eliminates', { names: eliminatedNames.join(', ') })}</div>`
        : `<div class="bonus-advice-stat">${t('bonusAdvisor.noneEliminated')}</div>`;

    const remainderLine = plan.remainderTargetName
        ? `<div class="bonus-advice-stat">${t('bonusAdvisor.remainder', { amount: formatCurrency(plan.remainderApplied), name: escapeHtml(plan.remainderTargetName), reduction: formatCurrency(plan.monthlyInterestReduction) })}</div>`
        : '';
    const basisKey = LOAN_BASIS_LABEL_KEYS[plan.remainderTargetBasis];
    const basisLine = basisKey
        ? `<div class="bonus-advice-stat bonus-advice-basis">${escapeHtml(t(basisKey))}</div>`
        : '';

    return `
        <div class="bonus-advice-subsection">
            <h6 class="bonus-advice-subtitle">🎯 ${t('bonusAdvisor.payOffTitle')}</h6>
            ${eliminatedLine}
            ${remainderLine}
            ${basisLine}
            <div class="bonus-advice-stat"><strong>${t('bonusAdvisor.perMonth', { amount: formatCurrency(plan.freedMonthly) })}</strong> ${t('bonusAdvisor.freedUp')}</div>
        </div>`;
}

function renderAdviceHtml(advice) {
    const cf = advice.cashFlow;
    const sv = advice.savings;

    const cashFlowBody = cf.applicable
        ? `<div class="bonus-advice-stat"><strong>${formatCurrency(cf.interestSaved)}</strong> ${t('bonusAdvisor.interestSaved')}</div>
           <div class="bonus-advice-stat">${cf.monthsSaved === 1 ? t('bonusAdvisor.monthOne') : t('bonusAdvisor.monthsMany', { count: cf.monthsSaved })}</div>
           <div class="bonus-advice-stat">${t('bonusAdvisor.freedSooner', { amount: formatCurrency(cf.freedMonthly) })}</div>
           ${renderEliminationPlanHtml(cf.eliminationPlan)}`
        : `<div class="bonus-advice-na">${t('bonusAdvisor.naPrefix', { reason: escapeHtml(cf.reason) })}</div>`;

    const savingsBody = sv.rate > 0
        ? `<div class="bonus-advice-stat">${t('bonusAdvisor.growth1', { amount: formatCurrency(sv.growth1yr) })}</div>
           <div class="bonus-advice-stat">${t('bonusAdvisor.growth5', { amount: formatCurrency(sv.growth5yr) })}</div>
           <div class="bonus-advice-stat">${t('bonusAdvisor.atApy', { rate: sv.rate.toFixed(2) })}</div>`
        : `<div class="bonus-advice-na">${t('bonusAdvisor.noRateAccount')}</div>`;

    return `
        <div class="bonus-advice">
            <div class="bonus-advice-card">
                <h5 class="bonus-advice-title">💳 ${t('bonusAdvisor.cashFlowTitle')}</h5>
                ${cashFlowBody}
            </div>
            <div class="bonus-advice-card">
                <h5 class="bonus-advice-title">🏦 ${t('bonusAdvisor.savingsTitle')}</h5>
                ${savingsBody}
            </div>
        </div>`;
}
