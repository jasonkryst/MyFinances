import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

let server, baseUrl, cookies;

before(() => {
    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await pool.end(); });
beforeEach(async () => {
    await resetDb();
    const user = await createTestUser();
    const loginRes = await loginTestUser(baseUrl, user.email, user.password);
    cookies = loginRes.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
});

function hdrs() {
    return { 'Content-Type': 'application/json', Cookie: cookies, 'X-CSRF-Token': cookies.match(/csrf=([^;]+)/)[1] };
}

async function put(key, body) {
    const res = await fetch(`${baseUrl}/api/ledger-cleared/${encodeURIComponent(key)}`, {
        method: 'PUT', headers: hdrs(), body: JSON.stringify(body)
    });
    return { status: res.status, body: await res.json() };
}

async function list() {
    return (await fetch(`${baseUrl}/api/ledger-cleared`, { headers: { Cookie: cookies } })).json();
}

const KEY = 'income|7|3|2026-12-05';
const AT = '2026-12-04T10:00:00.000Z';

test('a valid postedDate is stored and round-trips as a YYYY-MM-DD string', async () => {
    const res = await put(KEY, { clearedAt: AT, postedDate: '2026-12-04' });
    assert.equal(res.status, 200);
    assert.equal(res.body.postedDate, '2026-12-04');
    const got = (await list()).find(e => e.clearedKey === KEY);
    assert.equal(got.postedDate, '2026-12-04');
});

test('an invalid postedDate is stored as null with a 200', async () => {
    for (const bad of ['not-a-date', '2026-02-30', '2026-12-25', 20261204, {}]) {
        const res = await put(KEY, { clearedAt: AT, postedDate: bad });
        assert.equal(res.status, 200, String(bad));
        assert.equal(res.body.postedDate, null, String(bad));
    }
});

test('a PUT without postedDate stores null, and re-putting clears an earlier one', async () => {
    assert.equal((await put(KEY, { clearedAt: AT })).body.postedDate, null);
    await put(KEY, { clearedAt: AT, postedDate: '2026-12-04' });
    assert.equal((await put(KEY, { clearedAt: AT })).body.postedDate, null);
});

test('a key whose last segment is not a date accepts any real calendar date', async () => {
    const key = 'manual|12|3|abc';
    const res = await put(key, { clearedAt: AT, postedDate: '2026-01-15' });
    assert.equal(res.status, 200);
    assert.equal(res.body.postedDate, '2026-01-15');
    assert.equal((await put(key, { clearedAt: AT, postedDate: '2026-02-30' })).body.postedDate, null);
});

test('the key is unchanged by postedDate', async () => {
    await put(KEY, { clearedAt: AT, postedDate: '2026-12-04' });
    const rows = await list();
    assert.equal(rows.length, 1);
    assert.equal(rows[0].clearedKey, KEY);
});
