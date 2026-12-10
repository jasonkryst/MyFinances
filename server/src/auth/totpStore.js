// The second factor's database side (#682): enrolment, verification, recovery
// codes and the pending-login ticket. The pure parts (codes, encryption,
// recovery-code generation) are in totp.js, totpCrypto.js and recoveryCodes.js;
// the routes decide what each result means for the caller. Nothing here logs a
// secret or a code.
import { pool, query } from '../db.js';
import { generateToken, hashToken } from './middleware.js';
import { hashPassword, verifyPassword } from './argon2.js';
import { base32Encode, generateSecret, otpauthUri, verifyTotp } from './totp.js';
import { encryptSecret, decryptSecret } from './totpCrypto.js';
import { generateRecoveryCodes, normalizeRecoveryCode, formatRecoveryCode } from './recoveryCodes.js';

export const ISSUER = 'MyFinances';
// A secret issued but not yet confirmed with a code stops counting after this.
export const ENROLMENT_TTL_MINUTES = 10;
// From the correct password to the correct code.
export const PENDING_LOGIN_TTL_MINUTES = 5;
// Wrong codes one ticket survives; the fifth destroys it.
export const MAX_PENDING_ATTEMPTS = 5;

// --- state -----------------------------------------------------------------

export async function getTotpState(userId) {
    const { rows } = await query(
        `SELECT u.totp_enabled_at,
                EXISTS (SELECT 1 FROM totp_enrolments e WHERE e.user_id = u.id
                        AND e.created_at > now() - make_interval(mins => $2)) AS pending,
                (SELECT count(*)::int FROM recovery_codes r WHERE r.user_id = u.id AND r.used_at IS NULL) AS remaining
           FROM users u WHERE u.id = $1`,
        [userId, ENROLMENT_TTL_MINUTES]
    );
    if (rows.length === 0) return null;
    return {
        enabled: rows[0].totp_enabled_at !== null,
        enabledAt: rows[0].totp_enabled_at,
        pendingEnrolment: rows[0].pending,
        recoveryCodesRemaining: rows[0].remaining
    };
}

// --- enrolment ---------------------------------------------------------------

// Issues a fresh secret for `userId` and keeps it, encrypted, as the pending
// enrolment (replacing any earlier one). Returns what the screen shows once.
export async function startEnrolment(userId, account, key) {
    const secret = generateSecret();
    await query(
        `INSERT INTO totp_enrolments (user_id, secret_enc, created_at) VALUES ($1, $2, now())
         ON CONFLICT (user_id) DO UPDATE SET secret_enc = EXCLUDED.secret_enc, created_at = now()`,
        [userId, encryptSecret(secret, key, userId)]
    );
    return { secret: base32Encode(secret), otpauthUri: otpauthUri({ secret, account, issuer: ISSUER }) };
}

// Hashes a set of recovery codes (argon2). The plain codes are returned to the
// caller once and not kept.
async function hashedRecoverySet() {
    const codes = generateRecoveryCodes();
    const hashes = [];
    for (const code of codes) hashes.push(await hashPassword(code));
    return { codes, hashes };
}

