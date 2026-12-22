import { normalizeEmail, EMAIL_MATCH_SQL } from '../auth/email.js';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { randomBytes, createHash } from 'node:crypto';
import { query } from '../db.js';
import { hashPassword, verifyPassword, verifyAgainstDummy } from '../auth/argon2.js';
import { createSession, destroySession } from '../auth/sessions.js';
import { sessionMetaFromRequest } from '../auth/sessionInfo.js';
import { recordSignIn } from '../auth/newSignIn.js';
import { generateToken, hashToken, requireCsrf, requireSession } from '../auth/middleware.js';
import { checkNewPassword, passwordProblemResponse, passwordPolicySummary } from '../auth/passwordCheck.js';
import { sendTemplatedEmail } from '../email/send.js';
import { throttleKey, lockedSeconds, recordFailedLogin, clearFailedLogins } from '../auth/loginThrottle.js';
import {
    createPendingLogin, findPendingLogin, recordPendingFailure, consumePendingLogin, verifySecondFactor,
    getTotpState, MAX_PENDING_ATTEMPTS
} from '../auth/totpStore.js';
import { totpEncryptionKey } from '../auth/totpCrypto.js';
import { notifyTwoFactor } from './totp.js';
import { linkOriginFor, requestOrigin } from '../publicUrl.js';
import { isTrustedFor, trustThisDevice, forgetTrustedDevices } from '../auth/trustedDevices.js';

// `secure` is derived per-request from `req.secure` rather than a static
// NODE_ENV flag: with `trust proxy` set (server/src/app.js), Express derives
// req.secure from nginx's X-Forwarded-Proto header, so cookies are Secure
// exactly when the request actually arrived over HTTPS -- correct for local
// HTTP testing (no manual flag needed) and correct the moment HTTPS is
// terminated in front, with no deployment-sequencing gap either way. See
// docs/audit/security/SECURITY_AUDIT_2026-09-02.md's NODE_ENV addendum.
function sessionCookieOpts(req) {
    return { httpOnly: true, secure: req.secure, sameSite: 'strict', path: '/' };
}
function csrfCookieOpts(req) {
    return { httpOnly: false, secure: req.secure, sameSite: 'strict', path: '/' };
}

