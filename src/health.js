import { getDebtRateOn } from './promoApr.js';
import { engineDebts, engineRequiredPayment, totalMinimumPayment, totalPlannedPayment } from './loanEngineInput.js';
import { isStatementPaid, computeStatementHint } from './debtPayoffSchedule.js';
import { computeMonthlyIncomeForMonth, computeSavingsRate, formatShortDate, formatMonthYear, formatCurrency, formatCurrencyAxis, getCurrencyAffix, escapeHtml, renderChartDataTable, todayISO, isIncomeEnded } from './utils.js';
import { getCurrentAmount } from './amountSchedule.js';
import { ledgerBalanceState, surplusWindowFromLedger } from './ledgerStateCore.js';
import { t, plural, getIntlLocale, ensurePageStrings } from './i18n.js';
import { getLedgerTransactions } from './ledgerTransactions.js';
import { computeRecurringCashFlowForMonth } from './recurringCashFlow.js';
import {
    getSetting, setSetting, SURPLUS_ACCOUNT_ID, SURPLUS_WINDOW_DAYS, SURPLUS_CUSHION_PCT,
    HOUSING_COST_OVERRIDE, budgetThresholdKey, getFireMultiplier, computeFireNumber, FIRE_MULTIPLIER, FIRE_MULTIPLIER_MAX
} from './settings.js';
import { withProjectionCache } from './projectionCache.js';
import { getResolvedModule, loadRetirementIncomeCore } from './lazyModules.js';
import { INFLATION_RATE } from './settingsSchema.js';
import { computeNetWorthAssetsDetail, computeLinkedBalanceOfHeld, assetEquity } from './netWorthCore.js';
import { focusSoon } from './overlayFocus.js';

// Persists allocation slider position across renderSurplusSection re-renders (0–100 = % to debt).
let _surplusDebtPct = 100;

const STALE_PLAN_DAYS = 30;

/**
 * #383: Returns { daysSince } if the most recently-touched active debt/income
 * record is STALE_PLAN_DAYS+ old, or null if there's no timestamp data yet
 * (legacy records never edited since updatedAt tracking shipped) or nothing is stale.
 */
function getDataStaleness(app) {
    const timestamps = [
        ...(app.debts || []).filter(d => !d.archived).map(d => d.updatedAt),
        ...(app.incomes || []).map(i => i.updatedAt)
    ].filter(Boolean);
    if (timestamps.length === 0) return null;

    const mostRecent = timestamps.reduce((latest, ts) => (ts > latest ? ts : latest));
    const daysSince = Math.floor((Date.now() - new Date(`${mostRecent}T00:00:00`).getTime()) / (24 * 60 * 60 * 1000));
    return daysSince >= STALE_PLAN_DAYS ? { daysSince } : null;
}

function dtiStatus(ratio) {
    if (ratio < 0.28) return { cls: 'health-status--green', label: t('health.status.healthy') };
    if (ratio < 0.40) return { cls: 'health-status--yellow', label: t('health.status.moderate') };
    return { cls: 'health-status--red', label: t('health.status.highRisk') };
}

// #253: mortgage-lender DTI models, shown alongside Consumer DTI on the same
// card. Exported (#249) so the Savings > Home Purchase affordability
// calculator uses the exact same lender thresholds, rather than duplicating
// the 28%/36%/43%/50% magic numbers in a second module.
export function mortgageFrontEndStatus(ratio) {
    if (ratio < 0.28) return { cls: 'health-status--green', label: t('health.status.healthy') };
    if (ratio < 0.36) return { cls: 'health-status--yellow', label: t('health.status.moderate') };
    return { cls: 'health-status--red', label: t('health.status.highRisk') };
}

export function mortgageBackEndStatus(ratio) {
    if (ratio < 0.43) return { cls: 'health-status--green', label: t('health.status.healthy') };
    if (ratio < 0.50) return { cls: 'health-status--yellow', label: t('health.status.moderate') };
    return { cls: 'health-status--red', label: t('health.status.highRisk') };
}

// Exported (#303) so the Savings page's rate summary panel uses the exact
// same green/yellow/red thresholds as this card, rather than a second set
// of magic numbers.
export function savingsStatus(ratio) {
    if (ratio >= 0.20) return { cls: 'health-status--green', label: t('health.status.strong') };
    if (ratio >= 0.10) return { cls: 'health-status--yellow', label: t('health.status.moderate') };
    return { cls: 'health-status--red', label: t('health.status.low') };
}

function emergencyStatus(months) {
    if (months >= 6) return { cls: 'health-status--green', label: t('health.status.efExcellent') };
    if (months >= 3) return { cls: 'health-status--green', label: t('health.status.efGood') };
    if (months >= 1) return { cls: 'health-status--yellow', label: t('health.status.efBuilding') };
    return { cls: 'health-status--red', label: t('health.status.efCritical') };
}

function timelineStatus(months) {
    if (months <= 24) return { cls: 'health-status--green', label: t('health.status.onTrack') };
    if (months <= 60) return { cls: 'health-status--yellow', label: t('health.status.longJourney') };
    return { cls: 'health-status--red', label: t('health.status.extended') };
}

function cashFlowStatus(net) {
    if (net > 0) return { cls: 'health-status--green', label: t('health.status.surplus') };
    if (net === 0) return { cls: 'health-status--yellow', label: t('health.status.breakEven') };
    return { cls: 'health-status--red', label: t('health.status.deficit') };
}

const HOUSING_CATEGORY_RE = /rent|mortgage|housing/i;

// #250: default healthy/warn thresholds (as fractions) used when a category
// has no persisted override. Also what the threshold modal's "Reset to
// Defaults" button restores.
function defaultCategoryThresholds(category) {
    return HOUSING_CATEGORY_RE.test(category)
        ? { healthy: 0.28, warn: 0.36 }
        : { healthy: 0.10, warn: 0.15 };
}

// #250: reads persisted per-category thresholds (set via the budget
// thresholds modal), falling back to the hardcoded defaults above.
function getCategoryThresholds(app, category) {
    const defaults = defaultCategoryThresholds(category);
    const healthyPct = getSetting(app, budgetThresholdKey(category, 'healthy'), null);
    const warnPct = getSetting(app, budgetThresholdKey(category, 'warn'), null);
    return {
        healthy: typeof healthyPct === 'number' ? healthyPct / 100 : defaults.healthy,
        warn: typeof warnPct === 'number' ? warnPct / 100 : defaults.warn,
    };
}

function budgetCategoryStatusCls(app, pct, category) {
    const { healthy, warn } = getCategoryThresholds(app, category);
    if (pct < healthy) return 'health-status--green';
    if (pct < warn) return 'health-status--yellow';
    return 'health-status--red';
}

function statusFillCls(statusCls) {
    if (statusCls === 'health-status--green') return 'health-fill--green';
    if (statusCls === 'health-status--yellow') return 'health-fill--yellow';
    if (statusCls === 'health-status--orange') return 'util-fill--orange';
    return 'health-fill--red';
}

function creditUtilizationStatus(pct) {
    if (pct <= 10) return { cls: 'health-status--green',  label: 'Good' };
    if (pct <= 30) return { cls: 'health-status--yellow', label: 'Fair' };
    if (pct <= 50) return { cls: 'health-status--orange', label: 'High' };
    return { cls: 'health-status--red', label: pct >= 100 ? 'Maxed' : 'Critical' };
}

// #873: what to pay before a card's statement closes, as one or two sentences
// (plain text). Also used by the debt card, so both pages say the same thing.
export function statementHintText(hint) {
    const text = hint.status === 'pay'
        ? t('debts.statementPay', { amount: formatCurrency(hint.amount), date: formatShortDate(hint.closeISO) })
        : hint.balanceFrom
            // An old balance: several payments are assumed and newer purchases unknown (#876).
            ? t('debts.statementCoveredSince', { date: formatShortDate(hint.balanceFrom) })
            : t('debts.statementCovered');
    return hint.status === 'pay' && hint.balanceFrom ? `${text} ${t('debts.statementBalanceFrom', { date: formatShortDate(hint.balanceFrom) })}` : text;
}

// #281: per-card credit utilization breakdown, shown behind a disclosure
// toggle on the Credit Utilization card (both when the aggregate has data
// and when it's in its empty state — a card with no limit set still gets
// its own row rather than vanishing along with the aggregate figure).
function renderCardUtilBreakdownHtml(cardRows) {
    if (cardRows.length === 0) return '';
    return `
        <button class="health-card-util-toggle" id="healthCardUtilToggle" aria-expanded="false" aria-controls="healthCardUtilDetail">
            &#x25BC; Show per-card breakdown (${cardRows.length})
        </button>
        <div id="healthCardUtilDetail" class="health-card-util-detail" hidden>
            ${cardRows.map(c => `
                <div class="health-card-util-row">
                    <div class="health-card-util-hd">
                        <span class="health-card-util-name">${escapeHtml(c.name)}</span>
                        ${c.hasLimit
                            ? `<span class="health-badge health-badge--sm ${c.st.cls}">${c.pct}%</span>`
                            : `<span class="health-card-util-nolimit">No limit set</span>`}
                    </div>
                    ${c.hasLimit ? `
                        <div class="progress-bar health-compact-bar">
                            <div class="progress-fill ${statusFillCls(c.st.cls)}" data-progress-width="${Math.min(c.pct, 100)}"></div>
                        </div>
                        <div class="health-card-util-detail-line">${formatCurrency(c.balance)} of ${formatCurrency(c.limit)}</div>
                        ${c.hint ? `<div class="health-card-util-detail-line">${escapeHtml(statementHintText(c.hint))}</div>` : ''}
                    ` : `<div class="health-card-util-detail-line">${formatCurrency(c.balance)} balance</div>`}
                </div>`).join('')}
        </div>`;
}

// #337: "What affects your credit?" explainer at the foot of the Credit
// Utilization card. Education only -- the app has no bureau data, so it never
// shows a score, a score-like gauge, or a point estimate. Statuses are drawn
// only from data the app already has: aggregate utilization, the oldest
// debtStartDate, and the revolving/installment split of interest-bearing debts
// (a card with a credit limit counts as revolving, any other non-fixed-amount
// debt as installment). Payment history and new credit stay generic.
function renderCreditFactorsHtml({ hasUtilData, rawUtilPct, debts }) {
    const interestBearing = (debts || []).filter(d => !d.archived && d.debtType !== 'fixedAmount');
    const revolving = interestBearing.filter(d => d.creditLimit != null && d.creditLimit > 0).length;
    const installment = interestBearing.length - revolving;
    const startDates = interestBearing
        .map(d => d.debtStartDate)
        .filter(s => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s))
        .sort();

    const utilStatus = !hasUtilData ? t('health.creditUtilStatusNone')
        : rawUtilPct > 30 ? t('health.creditUtilStatusHigh', { pct: rawUtilPct })
        : t('health.creditUtilStatusOk', { pct: rawUtilPct });
    const ageStatus = startDates.length > 0
        ? t('health.creditAgeStatus', { date: escapeHtml(formatMonthYear(startDates[0])) })
        : t('health.creditAgeStatusNone');
    const mixStatus = interestBearing.length > 0
        ? t('health.creditMixStatus', { revolving, installment })
        : t('health.creditMixStatusNone');

    const factors = [
        { key: 'util', title: 'creditFactorUtilTitle', desc: 'creditFactorUtilDesc', status: utilStatus },
        { key: 'payment', title: 'creditFactorPaymentTitle', desc: 'creditFactorPaymentDesc', status: t('health.creditPaymentStatus') },
        { key: 'age', title: 'creditFactorAgeTitle', desc: 'creditFactorAgeDesc', status: ageStatus },
        { key: 'mix', title: 'creditFactorMixTitle', desc: 'creditFactorMixDesc', status: mixStatus },
        { key: 'new', title: 'creditFactorNewTitle', desc: 'creditFactorNewDesc', status: t('health.creditNewStatus') }
    ];
    return `
        <details class="health-credit-factors" id="healthCreditFactors">
            <summary class="health-credit-factors-summary">${t('health.creditFactorsSummary')}</summary>
            <div class="health-credit-factors-body">
                <p class="health-credit-factors-intro">${t('health.creditFactorsIntro')}</p>
                <ul class="health-credit-factors-list">
                    ${factors.map(f => `
                        <li class="health-credit-factor" data-credit-factor="${f.key}">
                            <span class="health-credit-factor-title">${t('health.' + f.title)}</span>
                            <span class="health-credit-factor-desc">${t('health.' + f.desc)}</span>
                            <span class="health-credit-factor-status">${f.status}</span>
                        </li>`).join('')}
                </ul>
                <a class="health-link health-credit-report-link" id="healthCreditReportLink" href="https://www.annualcreditreport.com" target="_blank" rel="noopener noreferrer">${t('health.creditReportLink')} <span class="sr-only">${t('health.creditReportLinkNewTab')}</span></a>
                <p class="health-credit-factors-disclaimer">${t('health.creditFactorsDisclaimer')}</p>
            </div>
        </details>`;
}

function surplusStatus(surplus) {
    if (surplus > 0)  return { cls: 'health-status--green',  label: 'Surplus' };
    if (surplus === 0) return { cls: 'health-status--yellow', label: 'Break-even' };
    return { cls: 'health-status--red', label: 'Deficit' };
}

