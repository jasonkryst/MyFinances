// Settings > Backup & Restore, "Server backups" (#582 part B): the state of
// the bundled backup service, from GET /api/backups/status. Rendered each time
// the Backup page is shown. The age comes from the server (ageMinutes), so a
// wrong browser clock cannot change it; the newest backup's time is shown in
// the viewer's locale and time zone.

import { t, plural, getIntlLocale } from './i18n.js';
import { formatShortDateTime } from './utils.js';
import { discardBody } from './storage.js';
import { requestLogin } from './loginGate.js';

const STATES = ['ok', 'stale', 'missing', 'notConfigured'];
const WARN_STATES = ['stale', 'missing'];
let renderSeq = 0;

// One number formatter per locale, built on first use (no new Intl.* per call).
const numberFormats = new Map();
function sizeNumberFormat() {
    const locale = getIntlLocale();
    let fmt = numberFormats.get(locale);
    if (!fmt) {
        fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
        numberFormats.set(locale, fmt);
    }
    return fmt;
}

// "{n} minutes/hours/days ago" from whole minutes.
export function backupAgeText(ageMinutes) {
    const m = Math.max(0, Math.floor(Number(ageMinutes) || 0));
    if (m < 60) return plural('backupStatus.ageMinutes', m);
    const h = Math.floor(m / 60);
    if (h < 72) return plural('backupStatus.ageHours', h);
    return plural('backupStatus.ageDays', Math.floor(h / 24));
}

export function formatBytes(bytes) {
    const n = Math.max(0, Number(bytes) || 0);
    const fmt = sizeNumberFormat();
    if (n < 1024) return t('backupStatus.sizeB', { n: fmt.format(n) });
    if (n < 1024 * 1024) return t('backupStatus.sizeKB', { n: fmt.format(n / 1024) });
    if (n < 1024 * 1024 * 1024) return t('backupStatus.sizeMB', { n: fmt.format(n / (1024 * 1024)) });
    return t('backupStatus.sizeGB', { n: fmt.format(n / (1024 * 1024 * 1024)) });
}

// A response body is usable only when its state is one we know and, for ok
// and stale, it carries the newest backup's numbers.
function isUsableStatus(s) {
    if (!s || typeof s !== 'object' || !STATES.includes(s.state)) return false;
    if (s.state === 'ok' || s.state === 'stale') {
        const n = s.newest;
        return Boolean(n) && typeof n.modifiedAt === 'string' && !Number.isNaN(new Date(n.modifiedAt).getTime())
            && Number.isFinite(Number(n.ageMinutes)) && Number.isFinite(Number(n.sizeBytes))
            && Number.isFinite(Number(s.count)) && Number.isFinite(Number(s.maxAgeHours));
    }
    return true;
}

function line(text) {
    const p = document.createElement('p');
    p.className = 'server-backup-line';
    p.textContent = text;
    return p;
}

function renderStatus(container, s) {
    const badge = document.createElement('span');
    badge.id = 'serverBackupBadge';
    badge.className = `server-backup-badge server-backup-badge--${WARN_STATES.includes(s.state) ? 'warn' : s.state === 'ok' ? 'ok' : 'neutral'}`;
    badge.textContent = t(`backupStatus.state.${s.state}`);
    container.appendChild(badge);

    if (s.newest && (s.state === 'ok' || s.state === 'stale')) {
        container.appendChild(line(t('backupStatus.newest', {
            date: formatShortDateTime(s.newest.modifiedAt),
            age: backupAgeText(s.newest.ageMinutes),
            size: formatBytes(s.newest.sizeBytes),
        })));
        // #934: the attached files are a second file beside the dump (null when there is none).
        if (s.newest.attachmentsBytes != null && Number.isFinite(Number(s.newest.attachmentsBytes))) {
            container.appendChild(line(t('backupStatus.attachments', { size: formatBytes(s.newest.attachmentsBytes) })));
        }
        const { version, beforeVersion } = s.newest;
        if (beforeVersion) {
            container.appendChild(line(version
                ? t('backupStatus.beforeUpdate', { from: version, to: beforeVersion })
                : t('backupStatus.beforeUpdateUnknown', { to: beforeVersion })));
        } else if (version) {
            container.appendChild(line(t('backupStatus.version', { version })));
        }
        container.appendChild(line(t('backupStatus.kept', {
            kept: plural('backupStatus.count', Number(s.count)),
            limit: plural('backupStatus.limitHours', Number(s.maxAgeHours)),
        })));
    } else if (s.state === 'missing') {
        container.appendChild(line(t('backupStatus.missingHelp')));
    } else if (s.state === 'notConfigured') {
        container.appendChild(line(t('backupStatus.notConfiguredHelp')));
    }
}

export async function renderBackupStatus(app) {
    const container = document.getElementById('serverBackupStatus');
    if (!container) return;
    const seq = ++renderSeq;
    container.setAttribute('aria-busy', 'true');
    container.replaceChildren(line(t('backupStatus.loading')));

    let status = null;
    try {
        const res = await fetch('/api/backups/status', { credentials: 'same-origin' });
        if (res.status === 401) {
            await discardBody(res);
            // Only the newest render may touch the section (a later one may be in flight).
            if (seq === renderSeq) {
                container.replaceChildren();
                container.setAttribute('aria-busy', 'false');
            }
            await requestLogin(app);
            return;
        }
        const text = await res.text();
        if (res.ok) {
            try { status = JSON.parse(text); } catch { status = null; }
        }
    } catch {
        status = null;
    }
    if (seq !== renderSeq) return; // a newer render owns the section
    container.replaceChildren();
    if (isUsableStatus(status)) {
        renderStatus(container, status);
    } else {
        const err = line(t('backupStatus.error'));
        err.classList.add('server-backup-error');
        container.appendChild(err);
    }
    container.setAttribute('aria-busy', 'false');
}
