// Trusted browsers (#915). The per-account sign-in lock (loginThrottle.js) can
// be re-armed by anyone who knows the owner's email, every 15 minutes, for as
// long as they like. A browser that has completed a sign-in to the account
// before is exempt from that lock: it carries a random cookie (only its SHA-256
// is stored, in trusted_devices) and the per-address limiter still bounds it.
//
// The cookie is httpOnly, SameSite=Strict, Secure behind HTTPS, and sent only
// to /auth. It names one account: from that browser, another account's sign-in
// is locked as usual. It survives sign-out (that's its purpose) and is dropped
// for every browser when the password changes or is reset.

import { randomBytes } from 'node:crypto';
import { query } from '../db.js';
import { hashToken } from './middleware.js';
import { EMAIL_MATCH_SQL } from './email.js';

export const TRUSTED_DEVICE_COOKIE = 'trusted_device';
export const TRUSTED_DEVICE_DAYS = 180;
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

function cookieOpts(req, expires) {
    return { httpOnly: true, secure: req.secure, sameSite: 'strict', path: '/auth', expires };
}

function tokenFrom(req) {
    const raw = req.cookies?.[TRUSTED_DEVICE_COOKIE];
    return typeof raw === 'string' && TOKEN_SHAPE.test(raw) ? raw : null;
}

// Whether this browser is trusted for the account being signed in
// to: by normalized email (/auth/login) or by id (/auth/login/totp).
export async function isTrustedFor(req, { email, userId } = {}) {
    const token = tokenFrom(req);
    if (!token || (!email && !userId)) return false;
    const { rows } = email
        // The same account the sign-in itself picks for that email.
        ? await query(
            `SELECT 1 FROM trusted_devices
              WHERE id = $2 AND expires_at > now()
                AND user_id = (SELECT id FROM users WHERE ${EMAIL_MATCH_SQL} ORDER BY id LIMIT 1)`,
            [email, hashToken(token)])
        : await query(
            'SELECT 1 FROM trusted_devices WHERE id = $1 AND user_id = $2 AND expires_at > now()',
            [hashToken(token), userId]);
    return rows.length > 0;
}

// After a completed sign-in: renew this browser's trust for the account, or
// trust it now. A cookie for another account is replaced (one account per browser).
export async function trustThisDevice(req, res, userId) {
    const expires = new Date(Date.now() + TRUSTED_DEVICE_DAYS * 86400 * 1000);
    const existing = tokenFrom(req);
    if (existing) {
        const { rowCount } = await query(
            `UPDATE trusted_devices SET last_used_at = now(), expires_at = $3
              WHERE id = $1 AND user_id = $2 AND expires_at > now()`,
            [hashToken(existing), userId, expires]);
        if (rowCount) {
            res.cookie(TRUSTED_DEVICE_COOKIE, existing, cookieOpts(req, expires));
            return;
        }
    }
    const token = randomBytes(32).toString('base64url');
    await query('INSERT INTO trusted_devices (id, user_id, expires_at) VALUES ($1, $2, $3)',
        [hashToken(token), userId, expires]);
    res.cookie(TRUSTED_DEVICE_COOKIE, token, cookieOpts(req, expires));
}

// A password change or reset: no browser stays trusted (each is trusted again
// at its next sign-in).
export async function forgetTrustedDevices(userId) {
    await query('DELETE FROM trusted_devices WHERE user_id = $1', [userId]);
}

export async function pruneTrustedDevices() {
    const { rowCount } = await query('DELETE FROM trusted_devices WHERE expires_at < now()');
    return rowCount;
}
