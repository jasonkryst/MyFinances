// #940: the spending rule (50/30/20 and friends): which group each Ledger row
// lands in, and the actual share of net income against the rule's target.
import {
    SPENDING_GROUPS, SPENDING_RULE_PRESETS, DEFAULT_CATEGORY_GROUPS,
    resolveRuleTargets, categoryGroup, classifySpending, computeSpendingRule, isValidSpendingRule,
    customRuleValue, spendingGroupKey, groupsFromSettings, SPENDING_GROUP_KEY_RE, needsOverLimit, NEEDS_INSIGHT_LIMIT_PCT
} from '../../src/spendingRuleCore.js';

const ACCOUNTS = [
    { id: 1, name: 'Checking', type: 'Checking' },
    { id: 2, name: 'Emergency', type: 'Savings' },
    { id: 3, name: 'Brokerage', type: 'Investment' },
    { id: 4, name: '401k', type: 'Retirement', retirementSubtype: '401k' },
    { id: 5, name: 'High yield', type: 'Savings' }
];
const DEBTS = [
    { id: 10, name: 'Card', debtType: 'creditCard', minimumPayment: 50 },
    { id: 11, name: '401k loan', debtType: 'retirementLoan', incomeId: 1 }
];
const ctx = (extra = {}) => ({ accounts: ACCOUNTS, debts: DEBTS, incomes: [], categoryGroups: {}, ...extra });

describe('resolveRuleTargets', () => {
    test('the presets, and 50/30/20 by default', () => {
        expect(resolveRuleTargets(undefined)).toEqual({ needs: 50, wants: 30, savings: 20 });
        expect(resolveRuleTargets('70/20/10')).toEqual({ needs: 70, wants: 20, savings: 10 });
        expect(resolveRuleTargets('60/20/20')).toEqual({ needs: 60, wants: 20, savings: 20 });
        expect(Object.keys(SPENDING_RULE_PRESETS)).toEqual(['50/30/20', '70/20/10', '60/20/20']);
    });
    test('custom percentages that add up to 100', () => {
        expect(resolveRuleTargets('custom:55/25/20')).toEqual({ needs: 55, wants: 25, savings: 20 });
        expect(resolveRuleTargets('custom:33.5/33.5/33')).toEqual({ needs: 33.5, wants: 33.5, savings: 33 });
        expect(customRuleValue({ needs: 55, wants: 25, savings: 20 })).toBe('custom:55/25/20');
        expect(customRuleValue({ needs: 55, wants: 25, savings: 21 })).toBe(null);
    });
    test('anything else falls back to 50/30/20', () => {
        for (const bad of ['80/10/10', 'custom:50/30/30', 'custom:-10/90/20', 'custom:x/50/50', 'custom:50/50',
            'custom:50/30/20/0', 'custom:1e2/0/0', 'custom: 50/30/20', { needs: 50, wants: 30, savings: 20 }, null, 7, []]) {
            expect(resolveRuleTargets(bad)).toEqual({ needs: 50, wants: 30, savings: 20 });
        }
    });
    test('isValidSpendingRule accepts presets and custom rules adding up to 100 only', () => {
        expect(isValidSpendingRule('50/30/20')).toBe(true);
        expect(isValidSpendingRule('custom:33.5/33.5/33')).toBe(true);
        expect(isValidSpendingRule('custom:100/0/0')).toBe(true);
        expect(isValidSpendingRule('custom:50/30/21')).toBe(false);
        expect(isValidSpendingRule('custom:101/0/-1')).toBe(false);
        expect(isValidSpendingRule('custom:' + '1'.repeat(300) + '/0/0')).toBe(false);
        expect(isValidSpendingRule('nonsense')).toBe(false);
    });
});

