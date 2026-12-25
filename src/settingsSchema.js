// Pure (no imports, DOM-free) setting-key constants and the settings schema.
// Shared by the browser (settings.js re-exports it) and the server
// (server/src/sanitizers/index.js), which rejects any setting that
// isAllowedSetting() refuses (#569). A new setting constant must be added to
// SETTINGS_EXPORT_SCHEMA, or to isAllowedSetting()'s server-only keys, or the
// server answers 400 to every write of it.

export const RECONCILIATION_ADJUSTS_BALANCE = 'reconciliationAdjustsBalance';
// Ledger: show an uncleared row up to 14 days late on today (off by default).
export const LEDGER_SLIP_LATE_ITEMS = 'ledgerSlipLateItems';
export const SHOW_ARCHIVED_DEBTS = 'showArchivedDebts';
// #864: balances, rates, owners and notes in calendar feed events (absent = on).
export const CALENDAR_DETAILED_DESCRIPTIONS = 'calendarDetailedDescriptions';
export const SHOW_ARCHIVED_RECURRING = 'showArchivedRecurring';
export const SHOW_ARCHIVED_ACCOUNTS = 'showArchivedAccounts';
export const SHOW_ARCHIVED_SINKING_FUNDS = 'showArchivedSinkingFunds';
// #679: show incomes whose end date has passed on the Income page.
export const SHOW_ENDED_INCOMES = 'showEndedIncomes';
export const SURPLUS_ACCOUNT_ID = 'surplusAccountId';
// #971: the person whose age Retirement shows beside the target date (0 = the
// first person with a birth month). A person id, so never in the settings export.
export const RETIREMENT_AGE_PERSON_ID = 'retirementAgePersonId';
export const SURPLUS_WINDOW_DAYS = 'surplusWindowDays';
export const SURPLUS_CUSHION_PCT = 'surplusCushionPct';
export const AUTO_NW_SNAPSHOT = 'autoNwSnapshot';
export const AUTO_POST_CLOSED_MONTHS = 'autoPostClosedMonths';
export const RETIREMENT_WITHDRAWAL_RATE = 'retirementWithdrawalRate';
// #928: the yearly inflation rate that turns long-range figures into today's dollars.
export const INFLATION_RATE = 'inflationRatePct';
export const RETIREMENT_SCENARIO_CONSERVATIVE_DELTA = 'retirementScenarioConservativeDelta';
export const RETIREMENT_SCENARIO_AGGRESSIVE_DELTA = 'retirementScenarioAggressiveDelta';
// #346: Coast FIRE target nest egg. 0 / unset means "use the FIRE number"
// (stored as 0 rather than null, since sanitizeSetting() drops null values).
export const RETIREMENT_COAST_TARGET = 'retirementCoastTarget';
export const COAST_FIRE_TARGET_MAX = 1e12;
// #361: FIRE target as a multiple of annual expenses (25 == the 4% rule).
// The withdrawal rate shown in the UI is derived (100 / multiplier).
export const FIRE_MULTIPLIER = 'fireMultiplier';
export const FIRE_MULTIPLIER_DEFAULT = 25;
export const FIRE_MULTIPLIER_MAX = 1000;
export const HOUSING_COST_OVERRIDE = 'healthHousingCostOverride';
// #412: how $0 ledger/recurring amounts are treated: 'allow' | 'warn' | 'block'.
export const ZERO_AMOUNT_POLICY = 'zeroAmountPolicy';
export const ZERO_AMOUNT_POLICIES = ['allow', 'warn', 'block'];
// How a 401(k) loan ranks against other debts: 'effective' (the growth given
// up in the linked account, falling back to the stated rate) or 'stated'.
export const RETIREMENT_LOAN_RANKING = 'retirementLoanRanking';
// #940: the spending rule (a preset or custom:n/n/n) and one scg:<category>
// group per category (spendingRuleCore.js).
export const SPENDING_RULE = 'spendingRule';
export const RETIREMENT_LOAN_RANKINGS = ['effective', 'stated'];

// Duplicate of dataExport.js's LEDGER_EXPORT_COLUMN_KEYS (importing it would
// pull dataExport -> ledgerTransactions -> ... into this module's import
// graph, a cycle risk). tests/unit/settingsExport.test.js asserts they match.
export const LEDGER_EXPORT_COLUMN_KEYS_COPY = ['date', 'account', 'name', 'amount', 'category', 'tags', 'balance', 'type', 'cleared', 'clearedAt'];
export const LEDGER_EXPORT_COLUMNS = 'ledgerExportColumns';