function interestBurdenStatus(ratio) {
    if (ratio <= 0.05) return { cls: 'health-status--green',  label: 'Low' };
    if (ratio <= 0.10) return { cls: 'health-status--yellow', label: 'Moderate' };
    return { cls: 'health-status--red', label: 'High' };
}

function debtToAssetStatus(ratio) {
    if (ratio < 0.5) return { cls: 'health-status--green',  label: t('health.status.healthy') };
    if (ratio < 1.0) return { cls: 'health-status--yellow', label: t('health.status.moderate') };
    return { cls: 'health-status--red', label: t('health.status.highRisk') };
}

function severityScore(cls) {
    if (cls === 'health-status--red') return 2;
    if (cls === 'health-status--orange') return 1.5;
    if (cls === 'health-status--yellow') return 1;
    return 0;
}

/**
 * #254: Builds up to 3 ranked recommendations (red > orange > yellow, then
 * insertion order) from the metric statuses already computed for the metric
 * cards. Purely declarative — no new calculation logic, just a lookup/format
 * over existing status results.
 */
function buildRecommendations(data) {
    const {
        dtiSt, dtiPct, highestAprDebt,
        savingsSt, savingsPct,
        efWorst,
        hasDebts, debtTimeline, timelineSt, timelineMonths,
        cashFlowSt, net,
        hasUtilData, utilSt, rawUtilPct, homeLtv
    } = data;

    const candidates = [];
    if (homeLtv) candidates.push(homeLtv);

    if (dtiSt.cls !== 'health-status--green') {
        candidates.push({
            metric: 'Debt-to-Income Ratio',
            value: `${dtiPct.toFixed(1)}%`,
            text: highestAprDebt
                ? `Your DTI is ${dtiPct.toFixed(1)}% — paying off ${highestAprDebt.name} (${highestAprDebt.interestRate.toFixed(1)}% APR) first would cut your highest-cost debt payments fastest.`
                : `Your DTI is ${dtiPct.toFixed(1)}% — reducing monthly debt payments relative to income would bring this down.`,
            actionLabel: 'Go to Plan page',
            actionPage: 'strategy',
            severity: severityScore(dtiSt.cls)
        });
    }

    if (savingsSt.cls !== 'health-status--green') {
        candidates.push({
            metric: 'Savings Rate',
            value: `${savingsPct.toFixed(1)}%`,
            text: `You're saving ${savingsPct.toFixed(1)}% of your income — aim for at least 20% to build a healthy cushion.`,
            actionLabel: 'Add to Savings',
            actionPage: 'savings',
            severity: severityScore(savingsSt.cls)
        });
    }

    if (efWorst && efWorst.cls !== 'health-status--green') {
        candidates.push({
            metric: 'Emergency Fund Coverage',
            value: `${efWorst.months.toFixed(1)} mo`,
            text: `${efWorst.fundName ? efWorst.fundName : 'Your emergency fund'} covers only ${efWorst.months.toFixed(1)} months of expenses — aim for 3-6 months of coverage.`,
            actionLabel: 'Add to Emergency Fund',
            actionPage: 'savings',
            severity: severityScore(efWorst.cls)
        });
    }

    if (hasDebts && debtTimeline && timelineSt.cls !== 'health-status--green') {
        candidates.push({
            metric: 'Debt Payoff Timeline',
            value: `${timelineMonths} mo`,
            text: `At your current pace, your debts won't be paid off for ${timelineMonths} months — increasing your monthly payment would shorten this.`,
            actionLabel: 'Go to Plan page',
            actionPage: 'strategy',
            severity: severityScore(timelineSt.cls)
        });
    }

    if (cashFlowSt.cls !== 'health-status--green') {
        candidates.push({
            metric: 'Monthly Cash Flow',
            value: formatCurrency(net),
            text: net < 0
                ? `You're spending more than you earn (${formatCurrency(net)}/mo) — review your budget to close the gap.`
                : `You're breaking even each month — review your budget to build in a surplus.`,
            actionLabel: 'Review Budget',
            actionPage: 'liabilities',
            severity: severityScore(cashFlowSt.cls)
        });
    }

    if (hasUtilData && utilSt.cls !== 'health-status--green') {
        candidates.push({
            metric: 'Credit Utilization',
            value: `${rawUtilPct}%`,
            text: `Your credit utilization is ${rawUtilPct}% — paying down card balances below 30% will help your credit health.`,
            actionLabel: 'Manage Debts',
            actionPage: 'liabilities',
            severity: severityScore(utilSt.cls)
        });
    }

    return candidates
        .sort((a, b) => b.severity - a.severity)
        .slice(0, 3);
}

// #936: the unsold home with the highest loan-to-value, when it is above 80%
// (where lenders usually charge PMI). Null otherwise.
export function homeLtvRecommendation(app, todayIso) {
    let best = null;
    for (const asset of app.assets || []) {
        if (!asset || asset.subtype !== 'home') continue;
        const { value, ltv } = assetEquity(app, asset, todayIso);
        if (value <= 0 || ltv === null || ltv <= 0.8) continue;
        if (!best || ltv > best.ltv) best = { asset, ltv };
    }
    if (!best) return null;
    const pct = String(Math.round(best.ltv * 100));
    return {
        metric: t('assets.health.metric'),
        value: `${pct}%`,
        text: t('assets.health.text', { name: best.asset.name, ltv: pct }),
        actionLabel: t('assets.health.action'),
        actionPage: 'accounts',
        severity: 1
    };
}

// #939: unreviewed subscriptions, ranked below every metric warning.
function subscriptionRecommendation(subscriptions) {
    if (!subscriptions || subscriptions.needsReviewCount <= 0) return null;
    return {
        metric: t('subs.title'),
        value: t('subs.perYear', { amount: formatCurrency(subscriptions.annualTotal) }),
        text: plural('subs.health.text', subscriptions.needsReviewCount, {
            count: subscriptions.needsReviewCount, annual: formatCurrency(subscriptions.annualTotal)
        }),
        actionLabel: t('subs.health.action'),
        actionPage: 'recurring',
        actionSubTab: 'subscriptions',
        severity: 0.5
    };
}

// #939, #940: the subscription and spending-rule insights only ever fill a
// free slot (they rank last), so they are added after Health paints and their
// modules load on demand: the first-paint module budget
// (tests/unit/firstPaintModules.test.js) stays put. One pass for both, so
// neither redraw overwrites the other.
async function addLateInsights(app, section, m) {
    const panel = section.querySelector('#healthRecommendationsPanel');
    if (!panel || m.recommendations.length >= 3) return;
    const [{ subscriptionReviewRows }, { needsRecommendation }] = await Promise.all([
        import('./subscriptionReviewCore.js'), import('./spendingRule.js'),
        ensurePageStrings() // #962: spendingRule.health.* are page strings
    ]);
    if (!panel.isConnected) return;
    // A signal for tests that wait on "no late insight" (#940).
    section.dataset.lateInsights = 'done';
    const late = [
        needsRecommendation(app),
        subscriptionRecommendation(subscriptionReviewRows(app.recurringTemplates, m.todayIso))
    ].filter(Boolean);
    if (!late.length) return;
    panel.outerHTML = renderRecommendationsPanel([...m.recommendations, ...late].slice(0, 3));
    wireHealthNavLinks(app, section.querySelector('#healthRecommendationsPanel'));
}

function recommendationSeverityCls(severity) {
    if (severity >= 2) return 'health-recommendation-item--red';
    if (severity >= 1.5) return 'health-recommendation-item--orange';
    return 'health-recommendation-item--yellow';
}

function renderRecommendationsPanel(recommendations) {
    if (recommendations.length === 0) {
        return `
        <div class="health-recommendations-panel health-recommendations-panel--healthy" id="healthRecommendationsPanel">
            <h3 class="health-recommendations-heading">Recommendations</h3>
            <p class="health-recommendations-healthy-msg">✅ All metrics healthy — keep up the great work!</p>
        </div>`;
    }

    return `
    <div class="health-recommendations-panel" id="healthRecommendationsPanel">
        <h3 class="health-recommendations-heading">Top Recommendations</h3>
        <ol class="health-recommendations-list">
            ${recommendations.map(r => `
                <li class="health-recommendation-item ${recommendationSeverityCls(r.severity)}">
                    <div class="health-recommendation-hd">
                        <span class="health-recommendation-metric">${escapeHtml(r.metric)}</span>
                        <span class="health-recommendation-value">${escapeHtml(r.value)}</span>
                    </div>
                    <p class="health-recommendation-text">${escapeHtml(r.text)}</p>
                    <a href="#" class="health-link" data-health-nav="${escapeHtml(r.actionPage)}"${r.actionSubTab ? ` data-health-subtab="${escapeHtml(r.actionSubTab)}"` : ''}>${escapeHtml(r.actionLabel)} &rarr;</a>
                </li>`).join('')}
        </ol>
    </div>`;
}

// Returns an arrow span comparing current vs previous value. higherIsBetter
// controls which direction counts as an improvement. Returns '' when the
// change is negligible (< 0.05 percentage points) to avoid spurious arrows.
function trendArrow(curr, prev, higherIsBetter, { suffix = '%', decimals = 1 } = {}) {
    if (prev === null || prev === undefined || !Number.isFinite(prev) || !Number.isFinite(curr)) return '';
    const delta = curr - prev;
    if (Math.abs(delta) < 0.05) return '';
    const improved = higherIsBetter ? delta > 0 : delta < 0;
    const dir = delta > 0 ? '▲' : '▼';
    const cls = improved ? 'health-trend--good' : 'health-trend--bad';
    const prevFormatted = `${prev.toFixed(decimals)}${suffix}`;
    return `<span class="health-trend ${cls}" title="Last month: ${prevFormatted}">${dir}</span>`;
}

// Walk windowTxs in date order and build a running-balance series plus the
// minimum balance and the date it occurs.
// `startDate` is when `startBalance` is the balance (today): a low that is just
// the current balance is reported for that day, not for the first transaction.
function computeRunningBalance(startBalance, windowTxs, startDate) {
    const sorted = [...windowTxs].sort((a, b) => a.date - b.date);
    const points = [{ date: startDate ?? sorted[0]?.date ?? new Date(), balance: startBalance }];
    let bal = startBalance;
    let minBalance = startBalance;
    let minDate = points[0].date;

    for (const tx of sorted) {
        bal += tx.amount;
        if (bal < minBalance) { minBalance = bal; minDate = tx.date; }
        const last = points[points.length - 1];
        if (last.date.getTime() === tx.date.getTime()) {
            last.balance = bal;
        } else {
            points.push({ date: tx.date, balance: bal });
        }
    }
    return { points, minBalance, minDate };
}

// Estimate how many months earlier `debt` would be paid off if `extraPayment`
// were applied as a one-time balance reduction today.
function computeMonthsSaved(debt, extraPayment) {
    if (debt.debtType === 'fixedAmount') return null;
    if (typeof DebtCalculator === 'undefined') return null;
    const bal = debt.accountBalance || 0;
    if (bal <= 0 || extraPayment <= 0) return null;
    const minPmt = Math.max(1, debt.minimumPayment || 1);
    try {
        const base = DebtCalculator.calculatePaymentPlan([{ ...debt }], minPmt, 'avalanche');
        const baseMonths = base.workingDebts[0]?.paidOffMonth ?? null;
        if (baseMonths === null) return null;
        const newBal = Math.max(0, bal - extraPayment);
        if (newBal === 0) return baseMonths;
        const accel = DebtCalculator.calculatePaymentPlan(
            [{ ...debt, accountBalance: newBal }], minPmt, 'avalanche'
        );
        const accelMonths = accel.workingDebts[0]?.paidOffMonth ?? null;
        if (accelMonths === null) return null;
        return Math.max(0, baseMonths - accelMonths);
    } catch (_) { return null; }
}

function computeSurplusAnalysis(app, accountId, windowDays, cushionPct) {
    const account = (app.accounts || []).find(a => a.id === accountId);
    if (!account) return null;

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const endDate = new Date(today.getTime() + windowDays * 24 * 60 * 60 * 1000);
    // Continue from the Ledger (docs/architecture/features.md, "Surplus Analysis"): the
    // current balance is the Ledger's balance at the end of yesterday and the upcoming
    // items carry the Ledger's real amounts (overrides, reconciliation snaps), so this card
    // never drifts from the Ledger. The stored balance is only the fallback when no Ledger
    // row precedes today.
    const { currentBalance, windowTxs } = surplusWindowFromLedger(
        getLedgerTransactions(app).filter(row => String(row.accountId) === String(accountId)),
        account.startingBalance, today, endDate
    );

    let windowIncome = 0, windowOutflow = 0;
    for (const tx of windowTxs) {
        if (tx.amount >= 0) windowIncome  += tx.amount;
        else                windowOutflow += Math.abs(tx.amount);
    }

    const netOutflow      = Math.max(0, windowOutflow - windowIncome);
    const cushionAmount   = windowOutflow * (cushionPct / 100);
    const minimumReserve  = netOutflow + cushionAmount;
    const surplus         = currentBalance - minimumReserve;

    const { points: sparkPoints, minBalance, minDate } =
        windowTxs.length > 0
            ? computeRunningBalance(currentBalance, windowTxs, today)
            : { points: [{ date: today, balance: currentBalance }, { date: endDate, balance: currentBalance }], minBalance: currentBalance, minDate: today };

    return { account, windowIncome, windowOutflow, netOutflow, cushionAmount, minimumReserve, currentBalance, surplus, windowTxs, sparkPoints, minBalance, minDate };
}

