// #940: the spending rule (50/30/20 and the like). Pure: shared with the
// server's monthly review (#938), so it imports nothing with DOM or network.
//
// Every Ledger row of one month is put in a group: Needs, Wants or Savings &
// debt (`savings`), or none (shown as uncategorized, never hidden). The share
// of each group is taken of net income (computeMonthlyIncomeForMonth).
import { expandManualSplits, hasSplits } from './manualSplits.js';
import { isRetirementLoan, debtMinimumPayment } from './retirementLoan.js';

export const SPENDING_GROUPS = Object.freeze(['needs', 'wants', 'savings']);

export const SPENDING_RULE_PRESETS = Object.freeze({
    '50/30/20': Object.freeze({ needs: 50, wants: 30, savings: 20 }),
    '70/20/10': Object.freeze({ needs: 70, wants: 20, savings: 10 }),
    '60/20/20': Object.freeze({ needs: 60, wants: 20, savings: 20 })
});

export const DEFAULT_SPENDING_RULE = '50/30/20';

// Suggested groups for the built-in categories; the user's map overrides
// each one, and 'none' takes a category out of the rule.
export const DEFAULT_CATEGORY_GROUPS = Object.freeze({
    'Housing': 'needs', 'Rent / Mortgage': 'needs', 'Utilities': 'needs', 'Groceries': 'needs',
    'Food': 'needs', 'Insurance': 'needs', 'Health': 'needs', 'Childcare': 'needs',
    'Transportation': 'needs', 'Transport': 'needs', 'Education': 'needs',
    'Dining': 'wants', 'Entertainment': 'wants', 'Shopping': 'wants', 'Travel': 'wants',
    'Subscriptions': 'wants', 'Subscription': 'wants', 'Clothing': 'wants', 'Gifts': 'wants', 'Personal': 'wants',
    'Savings': 'savings'
});

// The values the user's map may hold.
export const CATEGORY_GROUP_CHOICES = Object.freeze([...SPENDING_GROUPS, 'none']);

// Money arriving in one of these counts as saved (owner decision, #940).
const SAVING_ACCOUNT_TYPES = new Set(['Savings', 'Investment', 'Retirement']);
const DEBT_CATEGORY = 'Debt Payments';
const TRANSFER_CATEGORY = 'Transfer';
const own = (obj, key) => obj != null && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);
const cents = n => Math.round(n * 100) / 100;

// A preset name, or { needs, wants, savings }: finite percentages 0-100 that
// add up to 100 (to the cent), and no other keys.
export function isValidSpendingRule(rule) {
    if (typeof rule === 'string') return own(SPENDING_RULE_PRESETS, rule);
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) return false;
    const keys = Object.keys(rule);
    if (keys.length !== SPENDING_GROUPS.length || !SPENDING_GROUPS.every(g => keys.includes(g))) return false;
    let sum = 0;
    for (const g of SPENDING_GROUPS) {
        const v = rule[g];
        if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) return false;
        sum += v;
    }
    return Math.abs(sum - 100) < 0.005;
}

// The rule's target percentages; anything invalid is 50/30/20.
export function resolveRuleTargets(rule) {
    if (!isValidSpendingRule(rule)) return { ...SPENDING_RULE_PRESETS[DEFAULT_SPENDING_RULE] };
    const src = typeof rule === 'string' ? SPENDING_RULE_PRESETS[rule] : rule;
    return { needs: src.needs, wants: src.wants, savings: src.savings };
}

// The group of a category, or null when it has none.
export function categoryGroup(category, groups) {
    const name = String(category ?? '');
    const chosen = own(groups, name) ? groups[name] : undefined;
    if (chosen === 'none') return null;
    if (SPENDING_GROUPS.includes(chosen)) return chosen;
    return own(DEFAULT_CATEGORY_GROUPS, name) ? DEFAULT_CATEGORY_GROUPS[name] : null;
}