// #587: the Ledger table's columns (ledger.js imports this list) and the ones
// the user hid, as a comma-separated setting so it follows the user across
// devices. At least one column stays visible; '' means none hidden.
export const LEDGER_TABLE_COLUMNS = Object.freeze(['date', 'account', 'name', 'amount', 'balance', 'cleared']);
export const LEDGER_HIDDEN_COLUMNS = 'ledgerHiddenColumns';
export function isValidLedgerHiddenColumns(v) {
    if (typeof v !== 'string') return false;
    if (v === '') return true;
    const cols = v.split(',');
    return cols.length < LEDGER_TABLE_COLUMNS.length
        && new Set(cols).size === cols.length
        && cols.every(c => LEDGER_TABLE_COLUMNS.includes(c));
}

// #211: notification preferences. Every type is on unless set to false;
// notificationsCore.js (getNotificationPrefs) applies the defaults.
export const NOTIFY_BILL_DUE = 'notifyBillDue';
export const NOTIFY_LOW_BALANCE = 'notifyLowBalance';
export const NOTIFY_ZERO_BALANCE = 'notifyZeroBalance';
export const NOTIFY_PROJECTED_LOW = 'notifyProjectedLow';
// #681: a debt's promotional APR ends within PROMO_ALERT_DAYS.
export const NOTIFY_PROMO_ENDING = 'notifyPromoEnding';
export const NOTIFY_STATEMENT_CLOSING = 'notifyStatementClosing';
export const PROMO_ALERT_DAYS = 60;
// #701: a target-date sinking fund is behind its planned pace or past due.
export const NOTIFY_SINKING_BEHIND = 'notifySinkingBehind';
// #939: a subscription renews, a trial ends or a cancel-by date is close.
export const NOTIFY_SUBSCRIPTION_REMINDER = 'notifySubscriptionReminder';
// #938: last month's review, early each month (headline figures only).
export const NOTIFY_MONTHLY_REVIEW = 'notifyMonthlyReview';
// #683: email when the account is signed in to from a new browser/OS pair.
export const NOTIFY_NEW_SIGN_IN = 'notifyNewSignIn';
// #582 part B: the server's backups stopped (or none was ever found).
export const NOTIFY_BACKUP_STALE = 'notifyBackupStale';
export const NOTIFY_DAYS_AHEAD = 'notifyDaysAhead';
export const NOTIFY_DAYS_AHEAD_DEFAULT = 3;
export const NOTIFY_DAYS_AHEAD_MAX = 30;
export const NOTIFY_CHANNEL = 'notifyChannel';
export const NOTIFY_CHANNELS = ['both', 'email', 'inApp'];
export const NOTIFY_DELIVERY = 'notifyDelivery';
export const NOTIFY_DELIVERIES = ['perEvent', 'digest'];

// #649: the bell follows the Notifications page's saved filters. Value lists
// duplicate src/notificationsFilter.js (this module stays import-free);
// tests/unit/notificationsFilterBell.test.js keeps them equal. Deliberately not
// in SETTINGS_EXPORT_SCHEMA (account ids would dangle in another dataset).
export const NOTIFY_FILTER_TYPE = 'notifyFilterType';
export const NOTIFY_FILTER_TYPES = ['all', 'bill', 'lowBalance', 'overdrawn', 'projected', 'promo', 'statement', 'sinking', 'subscription', 'backup'];
export const NOTIFY_FILTER_STATUS = 'notifyFilterStatus';
export const NOTIFY_FILTER_STATUSES = ['unread', 'read', 'active', 'resolved', 'all'];
export const NOTIFY_FILTER_ACCOUNT = 'notifyFilterAccount';

export const BCT_CATEGORY_MAX = 60;
const isBool = v => typeof v === 'boolean';
const numberIn = (min, max, { integer = false, minExclusive = false } = {}) => v =>
    typeof v === 'number' && Number.isFinite(v)
    && (minExclusive ? v > min : v >= min) && v <= max
    && (!integer || Number.isInteger(v));
const oneOf = list => v => typeof v === 'string' && list.includes(v);

