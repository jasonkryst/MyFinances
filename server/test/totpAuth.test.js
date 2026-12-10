// Optional TOTP second factor (#682), stage 2: enrolment, sign-in with and without
// it, replay, recovery codes, the three rate limits, disabling, and the way back.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser } from './helpers/testDb.js';
import { base32Decode, hotp, timeStep } from '../src/auth/totp.js';
import { MAX_PENDING_ATTEMPTS } from '../src/auth/totpStore.js';

const KEY = 'test-totp-encryption-key-0123456789abcdef';
const PASSWORD = 'correct horse battery staple';
let server, base, ipCounter = 0, user;

// A controllable clock: every code the tests use is for a new 30-second step, so
// the replay rule never trips except where a test means it to.
const realNow = Date.now.bind(Date);
let clockOffsetMs = 0;
Date.now = () => realNow() + clockOffsetMs;
const nextStep = () => { clockOffsetMs += 30000; };

before(() => {
    process.env.TOTP_ENCRYPTION_KEY = KEY;
    server = createApp().listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
    Date.now = realNow;
    delete process.env.TOTP_ENCRYPTION_KEY;
    server.close();
    await pool.end();
});
beforeEach(async () => {
    await resetDb();
    clockOffsetMs = 0;
    user = await createTestUser();
});

function cookiesOf(res) {
    const jar = {};
    for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const i = pair.indexOf('=');
        jar[pair.slice(0, i)] = pair.slice(i + 1);
    }
    return jar;
}
const cookieHeader = jar => Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ');

// Each call from a fresh address unless `ip` is given, so only the limiter under test can answer 429.
function call(method, path, { body, jar = {}, ip, csrf = true } = {}) {
    ipCounter += 1;
    const headers = { 'Content-Type': 'application/json', 'X-Forwarded-For': ip || `10.${(ipCounter >> 8) & 255}.${ipCounter & 255}.9` };
    if (Object.keys(jar).length) headers.Cookie = cookieHeader(jar);
    if (csrf && jar.csrf) headers['X-CSRF-Token'] = jar.csrf;
    return fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
}

async function signIn() {
    const res = await call('POST', '/auth/login', { body: { email: user.email, password: PASSWORD } });
    assert.equal(res.status, 200);
    const jar = cookiesOf(res);
    assert.ok(jar.session, 'a session cookie');
    return jar;
}

const codeFor = (secret, offset = 0) => hotp(secret, timeStep(Date.now()) + offset);

// Turns the factor on for the test user. Returns { jar, secret, recoveryCodes } with the
// secret as bytes. The clock is moved on afterwards, so the confirming code is behind us.
async function enrol() {
    const jar = await signIn();
    const setup = await (await call('POST', '/auth/totp/setup', { jar, body: { password: PASSWORD } })).json();
    const secret = base32Decode(setup.secret);
    const confirm = await call('POST', '/auth/totp/confirm', { jar, body: { code: codeFor(secret) } });
    assert.equal(confirm.status, 200);
    const { recoveryCodes } = await confirm.json();
    nextStep();
    return { jar, secret, recoveryCodes };
}

// Password step then second step, from the same cookie jar.
async function passwordStep() {
    const res = await call('POST', '/auth/login', { body: { email: user.email, password: PASSWORD } });
    return { res, jar: cookiesOf(res) };
}

// --- turning it on ---------------------------------------------------------------

test('without a server key the status says unavailable and setup is refused (negative)', async () => {
    delete process.env.TOTP_ENCRYPTION_KEY;
    try {
        const jar = await signIn();
        const status = await (await call('GET', '/auth/totp/status', { jar })).json();
        assert.equal(status.available, false);
        assert.equal(status.enabled, false);
        const res = await call('POST', '/auth/totp/setup', { jar, body: { password: PASSWORD } });
        assert.equal(res.status, 503);
        assert.equal((await res.json()).error.code, 'NOT_CONFIGURED');
    } finally {
        process.env.TOTP_ENCRYPTION_KEY = KEY;
    }
});