// One month of Ledger rows as { group, category, amount } (amount positive).
// ctx: { accounts, debts, incomes, categoryGroups }.
export function classifySpending(transactions, ctx = {}) {
    const accountsById = new Map((ctx.accounts || []).filter(Boolean).map(a => [String(a.id), a]));
    const debtsById = new Map((ctx.debts || []).filter(Boolean).map(d => [String(d.id), d]));
    const groups = ctx.categoryGroups || {};
    const minimumLeft = new Map(); // debt id -> what is still "minimum" this month
    const out = [];
    const push = (group, category, amount) => { if (amount > 0) out.push({ group, category, amount: cents(amount) }); };

    for (const tx of Array.isArray(transactions) ? transactions : []) {
        if (!tx) continue;
        const amount = Number(tx.amount);
        if (typeof tx.amount !== 'number' || !Number.isFinite(amount) || amount === 0) continue;

        if (tx.type === 'transfer' || tx.isTransferLeg === true) {
            // Counted once, on the leg arriving in a saving account, unless it
            // came from another saving account (that is moving, not saving).
            if (amount <= 0) continue;
            const to = accountsById.get(String(tx.accountId));
            const from = accountsById.get(String(tx.counterpartAccountId));
            if (to && SAVING_ACCOUNT_TYPES.has(to.type) && !(from && SAVING_ACCOUNT_TYPES.has(from.type))) {
                push('savings', TRANSFER_CATEGORY, amount);
            }
            continue;
        }
        if (amount >= 0) continue; // income, bonuses, reimbursements, refunds

        const paid = -amount;
        if (tx.type === 'debt') {
            const key = String(tx.sourceId);
            const debt = debtsById.get(key);
            // A 401(k) loan repays your own plan: Savings & debt (owner decision).
            if (!debt || isRetirementLoan(debt)) { push('savings', DEBT_CATEGORY, paid); continue; }
            if (!minimumLeft.has(key)) minimumLeft.set(key, Math.max(0, debtMinimumPayment(debt, ctx.incomes)));
            const toMinimum = Math.min(paid, minimumLeft.get(key));
            minimumLeft.set(key, minimumLeft.get(key) - toMinimum);
            push('needs', DEBT_CATEGORY, toMinimum);
            push('savings', DEBT_CATEGORY, paid - toMinimum);
            continue;
        }
        if (tx.type === 'savings') { push('savings', tx.category || 'Savings', paid); continue; }
        if (tx.type === 'manual' && hasSplits(tx)) {
            for (const part of expandManualSplits(tx)) {
                const partPaid = -Number(part.amount);
                if (partPaid > 0) push(categoryGroup(part.category, groups), part.category, partPaid);
            }
            continue;
        }
        if (['bill', 'expense', 'recurring', 'manual'].includes(tx.type)) {
            const category = tx.category || 'Other';
            push(categoryGroup(category, groups), category, paid);
        }
    }
    return out;
}

// The rule for one month: each group's actual, its share of net income, the
// target and the gap (positive = over the target), plus what has no group.
export function computeSpendingRule(transactions, ctx = {}) {
    const net = Number(ctx.netIncome);
    const netIncome = Number.isFinite(net) && net > 0 ? cents(net) : 0;
    const targets = resolveRuleTargets(ctx.rule);
    const totals = { needs: 0, wants: 0, savings: 0 };
    const loose = new Map();
    let uncategorized = 0;
    for (const { group, category, amount } of classifySpending(transactions, ctx)) {
        if (group) totals[group] += amount;
        else { uncategorized += amount; loose.set(category, (loose.get(category) || 0) + amount); }
    }
    const share = v => (netIncome > 0 ? (v * 100) / netIncome : null);
    const groups = SPENDING_GROUPS.map(group => {
        const actual = cents(totals[group]);
        const target = cents((netIncome * targets[group]) / 100);
        return { group, actual, pct: share(actual), targetPct: targets[group], target, gap: cents(actual - target) };
    });
    const categories = [...loose].map(([category, total]) => ({ category, total: cents(total) }))
        .sort((a, b) => (b.total - a.total) || a.category.localeCompare(b.category));
    const looseTotal = cents(uncategorized);
    return { netIncome, rule: targets, groups, uncategorized: { actual: looseTotal, pct: share(looseTotal), categories } };
}
