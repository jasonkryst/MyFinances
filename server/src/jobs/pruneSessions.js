// Hourly housekeeping (#536, #579): delete expired sessions (until now they
// were only removed when presented, on logout or on a password change),
// job_runs rows that finished more than JOB_RUN_RETENTION_DAYS ago, and
// notifications (#211) older than NOTIFICATION_RETENTION_DAYS. An open balance
// alert is kept however old, or the next check would raise it again. Change
// log rows (#580) older than AUDIT_LOG_RETENTION_DAYS go too, and idle
// sign-in throttle rows (#759). Password reset tokens expired more than a day
// ago and known devices not seen for DEVICE_RETENTION_DAYS go too (#753); a
// user whose every device aged out is treated as signing in from a first
// device again (remembered silently, no email).

import { query } from '../db.js';
import { hourPeriodKey } from './periods.js';
import { AUDIT_LOG_RETENTION_DAYS } from '../audit.js';
import { pruneLoginThrottle } from '../auth/loginThrottle.js';
import { pruneTrustedDevices } from '../auth/trustedDevices.js';
import { prunePendingTotp } from '../auth/totpStore.js';

export const JOB_RUN_RETENTION_DAYS = 90;
export const NOTIFICATION_RETENTION_DAYS = 90;
export const RESET_TOKEN_RETENTION_DAYS = 1;
export const DEVICE_RETENTION_DAYS = 180;

export async function pruneExpiredSessions() {
    // sessions_expires_at_idx (migration 1755600000012) keeps this cheap.
    const { rowCount } = await query('DELETE FROM sessions WHERE expires_at < now()');
    return rowCount;
}

// audit_log_at_idx (migration 1755600000043) keeps this cheap.
export async function pruneAuditLog() {
    const { rowCount } = await query(
        'DELETE FROM audit_log WHERE at < now() - make_interval(days => $1)',
        [AUDIT_LOG_RETENTION_DAYS]
    );
    return rowCount;
}

export async function pruneResetTokens() {
    const { rowCount } = await query(
        'DELETE FROM password_reset_tokens WHERE expires_at < now() - make_interval(days => $1)',
        [RESET_TOKEN_RETENTION_DAYS]
    );
    return rowCount;
}

export async function pruneKnownDevices() {
    const { rowCount } = await query(
        'DELETE FROM known_devices WHERE last_seen_at < now() - make_interval(days => $1)',
        [DEVICE_RETENTION_DAYS]
    );
    return rowCount;
}

export const pruneSessionsJob = {
    name: 'prune-sessions',
    periodKey: hourPeriodKey,
    async run() {
        const sessionsDeleted = await pruneExpiredSessions();
        const { rowCount: jobRunsDeleted } = await query(
            'DELETE FROM job_runs WHERE finished_at < now() - make_interval(days => $1)',
            [JOB_RUN_RETENTION_DAYS]
        );
        const { rowCount: notificationsDeleted } = await query(
            `DELETE FROM notifications
              WHERE created_at < now() - make_interval(days => $1)
                AND (episode_key IS NULL OR resolved_at IS NOT NULL)`,
            [NOTIFICATION_RETENTION_DAYS]
        );
        const auditRowsDeleted = await pruneAuditLog();
        // #759: idle sign-in throttle rows (unknown addresses would pile up).
        const loginThrottleDeleted = await pruneLoginThrottle();
        const resetTokensDeleted = await pruneResetTokens();
        const knownDevicesDeleted = await pruneKnownDevices();
        // #682: expired sign-in tickets and unconfirmed enrolments.
        const totpPendingDeleted = await prunePendingTotp();
        // #915: trusted-browser cookies past their 180 days.
        const trustedDevicesDeleted = await pruneTrustedDevices();
        return {
            sessionsDeleted, jobRunsDeleted, notificationsDeleted, auditRowsDeleted,
            loginThrottleDeleted, resetTokensDeleted, knownDevicesDeleted, totpPendingDeleted,
            trustedDevicesDeleted,
        };
    },
};