// Turns the factor on when `code` is right for the pending secret. One
// transaction: the user's columns, the recovery codes (the old set is
// replaced) and the pending row move together, and every other session of the
// user is signed out. Returns { ok: true, recoveryCodes } or
// { ok: false, reason: 'none' | 'invalid' }.
export async function confirmEnrolment(userId, code, key, currentSessionId) {
    const { rows } = await query(
        `SELECT secret_enc FROM totp_enrolments
          WHERE user_id = $1 AND created_at > now() - make_interval(mins => $2)`,
        [userId, ENROLMENT_TTL_MINUTES]
    );
    if (rows.length === 0) return { ok: false, reason: 'none' };
    const secret = decryptSecret(rows[0].secret_enc, key, userId);
    if (!secret) return { ok: false, reason: 'none' };
    const verdict = verifyTotp(secret, code, Date.now());
    if (!verdict.ok) return { ok: false, reason: 'invalid' };

    const { codes, hashes } = await hashedRecoverySet();
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        // Only this pending secret can be confirmed: the delete returns the row
        // exactly once, so two simultaneous confirmations cannot both win.
        const taken = await client.query('DELETE FROM totp_enrolments WHERE user_id = $1 AND secret_enc = $2 RETURNING 1', [userId, rows[0].secret_enc]);
        if (taken.rowCount === 0) {
            await client.query('ROLLBACK');
            return { ok: false, reason: 'none' };
        }
        await client.query(
            `UPDATE users SET totp_secret_enc = $2, totp_enabled_at = now(), totp_last_step = $3 WHERE id = $1`,
            [userId, rows[0].secret_enc, verdict.step]
        );
        await client.query('DELETE FROM recovery_codes WHERE user_id = $1', [userId]);
        for (const hash of hashes) await client.query('INSERT INTO recovery_codes (user_id, code_hash) VALUES ($1, $2)', [userId, hash]);
        await client.query('DELETE FROM sessions WHERE user_id = $1 AND id <> $2', [userId, currentSessionId]);
        await client.query('DELETE FROM totp_pending_logins WHERE user_id = $1', [userId]);
        await client.query('COMMIT');
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
    return { ok: true, recoveryCodes: codes.map(formatRecoveryCode) };
}

export async function cancelEnrolment(userId) {
    await query('DELETE FROM totp_enrolments WHERE user_id = $1', [userId]);
}

// Clears the factor for the account: the secret, the recovery codes, any
// pending enrolment and any pending login. Used by disable and by the admin script.
export async function clearTotp(userId, db = { query }) {
    await db.query('UPDATE users SET totp_secret_enc = NULL, totp_enabled_at = NULL, totp_last_step = NULL WHERE id = $1', [userId]);
    await db.query('DELETE FROM recovery_codes WHERE user_id = $1', [userId]);
    await db.query('DELETE FROM totp_enrolments WHERE user_id = $1', [userId]);
    await db.query('DELETE FROM totp_pending_logins WHERE user_id = $1', [userId]);
}

// A new set of recovery codes; the old set stops working at once.
export async function replaceRecoveryCodes(userId) {
    const { codes, hashes } = await hashedRecoverySet();
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        await client.query('DELETE FROM recovery_codes WHERE user_id = $1', [userId]);
        for (const hash of hashes) await client.query('INSERT INTO recovery_codes (user_id, code_hash) VALUES ($1, $2)', [userId, hash]);
        await client.query('COMMIT');
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    } finally {
        client.release();
    }
    return codes.map(formatRecoveryCode);
}

// --- verification --------------------------------------------------------------

async function consumeRecoveryCode(userId, typed) {
    const code = normalizeRecoveryCode(typed);
    if (!code) return false;
    const { rows } = await query('SELECT id, code_hash FROM recovery_codes WHERE user_id = $1 AND used_at IS NULL ORDER BY id', [userId]);
    for (const row of rows) {
        if (await verifyPassword(row.code_hash, code)) {
            // One winner: a second request with the same code finds it used.
            const used = await query('UPDATE recovery_codes SET used_at = now() WHERE id = $1 AND used_at IS NULL RETURNING 1', [row.id]);
            return used.rowCount === 1;
        }
    }
    return false;
}

async function acceptTotpCode(userId, code, key) {
    const { rows } = await query('SELECT totp_secret_enc, totp_last_step FROM users WHERE id = $1 AND totp_enabled_at IS NOT NULL', [userId]);
    if (rows.length === 0) return { ok: false, reason: 'off' };
    const secret = key ? decryptSecret(rows[0].totp_secret_enc, key, userId) : null;
    if (!secret) return { ok: false, reason: 'unavailable' };
    const last = rows[0].totp_last_step === null ? -1 : Number(rows[0].totp_last_step);
    const verdict = verifyTotp(secret, code, Date.now(), last);
    if (!verdict.ok) return { ok: false, reason: 'invalid' };
    // The replay guard is the WHERE clause: of two simultaneous uses of one
    // code, only one finds the last step still older than its own.
    const moved = await query(
        'UPDATE users SET totp_last_step = $2 WHERE id = $1 AND (totp_last_step IS NULL OR totp_last_step < $2) RETURNING 1',
        [userId, verdict.step]
    );
    return moved.rowCount === 1 ? { ok: true } : { ok: false, reason: 'invalid' };
}

