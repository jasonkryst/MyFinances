import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser } from './helpers/testDb.js';

// #906: GET /api/openapi.json, behind the same sign-in as the rest of /api.
// (The document's content is checked in openapi.test.js, without a database.)

const EMAIL = 'openapi@example.com';
const PASSWORD = 'correct horse battery staple';
let server, base;

before(() => {
    server = createApp().listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server.close();
    await pool.end();
});

beforeEach(async () => {
    await resetDb();
    await pool.query('TRUNCATE api_tokens');
    await createTestUser(EMAIL, PASSWORD);
});

async function signIn() {
    const res = await fetch(`${base}/auth/login`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: EMAIL, password: PASSWORD })
    });
    assert.equal(res.status, 200);
    const cookies = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    return { Cookie: cookies, 'X-CSRF-Token': cookies.match(/csrf=([^;]+)/)[1], 'Content-Type': 'application/json' };
}

test('GET /api/openapi.json needs a session or a token', async () => {
    const res = await fetch(`${base}/api/openapi.json`);
    assert.equal(res.status, 401);
    assert.equal((await res.json()).error.code, 'UNAUTHENTICATED');
});

test('a signed-in user gets the document', async () => {
    const res = await fetch(`${base}/api/openapi.json`, { headers: await signIn() });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /application\/json/);
    const body = await res.json();
    assert.equal(body.openapi, '3.1.0');
    assert.ok(body.paths['/api/accounts'], 'lists /api/accounts');
    assert.ok(body.paths['/api/openapi.json'], 'lists itself');
});

test('a read-only API token gets the document', async () => {
    const session = await signIn();
    const created = await fetch(`${base}/api/api-tokens`, { method: 'POST', headers: session, body: JSON.stringify({ name: 'Docs' }) });
    assert.equal(created.status, 201);
    const { token } = await created.json();
    const res = await fetch(`${base}/api/openapi.json`, { headers: { Authorization: `Bearer ${token}` } });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).openapi, '3.1.0');
});