test('every settings route needs a session, and the changing ones need the CSRF token (negative)', async () => {
    assert.equal((await call('GET', '/auth/totp/status')).status, 401);
    assert.equal((await call('POST', '/auth/totp/setup', { body: { password: PASSWORD } })).status, 401);
    const jar = await signIn();
    for (const path of ['setup', 'confirm', 'disable', 'recovery-codes', 'cancel']) {
        const res = await call('POST', `/auth/totp/${path}`, { jar, csrf: false, body: { password: PASSWORD } });
        assert.equal(res.status, 403, path);
    }
});

test('setup needs the right password and returns the secret and a scannable link', async () => {
    const jar = await signIn();
    const wrong = await call('POST', '/auth/totp/setup', { jar, body: { password: 'not the password at all' } });
    assert.equal(wrong.status, 400);
    assert.equal((await wrong.json()).error.code, 'INVALID_CURRENT_PASSWORD');
    assert.equal((await call('POST', '/auth/totp/setup', { jar, body: {} })).status, 400);

    const res = await call('POST', '/auth/totp/setup', { jar, body: { password: PASSWORD } });
    assert.equal(res.status, 200);
    const setup = await res.json();
    assert.match(setup.secret, /^[A-Z2-7]{32}$/);
    assert.ok(setup.otpauthUri.startsWith('otpauth://totp/MyFinances:'));
    assert.equal(new URL(setup.otpauthUri).searchParams.get('secret'), setup.secret);
    const status = await (await call('GET', '/auth/totp/status', { jar })).json();
    assert.deepEqual([status.available, status.enabled, status.pendingEnrolment], [true, false, true]);
});

test('the stored secret is ciphertext, and a second setup replaces the pending one', async () => {
    const jar = await signIn();
    const first = await (await call('POST', '/auth/totp/setup', { jar, body: { password: PASSWORD } })).json();
    const second = await (await call('POST', '/auth/totp/setup', { jar, body: { password: PASSWORD } })).json();
    assert.notEqual(first.secret, second.secret);
    const { rows } = await pool.query('SELECT secret_enc FROM totp_enrolments');
    assert.equal(rows.length, 1);
    assert.ok(rows[0].secret_enc.startsWith('v1.'));
    assert.ok(!rows[0].secret_enc.includes(second.secret));
    // The old secret's code no longer confirms; the new one's does.
    const old = await call('POST', '/auth/totp/confirm', { jar, body: { code: codeFor(base32Decode(first.secret)) } });
    assert.equal(old.status, 400);
    const good = await call('POST', '/auth/totp/confirm', { jar, body: { code: codeFor(base32Decode(second.secret)) } });
    assert.equal(good.status, 200);
});

test('a wrong code leaves the factor off, a right one turns it on and returns ten recovery codes once', async () => {
    const jar = await signIn();
    const setup = await (await call('POST', '/auth/totp/setup', { jar, body: { password: PASSWORD } })).json();
    const secret = base32Decode(setup.secret);
    const right = codeFor(secret);
    const wrong = right === '000000' ? '000001' : '000000';
    const bad = await call('POST', '/auth/totp/confirm', { jar, body: { code: wrong } });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error.code, 'INVALID_CODE');
    assert.equal((await (await call('GET', '/auth/totp/status', { jar })).json()).enabled, false);

    const ok = await call('POST', '/auth/totp/confirm', { jar, body: { code: right } });
    assert.equal(ok.status, 200);
    const { recoveryCodes } = await ok.json();
    assert.equal(recoveryCodes.length, 10);
    assert.ok(recoveryCodes.every(c => /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/.test(c)));
    const status = await (await call('GET', '/auth/totp/status', { jar })).json();
    assert.deepEqual([status.enabled, status.pendingEnrolment, status.recoveryCodesRemaining], [true, false, 10]);

    // Stored hashed and encrypted: neither the codes nor the secret are in the database.
    const dump = JSON.stringify([
        (await pool.query('SELECT * FROM recovery_codes')).rows,
        (await pool.query('SELECT totp_secret_enc FROM users')).rows
    ]);
    for (const code of recoveryCodes) assert.ok(!dump.includes(code.replace('-', '')));
    assert.ok(!dump.includes(setup.secret));
    assert.ok(dump.includes('$argon2'));
});

