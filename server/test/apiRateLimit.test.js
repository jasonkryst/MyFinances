import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';
import { API_RATE_LIMIT_DEFAULT, API_RATE_LIMIT_MAX, apiRateLimitPerMinute } from '../src/apiRateLimit.js';

// #759: the authenticated /api has a per-user request budget. Its own file and
// its own small limit, so the counts never throttle any other test file.

const LIMIT = 5;
const PASSWORD = 'correct horse battery staple';
let original;

before(() => {
    original = process.env.API_RATE_LIMIT_PER_MINUTE;
    process.env.API_RATE_LIMIT_PER_MINUTE = String(LIMIT);
});

after(async () => {
    if (original === undefined) delete process.env.API_RATE_LIMIT_PER_MINUTE; else process.env.API_RATE_LIMIT_PER_MINUTE = original;
    await pool.end();
});

// A new app per test keeps each test's counts separate (the store is per app).
let app, url;
beforeEach(async () => {
    await resetDb();
    if (app) app.close();
    app = createApp().listen(0);
    url = `http://127.0.0.1:${app.address().port}`;
});

async function signIn(email) {
    const user = await createTestUser(email);
    const res = await loginTestUser(url, user.email, PASSWORD);
    assert.equal(res.status, 200);
    const cookies = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    return { Cookie: cookies, 'X-CSRF-Token': cookies.match(/csrf=([^;]+)/)[1], 'Content-Type': 'application/json' };
}

const get = (headers, path = '/api/plan-settings') => fetch(`${url}${path}`, { headers });

async function drain(headers, n, path) {
    const statuses = [];
    for (let i = 0; i < n; i++) {
        const res = await get(headers, path);
        statuses.push(res.status);
        await res.body?.cancel();
    }
    return statuses;
}

after(() => app?.close());

// ─── The setting (pure) ──────────────────────────────────────────────────────

test('the default is 600 requests per minute', () => {
    assert.equal(API_RATE_LIMIT_DEFAULT, 600);
    assert.equal(apiRateLimitPerMinute({}), 600);
    assert.equal(apiRateLimitPerMinute({ API_RATE_LIMIT_PER_MINUTE: '' }), 600);
    assert.equal(apiRateLimitPerMinute({ API_RATE_LIMIT_PER_MINUTE: '   ' }), 600);
});

test('a whole number from 1 to the maximum is used as given', () => {
    assert.equal(apiRateLimitPerMinute({ API_RATE_LIMIT_PER_MINUTE: '1' }), 1);
    assert.equal(apiRateLimitPerMinute({ API_RATE_LIMIT_PER_MINUTE: ' 250 ' }), 250);
    assert.equal(apiRateLimitPerMinute({ API_RATE_LIMIT_PER_MINUTE: String(API_RATE_LIMIT_MAX) }), API_RATE_LIMIT_MAX);
});

test('anything else falls back to the default and warns', () => {
    for (const bad of ['0', '-5', '1.5', 'abc', '10s', '1e3', '0x10', String(API_RATE_LIMIT_MAX + 1), 'Infinity']) {
        const warnings = [];
        assert.equal(apiRateLimitPerMinute({ API_RATE_LIMIT_PER_MINUTE: bad }, { warn: m => warnings.push(m) }), 600, bad);
        assert.equal(warnings.length, 1, `${bad} warns once`);
        assert.match(warnings[0], /API_RATE_LIMIT_PER_MINUTE/);
    }
});

// ─── The limiter ─────────────────────────────────────────────────────────────

test('requests within the budget pass, the next one is 429 with the app error shape and Retry-After', async () => {
    const headers = await signIn('a@example.com');
    // signing in used the auth router, not /api, so the whole budget is still free
    assert.deepEqual(await drain(headers, LIMIT), Array(LIMIT).fill(200));
    const over = await get(headers);
    assert.equal(over.status, 429);
    assert.equal((await over.json()).error.code, 'RATE_LIMITED');
    assert.ok(Number(over.headers.get('Retry-After')) > 0);
    assert.ok(over.headers.get('RateLimit-Limit') || over.headers.get('ratelimit'), 'standard rate-limit headers are sent');
});

test('the budget is per user: another user is unaffected by one who is over', async () => {
    const first = await signIn('first@example.com');
    const second = await signIn('second@example.com');
    await drain(first, LIMIT + 3);
    assert.equal((await get(first)).status, 429);
    assert.equal((await get(second)).status, 200);
});

test('writes count against the same budget as reads', async () => {
    const headers = await signIn('writer@example.com');
    for (let i = 0; i < LIMIT; i++) {
        const res = await fetch(`${url}/api/persons`, { method: 'POST', headers, body: JSON.stringify({ name: `P${i}` }) });
        assert.equal(res.status, 201);
        await res.body?.cancel();
    }
    const read = await get(headers, '/api/persons');
    assert.equal(read.status, 429);
});

test('unauthenticated requests never use a budget and are answered 401, not 429', async () => {
    const headers = await signIn('quiet@example.com');
    for (let i = 0; i < LIMIT * 3; i++) {
        const res = await fetch(`${url}/api/plan-settings`);
        assert.equal(res.status, 401);
        await res.body?.cancel();
    }
    assert.equal((await get(headers)).status, 200, 'the signed-in user still has the full budget');
});

test('a read-only API token spends its owner budget', async () => {
    const headers = await signIn('token@example.com');
    const created = await fetch(`${url}/api/api-tokens`, { method: 'POST', headers, body: JSON.stringify({ name: 'Dash' }) });
    assert.equal(created.status, 201);
    const { token } = await created.json();
    // one request used so far (the token creation); the token's reads add to it
    const statuses = [];
    for (let i = 0; i < LIMIT; i++) {
        const res = await fetch(`${url}/api/plan-settings`, { headers: { Authorization: `Bearer ${token}` } });
        statuses.push(res.status);
        await res.body?.cancel();
    }
    assert.deepEqual(statuses, [...Array(LIMIT - 1).fill(200), 429]);
    assert.equal((await get(headers)).status, 429, 'the owner shares the budget with their tokens');
});

test('the budget does not apply outside /api: health and auth stay reachable while over the limit', async () => {
    const headers = await signIn('over@example.com');
    await drain(headers, LIMIT + 2);
    assert.equal((await get(headers)).status, 429);
    const health = await fetch(`${url}/health`);
    assert.equal(health.status, 200);
    const check = await fetch(`${url}/health/session-check`, { headers });
    assert.equal(check.status, 200);
    const relogin = await loginTestUser(url, 'over@example.com', PASSWORD);
    assert.equal(relogin.status, 200);
});

test('a fresh app (a restart) starts with a full budget', async () => {
    const headers = await signIn('restart@example.com');
    await drain(headers, LIMIT + 1);
    assert.equal((await get(headers)).status, 429);
    const restarted = createApp().listen(0);
    try {
        const res = await fetch(`http://127.0.0.1:${restarted.address().port}/api/plan-settings`, { headers });
        assert.equal(res.status, 200);
        await res.body?.cancel();
    } finally {
        restarted.close();
    }
});