function buildSurplusRecommendations(app, surplus) {
    if (surplus <= 0) return [];
    const recs = [];
    const activeDebts = engineDebts(app, (app.debts || []).filter(d => !d.archived && debtBal(d) > 0));

    function debtBal(d) {
        return d.debtType === 'fixedAmount' ? (d.fixedAmount || 0) : (d.accountBalance || 0);
    }

    if (activeDebts.length > 0) {
        const seen = new Set();
        const strategies = [
            ['Highest interest rate', [...activeDebts].sort((a, b) => (b.apr || 0) - (a.apr || 0))[0]],
            ['Highest balance',       [...activeDebts].sort((a, b) => debtBal(b) - debtBal(a))[0]],
            ['Lowest balance (snowball)', [...activeDebts].sort((a, b) => debtBal(a) - debtBal(b))[0]],
        ];
        for (const [label, debt] of strategies) {
            if (debt && !seen.has(debt.id)) {
                seen.add(debt.id);
                const amount = Math.min(surplus, debtBal(debt));
                recs.push({
                    category: 'debt',
                    label,
                    name: debt.name,
                    extra: (debt.apr > 0) ? `${debt.apr}% APR` : '',
                    amount,
                    monthsSaved: computeMonthsSaved(debt, amount),
                });
            }
        }
    }

    const openFunds = [
        ...(app.emergencyFunds || [])
            .filter(f => (f.currentAmount || 0) < (f.targetAmount || 0))
            .map(f => ({ name: f.name || 'Emergency Fund', remaining: f.targetAmount - f.currentAmount, type: 'emergency' })),
        ...(app.sinkingFunds || [])
            .filter(f => (f.currentAmount || 0) < (f.targetAmount || 0))
            .map(f => ({ name: f.name, remaining: f.targetAmount - f.currentAmount, type: 'sinking' })),
    ];
    for (const fund of openFunds.slice(0, 2)) {
        recs.push({
            category: 'savings',
            label: fund.type === 'emergency' ? 'Emergency fund' : 'Savings goal',
            name: fund.name,
            extra: `${formatCurrency(fund.remaining)} remaining`,
            amount: Math.min(surplus, fund.remaining),
        });
    }
    return recs.filter(r => r.amount > 0);
}

function surplusLowestBalanceHtml(minBalance, minimumReserve, minDate) {
    // ── Lowest projected balance ──────────────────────────────────────────────
    // Always shown under the chart, with whether that low is fine (above the
    // minimum reserve), below the reserve, or below zero: words and an icon as
    // well as colour. The same rule as the Ledger's balance colours.
    const lowState = ledgerBalanceState(minBalance, minimumReserve); // 'ok' | 'low' | 'negative'
    const todayMidnight = new Date(); todayMidnight.setHours(0, 0, 0, 0);
    const lowIsToday = minDate instanceof Date && minDate.getTime() === todayMidnight.getTime();
    const lowDateText = lowIsToday
        ? t('health.surplusLowToday')
        : (minDate instanceof Date ? formatShortDate(minDate) : String(minDate));
    const lowStatusText = lowState === 'negative'
        ? t('health.surplusLowNegative')
        : lowState === 'low'
            ? t('health.surplusLowBelow', { reserve: formatCurrency(minimumReserve) })
            : t('health.surplusLowOk');
    const lowLineHtml = `<p class="health-surplus-low health-surplus-low--${lowState}" id="healthSurplusLow">${escapeHtml(t('health.surplusLowLine', { amount: formatCurrency(minBalance), date: lowDateText }))} ${escapeHtml(lowStatusText)}</p>`;
    return { lowState, lowLineHtml };
}

function surplusTxDetailHtml(windowTxs) {
    // ── Transaction detail toggle ─────────────────────────────────────────────
    const incomeTxs  = (windowTxs || []).filter(tx => tx.amount > 0);
    const expenseTxs = (windowTxs || []).filter(tx => tx.amount < 0);
    const txCount    = incomeTxs.length + expenseTxs.length;

    function txRow(tx) {
        const sign = tx.amount >= 0 ? '+' : '';
        const cls  = tx.amount >= 0 ? 'health-cf-income' : 'health-cf-out';
        return `<div class="health-surplus-tx-row">
            <span class="health-surplus-tx-name">${escapeHtml(tx.name || '')}</span>
            <span class="health-surplus-tx-date">${escapeHtml(tx.date instanceof Date ? formatShortDate(tx.date) : String(tx.date))}</span>
            <span class="health-surplus-tx-amt ${cls}">${sign}${escapeHtml(formatCurrency(tx.amount))}</span>
        </div>`;
    }

    const txDetailHtml = txCount === 0 ? '' : `
        <button class="health-surplus-tx-toggle" id="healthSurplusTxToggle" aria-expanded="false" aria-controls="healthSurplusTxDetail">
            &#x25BC; Show projected transactions (${txCount})
        </button>
        <div id="healthSurplusTxDetail" class="health-surplus-tx-detail" hidden>
            ${incomeTxs.length > 0 ? `
                <div class="health-surplus-tx-group-label">Income (${incomeTxs.length})</div>
                ${incomeTxs.map(txRow).join('')}
            ` : ''}
            ${expenseTxs.length > 0 ? `
                <div class="health-surplus-tx-group-label health-surplus-tx-group-label--spaced">Expenses (${expenseTxs.length})</div>
                ${expenseTxs.map(txRow).join('')}
            ` : ''}
        </div>`;
    return { txDetailHtml, txCount };
}

function surplusAllocSliderHtml(showAllocSlider) {
    // ── Allocation slider (only when both categories present) ─────────────────
    return showAllocSlider ? `
        <div class="health-surplus-alloc-row">
            <span class="health-surplus-alloc-label">
                Allocation &mdash; Debt: <strong id="healthSurplusAllocDebt">${_surplusDebtPct}%</strong>
                &nbsp;/&nbsp; Savings: <strong id="healthSurplusAllocSave">${100 - _surplusDebtPct}%</strong>
            </span>
            <input type="range" class="health-surplus-alloc-slider" id="healthSurplusAllocSlider"
                   min="0" max="100" step="5" value="${_surplusDebtPct}"
                   aria-label="Allocate surplus between debt and savings">
        </div>` : '';
}

function surplusRecHtml(r) {
    const monthsTag = r.monthsSaved > 0
        ? `<span class="health-surplus-rec-accel">${r.monthsSaved} mo sooner</span>` : '';
    return `<div class="health-surplus-rec health-surplus-rec--${r.category}"
                 data-raw-amount="${r.amount}" data-category="${r.category}">
        <div class="health-surplus-rec-info">
            <div class="health-surplus-rec-strategy">${escapeHtml(r.label)}</div>
            <div class="health-surplus-rec-name">${escapeHtml(r.name)}${r.extra ? ` &mdash; <span class="health-surplus-rec-extra">${escapeHtml(r.extra)}</span>` : ''}${monthsTag}</div>
        </div>
        <div class="health-surplus-rec-amount">+${escapeHtml(formatCurrency(r.amount))}</div>
    </div>`;
}

function surplusResultHtml(c) {
    const { surplus, currentBalance, windowIncome, windowOutflow, windowDays, cushionPct, cushionAmount,
            minimumReserve, lowLineHtml, txDetailHtml, recs, allocSliderHtml } = c;
    return `
        <div class="health-cashflow-hero ${surplus >= 0 ? 'health-cashflow-hero--positive' : 'health-cashflow-hero--negative'} health-surplus-hero">
            ${surplus >= 0 ? '+' : ''}${escapeHtml(formatCurrency(surplus))}
        </div>
        <div class="health-surplus-breakdown">
            <span>Current balance</span><span>${escapeHtml(formatCurrency(currentBalance))}</span>
            <span>Est. income (${windowDays}d)</span><span class="health-cf-income">+${escapeHtml(formatCurrency(windowIncome))}</span>
            <span>Est. expenses (${windowDays}d)</span><span class="health-cf-out">&minus;${escapeHtml(formatCurrency(windowOutflow))}</span>
            <span>Cushion (${cushionPct}%)</span><span class="health-cf-out">&minus;${escapeHtml(formatCurrency(cushionAmount))}</span>
            <span>Minimum reserve</span><span class="health-cf-out">&minus;${escapeHtml(formatCurrency(minimumReserve))}</span>
        </div>
        <div class="health-surplus-sparkline-wrap">
            <canvas id="healthSurplusSparkline" height="80" aria-label="${escapeHtml(t('health.surplusSparklineCaption', { days: windowDays }))}"></canvas>
        </div>
        ${lowLineHtml}
        ${txDetailHtml}
        ${recs.length > 0 ? `
            ${allocSliderHtml}
            <div class="health-surplus-recs-label">Ways to put your surplus to work:</div>
            <div class="health-surplus-recs" id="healthSurplusRecs">
                ${recs.map(surplusRecHtml).join('')}
            </div>
        ` : surplus > 0 ? `
            <div class="health-empty-state"><span class="health-empty-sub">No active debts or open savings goals to recommend.</span></div>
        ` : `
            <div class="health-surplus-deficit-note">Reduce expenses or increase income over the next ${windowDays} days to free up cash.</div>
        `}
        ${surplus > 0 ? `<div class="health-bonus-cta"><a href="#" id="healthBonusAdvisorLink" class="health-bonus-cta-link">Got a bonus or windfall? Use the Bonus Advisor →</a></div>` : ''}
    `;
}

function renderSurplusSparkline(app, c) {
    const { sparkPoints, surplus, lowState, minBalance, minimumReserve, windowDays } = c;
    // ── Sparkline chart ───────────────────────────────────────────────────────
    const sparkCanvas = document.getElementById('healthSurplusSparkline');
    if (sparkCanvas && sparkPoints && sparkPoints.length > 1) {
        // Fix the canvas to its container dimensions before Chart.js touches it,
        // preventing responsive-mode from computing a huge height on a just-shown section.
        sparkCanvas.style.width  = `${sparkCanvas.parentElement.clientWidth || 300}px`;
        sparkCanvas.style.height = '80px';

        const isDark   = document.body.classList.contains('dark-mode');
        const lineClr  = surplus >= 0 ? '#15803d' : '#dc2626';
        const fillClr  = surplus >= 0 ? 'rgba(21,128,61,0.10)' : 'rgba(220,38,38,0.10)';
        const gridClr  = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)';
        const tickClr  = isDark ? '#94a3b8' : '#64748b';
        const lowClr   = lowState === 'negative' ? '#dc2626' : lowState === 'low' ? '#d97706' : lineClr;
        let lowIdx = sparkPoints.findIndex(p => p.balance === minBalance);
        if (lowIdx < 0) lowIdx = 0;

        app._healthSurplusSparkline = new Chart(sparkCanvas, {
            type: 'line',
            data: {
                labels: sparkPoints.map(p => p.date instanceof Date ? formatShortDate(p.date) : String(p.date)),
                datasets: [
                    {
                        label: 'Projected balance',
                        data: sparkPoints.map(p => p.balance),
                        fill: true,
                        tension: 0.3,
                        borderColor: lineClr,
                        backgroundColor: fillClr,
                        borderWidth: 2,
                        // The lowest point is enlarged and coloured like the line under the chart.
                        pointRadius: sparkPoints.map((p, i) => (i === lowIdx ? 5 : (sparkPoints.length <= 12 ? 3 : 0))),
                        pointBackgroundColor: sparkPoints.map((p, i) => (i === lowIdx ? lowClr : lineClr)),
                        pointBorderColor: sparkPoints.map((p, i) => (i === lowIdx ? lowClr : lineClr)),
                        pointHoverRadius: 5,
                    },
                    {
                        label: 'Minimum reserve',
                        data: sparkPoints.map(() => minimumReserve),
                        fill: false,
                        borderColor: '#f59e0b',
                        borderDash: [5, 4],
                        borderWidth: 1.5,
                        pointRadius: 0,
                        pointHoverRadius: 0,
                    },
                ],
            },
            options: {
                responsive: false,
                maintainAspectRatio: false,
                animation: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        callbacks: {
                            label: ctx => `${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}`,
                        },
                    },
                },
                scales: {
                    x: { display: false },
                    y: {
                        ticks: {
                            callback: v => formatCurrencyAxis(v),
                            font: { size: 10 },
                            maxTicksLimit: 4,
                            color: tickClr,
                        },
                        grid: { color: gridClr },
                    },
                },
            },
        });
        renderChartDataTable('healthSurplusSparkline', {
            caption: t('health.surplusSparklineCaption', { days: windowDays }),
            columns: [t('health.surplusSparklineColDate'), t('health.surplusSparklineColBalance')],
            rows: sparkPoints.map(p => [
                p.date instanceof Date ? formatShortDate(p.date) : String(p.date),
                formatCurrency(p.balance),
            ]),
        });
    }
}