// Ranges mirror each setting's real consumer (health.js / retirement.js).
export const SETTINGS_EXPORT_SCHEMA = {
    [RECONCILIATION_ADJUSTS_BALANCE]: isBool,
    [LEDGER_SLIP_LATE_ITEMS]: isBool,
    [SHOW_ARCHIVED_DEBTS]: isBool,
    [CALENDAR_DETAILED_DESCRIPTIONS]: isBool,
    [SHOW_ARCHIVED_RECURRING]: isBool,
    [SHOW_ARCHIVED_ACCOUNTS]: isBool,
    [SHOW_ARCHIVED_SINKING_FUNDS]: isBool,
    [SHOW_ENDED_INCOMES]: isBool,
    [AUTO_NW_SNAPSHOT]: isBool,
    [AUTO_POST_CLOSED_MONTHS]: isBool,
    [SURPLUS_WINDOW_DAYS]: numberIn(7, 365, { integer: true }),
    [SURPLUS_CUSHION_PCT]: numberIn(0, 100, { integer: true }),
    [RETIREMENT_WITHDRAWAL_RATE]: numberIn(2, 8),
    [INFLATION_RATE]: numberIn(0, 15),
    [RETIREMENT_SCENARIO_CONSERVATIVE_DELTA]: numberIn(-20, 0),
    [RETIREMENT_SCENARIO_AGGRESSIVE_DELTA]: numberIn(0, 20),
    [RETIREMENT_COAST_TARGET]: numberIn(0, COAST_FIRE_TARGET_MAX),
    [FIRE_MULTIPLIER]: numberIn(0, FIRE_MULTIPLIER_MAX, { minExclusive: true }),
    [HOUSING_COST_OVERRIDE]: numberIn(0, 1e12),
    [ZERO_AMOUNT_POLICY]: oneOf(ZERO_AMOUNT_POLICIES),
    [RETIREMENT_LOAN_RANKING]: oneOf(RETIREMENT_LOAN_RANKINGS),
    [NOTIFY_BILL_DUE]: isBool,
    [NOTIFY_LOW_BALANCE]: isBool,
    [NOTIFY_ZERO_BALANCE]: isBool,
    [NOTIFY_PROJECTED_LOW]: isBool,
    [NOTIFY_PROMO_ENDING]: isBool,
    [NOTIFY_STATEMENT_CLOSING]: isBool,
    [NOTIFY_SINKING_BEHIND]: isBool,
    [NOTIFY_SUBSCRIPTION_REMINDER]: isBool,
    [NOTIFY_MONTHLY_REVIEW]: isBool,
    [NOTIFY_NEW_SIGN_IN]: isBool,
    [NOTIFY_BACKUP_STALE]: isBool,
    [NOTIFY_DAYS_AHEAD]: numberIn(0, NOTIFY_DAYS_AHEAD_MAX, { integer: true }),
    [NOTIFY_CHANNEL]: oneOf(NOTIFY_CHANNELS),
    [NOTIFY_DELIVERY]: oneOf(NOTIFY_DELIVERIES),
    // Comma-separated list of known ledger export column keys (non-empty).
    [LEDGER_EXPORT_COLUMNS]: v => typeof v === 'string' && v.length > 0
        && v.split(',').every(c => LEDGER_EXPORT_COLUMN_KEYS_COPY.includes(c)),
    [LEDGER_HIDDEN_COLUMNS]: isValidLedgerHiddenColumns,
    [SPENDING_RULE]: isValidSpendingRule,
};

// `bct:<category>:healthy|warn` budget thresholds, percent 0..100. Category
// names are user-defined, so this is pattern-based with a length cap.
export const BCT_KEY_RE = /^bct:([^:]{1,60}):(healthy|warn)$/;
export const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// #940: the spending rule's settings: the rule (a preset or custom:n/n/n) and
// one scg:<category> group per category. The arithmetic is spendingRuleCore.js.
const _ownKey = (obj, key) => obj != null && typeof obj === 'object' && Object.prototype.hasOwnProperty.call(obj, key);

export const SPENDING_GROUPS = Object.freeze(['needs', 'wants', 'savings']);

export const SPENDING_RULE_PRESETS = Object.freeze({
    '50/30/20': Object.freeze({ needs: 50, wants: 30, savings: 20 }),
    '70/20/10': Object.freeze({ needs: 70, wants: 20, savings: 10 }),
    '60/20/20': Object.freeze({ needs: 60, wants: 20, savings: 20 })
});

export const SPENDING_RULE_DEFAULT = '50/30/20';

// The values the user's map may hold.
export const CATEGORY_GROUP_CHOICES = Object.freeze([...SPENDING_GROUPS, 'none']);

// A rule is a plan setting (one string, like every setting): a preset name,
// or 'custom:<needs>/<wants>/<savings>', percentages 0-100 adding up to 100.
const CUSTOM_RULE_RE = /^custom:(\d{1,3}(?:\.\d{1,2})?)\/(\d{1,3}(?:\.\d{1,2})?)\/(\d{1,3}(?:\.\d{1,2})?)$/;

