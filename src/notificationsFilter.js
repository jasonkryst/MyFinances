// Notifications page filtering, grouping and selection (#643). Pure and
// DOM-free, no imports (Jest + Stryker scope).

const BILL_TYPES = ['billDueSoon', 'billDueToday'];
const CATEGORY_BY_TYPE = {
    billDueSoon: 'bill',
    billDueToday: 'bill',
    lowBalance: 'lowBalance',
    zeroBalance: 'overdrawn',
    projectedLow: 'projected',
    promoEnding: 'promo',
    statementClosing: 'statement',
    sinkingBehind: 'sinking',
    subscriptionReminder: 'subscription',
    monthlyReview: 'review',
    backupStale: 'backup',
};
export const FILTER_CATEGORIES = ['bill', 'lowBalance', 'overdrawn', 'projected', 'promo', 'statement', 'sinking', 'subscription', 'review', 'backup'];
const FILTER_STATUSES = ['unread', 'read', 'active', 'resolved', 'all'];
const DAY_MS = 86400000;

// Positive integer account id from params.accountId (number or digit string), else null.
export function notificationAccountId(n) {
    const raw = n?.params?.accountId;
    let id = null;
    if (typeof raw === 'number') id = raw;
    else if (typeof raw === 'string' && /^\d+$/.test(raw.trim())) id = Number(raw.trim());
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

// The reviewed month of a monthlyReview notification, or null when its
// params are not a real month.
export function reviewMonthParam(params) {
    const year = params?.year;
    const month = params?.month;
    return Number.isInteger(year) && year >= 2000 && year <= 9999 && Number.isInteger(month) && month >= 0 && month <= 11
        ? { year, month } : null;
}

export function notificationCategory(type) {
    return Object.prototype.hasOwnProperty.call(CATEGORY_BY_TYPE, type)
        ? CATEGORY_BY_TYPE[type]
        : 'other';
}

// Alert types of one filter category, derived from CATEGORY_BY_TYPE. null for
// 'all' or anything that is not a filter category.
export function typesForCategory(category) {
    if (!FILTER_CATEGORIES.includes(category)) return null;
    return Object.keys(CATEGORY_BY_TYPE).filter(t => CATEGORY_BY_TYPE[t] === category);
}

function isoDateOrNull(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
    const [y, m, d] = v.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
    return v;
}

export function normalizeNotificationFilters(f) {
    const src = f && typeof f === 'object' ? f : {};
    const category = FILTER_CATEGORIES.includes(src.category) ? src.category : 'all';
    const status = FILTER_STATUSES.includes(src.status) ? src.status : 'unread';
    let accountId = 'all';
    const rawId = typeof src.accountId === 'string' && /^\d+$/.test(src.accountId.trim())
        ? Number(src.accountId.trim())
        : src.accountId;
    if (Number.isSafeInteger(rawId) && rawId > 0) accountId = rawId;
    return { category, status, accountId, from: isoDateOrNull(src.from), to: isoDateOrNull(src.to) };
}

// Bell/page filters <-> the saved settings (#649). account 0 means all.
export function filtersFromSettings(s) {
    const src = s && typeof s === 'object' ? s : {};
    return normalizeNotificationFilters({
        category: src.type, status: src.status, accountId: src.account,
    });
}

export function filtersToSettings(filters) {
    const f = normalizeNotificationFilters(filters);
    return { type: f.category, status: f.status, account: f.accountId === 'all' ? 0 : f.accountId };
}

// Query string for GET /api/notifications and POST /read-all. Only parts equal
// to 'all' are left out, so the default 'unread' status is sent explicitly.
export function filtersToQuery(filters) {
    const f = normalizeNotificationFilters(filters);
    const parts = [];
    if (f.category !== 'all') parts.push(`type=${f.category}`);
    if (f.status !== 'all') parts.push(`status=${f.status}`);
    if (f.accountId !== 'all') parts.push(`account=${f.accountId}`);
    return parts.join('&');
}

function localDateKey(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${d.getFullYear()}-${mm}-${dd}`;
}

export function filterNotifications(items, filters) {
    const f = normalizeNotificationFilters(filters);
    return (items || []).filter(n => {
        if (f.category !== 'all' && notificationCategory(n.type) !== f.category) return false;
        if (f.status === 'unread' && n.readAt) return false;
        if (f.status === 'read' && !n.readAt) return false;
        if (f.status === 'active' && n.resolvedAt) return false;
        if (f.status === 'resolved' && !n.resolvedAt) return false;
        if (f.accountId !== 'all' && notificationAccountId(n) !== f.accountId) return false;
        if (f.from || f.to) {
            const key = localDateKey(n.createdAt);
            if (key === null) return false;
            if (f.from && key < f.from) return false;
            if (f.to && key > f.to) return false;
        }
        return true;
    });
}

export function groupNotificationsByDay(items, now) {
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const order = ['today', 'yesterday', 'thisWeek', 'earlier'];
    const buckets = { today: [], yesterday: [], thisWeek: [], earlier: [] };
    for (const n of items || []) {
        const d = new Date(n?.createdAt);
        if (Number.isNaN(d.getTime())) { buckets.earlier.push(n); continue; }
        const day = new Date(d.getFullYear(), d.getMonth(), d.getDate());
        const diff = Math.round((today.getTime() - day.getTime()) / DAY_MS);
        let key = 'earlier';
        if (diff <= 0) key = 'today';
        else if (diff === 1) key = 'yesterday';
        else if (diff <= 6) key = 'thisWeek';
        buckets[key].push(n);
    }
    return order.filter(k => buckets[k].length > 0).map(k => ({ key: k, items: buckets[k] }));
}

export function summarizeNotifications(items, total) {
    const list = items || [];
    const loaded = list.length;
    const t = Number.isFinite(total) ? Math.max(total, loaded) : loaded;
    return {
        loaded,
        total: t,
        unread: list.filter(n => !n.readAt).length,
        active: list.filter(n => !n.resolvedAt).length,
        truncated: t > loaded,
    };
}

export function notificationViewTarget(n) {
    const accountId = notificationAccountId(n);
    if (n?.type === 'promoEnding' || n?.type === 'statementClosing') return { page: 'liabilities', accountId: null };
    if (n?.type === 'sinkingBehind') return { page: 'savings', accountId: null };
    // #939: a subscription reminder opens Recurring > Subscriptions.
    if (n?.type === 'subscriptionReminder') return { page: 'recurring', subTab: 'subscriptions', accountId: null };
    // #938: the monthly review opens Reports > Monthly review at its month.
    if (n?.type === 'monthlyReview') return { page: 'reports', subTab: 'monthreview', reviewMonth: reviewMonthParam(n.params), accountId: null };
    // #582: a stale-backup alert opens Settings > Backup & Restore.
    if (n?.type === 'backupStale') return { page: 'settings', settingsPage: 'backup', accountId: null };
    return BILL_TYPES.includes(n?.type)
        ? { page: 'ledger', accountId }
        : { page: 'accounts', accountId };
}

export function pruneSelection(selectedIds, items) {
    const present = new Set((items || []).map(n => n.id));
    const out = new Set();
    for (const id of selectedIds || []) if (present.has(id)) out.add(id);
    return out;
}
