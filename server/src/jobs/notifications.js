// Notifications job (#211). Hourly: for every user, compute the bill-due and
// balance alerts that are due (src/notificationsCore.js, the same projection
// the browser shows), store the new ones, resolve balance episodes that are
// over, and email what is pending.
//
// Idempotent by construction: each alert has a unique (user_id, dedupe_key),
// so a retried or repeated check inserts nothing twice, and a balance alert is
// skipped while an earlier one for the same account and type is still open.
// A failed email never fails the job: the row stays 'pending' and is retried
// on later runs, up to MAX_EMAIL_ATTEMPTS, within EMAIL_RETRY_HOURS.

import { query } from '../db.js';
import { computeNotificationEvents, computeBackupEvents, getNotificationPrefs } from '../../../src/notificationsCore.js';
import { backupStatusFromEnv } from '../backupStatus.js';
import { withProjectionCache } from '../../../src/projectionCache.js';
import { isEmailConfigured } from '../email/transport.js';
import { sendTemplatedEmail } from '../email/send.js';
import { loadUserState } from './loadUserState.js';
import { hourPeriodKey } from './periods.js';
import { linkOriginFor } from '../publicUrl.js';
import { monthlyReviewKeyFor } from '../../../src/monthlyReviewState.js';

export const MAX_EMAIL_ATTEMPTS = 3;
export const EMAIL_RETRY_HOURS = 48;

// #582 part B: when this process started. A 'missing' backup alerts only once
// the server has been up longer than the age limit (a new install's first
// backup has not run yet).
const SERVER_STARTED_AT = new Date();

async function insertEvent(userId, event, { showInApp, emailOn }) {
    const { rowCount } = await query(
        `INSERT INTO notifications (user_id, type, dedupe_key, episode_key, params, show_in_app, email_status)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (user_id, dedupe_key) DO NOTHING`,
        [userId, event.type, event.dedupeKey, event.episodeKey, JSON.stringify(event.params || {}),
            showInApp, emailOn ? 'pending' : 'none']
    );
    return rowCount;
}

// Sends this user's pending emails: one per alert, or one digest. Returns
// { sent, failed } counts of alerts (not messages).
export async function sendPendingEmails(userId, delivery, log = console) {
    await query(
        `UPDATE notifications SET email_status = 'failed'
          WHERE user_id = $1 AND email_status = 'pending'
            AND created_at < now() - make_interval(hours => $2)`,
        [userId, EMAIL_RETRY_HOURS]
    );
    const { rows } = await query(
        `SELECT id, type, params FROM notifications
          WHERE user_id = $1 AND email_status = 'pending' AND email_attempts < $2
          ORDER BY created_at, id`,
        [userId, MAX_EMAIL_ATTEMPTS]
    );
    if (rows.length === 0) return { sent: 0, failed: 0 };
    const { rows: users } = await query('SELECT email FROM users WHERE id = $1', [userId]);
    if (!users.length) return { sent: 0, failed: 0 };
    const to = users[0].email;
    // #938: the monthly review links to the page; only a trusted origin.
    const origin = rows.some(r => r.type === 'monthlyReview') ? await linkOriginFor(userId, { log }) : null;

    const batches = delivery === 'digest' ? [rows] : rows.map(r => [r]);
    let sent = 0;
    let failed = 0;
    for (const batch of batches) {
        const ids = batch.map(r => r.id);
        try {
            await sendTemplatedEmail(to, 'notificationEmail', { items: batch.map(r => ({ type: r.type, params: r.params })), origin });
            await query(
                `UPDATE notifications SET email_status = 'sent', email_attempts = email_attempts + 1 WHERE id = ANY($1::bigint[])`,
                [ids]
            );
            sent += batch.length;
        } catch (err) {
            log.error(`[jobs] notification email failed for user ${userId}:`, err?.message || err);
            await query(
                `UPDATE notifications
                    SET email_attempts = email_attempts + 1,
                        email_status = CASE WHEN email_attempts + 1 >= $2 THEN 'failed' ELSE 'pending' END
                  WHERE id = ANY($1::bigint[])`,
                [ids, MAX_EMAIL_ATTEMPTS]
            );
            failed += batch.length;
        }
    }
    return { sent, failed };
}