function wireSurplusInteractions(c) {
    const { txCount, showAllocSlider, surplus } = c;
    // ── Toggle & slider event wiring ──────────────────────────────────────────
    const txToggle = document.getElementById('healthSurplusTxToggle');
    const txDetail = document.getElementById('healthSurplusTxDetail');
    if (txToggle && txDetail) {
        txToggle.addEventListener('click', () => {
            const expanded = !txDetail.hidden;
            txDetail.hidden = expanded;
            txToggle.setAttribute('aria-expanded', String(!expanded));
            txToggle.textContent = expanded
                ? `▼ Show projected transactions (${txCount})`
                : `▲ Hide projected transactions`;
        });
    }

    const allocSlider = document.getElementById('healthSurplusAllocSlider');
    if (allocSlider && showAllocSlider) {
        allocSlider.addEventListener('input', () => {
            _surplusDebtPct = parseInt(allocSlider.value, 10);
            const saveEl = document.getElementById('healthSurplusAllocSave');
            const debtEl = document.getElementById('healthSurplusAllocDebt');
            if (debtEl) debtEl.textContent = `${_surplusDebtPct}%`;
            if (saveEl) saveEl.textContent = `${100 - _surplusDebtPct}%`;

            const debtAlloc = surplus * (_surplusDebtPct / 100);
            const saveAlloc = surplus * ((100 - _surplusDebtPct) / 100);
            document.querySelectorAll('#healthSurplusRecs .health-surplus-rec').forEach(row => {
                const rawAmt = parseFloat(row.dataset.rawAmount) || 0;
                const cat    = row.dataset.category;
                const alloc  = cat === 'debt' ? debtAlloc : saveAlloc;
                const newAmt = Math.min(rawAmt, alloc);
                const amtEl  = row.querySelector('.health-surplus-rec-amount');
                if (amtEl) amtEl.textContent = `+${formatCurrency(newAmt)}`;
            });
        });
    }
}

function renderSurplusSection(app) {
    const sel        = document.getElementById('healthSurplusAcct');
    const winInput   = document.getElementById('healthSurplusWindow');
    const cushInput  = document.getElementById('healthSurplusCushion');
    const resultDiv  = document.getElementById('healthSurplusResult');
    const badgeEl    = document.getElementById('healthSurplusBadge');
    if (!resultDiv) return;

    const accountId  = parseInt(sel?.value, 10) || null;
    const windowDays = Math.max(7, Math.min(365, parseInt(winInput?.value, 10) || 90));
    const cushionPct = Math.max(0, Math.min(100, parseInt(cushInput?.value, 10) || 20));

    if (!accountId) {
        resultDiv.innerHTML = '<div class="health-empty-state"><span class="health-empty-sub">Select an account to analyze.</span></div>';
        return;
    }

    const analysis = computeSurplusAnalysis(app, accountId, windowDays, cushionPct);
    if (!analysis) {
        resultDiv.innerHTML = '<div class="health-empty-state"><span class="health-empty-sub">Account not found.</span></div>';
        return;
    }

    const { currentBalance, windowIncome, windowOutflow, cushionAmount, minimumReserve, surplus,
            windowTxs, sparkPoints, minBalance, minDate } = analysis;
    const st = surplusStatus(surplus);

    if (badgeEl) {
        badgeEl.className   = `health-badge ${st.cls}`;
        badgeEl.textContent = st.label;
    }

    // Destroy any previous sparkline before overwriting the DOM
    if (app._healthSurplusSparkline) { app._healthSurplusSparkline.destroy(); app._healthSurplusSparkline = null; }

    const recs = buildSurplusRecommendations(app, surplus);
    const hasDebtRecs    = recs.some(r => r.category === 'debt');
    const hasSavingsRecs = recs.some(r => r.category === 'savings');
    const showAllocSlider = hasDebtRecs && hasSavingsRecs;

    const { lowState, lowLineHtml } = surplusLowestBalanceHtml(minBalance, minimumReserve, minDate);
    const { txDetailHtml, txCount } = surplusTxDetailHtml(windowTxs);
    const allocSliderHtml = surplusAllocSliderHtml(showAllocSlider);

    resultDiv.innerHTML = surplusResultHtml({
        surplus, currentBalance, windowIncome, windowOutflow, windowDays, cushionPct, cushionAmount,
        minimumReserve, lowLineHtml, txDetailHtml, recs, allocSliderHtml
    });

    document.getElementById('healthBonusAdvisorLink')?.addEventListener('click', e => {
        e.preventDefault();
        app.switchPage('income');
        app.showBonusAdvice();
    });

    renderSurplusSparkline(app, { sparkPoints, surplus, lowState, minBalance, minimumReserve, windowDays });
    wireSurplusInteractions({ txCount, showAllocSlider, surplus });
}

// #253: mortgage Front-End/Back-End DTI sub-panel inside the existing DTI
// card. Re-rendered on its own (not the whole dashboard) when the user edits
// the housing-cost field, matching renderSurplusSection()'s pattern.
function renderMortgageDtiPanel(app, monthlyIncome, totalDebtMin, housingDebtMin) {
    const panel = document.getElementById('healthMortgageDtiPanel');
    if (!panel) return;

    const override = getSetting(app, HOUSING_COST_OVERRIDE, null);
    const housingCost = typeof override === 'number' ? override : housingDebtMin;
    const frontEndRatio = monthlyIncome > 0 ? housingCost / monthlyIncome : 0;
    const backEndRatio = monthlyIncome > 0 ? (totalDebtMin - housingDebtMin + housingCost) / monthlyIncome : 0;
    // #427: with no housing cost the ratios are meaningless ("0.0% Healthy"), so show a prompt instead.
    const hasHousingCost = housingCost > 0;
    const feSt = mortgageFrontEndStatus(frontEndRatio);
    const beSt = mortgageBackEndStatus(backEndRatio);

    // The unit sits where the locale writes the symbol: "$ [ ]" vs "[ ] zł" (#509).
    const currencyAffix = getCurrencyAffix();
    const unitHtml = `<span class="health-surplus-unit">${escapeHtml(currencyAffix.symbol)}</span>`;
    panel.innerHTML = `
        <div class="health-mortgage-dti-row health-mortgage-dti-input-row">
            <label class="health-mortgage-dti-label" for="healthHousingCostInput">${t('health.housingCostLabel')}</label>
            <div class="health-surplus-input-wrap">
                ${currencyAffix.after ? '' : unitHtml}
                <input type="number" class="health-surplus-input" id="healthHousingCostInput"
                       value="${housingCost.toFixed(2)}" min="0" step="1">
                ${currencyAffix.after ? unitHtml : ''}
            </div>
        </div>
        <div class="health-mortgage-dti-row">
            <span class="health-mortgage-dti-title">${t('health.mortgageFrontEndLabel')}</span>
            ${hasHousingCost
                ? `<span class="health-badge health-badge--sm ${feSt.cls}">${(frontEndRatio * 100).toFixed(1)}%</span>`
                : `<span class="health-mortgage-dti-empty">${t('health.mortgageEnterHousingCost')}</span>`}
        </div>
        <div class="health-mortgage-dti-row">
            <span class="health-mortgage-dti-title">${t('health.mortgageBackEndLabel')}</span>
            ${hasHousingCost
                ? `<span class="health-badge health-badge--sm ${beSt.cls}">${(backEndRatio * 100).toFixed(1)}%</span>`
                : `<span class="health-mortgage-dti-empty">${t('health.mortgageEnterHousingCost')}</span>`}
        </div>
    `;

    const input = document.getElementById('healthHousingCostInput');
    if (input) {
        input.addEventListener('change', () => {
            const v = Math.max(0, parseFloat(input.value) || 0);
            setSetting(app, HOUSING_COST_OVERRIDE, v);
            renderMortgageDtiPanel(app, monthlyIncome, totalDebtMin, housingDebtMin);
        });
    }
}

// #250: one row of the budget thresholds modal — a category name plus its
// healthy/warn % inputs, prefilled from the persisted or default thresholds.
function buildBudgetThresholdRowHtml(app, cat) {
    const { healthy, warn } = getCategoryThresholds(app, cat);
    const safeId = cat.replace(/[^a-zA-Z0-9]/g, '_');
    return `
        <div class="health-threshold-row" data-category="${escapeHtml(cat)}">
            <span class="health-threshold-cat-name">${escapeHtml(cat)}</span>
            <div class="health-threshold-field">
                <label class="health-threshold-label" for="bctHealthy_${safeId}">${t('health.thresholdHealthyLabel')}</label>
                <input type="number" class="health-threshold-input" id="bctHealthy_${safeId}" min="0" max="100" step="0.5" value="${(healthy * 100).toFixed(1)}">
            </div>
            <div class="health-threshold-field">
                <label class="health-threshold-label" for="bctWarn_${safeId}">${t('health.thresholdWarnLabel')}</label>
                <input type="number" class="health-threshold-input" id="bctWarn_${safeId}" min="0" max="100" step="0.5" value="${(warn * 100).toFixed(1)}">
            </div>
        </div>`;
}

// #250: opens the budget category thresholds modal for the given detected
// (non-debt) budget categories, following the open/close/focus-trap idiom
// shared by reconcileModal/retirementSnapshotModal.
function openBudgetThresholdsModal(app, categories) {
    const modal = document.getElementById('budgetThresholdsModal');
    const body = document.getElementById('budgetThresholdsModalBody');
    const saveBtn = document.getElementById('budgetThresholdsModalSaveBtn');
    const resetBtn = document.getElementById('budgetThresholdsModalResetBtn');
    const cancelBtn = document.getElementById('budgetThresholdsModalCancelBtn');
    const closeBtn = document.getElementById('budgetThresholdsModalCloseBtn');
    if (!modal || !body || !saveBtn || !resetBtn || !cancelBtn || !closeBtn) return;

    const cats = categories.map(c => c.cat);
    const renderRows = () => { body.innerHTML = cats.map(cat => buildBudgetThresholdRowHtml(app, cat)).join(''); };
    renderRows();

    const lastFocused = document.activeElement;
    const close = () => {
        modal.classList.add('hidden'); modal.classList.remove('flex-visible');
        modal.onkeydown = null;
        if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
    };

    saveBtn.onclick = () => {
        cats.forEach(cat => {
            const safeId = cat.replace(/[^a-zA-Z0-9]/g, '_');
            const healthyInput = document.getElementById(`bctHealthy_${safeId}`);
            const warnInput = document.getElementById(`bctWarn_${safeId}`);
            const healthyPct = Math.max(0, Math.min(100, parseFloat(healthyInput?.value) || 0));
            let warnPct = Math.max(0, Math.min(100, parseFloat(warnInput?.value) || 0));
            if (warnPct < healthyPct) warnPct = healthyPct;
            setSetting(app, budgetThresholdKey(cat, 'healthy'), healthyPct);
            setSetting(app, budgetThresholdKey(cat, 'warn'), warnPct);
        });
        close();
        app.renderHealthDashboard();
    };

    resetBtn.onclick = () => {
        cats.forEach(cat => {
            const d = defaultCategoryThresholds(cat);
            setSetting(app, budgetThresholdKey(cat, 'healthy'), d.healthy * 100);
            setSetting(app, budgetThresholdKey(cat, 'warn'), d.warn * 100);
        });
        renderRows();
    };

    cancelBtn.onclick = close;
    closeBtn.onclick = close;
    modal.onclick = (event) => { if (event.target === modal) close(); };
    modal.onkeydown = (event) => {
        if (event.key === 'Escape') { event.preventDefault(); close(); return; }
        if (event.key === 'Tab') {
            const focusable = modal.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])');
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (!first || !last) return;
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault(); last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault(); first.focus();
            }
        }
    };

    modal.classList.add('flex-visible'); modal.classList.remove('hidden');
    focusSoon(() => closeBtn, 30);
}

function gaugeColor(statusCls) {
    if (statusCls === 'health-status--green') return '#16a34a';
    if (statusCls === 'health-status--yellow') return '#d97706';
    return '#dc2626';
}

// A 270 degree ring, filled to `pct`. SVG, so the first page needs no chart
// library (#881). Screen readers get the number and the data table beside it.
function gaugeSvg(id, pct, statusCls, trackColor) {
    const arc = (color, degrees) => `<circle cx="65" cy="65" r="56" fill="none" stroke-width="18" stroke="${color}" pathLength="360" stroke-dasharray="${degrees} 360" transform="rotate(45 65 65)"/>`;
    const filled = Math.round(Math.min(Math.max(pct, 0), 100) * 27) / 10;
    return `<svg id="${id}" class="health-gauge-canvas" viewBox="0 0 130 130" aria-hidden="true">${arc(trackColor, 270)}${arc(gaugeColor(statusCls), filled)}</svg>`;
}

// #427: payoff dates arrive as Date objects (DebtCalculator.getPayOffDate); never
// interpolate them directly or the browser's Date.toString() ("... GMT-0600 (CST)") leaks into the UI.
function formatPayoffDate(value) {
    if (!value) return '';
    const d = value instanceof Date ? value : new Date(value);
    return isNaN(d.getTime()) ? '' : formatShortDate(d);
}

// Render-scoped projection cache (#518): every balance this render reads
// shares one projection build instead of one per account.
// #929: the guaranteed retirement income that lowers the FIRE number, or null
// with no streams. The stream arithmetic is not on the first page: the first
// time it is needed Health loads it and redraws once it arrives.
function fireGuaranteed(app) {
    const streams = (app.retirementIncomes || []).filter(s => s && !s.archived);
    if (streams.length === 0) return null;
    const core = getResolvedModule('retirementIncomeCore');
    if (!core) {
        loadRetirementIncomeCore()
            .then(() => { if (app._currentPage === 'health') renderHealthDashboard(app); })
            .catch(err => console.error('Failed to load retirement income', err));
        return null;
    }
    const rate = core.sanitizeInflationRate(getSetting(app, INFLATION_RATE, null));
    return core.fireGuaranteedAnnual(streams, app.retirementTargetDate || null, todayISO(), rate);
}