function parseCustomRule(rule) {
    const m = typeof rule === 'string' ? CUSTOM_RULE_RE.exec(rule) : null;
    if (!m) return null;
    // Non-negative by the pattern; adding up to 100 to the cent (each part has
    // at most 2 decimals) also keeps every part at or below 100.
    const [needs, wants, savings] = m.slice(1).map(Number);
    return Math.round((needs + wants + savings) * 100) === 10000 ? { needs, wants, savings } : null;
}

export function isValidSpendingRule(rule) {
    if (typeof rule !== 'string') return false;
    return _ownKey(SPENDING_RULE_PRESETS, rule) || parseCustomRule(rule) !== null;
}

// The setting value for custom percentages, or null when they do not add up.
export function customRuleValue({ needs, wants, savings } = {}) {
    const value = `custom:${needs}/${wants}/${savings}`;
    return parseCustomRule(value) ? value : null;
}

// The rule's target percentages; anything invalid is 50/30/20.
export function resolveRuleTargets(rule) {
    const src = _ownKey(SPENDING_RULE_PRESETS, rule) ? SPENDING_RULE_PRESETS[rule]
        : parseCustomRule(rule) || SPENDING_RULE_PRESETS[SPENDING_RULE_DEFAULT];
    return { needs: src.needs, wants: src.wants, savings: src.savings };
}

// The user's group for a category is one setting per category, keyed like the
// bct: budget thresholds (lower-cased, so Dining and dining share one).
export const SPENDING_GROUP_KEY_RE = /^scg:([^:]{1,60})$/;

export function spendingGroupKey(category) {
    return `scg:${String(category).toLowerCase()}`;
}

// { lower-cased category: group } from the settings rows, valid keys only.
export function groupsFromSettings(settings) {
    const out = {};
    for (const row of Array.isArray(settings) ? settings : []) {
        const m = row && typeof row.key === 'string' ? SPENDING_GROUP_KEY_RE.exec(row.key) : null;
        if (!m || FORBIDDEN_KEYS.has(m[1]) || !CATEGORY_GROUP_CHOICES.includes(row.value)) continue;
        out[m[1]] = row.value;
    }
    return out;
}


export function isKnownSettingKey(key) {
    return Object.prototype.hasOwnProperty.call(SETTINGS_EXPORT_SCHEMA, key) || BCT_KEY_RE.test(key) || SPENDING_GROUP_KEY_RE.test(key);
}

// The validators as fixed pairs. The server runs validateExportedSetting on
// imported keys (#529), so the incoming key is only compared against known
// keys and never used to pick a function to call.
const SCHEMA_VALIDATORS = Object.entries(SETTINGS_EXPORT_SCHEMA);

// True when `value` is acceptable for `key`; false for unknown keys.
export function validateExportedSetting(key, value) {
    if (typeof key !== 'string' || FORBIDDEN_KEYS.has(key)) return false;
    for (const [known, check] of SCHEMA_VALIDATORS) {
        if (known === key) return check(value);
    }
    const m = BCT_KEY_RE.exec(key);
    if (m && m[1].length <= BCT_CATEGORY_MAX && !FORBIDDEN_KEYS.has(m[1].trim())) {
        return numberIn(0, 100)(value);
    }
    const g = SPENDING_GROUP_KEY_RE.exec(key);
    if (g && !FORBIDDEN_KEYS.has(g[1].trim())) return oneOf(CATEGORY_GROUP_CHOICES)(value);
    return false;
}


// Keys the app writes but that are deliberately NOT in the settings export
// (SURPLUS_ACCOUNT_ID holds an account id, RETIREMENT_AGE_PERSON_ID a person
// id, that would dangle in another dataset). The server still has to accept them.
export function isAllowedSetting(key, value) {
    if (validateExportedSetting(key, value)) return true;
    if (key === SURPLUS_ACCOUNT_ID) return Number.isInteger(value) && value > 0;
    if (key === RETIREMENT_AGE_PERSON_ID) return Number.isSafeInteger(value) && value >= 0;
    if (key === NOTIFY_FILTER_TYPE) return oneOf(NOTIFY_FILTER_TYPES)(value);
    if (key === NOTIFY_FILTER_STATUS) return oneOf(NOTIFY_FILTER_STATUSES)(value);
    if (key === NOTIFY_FILTER_ACCOUNT) return Number.isSafeInteger(value) && value >= 0;
    return false;
}
