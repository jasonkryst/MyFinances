import { test, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import createSummaryRouter, { SUMMARY_CACHE_MS } from '../src/routes/summary.js';
import { loadUserState } from '../src/jobs/loadUserState.js';
import { computeServerSnapshot } from '../src/jobs/netWorthSnapshot.js';
import { SUMMARY_FIELDS } from '../../src/summaryCore.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// #942: GET /api/summary, one small document for dashboards.

let server, base, user, session;

beforeEach(async () => {
    await resetDb();
    server = createApp().listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
    user = await createTestUser();
    session = await signIn(user);
});
afterEach(() => server.close());
after(() => pool.end());

async function signIn(u) {
    const res = await loginTestUser(base, u.email, u.password);
    const cookies = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    return { Cookie: cookies, 'X-CSRF-Token': cookies.match(/csrf=([^;]+)/)[1], 'Content-Type': 'application/json' };
}

async function send(method, path, body, headers = session) {
    const res = await fetch(`${base}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, headers: res.headers, body: text ? JSON.parse(text) : null };
}

async function seed(headers = session, name = 'Checking') {
    const { status, body } = await send('POST', '/api/accounts', { name, type: 'Checking', startingBalance: 1234.56 }, headers);
    assert.equal(status, 201);
    return body;
}

test('needs a session or a token', async () => {
    const none = await send('GET', '/api/summary', undefined, {});
    assert.equal(none.status, 401);
    const bad = await send('GET', '/api/summary', undefined, { Authorization: `Bearer mft_${'x'.repeat(43)}` });
    assert.equal(bad.status, 401);
});

test('a read-only token reads it, and it is never stored by a browser or proxy', async () => {
    const account = await seed();
    const token = (await send('POST', '/api/api-tokens', { name: 'Dashboard' })).body.token;
    const { status, headers, body } = await send('GET', '/api/summary', undefined, { Authorization: `Bearer ${token}` });
    assert.equal(status, 200);
    assert.match(headers.get('cache-control'), /no-store/);
    assert.deepEqual(Object.keys(body), [...SUMMARY_FIELDS]);
    assert.deepEqual(body.accounts, [{ id: account.id, name: 'Checking', type: 'Checking', balance: 1234.56 }]);
    assert.equal(body.liquid, 1234.56);
});

test('net worth equals the snapshot the server would store', async () => {
    await seed();
    await send('POST', '/api/debts', { name: 'Visa', accountBalance: 1000, interestRate: 12, minimumPayment: 100, dueDate: 10 });
    const { body } = await send('GET', '/api/summary');
    const state = await loadUserState(user.id);
    assert.equal(body.netWorth, computeServerSnapshot(state, new Date()).netWorth);
    assert.equal(body.totalDebt, 1000);
    assert.match(body.debtFreeDate, /^\d{4}-\d{2}$/);
});

test('fields= returns exactly what was asked for', async () => {
    await seed();
    const { body } = await send('GET', '/api/summary?fields=liquid,unreadNotifications');
    assert.deepEqual(body, { liquid: 1234.56, unreadNotifications: 0 });
});

test('a bad fields= is a 400 that names the choices', async () => {
    for (const q of ['fields=', 'fields=salary', 'fields=liquid,salary', 'fields=liquid&fields=netWorth', 'fields=__proto__']) {
        const { status, body } = await send('GET', `/api/summary?${q}`);
        assert.equal(status, 400, q);
        assert.equal(body.error.code, 'VALIDATION_FAILED');
        assert.match(body.error.message, /netWorth/);
        assert.doesNotMatch(body.error.message, /salary/, 'the input is not echoed');
    }
});

test('unread notifications are the bell\'s count', async () => {
    const insert = (key, inApp, read) => pool.query(
        `INSERT INTO notifications (user_id, type, dedupe_key, params, show_in_app, email_status, read_at) VALUES ($1, 'billDueSoon', $2, '{}', $3, 'none', $4)`,
        [user.id, key, inApp, read ? new Date() : null]);
    await insert('a', true, false);
    await insert('b', true, true);
    await insert('c', false, false);
    const { body } = await send('GET', '/api/summary?fields=unreadNotifications');
    assert.equal(body.unreadNotifications, 1);
    assert.equal((await send('GET', '/api/notifications')).body.unreadCount, 1);
});

test('one user never sees another\'s figures, cached or not', async () => {
    await seed();
    const other = await createTestUser('other@example.com');
    const theirs = await signIn(other);
    await send('GET', '/api/summary');
    const { body } = await send('GET', '/api/summary', undefined, theirs);
    assert.deepEqual(body.accounts, []);
    assert.equal(body.liquid, 0);
});

// ─── The cache, with its own clock and loader ────────────────────────────────

async function withRouter(options, fn) {
    const app = express();
    app.use((req, _res, next) => { req.userId = Number(req.get('x-user') || 1); next(); });
    app.use('/s', createSummaryRouter(options));
    app.use((err, _req, res, _next) => res.status(500).json({ error: err.message }));
    const s = app.listen(0);
    try {
        await fn(async (q = '', who = 1) => {
            const r = await fetch(`http://127.0.0.1:${s.address().port}/s${q}`, { headers: { 'x-user': String(who) } });
            return { status: r.status, body: await r.json() };
        });
    } finally { s.close(); }
}

test('built once a minute per user, whatever fields are asked for', async () => {
    let time = new Date(2026, 11, 15, 12).getTime();
    const loads = [];
    const load = async id => { loads.push(id); return { netWorth: loads.length, liquid: id }; };
    await withRouter({ now: () => new Date(time), load }, async get => {
        await Promise.all([get(), get('?fields=liquid'), get()]);
        assert.deepEqual(loads, [1], 'requests at the same moment share one build');
        time += SUMMARY_CACHE_MS - 1;
        assert.equal((await get()).body.netWorth, 1);
        assert.equal((await get('', 2)).body.liquid, 2);
        assert.deepEqual(loads, [1, 2]);
        time += 1;
        assert.equal((await get()).body.netWorth, 3);
        assert.deepEqual(loads, [1, 2, 1]);
    });
});

test('a new day is never served yesterday\'s figures', async () => {
    let time = new Date(2026, 11, 15, 23, 59, 50).getTime();
    let builds = 0;
    await withRouter({ now: () => new Date(time), load: async () => ({ netWorth: ++builds }) }, async get => {
        await get();
        time += 20 * 1000;
        assert.equal((await get()).body.netWorth, 2);
    });
});

test('a failed build is not cached', async () => {
    let calls = 0;
    await withRouter({ load: async () => { if (++calls === 1) throw new Error('down'); return { netWorth: 5 }; } }, async get => {
        assert.equal((await get()).status, 500);
        assert.deepEqual(await get('?fields=netWorth'), { status: 200, body: { netWorth: 5 } });
    });
});