export function renderHealthDashboard(app) {
    return withProjectionCache(app, () => renderHealthDashboardUncached(app));
}

function computeHealthCore(app) {
    const hasAnyData = (app.incomes?.length || app.debts?.length || app.accounts?.length || app.emergencyFunds?.length);
    const staleness = hasAnyData ? getDataStaleness(app) : null;

    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();

    // ── Shared data ────────────────────────────────────────────────────────────
    const { monthlyTotal: monthlyIncome } = computeMonthlyIncomeForMonth(app.incomes, app.bonuses, year, month);
    const activeDebts   = (app.debts || []).filter(d => !d.archived);
    const totalBills    = (app.bills    || []).reduce((s, b) => s + (b.amount        || 0), 0);
    const totalExpenses = (app.expenses || []).reduce((s, e) => s + (e.budgetAmount  || 0), 0);
    // Debt-to-income uses the minimums; cash flow uses what will really be paid.
    const totalDebtMin  = totalMinimumPayment(app, activeDebts); // includes a 401(k) loan's repayment
    const totalDebtPaid = totalPlannedPayment(app, activeDebts);
    // #252: recurring templates (subscriptions out; income/reimbursements in) feed the
    // cash-flow side only. monthlyIncome (salary + bonuses) stays the DTI basis.
    const recurringCf   = computeRecurringCashFlowForMonth(app, year, month);
    const totalRecurringOut = recurringCf.outflow;
    const cashFlowIncome = monthlyIncome + recurringCf.inflow;
    const totalOutflow  = totalBills + totalExpenses + totalDebtPaid + totalRecurringOut;
    const net           = cashFlowIncome - totalOutflow;

    // ── DTI ────────────────────────────────────────────────────────────────────
    const dtiRatio = monthlyIncome > 0 ? totalDebtMin / monthlyIncome : 0;
    const dtiPct   = Math.min(dtiRatio * 100, 100);
    const dtiSt    = dtiStatus(dtiRatio);
    // #251: monthlyIncome is now always net-of-withholding (computeMonthlyIncomeForMonth);
    // note which basis is in effect for the user so an unexpectedly lower DTI
    // figure (vs. a gross-income mental model) isn't surprising.
    const dtiUsesNetIncome = (app.incomes || []).some(i => (i.withholdingPercent || 0) > 0);
    const dtiIncomeBasisText = dtiUsesNetIncome ? t('health.dtiBasisNet') : t('health.dtiBasisGross');

    // ── Mortgage DTI models (#253) ──────────────────────────────────────────────
    // Ratios themselves are computed inside renderMortgageDtiPanel() so the
    // panel can be re-rendered standalone when the housing-cost field changes.
    const housingDebtMin = activeDebts
        .filter(d => HOUSING_CATEGORY_RE.test(d.category || ''))
        .reduce((s, d) => s + (d.minimumPayment || 0), 0);

    // ── Savings Rate ───────────────────────────────────────────────────────────
    // #427: shared helper so Health and the Savings page can never disagree.
    const { contribution: totalSavingsContrib, ratio: savingsRatio, pct: savingsPct } = computeSavingsRate(app, year, month);
    const savingsSt    = savingsStatus(savingsRatio);

    // ── Prev-month income for trend arrows ────────────────────────────────────
    const prevYear  = month === 0 ? year - 1 : year;
    const prevMonth = month === 0 ? 11 : month - 1;
    const { monthlyTotal: prevMonthlyIncome } = computeMonthlyIncomeForMonth(app.incomes, app.bonuses, prevYear, prevMonth);
    const prevDtiPct      = prevMonthlyIncome > 0 ? (totalDebtMin / prevMonthlyIncome) * 100 : null;
    const prevSavingsPct  = prevMonthlyIncome > 0 ? (totalSavingsContrib / prevMonthlyIncome) * 100 : null;
    const prevRecurringCf = computeRecurringCashFlowForMonth(app, prevYear, prevMonth);
    // Like DTI and savings rate: no comparison against a month with no inflow
    // at all (e.g. a job that starts this month, #705).
    const prevInflow      = prevMonthlyIncome + prevRecurringCf.inflow;
    const prevNet         = prevInflow > 0
        ? prevInflow - (totalOutflow - totalRecurringOut + prevRecurringCf.outflow)
        : null;
    return { hasAnyData, staleness, now, year, month, monthlyIncome, activeDebts, totalBills, totalExpenses, totalDebtMin, totalDebtPaid, recurringCf, totalRecurringOut, cashFlowIncome, totalOutflow, net, dtiRatio, dtiPct, dtiSt, dtiUsesNetIncome, dtiIncomeBasisText, housingDebtMin, totalSavingsContrib, savingsRatio, savingsPct, savingsSt, prevYear, prevMonth, prevMonthlyIncome, prevDtiPct, prevSavingsPct, prevRecurringCf, prevInflow, prevNet };
}

function computeHealthDebtAndBudget(app, m) {
    const { monthlyIncome, activeDebts, totalDebtPaid, totalRecurringOut, cashFlowIncome, net } = m;
    // ── Emergency Fund Coverage ────────────────────────────────────────────────
    const emergencyFunds = app.emergencyFunds || [];

    // ── Debt Payoff Timeline ───────────────────────────────────────────────────
    // Cards paid by statement balance are never paid down, so with nothing else
    // there is no timeline, not even from a plan made before they were switched.
    const hasDebts = activeDebts.length > 0;
    const timelineDebts = engineDebts(app, activeDebts);
    let debtTimeline = null;
    if (timelineDebts.length > 0) {
        if (app.lastSummary && typeof app.lastSummary.monthsToPayOff === 'number') {
            debtTimeline = app.lastSummary;
        } else {
            try {
                const payment = Math.max(engineRequiredPayment(app, activeDebts), 1);
                const result  = DebtCalculator.calculatePaymentPlan(timelineDebts, payment, 'avalanche');
                debtTimeline  = DebtCalculator.generateSummary(result.workingDebts, result.paymentPlan);
            } catch (_) { /* silent */ }
        }
    }
    const timelineMonths = debtTimeline ? debtTimeline.monthsToPayOff : 0;
    const timelineYears  = (timelineMonths / 12).toFixed(1);
    const timelineSt     = timelineStatus(timelineMonths);
    const payoffDate     = debtTimeline ? debtTimeline.payOffDate : null;

    // A 401(k) loan is owed to yourself, so it is not part of total debt.
    const totalDebtBalance  = activeDebts.reduce((s, d) => d.debtType === 'retirementLoan' ? s :
        s + (d.debtType === 'fixedAmount' ? (d.fixedAmount || 0) : (d.accountBalance || 0)), 0);
    const totalDebtOriginal = (app.debts || []).reduce((s, d) => d.debtType === 'retirementLoan' ? s :
        s + (d.originalBalance || d.accountBalance || d.fixedAmount || 0), 0);
    const debtProgress = totalDebtOriginal > 0
        ? Math.round(((totalDebtOriginal - totalDebtBalance) / totalDebtOriginal) * 100)
        : 0;

    // ── Monthly Cash Flow ──────────────────────────────────────────────────────
    const cashFlowSt = cashFlowStatus(net);

    // ── Budget Allocation ──────────────────────────────────────────────────────
    const otherLabel = t('health.otherCategory');
    const billCatMap = {};
    for (const b of (app.bills || [])) {
        const cat = b.category || otherLabel;
        billCatMap[cat] = (billCatMap[cat] || 0) + (b.amount || 0);
    }
    const expCatMap = {};
    for (const e of (app.expenses || [])) {
        const cat = e.category || otherLabel;
        expCatMap[cat] = (expCatMap[cat] || 0) + (e.budgetAmount || 0);
    }
    const allCats = new Set([...Object.keys(billCatMap), ...Object.keys(expCatMap)]);
    // Budget Allocation percentages use cashFlowIncome (salary + recurring inflow) so rows
    // stay consistent with the Net figure; with no recurring templates it equals monthlyIncome.
    const budgetCategories = [];
    for (const cat of allCats) {
        const total = (billCatMap[cat] || 0) + (expCatMap[cat] || 0);
        const pct   = cashFlowIncome > 0 ? total / cashFlowIncome : 0;
        budgetCategories.push({ cat, total, pct });
    }
    budgetCategories.sort((a, b) => b.total - a.total);
    if (totalRecurringOut > 0) {
        budgetCategories.push({
            cat: t('health.recurringCategory'), total: totalRecurringOut,
            pct: cashFlowIncome > 0 ? totalRecurringOut / cashFlowIncome : 0
        });
        budgetCategories.sort((a, b) => b.total - a.total);
    }
    if (totalDebtPaid > 0) {
        budgetCategories.unshift({
            cat: t('health.debtPaymentsCategory'), total: totalDebtPaid,
            pct: cashFlowIncome > 0 ? totalDebtPaid / cashFlowIncome : 0,
            isDebt: true
        });
    }
    return { emergencyFunds, hasDebts, onlyStatementDebts: hasDebts && timelineDebts.length === 0, debtTimeline, timelineMonths, timelineYears, timelineSt, payoffDate, totalDebtBalance, totalDebtOriginal, debtProgress, cashFlowSt, otherLabel, billCatMap, expCatMap, allCats, budgetCategories };
}

function computeHealthCredit(app, m) {
    const { activeDebts } = m;
    // ── Credit Utilization ─────────────────────────────────────────────────────
    const ccDebtsWithLimit = activeDebts.filter(
        d => d.debtType === 'creditCard' && d.creditLimit != null && d.creditLimit > 0
    );
    const totalCreditBalance = ccDebtsWithLimit.reduce((s, d) => s + (d.accountBalance || 0), 0);
    const totalCreditLimit   = ccDebtsWithLimit.reduce((s, d) => s + d.creditLimit, 0);
    const rawUtilPct = totalCreditLimit > 0 ? Math.round((totalCreditBalance / totalCreditLimit) * 100) : 0;
    const utilDisplayPct = Math.min(rawUtilPct, 100);
    const utilSt = creditUtilizationStatus(rawUtilPct);
    const hasUtilData = ccDebtsWithLimit.length > 0;

    // #281: per-card breakdown (every credit-card debt, limit or not) — a
    // superset of ccDebtsWithLimit, which only feeds the aggregate figure.
    const allCcDebts = activeDebts.filter(d => d.debtType === 'creditCard');
    const cardRows = allCcDebts.map(d => {
        const hasLimit = d.creditLimit != null && d.creditLimit > 0;
        const balance = d.accountBalance || 0;
        const pct = hasLimit ? Math.round((balance / d.creditLimit) * 100) : null;
        return { name: d.name || 'Credit Card', balance, limit: d.creditLimit, hasLimit, pct, st: hasLimit ? creditUtilizationStatus(pct) : null, hint: computeStatementHint(d, todayISO()) };
    });

    // ── Per-person utilization + DTI ───────────────────────────────────────────
    const personRows = (app.persons || []).map(p => {
        const personCcDebts = ccDebtsWithLimit.filter(d => (d.personIds || []).includes(p.id));
        const personAllDebts = activeDebts.filter(d => (d.personIds || []).includes(p.id));
        const pBalance = personCcDebts.reduce((s, d) => s + (d.accountBalance || 0), 0);
        const pLimit   = personCcDebts.reduce((s, d) => s + d.creditLimit, 0);
        const pUtilRaw = pLimit > 0 ? Math.round((pBalance / pLimit) * 100) : 0;
        const pUtilDisp = Math.min(pUtilRaw, 100);
        const pUtilSt = creditUtilizationStatus(pUtilRaw);
        const FREQ_MULTIPLIERS = { biweekly: 26, weekly: 52, twice_monthly: 24, monthly: 12 };
        const pAnnualIncome = (app.incomes || [])
            .filter(inc => inc.personId === p.id && !isIncomeEnded(inc, todayISO())) // #679
            .reduce((s, inc) => s + getCurrentAmount(inc, todayISO()) * (FREQ_MULTIPLIERS[inc.frequency] || 12), 0);
        const pMonthlyIncome = pAnnualIncome / 12;
        const pMinPayment = totalMinimumPayment(app, personAllDebts);
        const pDtiRaw = pMonthlyIncome > 0 ? Math.round((pMinPayment / pMonthlyIncome) * 100) : null;
        return { p, pUtilRaw, pUtilDisp, pUtilSt, pLimit, pBalance, pDtiRaw };
    });
    return { ccDebtsWithLimit, totalCreditBalance, totalCreditLimit, rawUtilPct, utilDisplayPct, utilSt, hasUtilData, allCcDebts, cardRows, personRows };
}

