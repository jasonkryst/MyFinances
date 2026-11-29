import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser } from './helpers/testDb.js';
import {
    FAILURES_BEFORE_DELAY, BASE_DELAY_SECONDS, MAX_DELAY_SECONDS, IDLE_RESET_SECONDS,
    delaySecondsForFailures, throttleKey, pruneLoginThrottle
} from '../src/auth/loginThrottle.js';
import { pruneSessionsJob } from '../src/jobs/pruneSessions.js';
import { up as throttleUp, down as throttleDown } from '../migrations/1755600000053_create-login-throttle.js';

// #759: a per-account failed-sign-in throttle kept in Postgres. The per-IP
// limiter (routes/auth.js) is in memory and per address; these tests send every
// request from a different X-Forwarded-For address (the server trusts one proxy
// hop), so only the account throttle can answer 429.

const PASSWORD = 'correct horse battery staple';
let server, base, ipCounter = 0;

before(() => {
    server = createApp().listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server.close();
    await pool.end();
});

beforeEach(resetDb);

// A fresh client address per call, so the in-memory per-IP limiter never trips.
function login(email, password, url = base) {
    ipCounter += 1;
    return fetch(`${url}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.${(ipCounter >> 8) & 255}.${ipCounter & 255}.7` },
        body: JSON.stringify({ email, password })
    });
}

async function fail(email, times) {
    let last;
    for (let i = 0; i < times; i++) {
        last = await login(email, 'definitely the wrong password');
        await last.body?.cancel();
    }
    return last;
}

const rowFor = async email => (await pool.query('SELECT * FROM login_throttle WHERE email_key = $1', [throttleKey(email)])).rows[0];

// ─── The delay schedule and the key (pure) ───────────────────────────────────

test('no delay before the 5th consecutive failure, then 1, 2, 4, 8 and 15 minutes', () => {
    assert.equal(FAILURES_BEFORE_DELAY, 5);
    for (const n of [0, 1, 2, 3, 4]) assert.equal(delaySecondsForFailures(n), 0, `${n} failures`);
    assert.deepEqual([5, 6, 7, 8, 9].map(delaySecondsForFailures), [60, 120, 240, 480, 900]);
});

test('the delay never exceeds 15 minutes, however many failures', () => {
    assert.equal(MAX_DELAY_SECONDS, 900);
    for (const n of [9, 10, 50, 1000, 1e9, Number.MAX_SAFE_INTEGER]) assert.equal(delaySecondsForFailures(n), 900, `${n} failures`);
    assert.equal(BASE_DELAY_SECONDS, 60);
});

test('a count that is not a whole number of failures never delays', () => {
    for (const bad of [-1, -50, NaN, Infinity, 5.5, '5', null, undefined]) assert.equal(delaySecondsForFailures(bad), 0, String(bad));
});

test('the key is a hash of the normalized email: case and spaces do not matter, the address is never stored', () => {
    const key = throttleKey('Owner@Example.com');
    assert.equal(key, createHash('sha256').update('owner@example.com').digest('hex'));
    assert.equal(throttleKey('  owner@example.com  '), key);
    assert.notEqual(throttleKey('other@example.com'), key);
    assert.doesNotMatch(key, /owner|example/);
});

test('a value that is not an email string has no key and nothing to count', () => {
    for (const bad of ['', '   ', null, undefined, 42, {}, []]) assert.equal(throttleKey(bad), '');
});

// ─── The sign-in route ───────────────────────────────────────────────────────

test('four failures do not throttle: the right password still signs in and clears the counter', async () => {
    const user = await createTestUser();
    await fail(user.email, 4);
    assert.equal((await rowFor(user.email)).failed_count, 4);
    const res = await login(user.email, user.password);
    assert.equal(res.status, 200);
    assert.ok(res.headers.getSetCookie().some(c => c.startsWith('session=')));
    assert.equal(await rowFor(user.email), undefined, 'a success clears the row');
});

test('the 5th failure is still an ordinary 401, and the next attempt is refused with a Retry-After', async () => {
    const user = await createTestUser();
    const fifth = await fail(user.email, 5);
    assert.equal(fifth.status, 401);
    const refused = await login(user.email, 'another wrong password');
    assert.equal(refused.status, 429);
    const retryAfter = Number(refused.headers.get('Retry-After'));
    assert.ok(retryAfter > 0 && retryAfter <= BASE_DELAY_SECONDS, `Retry-After ${retryAfter}`);
    const body = await refused.json();
    assert.equal(body.error.code, 'RATE_LIMITED');
});