// One user's check. Returns { created, resolved, sent, failed }.
// `backupStatus` (#582 part B) is the server's backup status, read once per
// run by the job; null or omitted raises no backup alert.
export async function checkNotificationsForUser(userId, now = new Date(), log = console, backupStatus = null) {
    const app = await loadUserState(userId);
    const prefs = getNotificationPrefs(app.settings);
    // #938: the monthly review is built once per month: skip the work (a
    // projection over five months) on every later hourly run.
    if (prefs.monthlyReview) {
        const key = monthlyReviewKeyFor(now);
        if (!key) prefs.monthlyReview = false;
        else {
            const { rows: had } = await query('SELECT 1 FROM notifications WHERE user_id = $1 AND dedupe_key = $2', [userId, key]);
            if (had.length) prefs.monthlyReview = false;
        }
    }
    const own = withProjectionCache(app, () => computeNotificationEvents(app, now, prefs));
    const backup = computeBackupEvents(backupStatus, prefs, now, SERVER_STARTED_AT);
    const events = [...own.events, ...backup.events];
    const activeEpisodes = [...own.activeEpisodes, ...backup.activeEpisodes];
    const emailOn = prefs.channel !== 'inApp' && isEmailConfigured();
    const showInApp = prefs.channel !== 'email';

    const { rows: openRows } = await query(
        `SELECT episode_key FROM notifications
          WHERE user_id = $1 AND episode_key IS NOT NULL AND resolved_at IS NULL`,
        [userId]
    );
    const open = new Set(openRows.map(r => r.episode_key));

    let created = 0;
    for (const event of events) {
        if (event.episodeKey && open.has(event.episodeKey)) continue;
        created += await insertEvent(userId, event, { showInApp, emailOn });
    }

    const { rowCount: resolved } = await query(
        `UPDATE notifications SET resolved_at = now()
          WHERE user_id = $1 AND episode_key IS NOT NULL AND resolved_at IS NULL
            AND NOT (episode_key = ANY($2::text[]))`,
        [userId, activeEpisodes]
    );

    // An account set to "Don't notify" drops out of activeEpisodes, so its
    // open alerts were just resolved above; also cancel any email for them
    // that has not gone out yet.
    const mutedKeys = (app.accounts || [])
        .filter(a => a && a.muteBalanceAlerts)
        .flatMap(a => ['lowBalance', 'zeroBalance', 'projectedLow'].map(type => `${type}|${a.id}`));
    if (mutedKeys.length) {
        await query(
            `UPDATE notifications SET email_status = 'none'
              WHERE user_id = $1 AND email_status = 'pending' AND episode_key = ANY($2::text[])`,
            [userId, mutedKeys]
        );
    }

    const emails = emailOn ? await sendPendingEmails(userId, prefs.delivery, log) : { sent: 0, failed: 0 };
    return { created, resolved, ...emails };
}

// The server's backup status, or { state: 'unavailable' } when it cannot be
// read: not knowing keeps an open backup alert open (never resolves it).
export async function readBackupStatusSafely(read = backupStatusFromEnv, now = new Date(), log = console) {
    try {
        return await read(now);
    } catch (err) {
        log.error('[jobs] notifications: backup status unavailable:', err?.message || err);
        return { state: 'unavailable' };
    }
}

export const notificationsJob = {
    name: 'notifications',
    periodKey: hourPeriodKey,
    async run({ now = new Date(), log = console, readBackupStatus = backupStatusFromEnv } = {}) {
        // The backup status is the server's, not a user's: read it once. A
        // failed read skips the backup alert (an open one stays open) and
        // never stops anyone's other alerts.
        const backupStatus = await readBackupStatusSafely(readBackupStatus, now, log);
        const { rows } = await query('SELECT id FROM users ORDER BY id');
        const totals = { users: 0, created: 0, resolved: 0, sent: 0, failed: 0 };
        const errors = [];
        // One user's failure must not stop the others; the period is then
        // marked failed and retried, which is safe (see the header).
        for (const { id } of rows) {
            try {
                const r = await checkNotificationsForUser(id, now, log, backupStatus);
                totals.users++;
                for (const k of ['created', 'resolved', 'sent', 'failed']) totals[k] += r[k];
            } catch (err) {
                errors.push(`user ${id}: ${err?.message || err}`);
                log.error(`[jobs] notifications failed for user ${id}:`, err);
            }
        }
        if (errors.length) throw new Error(`notifications failed for ${errors.length} user(s): ${errors.join('; ')}`);
        return totals;
    },
};