function computeHealthWealthAndAdvice(app, m) {
    const { now, year, month, monthlyIncome, activeDebts, totalBills, totalExpenses, totalOutflow, net, dtiPct, dtiSt, savingsPct, savingsSt, emergencyFunds, hasDebts, debtTimeline, timelineMonths, timelineSt, cashFlowSt, rawUtilPct, utilSt, hasUtilData } = m;
    // ── Interest Burden Rate ───────────────────────────────────────────────────
    const monthlyInterest = activeDebts.reduce((s, d) => {
        if (isStatementPaid(d)) return s; // paid in full: no interest is charged
        const bal = d.debtType === 'fixedAmount' ? (d.fixedAmount || 0) : (d.accountBalance || 0);
        // #681: a promo rate while one runs.
        return s + bal * (getDebtRateOn(d, todayISO()) / 100 / 12);
    }, 0);
    const ibRatio = monthlyIncome > 0 ? monthlyInterest / monthlyIncome : 0;
    const ibPct   = ibRatio * 100;
    const ibSt    = interestBurdenStatus(ibRatio);

    // ── Debt-to-Asset Ratio ────────────────────────────────────────────────────
    // The same asset total as Reports (counted accounts plus the 401(k) loan
    // add-back), so net worth here is neutral to the loan's deductions too.
    // Property (#936) is in this total; propertyAssets is its share.
    const { totalAssets: dtaAssets, propertyAssets } = computeNetWorthAssetsDetail(app, year, month, { balanceOf: id => app.computeAccountBalance(id, year, month) });
    const dtaLiabilities = (app.debts || []).reduce((s, d) => {
        if (d.debtType === 'retirementLoan') return s; // owed to yourself
        const bal = d.debtType === 'fixedAmount' ? (d.fixedAmount || 0) : (d.accountBalance || 0);
        return s + Math.max(0, bal);
    }, 0);
    const dtaRatio = dtaAssets > 0 ? dtaLiabilities / dtaAssets : null;
    const dtaSt    = dtaRatio !== null ? debtToAssetStatus(dtaRatio) : null;

    // ── FIRE Number (Retirement) ──────────────────────────────────────────────
    const annualExpenses = (totalBills + totalExpenses) * 12;
    const fireMultiplier = getFireMultiplier(app);
    const fireGuaranteedIncome = fireGuaranteed(app); // #929
    const fireNumber = computeFireNumber(app, fireGuaranteedIncome?.annual || 0); // (annualExpenses - guaranteed) * fireMultiplier, shared with Coast FIRE (#346)
    const fmtNum = n => String(parseFloat(n.toFixed(2)));
    const fireRateDisplay = fmtNum(100 / fireMultiplier);
    const fireMultDisplay = fmtNum(fireMultiplier);
    // FIRE leaves out property and the loans linked to it (#936): a home you
    // live in does not fund retirement, and its mortgage is not held against you.
    const currentNetWorth = dtaAssets - dtaLiabilities - propertyAssets + computeLinkedBalanceOfHeld(app, todayISO());
    const fireStatus = currentNetWorth >= fireNumber
        ? { cls: 'health-status--green', label: 'FI Already!' }
        : net > 0 ?
            (() => {
                const monthsToFire = (fireNumber - currentNetWorth) / net;
                const yearsToFire = monthsToFire / 12;
                let cls = 'health-status--green';
                if (yearsToFire > 10) cls = 'health-status--yellow';
                if (yearsToFire > 25) cls = 'health-status--red';
                return { cls, label: yearsToFire > 999 ? '999+ years' : `${yearsToFire.toFixed(0)} years`, yearsToFire };
            })()
            : { cls: 'health-status--red', label: 'No surplus', yearsToFire: null };

    // ── Recommendations (#254) ────────────────────────────────────────────────
    const todayIso = todayISO();
    const highestAprDebt = activeDebts
        .filter(d => d.debtType !== 'fixedAmount' && !isStatementPaid(d) && getDebtRateOn(d, todayIso) > 0)
        .map(d => ({ ...d, interestRate: getDebtRateOn(d, todayIso) })) // #681: rate in effect today
        .sort((a, b) => b.interestRate - a.interestRate)[0] || null;

    let efWorst = null;
    for (const fund of emergencyFunds) {
        const months = totalOutflow > 0 ? fund.currentAmount / totalOutflow : 0;
        const st = emergencyStatus(months);
        if (!efWorst || severityScore(st.cls) > severityScore(efWorst.cls)) {
            efWorst = { months, cls: st.cls, fundName: fund.name };
        }
    }

    const recommendations = buildRecommendations({
        dtiSt, dtiPct, highestAprDebt,
        savingsSt, savingsPct,
        efWorst,
        hasDebts, debtTimeline, timelineSt, timelineMonths,
        cashFlowSt, net,
        hasUtilData, utilSt, rawUtilPct,
        homeLtv: homeLtvRecommendation(app, todayISO())
    });

    // ── Surplus Analysis ──────────────────────────────────────────────────────
    const accounts = app.accounts || [];
    const surplusAcctId   = getSetting(app, SURPLUS_ACCOUNT_ID, accounts[0]?.id ?? null);
    const surplusWindow   = getSetting(app, SURPLUS_WINDOW_DAYS, 90);
    const surplusCushion  = getSetting(app, SURPLUS_CUSHION_PCT, 20);

    const gaugeGray = document.body.classList.contains('dark-mode') ? '#334155' : '#e2e8f0';

    const monthYearLong = now.toLocaleDateString(getIntlLocale(), { month: 'long', year: 'numeric' });
    return { monthlyInterest, ibRatio, ibPct, ibSt, dtaAssets, propertyAssets, dtaLiabilities, dtaRatio, dtaSt, annualExpenses, fireMultiplier, fireNumber, fireGuaranteedIncome, fmtNum, fireRateDisplay, fireMultDisplay, currentNetWorth, fireStatus, todayIso, highestAprDebt, efWorst, recommendations, accounts, surplusAcctId, surplusWindow, surplusCushion, gaugeGray, monthYearLong };
}

function computeHealthMetrics(app) {
    const m = computeHealthCore(app);
    Object.assign(m, computeHealthDebtAndBudget(app, m));
    Object.assign(m, computeHealthCredit(app, m));
    Object.assign(m, computeHealthWealthAndAdvice(app, m));
    return m;
}

function healthHeaderHtml(m) {
    const { hasAnyData, staleness, month, accounts, monthYearLong } = m;
    return `
        ${!hasAnyData ? `<div class="health-setup-banner empty-state health-empty-setup">
            <div class="empty-state__icon">❤️</div>
            <h3 class="empty-state__heading">Your financial health dashboard is empty</h3>
            <p class="empty-state__body">Add accounts, income, and debts to see your DTI, savings rate, cash flow, and payoff timeline here.</p>
            <button class="btn btn-primary empty-state__cta" id="healthEmptyStateCta">Set Up My Finances</button>
        </div>` : ''}
        ${(hasAnyData && staleness) ? `<div class="health-stale-banner" role="status">
            <span class="health-stale-banner-icon">📅</span>
            <span class="health-stale-banner-msg">You haven't updated your debts or income in ${staleness.daysSince} days — review your numbers to keep these insights accurate.</span>
        </div>` : ''}
        <div class="health-header">
            <div class="page-header-row">
                <h2>${t('health.title')}</h2>
                <button type="button" class="page-print-btn" id="healthPrintBtn" title="${t('health.printTitle')}" aria-label="${t('health.printAriaLabel')}">🖨️ ${t('health.print')}</button>
            </div>
            <p class="health-subtitle">${t('health.subtitle', { month: monthYearLong })}</p>
        </div>
    `;
}

function healthDtiCardHtml(app, m) {
    const { monthlyIncome, totalDebtMin, dtiPct, dtiSt, dtiIncomeBasisText, prevDtiPct, gaugeGray } = m;
    return `
            <!-- Debt-to-Income Ratio -->
            <div class="health-metric-card" data-card-nav="liabilities">
                <div class="health-card-header">
                    <span class="health-card-title">${t('health.dtiTitle')}</span>
                    <span class="health-badge ${dtiSt.cls}">${dtiSt.label}</span>
                    ${trendArrow(dtiPct, prevDtiPct, false)}
                </div>
                <p class="health-card-desc">${t('health.dtiDesc')}</p>
                <div class="health-gauge-wrap">
                    ${gaugeSvg('healthDtiGauge', dtiPct, dtiSt.cls, gaugeGray)}
                    <div class="health-gauge-center">
                        <span class="health-gauge-value">${dtiPct.toFixed(1)}%</span>
                        <span class="health-gauge-label">${t('health.dtiGaugeLabel')}</span>
                    </div>
                </div>
                <div class="health-metric-detail">
                    <span>${t('health.perMonthDebt', { amount: formatCurrency(totalDebtMin) })}</span>
                    <span>${t('health.perMonthIncome', { amount: formatCurrency(monthlyIncome) })}</span>
                </div>
                <div class="health-dti-basis">${dtiIncomeBasisText}</div>
                <div class="health-mortgage-dti-panel" id="healthMortgageDtiPanel"></div>
                <a href="#" class="health-link" data-health-nav="liabilities">${t('health.manageDebts')} &rarr;</a>
            </div>
    `;
}

function healthSavingsCardHtml(app, m) {
    const { monthlyIncome, totalSavingsContrib, savingsPct, savingsSt, prevSavingsPct, gaugeGray } = m;
    return `
            <!-- Savings Rate -->
            <div class="health-metric-card" data-card-nav="savings">
                <div class="health-card-header">
                    <span class="health-card-title">${t('health.savingsTitle')}</span>
                    <span class="health-badge ${savingsSt.cls}">${savingsSt.label}</span>
                    ${trendArrow(savingsPct, prevSavingsPct, true)}
                </div>
                <p class="health-card-desc">${t('health.savingsDesc')}</p>
                <div class="health-gauge-wrap">
                    ${gaugeSvg('healthSavingsGauge', savingsPct, savingsSt.cls, gaugeGray)}
                    <div class="health-gauge-center">
                        <span class="health-gauge-value">${savingsPct.toFixed(1)}%</span>
                        <span class="health-gauge-label">${t('health.savingsGaugeLabel')}</span>
                    </div>
                </div>
                <div class="health-metric-detail">
                    <span>${t('health.perMonthSaved', { amount: formatCurrency(totalSavingsContrib) })}</span>
                    <span>${t('health.perMonthIncome', { amount: formatCurrency(monthlyIncome) })}</span>
                </div>
                <a href="#" class="health-link" data-health-nav="savings">${t('health.manageSavings')} &rarr;</a>
            </div>
    `;
}

function healthEmergencyFundCardHtml(app, m) {
    const { totalOutflow, emergencyFunds, accounts } = m;
    return `
            <!-- Emergency Fund Coverage -->
            <div class="health-metric-card" data-card-nav="savings">
                <div class="health-card-header">
                    <span class="health-card-title">${t('health.efTitle')}</span>
                </div>
                <p class="health-card-desc">${t('health.efDesc')}</p>
                ${emergencyFunds.length === 0 ? `
                    <div class="health-empty-state">
                        <span class="health-empty-value">${t('health.efEmptyMonths')}</span>
                        <span class="health-empty-sub">${t('health.efEmptySub')}</span>
                    </div>
                    <a href="#" class="health-link" data-health-nav="savings">${t('health.efSetUp')} &rarr;</a>
                ` : emergencyFunds.map(fund => {
                    const coverageMonths = totalOutflow > 0 ? fund.currentAmount / totalOutflow : 0;
                    const coveragePct    = Math.min((coverageMonths / 6) * 100, 100);
                    const st             = emergencyStatus(coverageMonths);
                    const acctName       = (app.accounts || []).find(a => a.id === fund.accountId)?.name || t('health.unknownAccount');
                    return `
                        <div class="health-ef-row">
                            <div class="health-ef-header">
                                <span class="health-ef-name">${escapeHtml(acctName)}</span>
                                <span class="health-badge ${st.cls}">${coverageMonths.toFixed(1)} ${t('health.monthsUnit')}</span>
                            </div>
                            <div class="progress-bar health-compact-bar">
                                <div class="progress-fill ${statusFillCls(st.cls)}" data-progress-width="${Math.round(coveragePct)}"></div>
                            </div>
                            <div class="health-ef-detail">${escapeHtml(st.label)}</div>
                        </div>`;
                }).join('')}
                ${emergencyFunds.length > 0 ? `<a href="#" class="health-link" data-health-nav="savings">${t('health.efManage')} &rarr;</a>` : ''}
            </div>
    `;
}

function healthTimelineCardHtml(app, m) {
    const { hasDebts, onlyStatementDebts, debtTimeline, timelineMonths, timelineYears, timelineSt, payoffDate, totalDebtBalance, debtProgress } = m;
    return `
            <!-- Debt Payoff Timeline -->
            <div class="health-metric-card" data-card-nav="strategy">
                <div class="health-card-header">
                    <span class="health-card-title">${t('health.timelineTitle')}</span>
                    ${hasDebts && debtTimeline ? `<span class="health-badge ${timelineSt.cls}">${timelineSt.label}</span>` : ''}
                </div>
                <p class="health-card-desc">${t('health.timelineDesc')}</p>
                ${!hasDebts ? `
                    <div class="health-empty-state">
                        <span class="health-empty-value health-empty--green">${t('health.debtFree')}</span>
                    </div>
                ` : debtTimeline ? `
                    <div class="health-timeline-hero">
                        <span class="health-timeline-value">${timelineYears}</span>
                        <span class="health-timeline-unit">${t('health.years')}</span>
                    </div>
                    ${payoffDate ? `<div class="health-timeline-date">${t('health.estimatedPayoff')}: ${escapeHtml(formatPayoffDate(payoffDate))}</div>` : ''}
                    <div class="health-progress-label">
                        <span>${t('health.originalDebtPaidOff')}</span>
                        <span>${debtProgress}%</span>
                    </div>
                    <div class="progress-bar health-compact-bar">
                        <div class="progress-fill ${statusFillCls(timelineSt.cls)}" data-progress-width="${debtProgress}"></div>
                    </div>
                    <div class="health-metric-detail">
                        <span>${t('health.balance')}: ${formatCurrency(totalDebtBalance)}</span>
                        <span>${timelineMonths} ${t('health.monthsRemaining')}</span>
                    </div>
                ` : `
                    <div class="health-empty-state">
                        <span class="health-empty-sub">${t(onlyStatementDebts ? 'health.onlyStatementDebts' : 'health.unableToCalculate')}</span>
                    </div>
                `}
                <a href="#" class="health-link" data-health-nav="strategy">${t('health.goToPlan')} &rarr;</a>
            </div>
    `;
}