test('confirming with nothing pending, or after it expired, is refused (negative)', async () => {
    const jar = await signIn();
    const none = await call('POST', '/auth/totp/confirm', { jar, body: { code: '123456' } });
    assert.equal((await none.json()).error.code, 'NO_ENROLMENT');
    const setup = await (await call('POST', '/auth/totp/setup', { jar, body: { password: PASSWORD } })).json();
    await pool.query(`UPDATE totp_enrolments SET created_at = now() - interval '11 minutes'`);
    const late = await call('POST', '/auth/totp/confirm', { jar, body: { code: codeFor(base32Decode(setup.secret)) } });
    assert.equal((await late.json()).error.code, 'NO_ENROLMENT');
    assert.equal((await (await call('GET', '/auth/totp/status', { jar })).json()).pendingEnrolment, false);
});

test('cancelling drops the pending secret', async () => {
    const jar = await signIn();
    const setup = await (await call('POST', '/auth/totp/setup', { jar, body: { password: PASSWORD } })).json();
    assert.equal((await call('POST', '/auth/totp/cancel', { jar, body: {} })).status, 200);
    const res = await call('POST', '/auth/totp/confirm', { jar, body: { code: codeFor(base32Decode(setup.secret)) } });
    assert.equal((await res.json()).error.code, 'NO_ENROLMENT');
});

test('turning it on signs out every other session and keeps this one; a second setup is refused (negative)', async () => {
    const other = await signIn();
    const jar = await signIn();
    const setup = await (await call('POST', '/auth/totp/setup', { jar, body: { password: PASSWORD } })).json();
    await call('POST', '/auth/totp/confirm', { jar, body: { code: codeFor(base32Decode(setup.secret)) } });
    assert.equal((await call('GET', '/api/accounts', { jar })).status, 200);
    assert.equal((await call('GET', '/api/accounts', { jar: other })).status, 401);
    const again = await call('POST', '/auth/totp/setup', { jar, body: { password: PASSWORD } });
    assert.equal(again.status, 409);
    assert.equal((await again.json()).error.code, 'ALREADY_ENABLED');
});

// --- signing in ----------------------------------------------------------------

test('without a second factor, sign-in is unchanged', async () => {
    const res = await call('POST', '/auth/login', { body: { email: user.email, password: PASSWORD } });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.totpRequired, undefined);
    assert.ok(cookiesOf(res).session);
});

test('with a second factor the password step sets only a pending ticket, which no API route accepts', async () => {
    await enrol();
    const { res, jar } = await passwordStep();
    assert.equal(res.status, 200);
    assert.equal((await res.json()).totpRequired, true);
    assert.ok(jar.pending_login);
    assert.equal(jar.session, undefined);
    assert.equal(jar.csrf, undefined);
    const cookie = res.headers.getSetCookie().find(c => c.startsWith('pending_login='));
    assert.match(cookie, /HttpOnly/i);
    assert.match(cookie, /SameSite=Strict/i);
    assert.match(cookie, /Path=\/auth/);
    // The ticket is not a session: nothing under /api accepts it, whatever it is sent as.
    assert.equal((await call('GET', '/api/accounts', { jar })).status, 401);
    assert.equal((await call('GET', '/api/accounts', { jar: { session: jar.pending_login } })).status, 401);
    assert.equal((await call('GET', '/auth/totp/status', { jar })).status, 401);
    // Only its hash is stored.
    const { rows } = await pool.query('SELECT id_hash FROM totp_pending_logins');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id_hash, createHash('sha256').update(jar.pending_login).digest('hex'));
});