describe('categoryGroup', () => {
    test('defaults for the built-in categories', () => {
        expect(SPENDING_GROUPS).toEqual(['needs', 'wants', 'savings']);
        expect(categoryGroup('Housing', {})).toBe('needs');
        expect(categoryGroup('Groceries', {})).toBe('needs');
        expect(categoryGroup('Dining', {})).toBe('wants');
        expect(categoryGroup('Travel', {})).toBe('wants');
        expect(categoryGroup('Savings', {})).toBe('savings');
        expect(DEFAULT_CATEGORY_GROUPS.Insurance).toBe('needs');
    });
    test("the user's choice wins, and an unknown category has no group", () => {
        expect(categoryGroup('Dining', { Dining: 'needs' })).toBe('needs');
        expect(categoryGroup('Hobbies', { Hobbies: 'wants' })).toBe('wants');
        expect(categoryGroup('Hobbies', {})).toBe(null);
        expect(categoryGroup('Other', {})).toBe(null);
    });
    test("'none' takes a default category out of the rule; junk values are ignored", () => {
        expect(categoryGroup('Housing', { Housing: 'none' })).toBe(null);
        expect(categoryGroup('Housing', { Housing: 'luxury' })).toBe('needs');
        expect(categoryGroup('constructor', {})).toBe(null);
        expect(categoryGroup('toString', null)).toBe(null);
    });
});

describe('classifySpending', () => {
    test('bills, recurring and manual outflows go to their category group', () => {
        const rows = classifySpending([
            { type: 'bill', amount: -1200, category: 'Housing' },
            { type: 'recurring', amount: -80, category: 'Dining' },
            { type: 'manual', amount: -40, category: 'Hobbies' },
            { type: 'expense', amount: -15, category: 'Travel' }
        ], ctx());
        expect(rows).toEqual([
            { group: 'needs', category: 'Housing', amount: 1200 },
            { group: 'wants', category: 'Dining', amount: 80 },
            { group: null, category: 'Hobbies', amount: 40 },
            { group: 'wants', category: 'Travel', amount: 15 }
        ]);
    });
    test('income, bonuses, reimbursements and manual inflows are not spending', () => {
        expect(classifySpending([
            { type: 'income', amount: 3000 },
            { type: 'bonus', amount: 500 },
            { type: 'recurring', amount: 20, category: 'Reimbursement' },
            { type: 'manual', amount: 75, category: 'Dining' }
        ], ctx())).toEqual([]);
    });
    test('a split manual outflow counts each split in its own group', () => {
        const rows = classifySpending([{
            type: 'manual', amount: -100, category: 'Groceries',
            splits: [{ category: 'Groceries', amount: -70 }, { category: 'Dining', amount: -30 }]
        }], ctx());
        expect(rows).toEqual([
            { group: 'needs', category: 'Groceries', amount: 70 },
            { group: 'wants', category: 'Dining', amount: 30 }
        ]);
    });
    test('a debt payment is Needs up to its minimum and Savings & debt above it, per debt per month', () => {
        const rows = classifySpending([
            { type: 'debt', sourceId: 10, amount: -30 },
            { type: 'debt', sourceId: 10, amount: -100 }
        ], ctx());
        expect(rows).toEqual([
            { group: 'needs', category: 'Debt Payments', amount: 30 },
            { group: 'needs', category: 'Debt Payments', amount: 20 },
            { group: 'savings', category: 'Debt Payments', amount: 80 }
        ]);
    });
    test('a payment on a debt with no minimum, or one no longer listed, is all extra', () => {
        const rows = classifySpending([
            { type: 'debt', sourceId: 99, amount: -40 }
        ], ctx());
        expect(rows).toEqual([{ group: 'savings', category: 'Debt Payments', amount: 40 }]);
    });
    test('a 401(k) loan payment counts as Savings & debt', () => {
        expect(classifySpending([{ type: 'debt', sourceId: 11, amount: -150 }], ctx()))
            .toEqual([{ group: 'savings', category: 'Debt Payments', amount: 150 }]);
    });
    test('sinking fund and savings contributions count as Savings & debt', () => {
        expect(classifySpending([{ type: 'savings', amount: -200, category: 'Savings' }], ctx()))
            .toEqual([{ group: 'savings', category: 'Savings', amount: 200 }]);
    });
    test('a transfer counts once, on the leg arriving in a savings, investment or retirement account', () => {
        const rows = classifySpending([
            { type: 'transfer', accountId: 1, counterpartAccountId: 2, amount: -300 },
            { type: 'transfer', accountId: 2, counterpartAccountId: 1, amount: 300 },
            { type: 'recurring', isTransferLeg: true, accountId: 1, counterpartAccountId: 3, amount: -100, category: 'Transfer' },
            { type: 'recurring', isTransferLeg: true, accountId: 3, counterpartAccountId: 1, amount: 100, category: 'Transfer' },
            { type: 'transfer', accountId: 4, counterpartAccountId: 1, amount: 50 }
        ], ctx());
        expect(rows).toEqual([
            { group: 'savings', category: 'Transfer', amount: 300 },
            { group: 'savings', category: 'Transfer', amount: 100 },
            { group: 'savings', category: 'Transfer', amount: 50 }
        ]);
    });
    test('other transfers are ignored: out of savings, between checking accounts, or savings to savings', () => {
        expect(classifySpending([
            { type: 'transfer', accountId: 1, counterpartAccountId: 2, amount: 300 },
            { type: 'transfer', accountId: 2, counterpartAccountId: 5, amount: 300 },
            { type: 'transfer', accountId: 1, counterpartAccountId: 99, amount: 20 },
            { type: 'transfer', accountId: 99, counterpartAccountId: 1, amount: 20 }
        ], ctx())).toEqual([]);
    });
    test('missing or non-numeric amounts are skipped', () => {
        expect(classifySpending([{ type: 'bill', amount: 'x', category: 'Housing' }, null, { type: 'bill', category: 'Housing' }], ctx()))
            .toEqual([]);
        expect(classifySpending(null, ctx())).toEqual([]);
    });
});

