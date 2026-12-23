// #940: the Spending rule card (Category budgets panel) and the per-category
// group picker. The arithmetic is spendingRuleCore.js (pure, shared with the
// server); this module only reads app state and draws.
//
// Every export is a hoisted function declaration: categoryBudgets.js imports
// this module and sits on the ui.js import cycle (see CLAUDE.md).
import { escapeHtml, formatCurrency, computeMonthlyIncomeForMonth, formatMonthLong } from './utils.js';
import { t, categoryLabel } from './i18n.js';
import { getLedgerTransactionsForMonth } from './ledgerTransactions.js';
import { getSetting, setSetting } from './settings.js';
import { SPENDING_RULE } from './settingsSchema.js';
import {
    SPENDING_GROUPS, SPENDING_RULE_PRESETS, DEFAULT_SPENDING_RULE, CATEGORY_GROUP_CHOICES,
    categoryGroup, computeSpendingRule, customRuleValue, groupsFromSettings, isValidSpendingRule,
    resolveRuleTargets, spendingGroupKey, needsOverLimit, NEEDS_INSIGHT_LIMIT_PCT
} from './spendingRuleCore.js';
import { withProjectionCache } from './projectionCache.js';

export function getSpendingRule(app) {
    const value = getSetting(app, SPENDING_RULE, DEFAULT_SPENDING_RULE);
    return isValidSpendingRule(value) ? value : DEFAULT_SPENDING_RULE;
}

export function getCategoryGroups(app) {
    return groupsFromSettings(app.settings);
}

// The group a category is in today: the user's choice, the suggestion, or 'none'.
export function getCategoryGroupChoice(app, category) {
    return categoryGroup(category, getCategoryGroups(app)) || 'none';
}

export function setCategoryGroup(app, category, group) {
    if (!CATEGORY_GROUP_CHOICES.includes(group)) return false;
    setSetting(app, spendingGroupKey(category), group);
    return true;
}

// The rule for one month of this user's Ledger.
export function computeSpendingRuleForMonth(app, year, month) {
    const { monthlyTotal } = computeMonthlyIncomeForMonth(app.incomes, app.bonuses, year, month);
    return computeSpendingRule(getLedgerTransactionsForMonth(app, year, month), {
        netIncome: monthlyTotal,
        accounts: app.accounts,
        debts: app.debts,
        incomes: app.incomes,
        categoryGroups: getCategoryGroups(app),
        rule: getSpendingRule(app)
    });
}

const pctText = pct => `${Math.round(pct)}%`;

function groupHtml(g) {
    const name = t(`spendingRule.group.${g.group}`);
    const line = g.pct === null
        ? t('spendingRule.lineNoIncome', { group: name, amount: formatCurrency(g.actual) })
        : t('spendingRule.line', { group: name, pct: pctText(g.pct), target: pctText(g.targetPct) });
    let gap = '';
    if (g.pct !== null && Math.abs(g.gap) >= 0.005) {
        gap = t(g.gap > 0 ? 'spendingRule.over' : 'spendingRule.under', { amount: formatCurrency(Math.abs(g.gap)) });
    }
    // The bar runs to 100% of net income; past it, it shows full.
    const value = g.pct === null ? 0 : Math.min(100, Math.max(0, g.pct));
    const over = g.pct !== null && g.gap > 0.005;
    return `<div class="sr-group" data-group="${g.group}">
        <div class="sr-group-head"><span class="sr-group-line">${escapeHtml(line)}</span> <span class="sr-gap${over ? ' sr-over' : ''}">${escapeHtml(gap)}</span></div>
        <progress class="sr-bar sr-bar-${g.group}" max="100" value="${value.toFixed(1)}" aria-label="${escapeHtml(line)}"></progress>
    </div>`;
}

function customInputsHtml(targets, custom) {
    const input = g => `<label class="sr-custom-field"><span>${escapeHtml(t(`spendingRule.group.${g}`))}</span>
        <input type="number" class="sr-custom-input" data-group="${g}" min="0" max="100" step="1" value="${escapeHtml(String(targets[g]))}"></label>`;
    return `<div class="sr-custom${custom ? '' : ' hidden'}" id="spendingRuleCustom">
        ${SPENDING_GROUPS.map(input).join('')}
        <span class="sr-custom-error hidden" id="spendingRuleCustomError" role="alert">${escapeHtml(t('spendingRule.errCustom'))}</span>
    </div>`;
}

