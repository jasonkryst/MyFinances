import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser } from './helpers/testDb.js';
import { hashToken } from '../src/auth/middleware.js';
import { throttleKey, recordFailedLogin, FAILURES_BEFORE_DELAY } from '../src/auth/loginThrottle.js';
import { isTrustedFor, pruneTrustedDevices, TRUSTED_DEVICE_COOKIE, TRUSTED_DEVICE_DAYS } from '../src/auth/trustedDevices.js';

// #915: anyone who knows the owner's email can keep re-arming the per-account
// sign-in lock. A browser that has signed in to the account before carries a
// trusted-device cookie and is not held up by it.

after(() => pool.end());
beforeEach(async () => {
    await resetDb();
    await pool.query('TRUNCATE trusted_devices');
});

// A fresh app per test: the per-IP limiter is in memory, per app.
async function withApp(fn) {
    const server = createApp().listen(0);
    try { return await fn(`http://127.0.0.1:${server.address().port}`); } finally { server.close(); }
}

async function login(baseUrl, email, password, cookie) {
    const res = await fetch(`${baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
        body: JSON.stringify({ email, password })
    });
    await res.arrayBuffer();
    return res;
}

function deviceCookie(res) {
    const raw = res.headers.getSetCookie().find(c => c.startsWith(`${TRUSTED_DEVICE_COOKIE}=`));
    return raw ? { pair: raw.split(';')[0], raw, token: raw.split(';')[0].slice(TRUSTED_DEVICE_COOKIE.length + 1) } : null;
}

async function lockAccount(email) {
    for (let i = 0; i < FAILURES_BEFORE_DELAY; i++) await recordFailedLogin(throttleKey(email));
}

test('a completed sign-in trusts the browser: httpOnly, Strict, /auth only, 180 days, stored hashed', async () => {
    const user = await createTestUser();
    await withApp(async (baseUrl) => {
        const res = await login(baseUrl, user.email, user.password);
        assert.equal(res.status, 200);
        const cookie = deviceCookie(res);
        assert.ok(cookie, 'trusted_device cookie set');
        assert.match(cookie.raw, /HttpOnly/i);
        assert.match(cookie.raw, /SameSite=Strict/i);
        assert.match(cookie.raw, /Path=\/auth(;|$)/);
        const expires = new Date(cookie.raw.match(/Expires=([^;]+)/i)[1]);
        const days = (expires - Date.now()) / 86400000;
        assert.ok(days > TRUSTED_DEVICE_DAYS - 1 && days <= TRUSTED_DEVICE_DAYS, `${days} days`);

        const { rows } = await pool.query('SELECT id, user_id FROM trusted_devices');
        assert.deepEqual(rows, [{ id: hashToken(cookie.token), user_id: user.id }]);
    });
});

test('a failed sign-in trusts nothing', async () => {
    const user = await createTestUser();
    await withApp(async (baseUrl) => {
        const res = await login(baseUrl, user.email, 'wrong password');
        assert.equal(res.status, 401);
        assert.equal(deviceCookie(res), null);
    });
});

test('a locked account still lets a trusted browser in, and nobody else', async () => {
    const user = await createTestUser();
    await withApp(async (baseUrl) => {
        const trusted = deviceCookie(await login(baseUrl, user.email, user.password));
        await lockAccount(user.email);

        const stranger = await login(baseUrl, user.email, user.password);
        assert.equal(stranger.status, 429, 'the lock holds for a browser without the cookie, even with the right password');
        assert.ok(Number(stranger.headers.get('retry-after')) > 0);

        const forged = await login(baseUrl, user.email, user.password, `${TRUSTED_DEVICE_COOKIE}=${'A'.repeat(43)}`);
        assert.equal(forged.status, 429, 'an unknown cookie value is not trusted');

        const owner = await login(baseUrl, user.email, user.password, trusted.pair);
        assert.equal(owner.status, 200, 'the trusted browser signs in through the lock');
        assert.equal(deviceCookie(owner).token, trusted.token, 'the same cookie is renewed, not replaced');
        assert.equal((await pool.query('SELECT count(*)::int AS n FROM trusted_devices')).rows[0].n, 1);
    });
});

test("a browser trusted for one account gets no pass on another's lock", async () => {
    const owner = await createTestUser('owner@example.com');
    const other = await createTestUser('other@example.com');
    await withApp(async (baseUrl) => {
        const trusted = deviceCookie(await login(baseUrl, owner.email, owner.password));
        await lockAccount(other.email);
        assert.equal((await login(baseUrl, other.email, other.password, trusted.pair)).status, 429);
    });
});

test('the per-IP limit still applies to a trusted browser', async () => {
    const user = await createTestUser();
    await withApp(async (baseUrl) => {
        const trusted = deviceCookie(await login(baseUrl, user.email, user.password));
        const statuses = [];
        for (let i = 0; i < 6; i++) statuses.push((await login(baseUrl, user.email, 'wrong password', trusted.pair)).status);
        assert.equal(statuses.at(-1), 429, `statuses: ${statuses}`);
    });
});

test('an expired trusted device is no longer trusted, and the prune job removes it', async () => {
    const user = await createTestUser();
    await withApp(async (baseUrl) => {
        const trusted = deviceCookie(await login(baseUrl, user.email, user.password));
        await pool.query("UPDATE trusted_devices SET expires_at = now() - interval '1 minute'");
        await lockAccount(user.email);
        assert.equal((await login(baseUrl, user.email, user.password, trusted.pair)).status, 429);
        assert.equal(await pruneTrustedDevices(), 1);
    });
});

test('a password change forgets every trusted browser', async () => {
    const user = await createTestUser();
    await withApp(async (baseUrl) => {
        const res = await login(baseUrl, user.email, user.password);
        const trusted = deviceCookie(res);
        const cookies = res.headers.getSetCookie().map(c => c.split(';')[0]);
        const csrf = cookies.find(c => c.startsWith('csrf=')).slice(5);
        const change = await fetch(`${baseUrl}/auth/change-password`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; '), 'X-CSRF-Token': csrf },
            body: JSON.stringify({ currentPassword: user.password, newPassword: 'a much longer new passphrase 2026!' })
        });
        await change.arrayBuffer();
        assert.equal(change.status, 200);
        assert.equal((await pool.query('SELECT count(*)::int AS n FROM trusted_devices')).rows[0].n, 0);
        await lockAccount(user.email);
        assert.equal((await login(baseUrl, user.email, 'a much longer new passphrase 2026!', trusted.pair)).status, 429);
    });
});

test('isTrustedFor matches by account id too (the second-factor step)', async () => {
    const user = await createTestUser();
    const other = await createTestUser('other@example.com');
    await withApp(async (baseUrl) => {
        const trusted = deviceCookie(await login(baseUrl, user.email, user.password));
        const req = { cookies: { [TRUSTED_DEVICE_COOKIE]: trusted.token } };
        assert.equal(await isTrustedFor(req, { userId: user.id }), true);
        assert.equal(await isTrustedFor(req, { userId: other.id }), false);
        assert.equal(await isTrustedFor({ cookies: {} }, { userId: user.id }), false);
        assert.equal(await isTrustedFor({ cookies: { [TRUSTED_DEVICE_COOKIE]: 'short' } }, { userId: user.id }), false);
    });
});