describe('computeSpendingRule', () => {
    const txs = [
        { type: 'bill', amount: -1500, category: 'Housing' },
        { type: 'recurring', amount: -1000, category: 'Dining' },
        { type: 'debt', sourceId: 10, amount: -250 },
        { type: 'manual', amount: -250, category: 'Hobbies' }
    ];
    test('actual share of net income against the target, with the dollar gap', () => {
        const r = computeSpendingRule(txs, { ...ctx(), netIncome: 5000, rule: '50/30/20' });
        expect(r.netIncome).toBe(5000);
        expect(r.groups).toEqual([
            { group: 'needs', actual: 1550, pct: 31, targetPct: 50, target: 2500, gap: -950 },
            { group: 'wants', actual: 1000, pct: 20, targetPct: 30, target: 1500, gap: -500 },
            { group: 'savings', actual: 200, pct: 4, targetPct: 20, target: 1000, gap: -800 }
        ]);
        expect(r.uncategorized).toEqual({ actual: 250, pct: 5, categories: [{ category: 'Hobbies', total: 250 }] });
    });
    test('the group shares add up to the categorized share of net income', () => {
        const r = computeSpendingRule(txs, { ...ctx(), netIncome: 5000 });
        const sum = r.groups.reduce((s, g) => s + g.actual, 0);
        expect(sum + r.uncategorized.actual).toBe(3000);
        expect(r.groups.reduce((s, g) => s + g.pct, 0)).toBeCloseTo(55, 6);
    });
    test('over target gives a positive gap', () => {
        const r = computeSpendingRule([{ type: 'recurring', amount: -1900, category: 'Dining' }], { ...ctx(), netIncome: 5000 });
        expect(r.groups[1]).toEqual({ group: 'wants', actual: 1900, pct: 38, targetPct: 30, target: 1500, gap: 400 });
    });
    test('no net income: shares are null, targets 0', () => {
        const r = computeSpendingRule(txs, { ...ctx(), netIncome: 0 });
        expect(r.groups.every(g => g.pct === null && g.target === 0)).toBe(true);
        expect(r.uncategorized.pct).toBe(null);
        expect(computeSpendingRule(txs, { ...ctx(), netIncome: NaN }).netIncome).toBe(0);
    });
    test('uncategorized categories are listed largest first', () => {
        const r = computeSpendingRule([
            { type: 'manual', amount: -10, category: 'Hobbies' },
            { type: 'manual', amount: -30, category: 'Other' },
            { type: 'manual', amount: -15, category: 'Hobbies' }
        ], { ...ctx(), netIncome: 1000 });
        expect(r.uncategorized.categories).toEqual([{ category: 'Other', total: 30 }, { category: 'Hobbies', total: 25 }]);
    });
});