test('a throttled account refuses even the correct password, and sets no session', async () => {
    const user = await createTestUser();
    await fail(user.email, 5);
    const res = await login(user.email, user.password);
    assert.equal(res.status, 429);
    assert.equal(res.headers.getSetCookie().length, 0);
});

test('attempts refused during the delay neither count nor extend it', async () => {
    const user = await createTestUser();
    await fail(user.email, 5);
    const before = await rowFor(user.email);
    await fail(user.email, 4); // all answered 429
    const after = await rowFor(user.email);
    assert.equal(after.failed_count, 5);
    assert.equal(new Date(after.locked_until).getTime(), new Date(before.locked_until).getTime());
});

test('once the delay has passed the account signs in again, and the counter is cleared', async () => {
    const user = await createTestUser();
    await fail(user.email, 5);
    await pool.query(`UPDATE login_throttle SET locked_until = now() - interval '1 second'`);
    const res = await login(user.email, user.password);
    assert.equal(res.status, 200);
    assert.equal(await rowFor(user.email), undefined);
});

test('each further failure after the delay doubles it, up to the cap', async () => {
    const user = await createTestUser();
    await fail(user.email, 5);
    const seen = [];
    for (let i = 0; i < 6; i++) {
        await pool.query(`UPDATE login_throttle SET locked_until = now() - interval '1 second'`);
        const failed = await login(user.email, 'still the wrong password');
        assert.equal(failed.status, 401);
        const refused = await login(user.email, 'still the wrong password');
        assert.equal(refused.status, 429);
        seen.push(Number(refused.headers.get('Retry-After')));
    }
    // 6th..11th failures: 120, 240, 480, 900, 900, 900 (each Retry-After is the seconds left, so within a few of it).
    const expected = [120, 240, 480, 900, 900, 900];
    seen.forEach((got, i) => assert.ok(got <= expected[i] && got >= expected[i] - 5, `step ${i}: ${got} vs ${expected[i]}`));
});

test('the throttle is per account: another account is unaffected', async () => {
    const victim = await createTestUser('victim@example.com');
    const other = await createTestUser('other@example.com');
    await fail(victim.email, 6);
    const res = await login(other.email, other.password);
    assert.equal(res.status, 200);
});

test('an account guessed from many addresses is throttled although no address failed twice', async () => {
    const user = await createTestUser();
    // The helper uses a new address for every attempt: the per-IP limiter sees one failure each.
    await fail(user.email, 5);
    assert.equal((await login(user.email, user.password)).status, 429);
});

test('the same address with different case or spacing shares one counter', async () => {
    const user = await createTestUser('Owner@Example.com');
    for (const variant of ['owner@example.com', ' OWNER@example.com', 'Owner@Example.COM', 'owner@example.com ', 'OwNeR@example.com']) {
        const res = await login(variant, 'nope nope nope nope');
        await res.body?.cancel();
    }
    assert.equal((await login('owner@example.com', user.password)).status, 429);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM login_throttle')).rows[0].n, 1);
});

test('an unknown address is throttled the same way, so the answer does not reveal which accounts exist', async () => {
    await createTestUser();
    await fail('nobody@example.com', 5);
    const res = await login('nobody@example.com', 'anything at all here');
    assert.equal(res.status, 429);
    assert.ok(Number(res.headers.get('Retry-After')) > 0);
});

test('the throttle survives a restart: a new app instance still refuses the account', async () => {
    const user = await createTestUser();
    await fail(user.email, 5);
    const restarted = createApp().listen(0);
    try {
        const url = `http://127.0.0.1:${restarted.address().port}`;
        assert.equal((await login(user.email, user.password, url)).status, 429);
    } finally {
        restarted.close();
    }
});

test('a quiet hour starts the count again', async () => {
    const user = await createTestUser();
    await fail(user.email, 4);
    await pool.query(`UPDATE login_throttle SET last_failed_at = now() - make_interval(secs => $1)`, [IDLE_RESET_SECONDS + 60]);
    const res = await login(user.email, 'one more wrong password');
    assert.equal(res.status, 401);
    const row = await rowFor(user.email);
    assert.equal(row.failed_count, 1);
    assert.equal(row.locked_until, null);
});

