import express from 'express';
import rateLimit from 'express-rate-limit';
import { query } from '../db.js';
import { verifyPassword } from '../auth/argon2.js';
import { requireCsrf, requireSession } from '../auth/middleware.js';
import { totpEncryptionKey } from '../auth/totpCrypto.js';
import {
    getTotpState, startEnrolment, confirmEnrolment, cancelEnrolment, clearTotp, replaceRecoveryCodes, verifySecondFactor
} from '../auth/totpStore.js';
import { isEmailConfigured } from '../email/transport.js';
import { sendTemplatedEmail } from '../email/send.js';

// Optional TOTP second factor (#682): the Settings > Security side. Every route
// needs a session and the CSRF token; changing the factor also asks for the
// password again. The sign-in half (the pending ticket and /auth/login/totp)
// is in routes/auth.js.

// Tells the owner by email that the second factor changed (never a code or a
// secret). In the background: a slow or failing mail server never delays or
// fails the change.
export async function notifyTwoFactor(userId, kind) {
    try {
        if (!isEmailConfigured()) return false;
        const { rows } = await query('SELECT email FROM users WHERE id = $1', [userId]);
        if (rows.length === 0 || !rows[0].email) return false;
        await sendTemplatedEmail(rows[0].email, 'twoFactorEmail', { kind, when: new Date().toUTCString() });
        return true;
    } catch (err) {
        console.error('[auth] two-factor email failed:', err.message);
        return false;
    }
}

const error = (res, status, code, message) => res.status(status).json({ error: { code, message } });

export function createTotpRouter() {
    const router = express.Router();

    // Wrong passwords and wrong codes count, so a stolen session cannot be used
    // to guess either; a successful change does not.
    const limiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 5,
        standardHeaders: true,
        legacyHeaders: false,
        skipSuccessfulRequests: true,
        message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later' } }
    });

    router.use(requireSession);

    // What Settings > Security shows. `available` is false until the server has
    // an encryption key, and turning the factor on is refused then.
    router.get('/status', async (req, res, next) => {
        try {
            const state = await getTotpState(req.userId);
            if (!state) return error(res, 401, 'UNAUTHENTICATED', 'Login required');
            res.json({ available: totpEncryptionKey() !== null, ...state });
        } catch (err) {
            next(err);
        }
    });

    router.use(requireCsrf);

    // The password the caller typed, checked against their own account.
    async function passwordIsRight(userId, password) {
        if (typeof password !== 'string' || password === '') return false;
        const { rows } = await query('SELECT password_hash FROM users WHERE id = $1', [userId]);
        return rows.length > 0 && verifyPassword(rows[0].password_hash, password);
    }

    function notConfigured(res) {
        return error(res, 503, 'NOT_CONFIGURED',
            'Two-factor sign-in is not set up on this server. Set TOTP_ENCRYPTION_KEY (see DEPLOYMENT.md) and restart.');
    }

    // Step 1 of turning it on: issues a secret and keeps it pending. The secret
    // is shown to the owner once, here, and never again.
    router.post('/setup', limiter, async (req, res, next) => {
        try {
            const key = totpEncryptionKey();
            if (!key) return notConfigured(res);
            if (!(await passwordIsRight(req.userId, req.body?.password))) {
                return error(res, 400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
            }
            const state = await getTotpState(req.userId);
            if (state.enabled) return error(res, 409, 'ALREADY_ENABLED', 'Two-factor sign-in is already on.');
            const { rows } = await query('SELECT email FROM users WHERE id = $1', [req.userId]);
            res.json(await startEnrolment(req.userId, rows[0].email, key));
        } catch (err) {
            next(err);
        }
    });

    // Step 2: a code from the app proves the secret was set up, turns the factor
    // on, signs out every other session and returns the recovery codes once.
    router.post('/confirm', limiter, async (req, res, next) => {
        try {
            const key = totpEncryptionKey();
            if (!key) return notConfigured(res);
            const result = await confirmEnrolment(req.userId, req.body?.code, key, req.sessionId);
            if (!result.ok && result.reason === 'none') {
                return error(res, 400, 'NO_ENROLMENT', 'There is nothing to confirm. Start again.');
            }
            if (!result.ok) return error(res, 400, 'INVALID_CODE', 'That code is not right. Check the time on your phone and try the next one.');
            notifyTwoFactor(req.userId, 'enabled');
            res.json({ ok: true, recoveryCodes: result.recoveryCodes });
        } catch (err) {
            next(err);
        }
    });

    // Abandons an enrolment that was started and not confirmed.
    router.post('/cancel', async (req, res, next) => {
        try {
            await cancelEnrolment(req.userId);
            res.json({ ok: true });
        } catch (err) {
            next(err);
        }
    });

    // The password and a current code (or a recovery code) are both needed.
    async function requireSecondFactor(req, res) {
        const key = totpEncryptionKey();
        if (!(await passwordIsRight(req.userId, req.body?.password))) {
            error(res, 400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect.');
            return false;
        }
        const verdict = await verifySecondFactor(req.userId, { code: req.body?.code, recoveryCode: req.body?.recoveryCode }, key);
        if (verdict.ok) return verdict;
        if (verdict.reason === 'off') error(res, 409, 'NOT_ENABLED', 'Two-factor sign-in is not on.');
        else if (verdict.reason === 'unavailable') {
            error(res, 400, 'TOTP_UNAVAILABLE', 'The app code cannot be checked on this server right now. Use a recovery code.');
        } else error(res, 400, 'INVALID_CODE', 'That code is not right.');
        return false;
    }

    router.post('/disable', limiter, async (req, res, next) => {
        try {
            if (!(await requireSecondFactor(req, res))) return;
            await clearTotp(req.userId);
            notifyTwoFactor(req.userId, 'disabled');
            res.json({ ok: true });
        } catch (err) {
            next(err);
        }
    });

    router.post('/recovery-codes', limiter, async (req, res, next) => {
        try {
            if (!(await requireSecondFactor(req, res))) return;
            const recoveryCodes = await replaceRecoveryCodes(req.userId);
            notifyTwoFactor(req.userId, 'regenerated');
            res.json({ ok: true, recoveryCodes });
        } catch (err) {
            next(err);
        }
    });

    return router;
}