test('the right code opens a session once; the ticket cannot be reused', async () => {
    const { secret } = await enrol();
    const { jar } = await passwordStep();
    const res = await call('POST', '/auth/login/totp', { jar, body: { code: codeFor(secret) } });
    assert.equal(res.status, 200);
    const session = cookiesOf(res);
    assert.ok(session.session && session.csrf);
    assert.equal((await call('GET', '/api/accounts', { jar: session })).status, 200);
    const again = await call('POST', '/auth/login/totp', { jar, body: { code: codeFor(secret, 1) } });
    assert.equal(again.status, 401);
    assert.equal((await again.json()).error.code, 'PENDING_EXPIRED');
});

test('without a ticket, or with a made-up one, the code step is refused (negative)', async () => {
    const { secret } = await enrol();
    const none = await call('POST', '/auth/login/totp', { body: { code: codeFor(secret) } });
    assert.equal((await none.json()).error.code, 'PENDING_EXPIRED');
    const fake = await call('POST', '/auth/login/totp', { jar: { pending_login: 'made-up-ticket' }, body: { code: codeFor(secret) } });
    assert.equal(fake.status, 401);
});

test('an expired ticket is refused (negative)', async () => {
    const { secret } = await enrol();
    const { jar } = await passwordStep();
    await pool.query(`UPDATE totp_pending_logins SET expires_at = now() - interval '1 second'`);
    const res = await call('POST', '/auth/login/totp', { jar, body: { code: codeFor(secret) } });
    assert.equal((await res.json()).error.code, 'PENDING_EXPIRED');
});

test('a code that was already used is refused, even inside its own window (replay)', async () => {
    const { secret } = await enrol();
    const code = codeFor(secret);
    const first = await passwordStep();
    assert.equal((await call('POST', '/auth/login/totp', { jar: first.jar, body: { code } })).status, 200);
    const second = await passwordStep();
    const replay = await call('POST', '/auth/login/totp', { jar: second.jar, body: { code } });
    assert.equal(replay.status, 401);
    assert.equal((await replay.json()).error.code, 'INVALID_CODE');
    // The older code of the previous step is no good either.
    const older = await call('POST', '/auth/login/totp', { jar: second.jar, body: { code: codeFor(secret, -1) } });
    assert.equal(older.status, 401);
    // The next step's code is.
    const next = await call('POST', '/auth/login/totp', { jar: second.jar, body: { code: codeFor(secret, 1) } });
    assert.equal(next.status, 200);
});

test('one step of clock drift is accepted; two are not (negative)', async () => {
    const { secret } = await enrol();
    const far = await passwordStep();
    assert.equal((await call('POST', '/auth/login/totp', { jar: far.jar, body: { code: codeFor(secret, 2) } })).status, 401);
    const near = await passwordStep();
    assert.equal((await call('POST', '/auth/login/totp', { jar: near.jar, body: { code: codeFor(secret, 1) } })).status, 200);
});

test('a wrong code counts down, and the fifth destroys the ticket even if the next code is right (negative)', async () => {
    const { secret } = await enrol();
    const { jar } = await passwordStep();
    const wrong = codeFor(secret) === '000000' ? '000001' : '000000';
    let last;
    for (let i = 1; i <= MAX_PENDING_ATTEMPTS - 1; i++) {
        last = await call('POST', '/auth/login/totp', { jar, body: { code: wrong } });
        assert.equal(last.status, 401);
        const body = await last.json();
        assert.equal(body.error.code, 'INVALID_CODE');
        assert.equal(body.error.attemptsLeft, MAX_PENDING_ATTEMPTS - i);
    }
    const fifth = await call('POST', '/auth/login/totp', { jar, body: { code: wrong } });
    assert.equal((await fifth.json()).error.code, 'PENDING_EXPIRED');
    assert.equal((await pool.query('SELECT 1 FROM totp_pending_logins')).rowCount, 0);
    const late = await call('POST', '/auth/login/totp', { jar, body: { code: codeFor(secret) } });
    assert.equal((await late.json()).error.code, 'PENDING_EXPIRED');
});