// Checks what a person typed as their second factor: a recovery code when
// `recoveryCode` is given, else the 6-digit `code`. Resolves to
// { ok: true, method: 'totp' | 'recovery' } or { ok: false, reason } where reason
// is 'invalid', 'off' (the account has no second factor) or 'unavailable' (the
// secret cannot be decrypted: the key is missing or changed; recovery codes
// still work).
export async function verifySecondFactor(userId, { code, recoveryCode }, key) {
    if (typeof recoveryCode === 'string' && recoveryCode.trim() !== '') {
        const state = await query('SELECT 1 FROM users WHERE id = $1 AND totp_enabled_at IS NOT NULL', [userId]);
        if (state.rowCount === 0) return { ok: false, reason: 'off' };
        return (await consumeRecoveryCode(userId, recoveryCode)) ? { ok: true, method: 'recovery' } : { ok: false, reason: 'invalid' };
    }
    const result = await acceptTotpCode(userId, code, key);
    return result.ok ? { ok: true, method: 'totp' } : result;
}

// --- pending sign-in ticket -----------------------------------------------------

// The ticket between a correct password and a correct code. Only its hash is
// stored; the raw value goes in the client's cookie. One ticket per user: a new
// password sign-in replaces the old (the per-account throttle, not the ticket,
// is what bounds guessing across tickets).
export async function createPendingLogin(userId, meta = {}) {
    const token = generateToken();
    await query('DELETE FROM totp_pending_logins WHERE user_id = $1', [userId]);
    const expiresAt = new Date(Date.now() + PENDING_LOGIN_TTL_MINUTES * 60 * 1000);
    await query(
        'INSERT INTO totp_pending_logins (id_hash, user_id, expires_at, meta) VALUES ($1, $2, $3, $4)',
        [hashToken(token), userId, expiresAt, JSON.stringify({ userAgent: meta.userAgent ?? null, ipPrefix: meta.ipPrefix ?? null })]
    );
    return { token, expiresAt };
}

// The live ticket for a cookie value, with its account, or null (unknown,
// expired or already used).
export async function findPendingLogin(token) {
    if (typeof token !== 'string' || token === '') return null;
    const { rows } = await query(
        `SELECT p.id_hash, p.user_id, p.attempts, u.email
           FROM totp_pending_logins p JOIN users u ON u.id = p.user_id
          WHERE p.id_hash = $1 AND p.expires_at > now()`,
        [hashToken(token)]
    );
    return rows[0] ? { idHash: rows[0].id_hash, userId: rows[0].user_id, attempts: rows[0].attempts, email: rows[0].email } : null;
}

// Counts a wrong code against the ticket and destroys it on the last allowed one.
// Resolves to the number of wrong codes so far, 0 when the ticket is gone.
export async function recordPendingFailure(idHash) {
    const { rows } = await query('UPDATE totp_pending_logins SET attempts = attempts + 1 WHERE id_hash = $1 RETURNING attempts', [idHash]);
    if (rows.length === 0) return 0;
    if (rows[0].attempts >= MAX_PENDING_ATTEMPTS) {
        await query('DELETE FROM totp_pending_logins WHERE id_hash = $1', [idHash]);
    }
    return rows[0].attempts;
}

// Spends the ticket. True for exactly one caller, so a code cannot open two sessions.
export async function consumePendingLogin(idHash) {
    const { rowCount } = await query('DELETE FROM totp_pending_logins WHERE id_hash = $1', [idHash]);
    return rowCount === 1;
}

export async function prunePendingTotp() {
    const pending = await query('DELETE FROM totp_pending_logins WHERE expires_at < now()');
    const enrolments = await query('DELETE FROM totp_enrolments WHERE created_at < now() - make_interval(mins => $1)', [ENROLMENT_TTL_MINUTES]);
    return pending.rowCount + enrolments.rowCount;
}