test('malformed sign-in bodies are rejected without creating throttle rows', async () => {
    for (const body of [{}, { email: 5, password: 'x' }, { email: 'a@b.co' }, { email: '', password: 'x' }, { email: '   ', password: 'x' }]) {
        ipCounter += 1;
        const res = await fetch(`${base}/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.9.9.${ipCounter & 255}` },
            body: JSON.stringify(body)
        });
        assert.equal(res.status, 401);
        await res.body?.cancel();
    }
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM login_throttle')).rows[0].n, 0);
});

test('a throttled response never says whether the account exists', async () => {
    const real = await createTestUser('real@example.com');
    await fail(real.email, 5);
    await fail('ghost@example.com', 5);
    const a = await login(real.email, 'x y z x y z');
    const b = await login('ghost@example.com', 'x y z x y z');
    assert.equal(a.status, b.status);
    assert.deepEqual(await a.json(), await b.json());
});

test('only hashes are stored: no table value contains the email', async () => {
    await fail('someone@example.com', 2);
    const { rows } = await pool.query('SELECT * FROM login_throttle');
    assert.equal(rows.length, 1);
    assert.doesNotMatch(JSON.stringify(rows), /someone|example/);
});

// ─── Housekeeping and the migration ──────────────────────────────────────────

test('pruning deletes idle rows and keeps recent or still-locked ones', async () => {
    await pool.query(
        `INSERT INTO login_throttle (email_key, failed_count, last_failed_at, locked_until) VALUES
            ('idle', 2, now() - make_interval(secs => $1), NULL),
            ('idle-expired-lock', 6, now() - make_interval(secs => $1), now() - interval '1 hour'),
            ('recent', 2, now() - interval '5 minutes', NULL),
            ('still-locked', 9, now() - make_interval(secs => $1), now() + interval '10 minutes')`,
        [IDLE_RESET_SECONDS + 600]
    );
    assert.equal(await pruneLoginThrottle(), 2);
    const { rows } = await pool.query('SELECT email_key FROM login_throttle ORDER BY email_key');
    assert.deepEqual(rows.map(r => r.email_key), ['recent', 'still-locked']);
});

test('the hourly prune job reports and runs the throttle prune', async () => {
    await pool.query(
        `INSERT INTO login_throttle (email_key, failed_count, last_failed_at) VALUES ('old', 3, now() - interval '2 days')`
    );
    const result = await pruneSessionsJob.run();
    assert.equal(result.loginThrottleDeleted, 1);
});

test('a successful password reset lifts a throttle on the account', async () => {
    const user = await createTestUser();
    await fail(user.email, 5);
    assert.equal((await login(user.email, user.password)).status, 429);
    const token = 'a'.repeat(64);
    await pool.query(
        `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 hour')`,
        [user.id, createHash('sha256').update(token).digest('hex')]
    );
    ipCounter += 1;
    const reset = await fetch(`${base}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.8.8.${ipCounter & 255}` },
        body: JSON.stringify({ token, newPassword: 'a brand new long passphrase 2026' })
    });
    assert.equal(reset.status, 200);
    assert.equal(await rowFor(user.email), undefined);
    assert.equal((await login(user.email, 'a brand new long passphrase 2026')).status, 200);
});

test('the migration is idempotent (IF NOT EXISTS) and its down() only drops this table', async () => {
    // Not run against the shared database: node --test runs files in parallel,
    // and resetDb() in every other file truncates login_throttle.
    const up = [], down = [];
    await throttleUp({ sql: text => up.push(text) });
    await throttleDown({ sql: text => down.push(text) });
    assert.match(up.join(' '), /CREATE TABLE IF NOT EXISTS login_throttle/);
    assert.match(up.join(' '), /CREATE INDEX IF NOT EXISTS login_throttle_last_failed_at_idx/);
    assert.deepEqual(down, ['DROP TABLE IF EXISTS login_throttle']);
    // Running up() for real a second time is a no-op on an existing table.
    await throttleUp({ sql: text => pool.query(text) });
    await throttleUp({ sql: text => pool.query(text) });
    const present = await pool.query(`SELECT to_regclass('public.login_throttle') AS t`);
    assert.ok(present.rows[0].t);
});