describe('category group settings', () => {
    test('one scg: key per category, lower-cased like the bct: thresholds', () => {
        expect(spendingGroupKey('Dining')).toBe('scg:dining');
        expect(SPENDING_GROUP_KEY_RE.test('scg:dining')).toBe(true);
        expect(SPENDING_GROUP_KEY_RE.test('scg:')).toBe(false);
        expect(SPENDING_GROUP_KEY_RE.test('scg:' + 'x'.repeat(61))).toBe(false);
    });
    test('groupsFromSettings reads valid scg: keys only', () => {
        const groups = groupsFromSettings([
            { key: 'scg:dining', value: 'needs' },
            { key: 'scg:housing', value: 'none' },
            { key: 'scg:travel', value: 'luxury' },
            { key: 'scg:__proto__', value: 'wants' },
            { key: 'bct:dining:warn', value: 80 },
            null
        ]);
        expect(groups).toEqual({ dining: 'needs', housing: 'none' });
        expect(Object.getPrototypeOf(groups)).toBe(Object.prototype);
        expect(groupsFromSettings(undefined)).toEqual({});
    });
    test('categoryGroup matches the settings map whatever the case', () => {
        const groups = groupsFromSettings([{ key: 'scg:dining', value: 'needs' }, { key: 'scg:housing', value: 'none' }]);
        expect(categoryGroup('Dining', groups)).toBe('needs');
        expect(categoryGroup('Housing', groups)).toBe(null);
        expect(categoryGroup('Travel', groups)).toBe('wants');
    });
});

describe('needsOverLimit (Health insight)', () => {
    const month = pct => ({ netIncome: pct === null ? 0 : 1000, groups: [{ group: 'needs', pct }, { group: 'wants', pct: 10 }] });
    test('true only when Needs is above 60% in both months', () => {
        expect(NEEDS_INSIGHT_LIMIT_PCT).toBe(60);
        expect(needsOverLimit([month(61), month(75)])).toBe(true);
        expect(needsOverLimit([month(60), month(75)])).toBe(false);
        expect(needsOverLimit([month(75), month(59.9)])).toBe(false);
    });
    test('no income in a month, too few months, or junk: false', () => {
        expect(needsOverLimit([month(null), month(80)])).toBe(false);
        expect(needsOverLimit([month(80)])).toBe(false);
        expect(needsOverLimit(null)).toBe(false);
        expect(needsOverLimit([null, month(80)])).toBe(false);
    });
});

