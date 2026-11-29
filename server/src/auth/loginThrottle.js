// Per-account sign-in throttle (#759). The per-IP limiter in routes/auth.js
// (5 failed attempts per 15 minutes, in memory) stops one address; this stops
// an account being guessed from many addresses and survives a restart, because
// the counter lives in Postgres (login_throttle, migration 1755600000053).
//
// Policy: from the 5th consecutive failed sign-in the account refuses further
// attempts for a delay that doubles with each further failure (1, 2, 4, 8 then
// 15 minutes, the cap), answering 429 with Retry-After. There is deliberately
// no hard lockout: the delay is capped, so whoever guesses cannot keep the owner
// out for more than 15 minutes at a time, and the owner can still get in once
// it passes. A success clears the counter; a quiet hour starts it over.
//
// Keyed by a hash of the normalized email, for known and unknown addresses
// alike: a different answer for an unknown address would reveal which accounts
// exist, and the table never holds a raw address.

import { createHash } from 'node:crypto';
import { query } from '../db.js';
import { normalizeEmail } from './email.js';

export const FAILURES_BEFORE_DELAY = 5;
export const BASE_DELAY_SECONDS = 60;
export const MAX_DELAY_SECONDS = 15 * 60;
// A counter untouched for this long starts again from zero.
export const IDLE_RESET_SECONDS = 60 * 60;

// How long the account refuses sign-in after `failures` consecutive failures.
export function delaySecondsForFailures(failures) {
    if (!Number.isInteger(failures) || failures < FAILURES_BEFORE_DELAY) return 0;
    // Clamp the exponent first: 2 ** huge would overflow before Math.min.
    const doublings = Math.min(failures - FAILURES_BEFORE_DELAY, 10);
    return Math.min(MAX_DELAY_SECONDS, BASE_DELAY_SECONDS * 2 ** doublings);
}

// The row key for a typed email: same normalization as every account lookup, so
// "A@x.com " and "a@x.com" share one counter. '' (nothing to count) for a value
// that is not an email string.
export function throttleKey(rawEmail) {
    const email = normalizeEmail(rawEmail);
    return email ? createHash('sha256').update(email).digest('hex') : '';
}

// Whole seconds the account still refuses sign-in (0 when it does not).
export async function lockedSeconds(key) {
    if (!key) return 0;
    const { rows } = await query(
        `SELECT ceil(extract(epoch FROM (locked_until - now())))::int AS seconds
           FROM login_throttle WHERE email_key = $1 AND locked_until > now()`,
        [key]
    );
    return rows.length ? Math.max(1, rows[0].seconds) : 0;
}

// Count one failed sign-in; returns { failures, delaySeconds }. The increment is
// one atomic upsert, so concurrent guesses cannot both read the same count.
export async function recordFailedLogin(key) {
    if (!key) return { failures: 0, delaySeconds: 0 };
    const { rows } = await query(
        `INSERT INTO login_throttle AS t (email_key, failed_count, last_failed_at)
         VALUES ($1, 1, now())
         ON CONFLICT (email_key) DO UPDATE SET
             failed_count = CASE WHEN t.last_failed_at < now() - make_interval(secs => $2)
                                 THEN 1 ELSE t.failed_count + 1 END,
             last_failed_at = now()
         RETURNING failed_count`,
        [key, IDLE_RESET_SECONDS]
    );
    const failures = rows[0].failed_count;
    const delaySeconds = delaySecondsForFailures(failures);
    await query(
        `UPDATE login_throttle
            SET locked_until = CASE WHEN $2::int > 0 THEN now() + make_interval(secs => $2) ELSE NULL END
          WHERE email_key = $1`,
        [key, delaySeconds]
    );
    return { failures, delaySeconds };
}

export async function clearFailedLogins(key) {
    if (!key) return;
    await query('DELETE FROM login_throttle WHERE email_key = $1', [key]);
}

// Hourly housekeeping: rows idle past the reset window no longer matter (their
// counter would restart anyway), and unknown addresses would otherwise pile up.
export async function pruneLoginThrottle() {
    const { rowCount } = await query(
        `DELETE FROM login_throttle
          WHERE last_failed_at < now() - make_interval(secs => $1)
            AND (locked_until IS NULL OR locked_until < now())`,
        [IDLE_RESET_SECONDS]
    );
    return rowCount;
}