test('wrong codes count against the account, so restarting the sign-in does not reset the budget (negative)', async () => {
    const { secret } = await enrol();
    const wrong = codeFor(secret) === '000000' ? '000001' : '000000';
    for (let ticket = 0; ticket < 2; ticket++) {
        const { jar } = await passwordStep();
        for (let i = 0; i < 3; i++) await call('POST', '/auth/login/totp', { jar, body: { code: wrong } });
    }
    // Six wrong codes across two tickets: the account now refuses, the right password and code included.
    const locked = await call('POST', '/auth/login', { body: { email: user.email, password: PASSWORD } });
    assert.equal(locked.status, 429);
    assert.ok(Number(locked.headers.get('retry-after')) > 0);
    assert.equal(cookiesOf(locked).pending_login, undefined);
});

test('a full sign-in clears the failure count', async () => {
    const { secret } = await enrol();
    const wrong = codeFor(secret) === '000000' ? '000001' : '000000';
    const { jar } = await passwordStep();
    for (let i = 0; i < 3; i++) await call('POST', '/auth/login/totp', { jar, body: { code: wrong } });
    assert.equal((await call('POST', '/auth/login/totp', { jar, body: { code: codeFor(secret) } })).status, 200);
    assert.equal((await pool.query('SELECT 1 FROM login_throttle')).rowCount, 0);
});

test('the per-address limiter refuses a flood of wrong codes from one address (negative)', async () => {
    const { secret } = await enrol();
    const wrong = codeFor(secret) === '000000' ? '000001' : '000000';
    let status = 0;
    for (let i = 0; i < 14 && status !== 429; i++) {
        // Fresh tickets, one address: the account throttle may answer first, but a 429 is the point.
        await pool.query('DELETE FROM login_throttle');
        const { jar } = await passwordStep();
        const res = await call('POST', '/auth/login/totp', { jar, ip: '203.0.113.50', body: { code: wrong } });
        status = res.status;
    }
    assert.equal(status, 429);
});

// --- recovery codes ---------------------------------------------------------------

test('a recovery code signs in once, in any case and spacing, and tells how many are left', async () => {
    const { recoveryCodes } = await enrol();
    const typed = recoveryCodes[0].toLowerCase().replace('-', ' ');
    const { jar } = await passwordStep();
    const res = await call('POST', '/auth/login/totp', { jar, body: { recoveryCode: typed } });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).recoveryCodesRemaining, 9);
    assert.ok(cookiesOf(res).session);
    const second = await passwordStep();
    const reuse = await call('POST', '/auth/login/totp', { jar: second.jar, body: { recoveryCode: recoveryCodes[0] } });
    assert.equal(reuse.status, 401);
    assert.equal((await reuse.json()).error.code, 'INVALID_CODE');
    const other = await call('POST', '/auth/login/totp', { jar: second.jar, body: { recoveryCode: recoveryCodes[1] } });
    assert.equal(other.status, 200);
});

test('a made-up or malformed recovery code is refused (negative)', async () => {
    await enrol();
    const { jar } = await passwordStep();
    for (const recoveryCode of ['ABCDE-FGHJK', 'nope', '12345-67890']) {
        assert.equal((await call('POST', '/auth/login/totp', { jar, body: { recoveryCode } })).status, 401);
    }
});