// A factory, not a module-level singleton -- express-rate-limit's default
// MemoryStore is created fresh per call, so each createApp() instance gets
// its own independent rate-limit counter instead of sharing one across
// every app built in the same process (which mattered for tests creating
// more than one app, and would also matter for any future multi-instance
// deployment).
export function createAuthRouter() {
    const authRouter = express.Router();

    const loginLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 5,
        standardHeaders: true,
        legacyHeaders: false,
        // Brute-force protection should count failed attempts, not
        // legitimate logins -- a real user logging in repeatedly (multiple
        // devices/tabs) shouldn't get locked out.
        skipSuccessfulRequests: true,
        message: { error: { code: 'RATE_LIMITED', message: 'Too many login attempts, try again later' } },
        // Tell the operator why sign-in is refused (once per blocked request).
        // The Retry-After header is already set; the app shows the minutes.
        handler: (req, res, next, options) => {
            console.warn(`[auth] login rate limit reached for ${req.ip} (${options.limit} failed attempts per ${Math.round(options.windowMs / 60000)} min); `
                + 'restart the server to clear it now. Behind another reverse proxy, set TRUST_PROXY_HOPS=2.');
            res.status(options.statusCode).json(options.message);
        }
    });

    const setupStatusLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 20,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, try again later' } }
    });

    // /password-policy is a static GET the Settings Security tab reads on
    // every open; it gets its own, larger budget so it can never use up
    // setup-status's 20 requests (which would push boot into sign-in mode).
    const passwordPolicyLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 120,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, try again later' } }
    });

    const registerLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 5,
        standardHeaders: true,
        legacyHeaders: false,
        skipSuccessfulRequests: true,
        message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later' } }
    });

    authRouter.get('/setup-status', setupStatusLimiter, async (req, res, next) => {
        try {
            const { rows } = await query('SELECT count(*)::int AS count FROM users');
            res.json({ needsSetup: rows[0].count === 0 });
        } catch (err) {
            next(err);
        }
    });

    // One-shot registration: only works when the users table is empty.
    // Atomic INSERT ... WHERE NOT EXISTS prevents races between a count check
    // and the insert -- if two requests arrive simultaneously only one row is
    // created; the other sees 0 rows returned and gets a 409.
    authRouter.post('/register', registerLimiter, async (req, res, next) => {
        try {
            if (process.env.ALLOW_SETUP !== 'true') {
                return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Not found' } });
            }
            const { email: rawEmail, password } = req.body || {};
            if (!rawEmail || !password) {
                return res.status(400).json({ error: { code: 'VALIDATION_FAILED', message: 'Email and password are required' } });
            }
            if (typeof rawEmail !== 'string' || typeof password !== 'string') {
                return res.status(400).json({ error: { code: 'VALIDATION_FAILED', message: 'Email and password are required' } });
            }
            const email = normalizeEmail(rawEmail);
            if (!email.includes('@')) {
                return res.status(400).json({ error: { code: 'VALIDATION_FAILED', message: 'Invalid email address' } });
            }
            // Once setup is done, answer 409 before any policy work, so a late
            // caller can't make this server query the breach service. The
            // atomic INSERT below still guards the race.
            const existing = await query('SELECT 1 FROM users LIMIT 1');
            if (existing.rows.length > 0) {
                return res.status(409).json({ error: { code: 'SETUP_COMPLETE', message: 'Setup is already complete. Please sign in.' } });
            }
            // #456: setup is one of the three places a password is set, so it
            // gets the full new-password policy (length, common, context,
            // optional breach check). Login deliberately does not.
            const problem = await checkNewPassword(password, { email });
            if (problem) return passwordProblemResponse(res, problem);

            const hash = await hashPassword(password);
            const { rows } = await query(
                'INSERT INTO users (email, password_hash) SELECT $1, $2 WHERE NOT EXISTS (SELECT 1 FROM users) RETURNING id',
                [email, hash]
            );
            if (rows.length === 0) {
                return res.status(409).json({ error: { code: 'SETUP_COMPLETE', message: 'Setup is already complete. Please sign in.' } });
            }

            const meta = { ...sessionMetaFromRequest(req), origin: requestOrigin(req) };
            const session = await createSession(rows[0].id, meta);
            // The first device is remembered without an email (#683).
            await recordSignIn(rows[0].id, email, meta).catch(err => console.error('[auth] sign-in record failed:', err));
            await trustThisDevice(req, res, rows[0].id).catch(err => console.error('[auth] trusting the device failed:', err));
            const csrfToken = generateToken();
            res.cookie('session', session.id, { ...sessionCookieOpts(req), expires: session.expiresAt });
            res.cookie('csrf', csrfToken, { ...csrfCookieOpts(req), expires: session.expiresAt });

            try {
                await sendTemplatedEmail(email, 'welcomeEmail', { email });
            } catch (err) {
                console.error('[auth] welcome email failed:', err);
            }

            res.json({ ok: true });
        } catch (err) {
            next(err);
        }
    });

    authRouter.post('/login', loginLimiter, async (req, res, next) => {
        try {
            const { email: rawEmail, password } = req.body || {};
            const reject = () => res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' } });
            if (typeof rawEmail !== 'string' || typeof password !== 'string' || !rawEmail || !password) return reject();
            const email = normalizeEmail(rawEmail);
            if (!email) return reject();

            // #759: a per-account throttle that outlives a restart and covers an
            // account guessed from many addresses (the per-IP limiter above covers
            // one address). A throttled account refuses before any password work,
            // so the right password is refused too until the delay passes, and a
            // refused attempt neither counts nor extends it. Unknown addresses are
            // counted the same way, so the answer reveals nothing about accounts.
            // #915: a browser that has signed in to this account before is not
            // held up by that lock (anyone who knows the email can re-arm it); the
            // per-IP limiter above still applies to it.
            const throttle = throttleKey(email);
            const wait = await isTrustedFor(req, { email }) ? 0 : await lockedSeconds(throttle);
            if (wait > 0) {
                res.set('Retry-After', String(wait));
                return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many failed sign-in attempts for this account, try again later' } });
            }

            const { rows } = await query(`SELECT id, password_hash, totp_enabled_at FROM users WHERE ${EMAIL_MATCH_SQL} ORDER BY id LIMIT 1`, [email]);
            // #916: an unknown address costs the same argon2 work as a known one.
            const ok = rows.length > 0
                ? await verifyPassword(rows[0].password_hash, password)
                : await verifyAgainstDummy(password);
            if (!ok) {
                const { failures, delaySeconds } = await recordFailedLogin(throttle);
                if (delaySeconds > 0) {
                    console.warn(`[auth] sign-in throttled for an account (${throttle.slice(0, 8)}): ${failures} failed attempts in a row, `
                        + `refusing it for ${delaySeconds} s. Succeeding or waiting clears it.`);
                }
                return reject();
            }
            // #682: with a second factor on, a correct password only earns a short-lived
            // ticket that /auth/login/totp can turn into a session; no session exists
            // yet. The failure counter is NOT cleared here: only a full sign-in clears
            // it, so wrong codes keep counting against the account.
            if (rows[0].totp_enabled_at) {
                const pending = await createPendingLogin(rows[0].id, sessionMetaFromRequest(req));
                res.cookie('pending_login', pending.token, { ...sessionCookieOpts(req), path: '/auth', expires: pending.expiresAt });
                return res.json({ ok: true, totpRequired: true });
            }
            await clearFailedLogins(throttle);

            const meta = { ...sessionMetaFromRequest(req), origin: requestOrigin(req) };
            const session = await createSession(rows[0].id, meta);
            // #683: remember the device; a browser/OS pair never seen before
            // emails the user (notifyNewSignIn). Never blocks or fails sign-in.
            await recordSignIn(rows[0].id, email, meta).catch(err => console.error('[auth] sign-in record failed:', err));
            await trustThisDevice(req, res, rows[0].id).catch(err => console.error('[auth] trusting the device failed:', err));
            const csrfToken = generateToken();
            res.cookie('session', session.id, { ...sessionCookieOpts(req), expires: session.expiresAt });
            res.cookie('csrf', csrfToken, { ...csrfCookieOpts(req), expires: session.expiresAt });
            res.json({ ok: true });
        } catch (err) {
            next(err);
        }
    });


    // #682: the second step of sign-in. Bounded three ways: this per-address
    // limiter, the per-account throttle (every wrong code counts) and the ticket's
    // own cap of MAX_PENDING_ATTEMPTS wrong codes.
    const totpLoginLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 10,
        standardHeaders: true,
        legacyHeaders: false,
        skipSuccessfulRequests: true,
        message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later' } }
    });

    authRouter.post('/login/totp', totpLoginLimiter, async (req, res, next) => {
        try {
            const clearPending = () => res.clearCookie('pending_login', { path: '/auth' });
            const ticket = await findPendingLogin(req.cookies?.pending_login);
            if (!ticket) {
                clearPending();
                return res.status(401).json({ error: { code: 'PENDING_EXPIRED', message: 'That sign-in has expired. Enter your password again.' } });
            }
            const throttle = throttleKey(ticket.email);
            const wait = await isTrustedFor(req, { userId: ticket.userId }) ? 0 : await lockedSeconds(throttle);
            if (wait > 0) {
                res.set('Retry-After', String(wait));
                return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many failed sign-in attempts for this account, try again later' } });
            }

            const { code, recoveryCode } = req.body || {};
            const verdict = await verifySecondFactor(ticket.userId, {
                code: typeof code === 'string' ? code : '',
                recoveryCode: typeof recoveryCode === 'string' ? recoveryCode : ''
            }, totpEncryptionKey());
            if (!verdict.ok) {
                await recordFailedLogin(throttle);
                const attempts = await recordPendingFailure(ticket.idHash);
                if (attempts >= MAX_PENDING_ATTEMPTS || attempts === 0) {
                    clearPending();
                    return res.status(401).json({ error: { code: 'PENDING_EXPIRED', message: 'Too many wrong codes. Enter your password again.' } });
                }
                if (verdict.reason === 'unavailable') {
                    return res.status(401).json({ error: { code: 'TOTP_UNAVAILABLE', message: 'The app code cannot be checked on this server right now. Use a recovery code.' } });
                }
                return res.status(401).json({ error: { code: 'INVALID_CODE', message: 'That code is not right.', attemptsLeft: MAX_PENDING_ATTEMPTS - attempts } });
            }

            // One winner: a second request with the same ticket finds it spent.
            if (!(await consumePendingLogin(ticket.idHash))) {
                clearPending();
                return res.status(401).json({ error: { code: 'PENDING_EXPIRED', message: 'That sign-in has expired. Enter your password again.' } });
            }
            await clearFailedLogins(throttle);

            const meta = { ...sessionMetaFromRequest(req), origin: requestOrigin(req) };
            const session = await createSession(ticket.userId, meta);
            // The new-device notice waits for the second factor (#683, #682).
            await recordSignIn(ticket.userId, ticket.email, meta).catch(err => console.error('[auth] sign-in record failed:', err));
            await trustThisDevice(req, res, ticket.userId).catch(err => console.error('[auth] trusting the device failed:', err));
            const csrfToken = generateToken();
            clearPending();
            res.cookie('session', session.id, { ...sessionCookieOpts(req), expires: session.expiresAt });
            res.cookie('csrf', csrfToken, { ...csrfCookieOpts(req), expires: session.expiresAt });
            const body = { ok: true };
            if (verdict.method === 'recovery') {
                notifyTwoFactor(ticket.userId, 'recovery');
                body.recoveryCodesRemaining = (await getTotpState(ticket.userId)).recoveryCodesRemaining;
            }
            res.json(body);
        } catch (err) {
            next(err);
        }
    });

    authRouter.post('/logout', requireCsrf, async (req, res, next) => {
        try {
            const sessionId = req.cookies?.session;
            if (sessionId) await destroySession(sessionId);
            res.clearCookie('session');
            res.clearCookie('csrf');
            res.json({ ok: true });
        } catch (err) {
            next(err);
        }
    });

    const forgotPasswordLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 5,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, try again later' } }
    });

    // Always returns 200 to avoid confirming whether the email is registered.
    authRouter.post('/forgot-password', forgotPasswordLimiter, async (req, res, next) => {
        try {
            const email = normalizeEmail(req.body?.email);
            if (!email) return res.json({ ok: true });

            const { rows } = await query(`SELECT id, email FROM users WHERE ${EMAIL_MATCH_SQL} ORDER BY id LIMIT 1`, [email]);
            if (rows.length === 0) return res.json({ ok: true });

            // SEC-06: the link points at PUBLIC_URL or the owner's last-used
            // origin, never at this request's Host header (which any client
            // reaching the stack can choose). With neither known, send nothing:
            // same answer, so the response still reveals no account.
            const origin = await linkOriginFor(rows[0].id);
            if (!origin) {
                console.warn('[auth] password reset requested, but no address is known for the link: '
                    + 'set PUBLIC_URL (e.g. https://finances.example.com), or sign in once on this version. No email was sent.');
                return res.json({ ok: true });
            }

            const token = randomBytes(32).toString('hex');
            const tokenHash = createHash('sha256').update(token).digest('hex');
            const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour

            await query(
                'INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, $3)',
                [rows[0].id, tokenHash, expiresAt]
            );

            const resetUrl = `${origin}/?reset_token=${token}`;
            try {
                await sendTemplatedEmail(rows[0].email, 'passwordResetEmail', { resetUrl });
            } catch (err) {
                console.error('[auth] password reset email failed:', err);
            }

            res.json({ ok: true });
        } catch (err) {
            next(err);
        }
    });

    const resetPasswordLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 5,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, try again later' } }
    });

    authRouter.post('/reset-password', resetPasswordLimiter, async (req, res, next) => {
        try {
            const { token, newPassword } = req.body || {};
            const invalid = () => res.status(400).json({ error: { code: 'INVALID_TOKEN', message: 'Invalid or expired reset link.' } });

            if (typeof token !== 'string' || typeof newPassword !== 'string' || !token || !newPassword) return invalid();

            const tokenHash = createHash('sha256').update(token).digest('hex');
            const { rows } = await query(
                `SELECT t.id, t.user_id, u.email FROM password_reset_tokens t JOIN users u ON u.id = t.user_id
                 WHERE t.token_hash = $1 AND t.used_at IS NULL AND t.expires_at > NOW()`,
                [tokenHash]
            );
            if (rows.length === 0) return invalid();

            // #456: checked after the token, so an unauthenticated caller can't
            // make this server query HIBP. The token stays unused on a policy
            // failure, so the user can retry with another password.
            const problem = await checkNewPassword(newPassword, { email: rows[0].email });
            if (problem) return passwordProblemResponse(res, problem);

            const newHash = await hashPassword(newPassword);
            await query('UPDATE users SET password_hash = $1 WHERE id = $2', [newHash, rows[0].user_id]);
            // Spend this token and any other outstanding one for the user.
            await query('UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [rows[0].user_id]);
            // A reset means the old password may be compromised: sign out every
            // session (#456), and invalidate the calendar subscription token so
            // a leaked URL stops working -- user must regenerate from the modal.
            await query('DELETE FROM sessions WHERE user_id = $1', [rows[0].user_id]);
            await query('DELETE FROM totp_pending_logins WHERE user_id = $1', [rows[0].user_id]); // #682
            await query('UPDATE plan_settings SET calendar_token = NULL, calendar_token_hash = NULL WHERE user_id = $1', [rows[0].user_id]);
            await forgetTrustedDevices(rows[0].user_id);
            await query('DELETE FROM api_tokens WHERE user_id = $1', [rows[0].user_id]); // #581
            // #759: a reset proves the owner controls the mailbox, so it also lifts a sign-in throttle.
            await clearFailedLogins(throttleKey(rows[0].email));

            res.json({ ok: true });
        } catch (err) {
            next(err);
        }
    });

    // #456: the advisory meter and form hints read these, so they never drift
    // from what the server enforces.
    authRouter.get('/password-policy', passwordPolicyLimiter, (req, res) => {
        res.json(passwordPolicySummary());
    });

    // Failed attempts (wrong current password, policy rejections) count, so a
    // stolen session can't be used to brute-force the current password.
    const changePasswordLimiter = rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 5,
        standardHeaders: true,
        legacyHeaders: false,
        skipSuccessfulRequests: true,
        message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts, try again later' } }
    });

    // #456: change password while signed in (Settings -> Security). Needs the
    // current password. On success every *other* session is signed out, the
    // caller's session stays, and outstanding reset links and the calendar
    // feed token are invalidated, as after a reset.
    authRouter.post('/change-password', requireSession, requireCsrf, changePasswordLimiter, async (req, res, next) => {
        try {
            const { currentPassword, newPassword } = req.body || {};
            if (typeof currentPassword !== 'string' || typeof newPassword !== 'string' || !currentPassword || !newPassword) {
                return res.status(400).json({ error: { code: 'VALIDATION_FAILED', message: 'Current and new password are required' } });
            }
            const { rows } = await query('SELECT email, password_hash FROM users WHERE id = $1', [req.userId]);
            if (rows.length === 0) {
                return res.status(401).json({ error: { code: 'UNAUTHENTICATED', message: 'Login required' } });
            }
            if (!(await verifyPassword(rows[0].password_hash, currentPassword))) {
                return res.status(400).json({ error: { code: 'INVALID_CURRENT_PASSWORD', message: 'Current password is incorrect.' } });
            }
            if (newPassword === currentPassword) {
                return passwordProblemResponse(res, { reason: 'PASSWORD_UNCHANGED', message: 'New password must be different from the current one.' });
            }
            const problem = await checkNewPassword(newPassword, { email: rows[0].email });
            if (problem) return passwordProblemResponse(res, problem);

            const newHash = await hashPassword(newPassword);
            await query('UPDATE users SET password_hash = $1 WHERE id = $2', [newHash, req.userId]);
            await query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [req.userId, hashToken(req.cookies.session)]);
            await query('DELETE FROM totp_pending_logins WHERE user_id = $1', [req.userId]); // #682
            await query('UPDATE password_reset_tokens SET used_at = NOW() WHERE user_id = $1 AND used_at IS NULL', [req.userId]);
            await query('UPDATE plan_settings SET calendar_token = NULL, calendar_token_hash = NULL WHERE user_id = $1', [req.userId]);
            await forgetTrustedDevices(req.userId);
            await query('DELETE FROM api_tokens WHERE user_id = $1', [req.userId]); // #581
            res.json({ ok: true });
        } catch (err) {
            next(err);
        }
    });

    return authRouter;
}