describe('mutation-driven edges', () => {
    test('the suggested groups, exactly', () => {
        expect(DEFAULT_CATEGORY_GROUPS).toEqual({
            'Housing': 'needs', 'Rent / Mortgage': 'needs', 'Utilities': 'needs', 'Groceries': 'needs',
            'Food': 'needs', 'Insurance': 'needs', 'Health': 'needs', 'Childcare': 'needs',
            'Transportation': 'needs', 'Transport': 'needs', 'Education': 'needs',
            'Dining': 'wants', 'Entertainment': 'wants', 'Shopping': 'wants', 'Travel': 'wants',
            'Subscriptions': 'wants', 'Subscription': 'wants', 'Clothing': 'wants', 'Gifts': 'wants', 'Personal': 'wants',
            'Savings': 'savings'
        });
    });
    test('a custom rule adds up to 100 to the cent', () => {
        expect(isValidSpendingRule('custom:33.33/33.33/33.33')).toBe(false);
        expect(isValidSpendingRule('custom:33.34/33.33/33.33')).toBe(true);
        expect(isValidSpendingRule('custom:100.01/0/0')).toBe(false);
    });
    test('a rule that is not a string is never valid, even one that would stringify to a valid one', () => {
        expect(isValidSpendingRule(['50/30/20'])).toBe(false);
        expect(isValidSpendingRule(['custom:60/20/20'])).toBe(false);
        expect(resolveRuleTargets(['custom:60/20/20'])).toEqual({ needs: 50, wants: 30, savings: 20 });
    });
    test('null entries in accounts and debts are ignored', () => {
        const rows = classifySpending([{ type: 'debt', sourceId: 10, amount: -60 }],
            { accounts: [null, ...ACCOUNTS], debts: [null, ...DEBTS], incomes: [] });
        expect(rows).toEqual([
            { group: 'needs', category: 'Debt Payments', amount: 50 },
            { group: 'savings', category: 'Debt Payments', amount: 10 }
        ]);
    });
    test('amounts that are not finite numbers are skipped', () => {
        expect(classifySpending([
            { type: 'bill', amount: '-50', category: 'Housing' },
            { type: 'bill', amount: -Infinity, category: 'Housing' },
            { type: 'bill', amount: NaN, category: 'Housing' },
            { type: 'bill', amount: 0, category: 'Housing' }
        ], ctx())).toEqual([]);
    });
    test('a refund on a debt does not raise what counts as its minimum', () => {
        expect(classifySpending([
            { type: 'debt', sourceId: 10, amount: 20 },
            { type: 'debt', sourceId: 10, amount: -60 }
        ], ctx())).toEqual([
            { group: 'needs', category: 'Debt Payments', amount: 50 },
            { group: 'savings', category: 'Debt Payments', amount: 10 }
        ]);
    });
    test('a 401(k) loan with a minimum still counts entirely as Savings & debt', () => {
        const loan = { id: 12, debtType: 'retirementLoan', incomeId: 1, accountBalance: 5000, paycheckPayment: 100 };
        const rows = classifySpending([{ type: 'debt', sourceId: 12, amount: -200 }],
            { ...ctx(), debts: [loan], incomes: [{ id: 1, frequency: 'monthly' }] });
        expect(rows).toEqual([{ group: 'savings', category: 'Debt Payments', amount: 200 }]);
    });
    test('missing categories: Savings for a contribution, Other for spending', () => {
        expect(classifySpending([{ type: 'savings', amount: -40 }, { type: 'bill', amount: -15 }], ctx())).toEqual([
            { group: 'savings', category: 'Savings', amount: 40 },
            { group: null, category: 'Other', amount: 15 }
        ]);
    });
    test('only manual rows are split; other types and unknown types are not', () => {
        const splits = [{ category: 'Groceries', amount: -70 }, { category: 'Dining', amount: -30 }];
        expect(classifySpending([
            { type: 'bill', amount: -100, category: 'Housing', splits },
            { type: 'mystery', amount: -100, category: 'Housing', splits },
            { type: 'income', amount: -100, category: 'Housing' }
        ], ctx())).toEqual([{ group: 'needs', category: 'Housing', amount: 100 }]);
    });
    test('a negative or infinite net income counts as none', () => {
        for (const netIncome of [-500, Infinity]) {
            const r = computeSpendingRule([{ type: 'bill', amount: -100, category: 'Housing' }], { ...ctx(), netIncome });
            expect(r.netIncome).toBe(0);
            expect(r.groups[0].pct).toBe(null);
        }
    });
    test('needsOverLimit looks at the last two months only, and needs their groups', () => {
        const month = pct => ({ groups: [{ group: 'needs', pct }] });
        expect(needsOverLimit([month(10), month(80), month(80)])).toBe(true);
        expect(needsOverLimit([month(80), month(80), month(10)])).toBe(false);
        expect(needsOverLimit([{}, month(80)])).toBe(false);
    });
});