test('new recovery codes need the password and a code, and the old set stops working', async () => {
    const { jar, secret, recoveryCodes } = await enrol();
    assert.equal((await call('POST', '/auth/totp/recovery-codes', { jar, body: { password: 'wrong wrong wrong', code: codeFor(secret) } })).status, 400);
    assert.equal((await call('POST', '/auth/totp/recovery-codes', { jar, body: { password: PASSWORD, code: '000000' } })).status, 400);
    const res = await call('POST', '/auth/totp/recovery-codes', { jar, body: { password: PASSWORD, code: codeFor(secret) } });
    assert.equal(res.status, 200);
    const fresh = (await res.json()).recoveryCodes;
    assert.equal(fresh.length, 10);
    assert.equal(fresh.filter(c => recoveryCodes.includes(c)).length, 0);
    const { jar: ticket } = await passwordStep();
    assert.equal((await call('POST', '/auth/login/totp', { jar: ticket, body: { recoveryCode: recoveryCodes[0] } })).status, 401);
    assert.equal((await call('POST', '/auth/login/totp', { jar: ticket, body: { recoveryCode: fresh[0] } })).status, 200);
});

// --- turning it off ------------------------------------------------------------------

test('turning it off needs the password and a code, then sign-in is password-only again', async () => {
    const { jar, secret } = await enrol();
    const noCode = await call('POST', '/auth/totp/disable', { jar, body: { password: PASSWORD } });
    assert.equal(noCode.status, 400);
    const badPassword = await call('POST', '/auth/totp/disable', { jar, body: { password: 'wrong wrong wrong', code: codeFor(secret) } });
    assert.equal((await badPassword.json()).error.code, 'INVALID_CURRENT_PASSWORD');
    assert.equal((await call('GET', '/auth/totp/status', { jar })).status, 200);
    assert.equal((await (await call('GET', '/auth/totp/status', { jar })).json()).enabled, true);

    const ok = await call('POST', '/auth/totp/disable', { jar, body: { password: PASSWORD, code: codeFor(secret) } });
    assert.equal(ok.status, 200);
    const status = await (await call('GET', '/auth/totp/status', { jar })).json();
    assert.deepEqual([status.enabled, status.recoveryCodesRemaining], [false, 0]);
    assert.deepEqual((await pool.query('SELECT totp_secret_enc, totp_enabled_at, totp_last_step FROM users')).rows[0],
        { totp_secret_enc: null, totp_enabled_at: null, totp_last_step: null });
    const login = await call('POST', '/auth/login', { body: { email: user.email, password: PASSWORD } });
    assert.ok(cookiesOf(login).session);
});

test('a recovery code can turn it off when the phone is gone', async () => {
    const { jar, recoveryCodes } = await enrol();
    const res = await call('POST', '/auth/totp/disable', { jar, body: { password: PASSWORD, recoveryCode: recoveryCodes[3] } });
    assert.equal(res.status, 200);
});

test('turning it off when it is off is refused (negative)', async () => {
    const jar = await signIn();
    const res = await call('POST', '/auth/totp/disable', { jar, body: { password: PASSWORD, code: '123456' } });
    assert.equal(res.status, 409);
});

// --- the way back --------------------------------------------------------------------------

test('if the server key is lost the app code cannot be checked but recovery codes still work', async () => {
    const { secret, recoveryCodes } = await enrol();
    process.env.TOTP_ENCRYPTION_KEY = `${KEY}-changed`;
    try {
        const { jar } = await passwordStep();
        const res = await call('POST', '/auth/login/totp', { jar, body: { code: codeFor(secret) } });
        assert.equal(res.status, 401);
        assert.equal((await res.json()).error.code, 'TOTP_UNAVAILABLE');
        assert.equal((await call('POST', '/auth/login/totp', { jar, body: { recoveryCode: recoveryCodes[0] } })).status, 200);
    } finally {
        process.env.TOTP_ENCRYPTION_KEY = KEY;
    }
});

test('with no key at all, an account that has the factor on still cannot be signed into with the password alone (negative)', async () => {
    await enrol();
    delete process.env.TOTP_ENCRYPTION_KEY;
    try {
        const { res, jar } = await passwordStep();
        assert.equal((await res.json()).totpRequired, true);
        assert.equal(jar.session, undefined);
    } finally {
        process.env.TOTP_ENCRYPTION_KEY = KEY;
    }
});