function healthCashFlowCardHtml(app, m) {
    const { monthlyIncome, totalBills, totalExpenses, totalDebtPaid, recurringCf, totalRecurringOut, net, prevNet, cashFlowSt } = m;
    return `
            <!-- Monthly Cash Flow -->
            <div class="health-metric-card" data-card-nav="income">
                <div class="health-card-header">
                    <span class="health-card-title">${t('health.cashFlowTitle')}</span>
                    <span class="health-badge ${cashFlowSt.cls}">${cashFlowSt.label}</span>
                    ${trendArrow(net, prevNet, true, { suffix: '', decimals: 0 })}
                </div>
                <p class="health-card-desc">${t('health.cashFlowDesc')}</p>
                <p class="health-card-desc health-planned-note">${t('health.plannedIncomeNote')}</p>
                <div class="health-cashflow-hero ${net >= 0 ? 'health-cashflow-hero--positive' : 'health-cashflow-hero--negative'}">
                    ${net >= 0 ? '+' : ''}${formatCurrency(net)}
                </div>
                <div class="health-cashflow-rows">
                    <div class="health-cashflow-row">
                        <span>${t('health.income')}</span>
                        <span class="health-cf-income">${formatCurrency(monthlyIncome)}</span>
                    </div>
                    ${recurringCf.inflow > 0 ? `<div class="health-cashflow-row">
                        <span>${t('health.recurringIncome')}</span>
                        <span class="health-cf-income">+${formatCurrency(recurringCf.inflow)}</span>
                    </div>` : ''}
                    ${totalRecurringOut > 0 ? `<div class="health-cashflow-row">
                        <span>${t('health.recurring')}</span>
                        <span class="health-cf-out">&minus;${formatCurrency(totalRecurringOut)}</span>
                    </div>` : ''}
                    ${totalDebtPaid > 0 ? `<div class="health-cashflow-row">
                        <span>${t('health.debtPayments')}</span>
                        <span class="health-cf-out">&minus;${formatCurrency(totalDebtPaid)}</span>
                    </div>` : ''}
                    ${totalBills > 0 ? `<div class="health-cashflow-row">
                        <span>${t('health.bills')}</span>
                        <span class="health-cf-out">&minus;${formatCurrency(totalBills)}</span>
                    </div>` : ''}
                    ${totalExpenses > 0 ? `<div class="health-cashflow-row">
                        <span>${t('health.expenses')}</span>
                        <span class="health-cf-out">&minus;${formatCurrency(totalExpenses)}</span>
                    </div>` : ''}
                    <div class="health-cashflow-row health-cashflow-row--total">
                        <span>${t('health.netRemaining')}</span>
                        <span class="${net >= 0 ? 'health-cf-income' : 'health-cf-deficit'}">${formatCurrency(net)}</span>
                    </div>
                </div>
                <a href="#" class="health-link" data-health-nav="liabilities">${t('health.viewBudget')} &rarr;</a>
            </div>
    `;
}

function healthBudgetCardHtml(app, m) {
    const { cashFlowIncome, budgetCategories } = m;
    return `
            <!-- Budget Allocation -->
            <div class="health-metric-card" data-card-nav="liabilities">
                <div class="health-card-header">
                    <span class="health-card-title">${t('health.budgetTitle')}</span>
                    ${budgetCategories.some(c => !c.isDebt) ? `
                        <button type="button" class="health-budget-thresholds-btn" id="healthBudgetThresholdsBtn"
                                title="${t('health.budgetThresholdsBtnTitle')}" aria-label="${t('health.budgetThresholdsBtnTitle')}">&#9881;</button>
                    ` : ''}
                </div>
                <p class="health-card-desc">${t('health.budgetDesc')}</p>
                ${cashFlowIncome === 0 || budgetCategories.length === 0 ? `
                    <div class="health-empty-state">
                        <span class="health-empty-sub">${t('health.budgetEmptySub')}</span>
                    </div>
                ` : budgetCategories.map(({ cat, total, pct, isDebt }) => {
                    const barPct   = Math.min(pct * 100, 100);
                    const stCls    = isDebt
                        ? (pct < 0.15 ? 'health-status--green' : pct < 0.20 ? 'health-status--yellow' : 'health-status--red')
                        : budgetCategoryStatusCls(app, pct, cat);
                    return `
                        <div class="health-budget-row">
                            <div class="health-budget-cat-hd">
                                <span class="health-budget-cat-name">${escapeHtml(cat)}</span>
                                <span class="health-badge health-badge--sm ${stCls}">${(pct * 100).toFixed(1)}%</span>
                            </div>
                            <div class="progress-bar health-compact-bar">
                                <div class="progress-fill ${statusFillCls(stCls)}" data-progress-width="${Math.round(barPct)}"></div>
                            </div>
                            <div class="health-budget-cat-amt">${formatCurrency(total)}${t('health.perMonthSuffix')}</div>
                        </div>`;
                }).join('')}
                ${budgetCategories.length > 0 ? `<a href="#" class="health-link" data-health-nav="liabilities">${t('health.editBudget')} &rarr;</a>` : ''}
            </div>
    `;
}

function healthCreditUtilCardHtml(app, m) {
    const { activeDebts, totalCreditBalance, totalCreditLimit, rawUtilPct, utilDisplayPct, utilSt, hasUtilData, cardRows, personRows } = m;
    return `
            <!-- Credit Utilization -->
            <div class="health-metric-card" id="healthCreditUtilCard" data-card-nav="liabilities">
                <div class="health-card-header">
                    <span class="health-card-title">Credit Utilization</span>
                    ${hasUtilData ? `<span class="health-badge ${utilSt.cls}">${utilSt.label}</span>` : ''}
                </div>
                <p class="health-card-desc">Total balance vs. credit limit across all credit cards with a limit set.</p>
                ${!hasUtilData ? `
                    <div class="health-empty-state">
                        <span class="health-empty-sub">No credit limits set on any credit card debt.</span>
                    </div>
                    <a href="#" class="health-link" data-health-nav="liabilities">Set a credit limit &rarr;</a>
                    ${renderCardUtilBreakdownHtml(cardRows)}
                    ${renderCreditFactorsHtml({ hasUtilData, rawUtilPct, debts: activeDebts })}
                ` : `
                    <div class="health-timeline-hero">
                        <span class="health-timeline-value">${rawUtilPct}${rawUtilPct >= 100 ? '<span class="health-timeline-unit"> ⚠</span>' : ''}</span>
                        <span class="health-timeline-unit">%</span>
                    </div>
                    <div class="health-progress-label">
                        <span>Used credit</span>
                        <span>${utilDisplayPct}%${rawUtilPct > 100 ? ' (over limit)' : ''}</span>
                    </div>
                    <div class="progress-bar health-compact-bar">
                        <div class="progress-fill ${statusFillCls(utilSt.cls)}" data-progress-width="${utilDisplayPct}"></div>
                    </div>
                    <div class="health-metric-detail">
                        <span>Balance: ${formatCurrency(totalCreditBalance)}</span>
                        <span>Limit: ${formatCurrency(totalCreditLimit)}</span>
                    </div>
                    ${personRows.length > 0 ? `
                        <div class="health-person-util-list">
                            ${personRows.map(({ p, pUtilRaw, pUtilDisp, pUtilSt, pLimit, pBalance, pDtiRaw }) => `
                                <div class="health-person-util-row">
                                    <div class="health-person-util-hd">
                                        <span class="health-person-util-name">${escapeHtml(p.name)}</span>
                                        <span class="health-badge health-badge--sm ${pUtilSt.cls}">${t('health.personUtilized', { pct: pUtilRaw })}</span>
                                        ${pDtiRaw !== null ? `<span class="health-person-util-dti">&middot; ${t('health.personDti', { pct: pDtiRaw })}</span>` : ''}
                                    </div>
                                    <div class="progress-bar health-compact-bar">
                                        <div class="progress-fill ${statusFillCls(pUtilSt.cls)}" data-progress-width="${pUtilDisp}"></div>
                                    </div>
                                    ${pLimit > 0 ? `<div class="health-person-util-detail">${formatCurrency(pBalance)} of ${formatCurrency(pLimit)}</div>` : '<div class="health-person-util-detail">No credit cards assigned</div>'}
                                </div>`).join('')}
                        </div>
                    ` : ''}
                    ${renderCardUtilBreakdownHtml(cardRows)}
                    <a href="#" class="health-link" data-health-nav="liabilities">Manage debts &rarr;</a>
                    ${renderCreditFactorsHtml({ hasUtilData, rawUtilPct, debts: activeDebts })}
                `}
            </div>
    `;
}

function healthInterestBurdenCardHtml(app, m) {
    const { monthlyIncome, hasDebts, monthlyInterest, ibPct, ibSt } = m;
    return `
            <!-- Interest Burden Rate -->
            <div class="health-metric-card" id="healthInterestBurdenCard" data-card-nav="liabilities">
                <div class="health-card-header">
                    <span class="health-card-title">Interest Burden Rate</span>
                    ${hasDebts ? `<span class="health-badge ${ibSt.cls}">${ibSt.label}</span>` : ''}
                </div>
                <p class="health-card-desc">Monthly interest cost as a % of income. Above 10% signals high-cost debt dragging on your finances.</p>
                ${!hasDebts ? `
                    <div class="health-empty-state">
                        <span class="health-empty-sub">No active debts.</span>
                    </div>
                ` : `
                    <div class="health-timeline-hero">
                        <span class="health-timeline-value">${ibPct.toFixed(1)}</span>
                        <span class="health-timeline-unit">%</span>
                    </div>
                    <div class="health-metric-detail">
                        <span>Interest: ${formatCurrency(monthlyInterest)}/mo</span>
                        <span>Income: ${formatCurrency(monthlyIncome)}/mo</span>
                    </div>
                `}
                <a href="#" class="health-link" data-health-nav="liabilities">Manage debts &rarr;</a>
            </div>
    `;
}

function healthDebtToAssetCardHtml(app, m) {
    const { dtaAssets, propertyAssets, dtaLiabilities, dtaRatio, dtaSt, accounts } = m;
    return `
            <!-- Debt-to-Asset Ratio -->
            <div class="health-metric-card" id="healthDebtToAssetCard" data-card-nav="accounts">
                <div class="health-card-header">
                    <span class="health-card-title">${t('health.dtaTitle')}</span>
                    ${dtaSt ? `<span class="health-badge ${dtaSt.cls}">${dtaSt.label}</span>` : ''}
                </div>
                <p class="health-card-desc">${t('health.dtaDesc')}</p>
                ${dtaAssets === 0 ? `
                    <div class="health-empty-state">
                        <span class="health-empty-sub">${t('health.dtaNoAssets')}</span>
                    </div>
                    <a href="#" class="health-link" data-health-nav="accounts">${t('health.dtaAddAccounts')} &rarr;</a>
                ` : `
                    <div class="health-timeline-hero">
                        <span class="health-timeline-value">${dtaRatio.toFixed(2)}</span>
                    </div>
                    <div class="health-metric-detail">
                        <span>${t('health.dtaLiabilities', { amount: formatCurrency(dtaLiabilities) })}</span>
                        <span>${t('health.dtaAssets', { amount: formatCurrency(dtaAssets) })}</span>
                        ${propertyAssets > 0 ? `<span>${escapeHtml(t('assets.health.property', { amount: formatCurrency(propertyAssets) }))}</span>` : ''}
                    </div>
                    <a href="#" class="health-link" data-health-nav="accounts">${t('health.dtaViewAccounts')} &rarr;</a>
                `}
            </div>
    `;
}

