// #940: the spending rule's settings: the rule (a preset or custom:n/n/n)
// and one scg:<category> group per category. Pure and tiny: settingsSchema.js
// (first paint, and the server) validates with it; the arithmetic is in
// spendingRuleCore.js, which loads only where the rule is shown.

const own = (obj, key) => obj != null && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);

export const SPENDING_GROUPS = Object.freeze(['needs', 'wants', 'savings']);

export const SPENDING_RULE_PRESETS = Object.freeze({
    '50/30/20': Object.freeze({ needs: 50, wants: 30, savings: 20 }),
    '70/20/10': Object.freeze({ needs: 70, wants: 20, savings: 10 }),
    '60/20/20': Object.freeze({ needs: 60, wants: 20, savings: 20 })
});

export const DEFAULT_SPENDING_RULE = '50/30/20';

// The values the user's map may hold.
export const CATEGORY_GROUP_CHOICES = Object.freeze([...SPENDING_GROUPS, 'none']);

// A rule is a plan setting (one string, like every setting): a preset name,
// or 'custom:<needs>/<wants>/<savings>', percentages 0-100 adding up to 100.
const CUSTOM_RULE_RE = /^custom:(\d{1,3}(?:\.\d{1,2})?)\/(\d{1,3}(?:\.\d{1,2})?)\/(\d{1,3}(?:\.\d{1,2})?)$/;

function parseCustomRule(rule) {
    const m = typeof rule === 'string' ? CUSTOM_RULE_RE.exec(rule) : null;
    if (!m) return null;
    const [needs, wants, savings] = m.slice(1).map(Number);
    if ([needs, wants, savings].some(v => v > 100)) return null;
    return Math.abs(needs + wants + savings - 100) < 0.005 ? { needs, wants, savings } : null;
}

export function isValidSpendingRule(rule) {
    if (typeof rule !== 'string') return false;
    return own(SPENDING_RULE_PRESETS, rule) || parseCustomRule(rule) !== null;
}

// The setting value for custom percentages, or null when they do not add up.
export function customRuleValue({ needs, wants, savings } = {}) {
    const value = `custom:${needs}/${wants}/${savings}`;
    return parseCustomRule(value) ? value : null;
}

// The rule's target percentages; anything invalid is 50/30/20.
export function resolveRuleTargets(rule) {
    const src = own(SPENDING_RULE_PRESETS, rule) ? SPENDING_RULE_PRESETS[rule]
        : parseCustomRule(rule) || SPENDING_RULE_PRESETS[DEFAULT_SPENDING_RULE];
    return { needs: src.needs, wants: src.wants, savings: src.savings };
}

// The user's group for a category is one setting per category, keyed like the
// bct: budget thresholds (lower-cased, so Dining and dining share one).
export const SPENDING_GROUP_KEY_RE = /^scg:([^:]{1,60})$/;
const FORBIDDEN_NAMES = new Set(['__proto__', 'constructor', 'prototype']);

export function spendingGroupKey(category) {
    return `scg:${String(category).toLowerCase()}`;
}

// { lower-cased category: group } from the settings rows, valid keys only.
export function groupsFromSettings(settings) {
    const out = {};
    for (const row of Array.isArray(settings) ? settings : []) {
        const m = row && typeof row.key === 'string' ? SPENDING_GROUP_KEY_RE.exec(row.key) : null;
        if (!m || FORBIDDEN_NAMES.has(m[1]) || !CATEGORY_GROUP_CHOICES.includes(row.value)) continue;
        out[m[1]] = row.value;
    }
    return out;
}