export function spendingRuleCardHtml(app, year, month) {
    const rule = getSpendingRule(app);
    const custom = !Object.prototype.hasOwnProperty.call(SPENDING_RULE_PRESETS, rule);
    const r = computeSpendingRuleForMonth(app, year, month);
    const options = Object.keys(SPENDING_RULE_PRESETS)
        .map(p => `<option value="${p}"${p === rule ? ' selected' : ''}>${escapeHtml(p)}</option>`).join('')
        + `<option value="custom"${custom ? ' selected' : ''}>${escapeHtml(t('spendingRule.custom'))}</option>`;
    const loose = r.uncategorized.actual > 0
        ? `<p class="sr-loose">${escapeHtml(t('spendingRule.uncategorized', {
            amount: formatCurrency(r.uncategorized.actual),
            categories: r.uncategorized.categories.slice(0, 5).map(c => categoryLabel(c.category)).join(', ')
        }))}</p>` : '';
    const noIncome = r.netIncome > 0 ? '' : `<p class="sr-note">${escapeHtml(t('spendingRule.noIncome'))}</p>`;
    return `<section class="sr-card" id="spendingRuleCard" aria-labelledby="spendingRuleTitle">
        <h4 class="sr-title" id="spendingRuleTitle">${escapeHtml(t('spendingRule.title'))}</h4>
        <p class="sr-help">${escapeHtml(t('spendingRule.help', { month: formatMonthLong(new Date(year, month, 1)), income: formatCurrency(r.netIncome) }))}</p>
        <div class="sr-rule">
            <label for="spendingRuleSelect">${escapeHtml(t('spendingRule.ruleLabel'))}</label>
            <select id="spendingRuleSelect" class="select-styled">${options}</select>
        </div>
        ${customInputsHtml(resolveRuleTargets(rule), custom)}
        ${noIncome}
        <div class="sr-groups">${r.groups.map(groupHtml).join('')}</div>
        ${loose}
    </section>`;
}

// Saves on change, like every setting; rerender() redraws the panel.
export function wireSpendingRuleCard(container, app, rerender) {
    const select = container.querySelector('#spendingRuleSelect');
    if (!select) return;
    const customBox = container.querySelector('#spendingRuleCustom');
    const error = container.querySelector('#spendingRuleCustomError');
    const saveCustom = () => {
        const values = {};
        for (const input of customBox.querySelectorAll('.sr-custom-input')) values[input.dataset.group] = Number(input.value);
        const value = customRuleValue(values);
        error.classList.toggle('hidden', value !== null);
        if (value === null) return;
        setSetting(app, SPENDING_RULE, value);
        rerender();
    };
    select.addEventListener('change', () => {
        if (select.value === 'custom') { customBox.classList.remove('hidden'); saveCustom(); return; }
        setSetting(app, SPENDING_RULE, select.value);
        rerender();
    });
    customBox.addEventListener('change', e => { if (e.target.closest('.sr-custom-input')) saveCustom(); });
}

// The group select of one budget row.
export function categoryGroupSelectHtml(app, category, label) {
    const current = getCategoryGroupChoice(app, category);
    const options = CATEGORY_GROUP_CHOICES
        .map(g => `<option value="${g}"${g === current ? ' selected' : ''}>${escapeHtml(t(`spendingRule.group.${g}`))}</option>`).join('');
    return `<select class="cb-group select-styled" aria-label="${escapeHtml(t('spendingRule.groupAria', { name: label }))}">${options}</select>`;
}

// Health insight (#940): Needs above 60% of net income in each of the last
// two complete months. A recommendation for health.js, or null.
export function needsRecommendation(app, today = new Date()) {
    const months = withProjectionCache(app, () => [2, 1].map(back => {
        const d = new Date(today.getFullYear(), today.getMonth() - back, 1);
        return computeSpendingRuleForMonth(app, d.getFullYear(), d.getMonth());
    }));
    if (!needsOverLimit(months)) return null;
    const pct = Math.round(months[1].groups.find(g => g.group === 'needs').pct);
    return {
        metric: t('spendingRule.health.metric'),
        value: `${pct}%`,
        text: t('spendingRule.health.text', { pct: `${pct}%`, limit: `${NEEDS_INSIGHT_LIMIT_PCT}%` }),
        actionLabel: t('spendingRule.health.action'),
        actionPage: 'liabilities',
        actionSubTab: 'expenses',
        severity: 0.75
    };
}