function healthFireCardHtml(app, m) {
    const { net, annualExpenses, fireNumber, fireGuaranteedIncome: g, fireRateDisplay, fireMultDisplay, currentNetWorth, fireStatus } = m;
    const guaranteedLine = g && annualExpenses > 0 && (g.annual > 0 || g.later > 0)
        ? `<p class="health-card-desc" id="healthFireGuaranteed">${escapeHtml([
            g.annual > 0 ? (g.annual >= annualExpenses ? t('health.fireCovered') : t('health.fireGuaranteed', { amount: formatCurrency(g.annual) })) : '',
            g.later > 0 ? plural(app.retirementTargetDate ? 'health.fireGuaranteedLater' : 'health.fireGuaranteedNotStarted', g.later) : ''
        ].filter(Boolean).join(' '))}</p>`
        : '';
    return `
            <!-- FIRE Number -->
            <div class="health-metric-card" id="healthFireCard" data-card-nav="savings">
                <div class="health-card-header">
                    <span class="health-card-title">${t('health.fireTitle')}</span>
                    ${annualExpenses > 0 ? `<span class="health-badge ${fireStatus.cls}">${fireStatus.label}</span>` : ''}
                </div>
                <p class="health-card-desc">${t('health.fireDesc')}</p>
                ${annualExpenses > 0 ? `<p class="health-card-desc" id="healthFireDollars">${escapeHtml(t('dollars.healthFireNote'))}</p>` : ''}
                ${guaranteedLine}
                <div class="health-fire-controls">
                    <div class="health-surplus-ctrl-group">
                        <label class="health-surplus-label" for="healthFireMultiplier">${t('health.fireMultiplierLabel')}</label>
                        <input type="number" class="health-surplus-input" id="healthFireMultiplier" value="${fireMultDisplay}" min="0.01" max="${FIRE_MULTIPLIER_MAX}" step="any" inputmode="decimal" aria-describedby="healthFireError">
                    </div>
                    <div class="health-surplus-ctrl-group">
                        <label class="health-surplus-label" for="healthFireRate">${t('health.fireRateLabel')}</label>
                        <input type="number" class="health-surplus-input" id="healthFireRate" value="${fireRateDisplay}" min="0.1" max="100" step="any" inputmode="decimal" aria-describedby="healthFireError">
                    </div>
                </div>
                <p class="health-fire-error" id="healthFireError" role="alert" hidden></p>
                ${annualExpenses === 0 ? `
                    <div class="health-empty-state">
                        <span class="health-empty-sub">${t('health.fireNoExpenses')}</span>
                    </div>
                    <a href="#" class="health-link" data-health-nav="income">${t('health.fireViewSavings')} &rarr;</a>
                ` : currentNetWorth >= fireNumber ? `
                    <div class="health-timeline-hero health-timeline-hero--highlight">
                        <span class="health-timeline-value">${t('health.fireAlreadyFi')}</span>
                    </div>
                    <div class="health-metric-detail">
                        <span>FIRE Number: ${formatCurrency(fireNumber)}</span>
                        <span>${t('health.fireNetWorthLive')}: ${formatCurrency(currentNetWorth)}</span>
                    </div>
                    <a href="#" class="health-link" data-health-nav="savings">${t('health.fireViewSavings')} &rarr;</a>
                ` : net > 0 ? `
                    <div class="health-timeline-hero">
                        <span class="health-timeline-value">${fireStatus.yearsToFire > 999 ? '999+' : fireStatus.yearsToFire.toFixed(0)}</span>
                        <span class="health-timeline-unit">${t('health.fireYearsAway')}</span>
                    </div>
                    <div class="health-metric-detail">
                        <span>FIRE Number: ${formatCurrency(fireNumber)}</span>
                        <span>${t('health.fireNetWorthLive')}: ${formatCurrency(currentNetWorth)}</span>
                        <span>Monthly Surplus: ${formatCurrency(net)}</span>
                    </div>
                    <a href="#" class="health-link" data-health-nav="savings">${t('health.fireViewSavings')} &rarr;</a>
                ` : `
                    <div class="health-empty-state">
                        <span class="health-empty-sub">No monthly surplus yet</span>
                    </div>
                    <a href="#" class="health-link" data-health-nav="income">${t('health.fireViewSavings')} &rarr;</a>
                `}
            </div>
    `;
}

function healthSurplusCardHtml(app, m) {
    const { accounts, surplusAcctId, surplusWindow, surplusCushion } = m;
    return `
            <!-- Surplus Analysis -->
            <div class="health-metric-card health-surplus-card" data-card-nav="accounts">
                <div class="health-card-header">
                    <span class="health-card-title">Surplus Analysis</span>
                    <span class="health-badge" id="healthSurplusBadge">&mdash;</span>
                </div>
                <p class="health-card-desc">Estimates free cash over a rolling window by subtracting projected expenses (plus a cushion) from your account balance. It starts from your Ledger balance at the start of today and uses the Ledger's amounts, so it always agrees with the Ledger.</p>
                <div class="health-surplus-controls">
                    <div class="health-surplus-ctrl-group">
                        <label class="health-surplus-label" for="healthSurplusAcct">Account</label>
                        <select class="health-surplus-select" id="healthSurplusAcct">
                            ${accounts.length === 0
                                ? '<option value="">No accounts</option>'
                                : accounts.map(a => `<option value="${a.id}"${a.id === surplusAcctId ? ' selected' : ''}>${escapeHtml(a.name)}</option>`).join('')}
                        </select>
                    </div>
                    <div class="health-surplus-ctrl-group">
                        <label class="health-surplus-label" for="healthSurplusWindow">Window</label>
                        <div class="health-surplus-input-wrap">
                            <input type="number" class="health-surplus-input" id="healthSurplusWindow" value="${surplusWindow}" min="7" max="365" step="1">
                            <span class="health-surplus-unit">days</span>
                        </div>
                    </div>
                    <div class="health-surplus-ctrl-group">
                        <label class="health-surplus-label" for="healthSurplusCushion">Cushion</label>
                        <div class="health-surplus-input-wrap">
                            <input type="number" class="health-surplus-input" id="healthSurplusCushion" value="${surplusCushion}" min="0" max="100" step="1">
                            <span class="health-surplus-unit">%</span>
                        </div>
                    </div>
                </div>
                <div id="healthSurplusResult"></div>
                <a href="#" class="health-link" data-health-nav="accounts">View Accounts &rarr;</a>
            </div>
    `;
}

function healthDashboardHtml(app, m) {
    const cards = [
        healthDtiCardHtml,
        healthSavingsCardHtml,
        healthEmergencyFundCardHtml,
        healthTimelineCardHtml,
        healthCashFlowCardHtml,
        healthBudgetCardHtml,
        healthCreditUtilCardHtml,
        healthInterestBurdenCardHtml,
        healthDebtToAssetCardHtml,
        healthFireCardHtml,
        healthSurplusCardHtml
    ].map(card => card(app, m)).join('\n');
    return `
        ${healthHeaderHtml(m)}
        <div class="health-metrics-grid">
${cards}
        </div>
        ${m.hasAnyData ? renderRecommendationsPanel(m.recommendations) : ''}
    `;
}

function wireHealthShell(app, section, m) {
    const { accounts } = m;
    document.getElementById('healthEmptyStateCta')?.addEventListener('click', () => {
        app.switchPage('accounts');
    });

    section.querySelectorAll('[data-progress-width]').forEach(el =>
        el.style.setProperty('--progress-width', el.dataset.progressWidth + '%'));
}

function renderHealthGauges(app, section, m) {
    const { monthlyIncome, totalDebtMin, cashFlowIncome, dtiPct, dtiSt, housingDebtMin, totalSavingsContrib, savingsPct, savingsSt } = m;
    renderMortgageDtiPanel(app, monthlyIncome, totalDebtMin, housingDebtMin);

    renderChartDataTable('healthDtiGauge', {
        caption: t('health.dtiTitle'),
        columns: [t('health.srTableMetric'), t('health.srTableValue')],
        rows: [
            [t('health.dtiTitle'), `${dtiPct.toFixed(1)}%`],
            [t('health.monthlyDebtPayments'), formatCurrency(totalDebtMin)],
            [t('health.monthlyIncome'), formatCurrency(monthlyIncome)]
        ]
    });
    renderChartDataTable('healthSavingsGauge', {
        caption: t('health.savingsTitle'),
        columns: [t('health.srTableMetric'), t('health.srTableValue')],
        rows: [
            [t('health.savingsTitle'), `${savingsPct.toFixed(1)}%`],
            [t('health.monthlyAmountSaved'), formatCurrency(totalSavingsContrib)],
            [t('health.plannedIncome'), formatCurrency(cashFlowIncome)]
        ]
    });
}

function wireHealthNavLinks(app, root) {
    if (!root) return;
    root.querySelectorAll('[data-health-nav]').forEach(link => {
        link.addEventListener('click', e => {
            e.preventDefault();
            const subTab = link.dataset.healthSubtab;
            if (subTab) app.switchPage(link.dataset.healthNav, { subTab });
            else app.switchPage(link.dataset.healthNav);
        });
    });
}

function wireHealthNav(app, section, m) {
    wireHealthNavLinks(app, section);

    section.querySelectorAll('[data-card-nav]').forEach(card => {
        card.addEventListener('click', e => {
            if (e.target.closest('a, button, input, select, details')) return;
            app.switchPage(card.dataset.cardNav);
        });
    });
}

function wireHealthFireControls(app, section, m) {
    const { fireMultiplier, fmtNum } = m;
    // ── FIRE target multiplier / withdrawal rate (#361) ──────────────────────
    const fireMultInput = document.getElementById('healthFireMultiplier');
    const fireRateInput = document.getElementById('healthFireRate');
    const fireErrorEl   = document.getElementById('healthFireError');
    if (fireMultInput && fireRateInput && fireErrorEl) {
        const commitFire = (source) => {
            const input = source === 'rate' ? fireRateInput : fireMultInput;
            const raw = input.value.trim();
            const n = raw === '' ? NaN : Number(raw);
            let mult = NaN;
            if (Number.isFinite(n) && n > 0) {
                if (source === 'rate') { if (n <= 100) mult = 100 / n; }
                else mult = n;
            }
            if (!Number.isFinite(mult) || mult <= 0 || mult > FIRE_MULTIPLIER_MAX) {
                const msg = t(source === 'rate' ? 'health.fireRateInvalid' : 'health.fireMultiplierInvalid', { max: FIRE_MULTIPLIER_MAX, min: 100 / FIRE_MULTIPLIER_MAX });
                fireMultInput.value = fmtNum(fireMultiplier);
                fireRateInput.value = fmtNum(100 / fireMultiplier);
                fireErrorEl.textContent = msg;
                fireErrorEl.hidden = false;
                input.setAttribute('aria-invalid', 'true');
                return;
            }
            setSetting(app, FIRE_MULTIPLIER, mult);
            renderHealthDashboard(app);
            const again = document.getElementById(source === 'rate' ? 'healthFireRate' : 'healthFireMultiplier');
            if (again) again.focus();
        };
        fireMultInput.addEventListener('change', () => commitFire('multiplier'));
        fireRateInput.addEventListener('change', () => commitFire('rate'));
        [fireMultInput, fireRateInput].forEach(inp => {
            inp.addEventListener('input', () => {
                fireErrorEl.hidden = true;
                fireMultInput.removeAttribute('aria-invalid');
                fireRateInput.removeAttribute('aria-invalid');
            });
        });
    }
}

function wireHealthCardActions(app, section, m) {
    const { budgetCategories, cardRows } = m;
    const healthPrintBtn = document.getElementById('healthPrintBtn');
    if (healthPrintBtn) {
        healthPrintBtn.addEventListener('click', () => window.print());
    }

    // ── Budget category thresholds modal wiring (#250) ───────────────────────
    const budgetThresholdsBtn = document.getElementById('healthBudgetThresholdsBtn');
    if (budgetThresholdsBtn) {
        budgetThresholdsBtn.addEventListener('click', () => {
            openBudgetThresholdsModal(app, budgetCategories.filter(c => !c.isDebt));
        });
    }

    // ── Credit utilization per-card breakdown toggle (#281) ──────────────────
    const cardUtilToggle = document.getElementById('healthCardUtilToggle');
    const cardUtilDetail = document.getElementById('healthCardUtilDetail');
    if (cardUtilToggle && cardUtilDetail) {
        cardUtilToggle.addEventListener('click', () => {
            const expanded = !cardUtilDetail.hidden;
            cardUtilDetail.hidden = expanded;
            cardUtilToggle.setAttribute('aria-expanded', String(!expanded));
            cardUtilToggle.textContent = expanded
                ? `▼ Show per-card breakdown (${cardRows.length})`
                : `▲ Hide per-card breakdown`;
        });
    }
}

function wireHealthSurplusControls(app, section, m) {
    // ── Surplus Analysis wiring ────────────────────────────────────────────────
    renderSurplusSection(app);

    const surplusAcctSel   = document.getElementById('healthSurplusAcct');
    const surplusWinInput  = document.getElementById('healthSurplusWindow');
    const surplusCushInput = document.getElementById('healthSurplusCushion');

    if (surplusAcctSel) {
        surplusAcctSel.addEventListener('change', () => {
            setSetting(app, SURPLUS_ACCOUNT_ID, parseInt(surplusAcctSel.value, 10) || null);
            renderSurplusSection(app);
        });
    }
    if (surplusWinInput) {
        surplusWinInput.addEventListener('change', () => {
            const v = Math.max(7, Math.min(365, parseInt(surplusWinInput.value, 10) || 90));
            surplusWinInput.value = v;
            setSetting(app, SURPLUS_WINDOW_DAYS, v);
            renderSurplusSection(app);
        });
    }
    if (surplusCushInput) {
        surplusCushInput.addEventListener('change', () => {
            const v = Math.max(0, Math.min(100, parseInt(surplusCushInput.value, 10) || 20));
            surplusCushInput.value = v;
            setSetting(app, SURPLUS_CUSHION_PCT, v);
            renderSurplusSection(app);
        });
    }
}

function renderHealthDashboardUncached(app) {
    const section = document.getElementById('healthSection');
    if (!section) return;

    if (app._healthSurplusSparkline){ app._healthSurplusSparkline.destroy(); app._healthSurplusSparkline = null; }

    const m = computeHealthMetrics(app);
    section.innerHTML = healthDashboardHtml(app, m);

    wireHealthShell(app, section, m);
    renderHealthGauges(app, section, m);
    wireHealthNav(app, section, m);
    wireHealthFireControls(app, section, m);
    wireHealthCardActions(app, section, m);
    wireHealthSurplusControls(app, section, m);
    addLateInsights(app, section, m).catch(err => console.error('Late Health insights failed:', err));
}