test('a password reset does not bypass the second factor, and it ends a half-finished sign-in', async () => {
    const { secret } = await enrol();
    const { jar: ticket } = await passwordStep();
    const token = 'a-reset-token-for-the-test-0123456789';
    await pool.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')`,
        [user.id, createHash('sha256').update(token).digest('hex')]
    );
    const newPassword = 'a completely different passphrase 2026';
    const reset = await call('POST', '/auth/reset-password', { body: { token, newPassword } });
    assert.equal(reset.status, 200);
    // The old ticket is gone.
    const stale = await call('POST', '/auth/login/totp', { jar: ticket, body: { code: codeFor(secret) } });
    assert.equal((await stale.json()).error.code, 'PENDING_EXPIRED');
    // The new password still needs the code.
    const login = await call('POST', '/auth/login', { body: { email: user.email, password: newPassword } });
    assert.equal((await login.json()).totpRequired, true);
    assert.equal(cookiesOf(login).session, undefined);
});

test('the reset-totp script turns it off, signs out sessions and lifts the throttle', async () => {
    const { secret } = await enrol();
    const wrong = codeFor(secret) === '000000' ? '000001' : '000000';
    const { jar } = await passwordStep();
    for (let i = 0; i < 4; i++) await call('POST', '/auth/login/totp', { jar, body: { code: wrong } });
    const { jar: ticket2 } = await passwordStep();
    await call('POST', '/auth/login/totp', { jar: ticket2, body: { code: wrong } });
    await call('POST', '/auth/login/totp', { jar: ticket2, body: { code: wrong } });
    assert.ok((await pool.query('SELECT 1 FROM login_throttle')).rowCount > 0);

    const run = spawnSync(process.execPath, ['scripts/reset-totp.js'], { input: `${user.email}\n`, encoding: 'utf8', env: process.env });
    assert.equal(run.status, 0, run.stderr);
    assert.match(run.stdout, /now off/);
    assert.deepEqual((await pool.query('SELECT totp_enabled_at FROM users')).rows[0], { totp_enabled_at: null });
    assert.equal((await pool.query('SELECT 1 FROM recovery_codes')).rowCount, 0);
    assert.equal((await pool.query('SELECT 1 FROM totp_pending_logins')).rowCount, 0);
    assert.equal((await pool.query('SELECT 1 FROM login_throttle')).rowCount, 0);
    const login = await call('POST', '/auth/login', { body: { email: user.email, password: PASSWORD } });
    assert.ok(cookiesOf(login).session);
});

test('the reset-totp script refuses an unknown address (negative)', async () => {
    const run = spawnSync(process.execPath, ['scripts/reset-totp.js'], { input: 'nobody@example.com\n', encoding: 'utf8', env: process.env });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /No account with the email/);
});

test('an API token cannot reach the second-factor routes (negative)', async () => {
    await enrol();
    const res = await fetch(`${base}/auth/totp/status`, { headers: { Authorization: 'Bearer mf_not_a_real_token' } });
    assert.equal(res.status, 401);
});

test('expired tickets and unconfirmed enrolments are pruned', async () => {
    const jar = await signIn();
    await call('POST', '/auth/totp/setup', { jar, body: { password: PASSWORD } });
    await pool.query(`INSERT INTO totp_pending_logins (id_hash, user_id, expires_at) VALUES ('old', $1, now() - interval '1 minute')`, [user.id]);
    await pool.query(`INSERT INTO totp_pending_logins (id_hash, user_id, expires_at) VALUES ('fresh', $1, now() + interval '4 minutes')`, [user.id]);
    await pool.query(`UPDATE totp_enrolments SET created_at = now() - interval '11 minutes'`);
    const { prunePendingTotp } = await import('../src/auth/totpStore.js');
    assert.equal(await prunePendingTotp(), 2);
    assert.deepEqual((await pool.query('SELECT id_hash FROM totp_pending_logins')).rows, [{ id_hash: 'fresh' }]);
});
