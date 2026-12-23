// #211: one alert, or a digest of several. English only: the server has no
// locale preference (the in-app list is translated in the browser), and
// amounts carry no currency symbol because currency is a device preference.
import { escapeHtml } from '../../sanitizers/index.js';

const amountFmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const monthFmt = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const dateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

export function formatAmount(n) {
    const v = Number(n);
    return Number.isFinite(v) ? amountFmt.format(v) : '';
}

export function formatIsoDate(iso) {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    return dateFmt.format(new Date(`${iso}T00:00:00Z`));
}

function formatIsoMonth(iso) {
    if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    return monthFmt.format(new Date(`${iso}T00:00:00Z`));
}

// One line of English describing an alert.
export function describeNotification(type, params = {}) {
    const p = params || {};
    const name = p.name || 'A bill';
    const account = p.accountName || 'An account';
    const from = p.accountName ? ` from ${p.accountName}` : '';
    switch (type) {
    case 'billDueToday':
        return `${name} (${formatAmount(p.amount)}) is due today${from}.`;
    case 'billDueSoon': {
        const days = Number(p.daysUntil);
        const when = days === 1 ? 'tomorrow' : `in ${days} days`;
        return `${name} (${formatAmount(p.amount)}) is due ${when}, on ${formatIsoDate(p.dueDate)}${from}.`;
    }
    case 'lowBalance':
        return `${account} is at ${formatAmount(p.balance)}, at or below your alert amount of ${formatAmount(p.threshold)}.`;
    case 'zeroBalance':
        return `${account} is overdrawn at ${formatAmount(p.balance)}.`;
    case 'projectedLow':
        return p.threshold
            ? `${account} is projected to drop to ${formatAmount(p.projectedBalance)} on ${formatIsoDate(p.date)}, at or below your alert amount of ${formatAmount(p.threshold)}.`
            : `${account} is projected to go below zero (${formatAmount(p.projectedBalance)}) on ${formatIsoDate(p.date)}.`;
    case 'promoEnding': {
        const debt = p.name || 'A debt';
        const rate = `${Number(p.regularRate) || 0}%`;
        const tail = p.deferredInterest
            ? ' Deferred interest is charged back if a balance remains.'
            : '';
        return `The promotional rate on ${debt} ends on ${formatIsoDate(p.promoEndDate)}, then ${rate} APR applies to the ${formatAmount(p.balance)} balance.${tail}`;
    }
    case 'statementClosing': {
        const card = p.name || 'A card';
        return `${card}'s statement closes around ${formatIsoDate(p.closeDate)}. Pay about ${formatAmount(p.amount)} more by then to report 30% or less of its limit.`;
    }
    case 'sinkingBehind': {
        const fund = p.name || 'A sinking fund';
        if (p.kind === 'pastDue') {
            return `${fund} passed its target date (${formatIsoDate(p.targetDate)}) with ${formatAmount(p.remaining)} still to save.`;
        }
        return `${fund} is behind: ${formatAmount(p.required)}/mo now needed (planned ${formatAmount(p.planned)}) to reach ${formatAmount(p.targetAmount)} by ${formatIsoMonth(p.targetDate)}.`;
    }
    case 'subscriptionReminder': {
        // #939: renewal, trial end or cancel-by, worded per reason.
        const name = p.name || 'A subscription';
        const days = Number(p.daysUntil);
        const when = days === 0 ? 'today' : days === 1 ? 'tomorrow' : `in ${days} days`;
        if (p.reason === 'trialEnd') {
            return `Your ${name} trial ends ${when}, on ${formatIsoDate(p.date)}; then ${formatAmount(p.amount)} is charged.`;
        }
        if (p.reason === 'cancelBy') {
            return days > 1
                ? `Cancel ${name} by ${formatIsoDate(p.date)} (${when}), as you planned.`
                : `Cancel ${name} by ${when}, ${formatIsoDate(p.date)}, as you planned.`;
        }
        return `${name} renews ${when}, on ${formatIsoDate(p.date)}, for ${formatAmount(p.amount)}.`;
    }
    case 'backupStale': {
        // #582 part B. This template is English-only and formats dates in UTC.
        const d = typeof p.newestAt === 'string' ? new Date(p.newestAt) : null;
        if (p.state === 'missing' || !d || Number.isNaN(d.getTime())) {
            return 'No server backup was found. Check the backup container with: docker compose ps backup';
        }
        const time = d.toISOString().slice(11, 16);
        const hours = Number(p.maxAgeHours) || 26;
        return `Server backups have stopped: the newest is from ${formatIsoDate(d.toISOString().slice(0, 10))}, ${time} UTC (backups count as stale after ${hours} hours).`;
    }
    default:
        return 'You have a new MyFinances alert.';
    }
}

const SUBJECTS = {
    billDueToday: 'Bill due today',
    billDueSoon: 'Upcoming bill',
    lowBalance: 'Low balance',
    zeroBalance: 'Account overdrawn',
    projectedLow: 'Balance projected to run low',
    promoEnding: 'Promotional rate ending',
    statementClosing: 'Card statement closing soon',
    sinkingBehind: 'Sinking fund behind',
    subscriptionReminder: 'Subscription reminder',
    backupStale: 'Backups have stopped',
};

export default function notificationEmail({ items = [] } = {}) {
    const list = Array.isArray(items) ? items : [];
    const lines = list.map(i => describeNotification(i?.type, i?.params));
    const subject = list.length === 1
        ? `MyFinances: ${SUBJECTS[list[0]?.type] || 'Alert'}`
        : `MyFinances: ${list.length} alerts`;
    const footer = 'You can change which alerts you get in Settings > Notifications.';
    const html = list.length === 1
        ? `<p>${escapeHtml(lines[0])}</p><p style="color:#64748b;font-size:12px;">${escapeHtml(footer)}</p>`
        : `<ul>${lines.map(l => `<li>${escapeHtml(l)}</li>`).join('')}</ul><p style="color:#64748b;font-size:12px;">${escapeHtml(footer)}</p>`;
    const text = list.length === 1
        ? `${lines[0]}\n\n${footer}`
        : `${lines.map(l => `- ${l}`).join('\n')}\n\n${footer}`;
    return { subject, html, text };
}
