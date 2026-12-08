// Posted transactions (#810): the /api/posted-transactions route.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

let server, baseUrl, cookies, accountId;

before(() => {
    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await pool.end(); });

function headersFor(cookieHeader) {
    return { 'Content-Type': 'application/json', Cookie: cookieHeader, 'X-CSRF-Token': cookieHeader.match(/csrf=([^;]+)/)[1] };
}
const hdrs = () => headersFor(cookies);

async function signIn(email, password = 'correct horse battery staple') {
    const res = await loginTestUser(baseUrl, email, password);
    return res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
}

async function createAccount(headers, name = 'Checking') {
    const res = await fetch(`${baseUrl}/api/accounts`, { method: 'POST', headers, body: JSON.stringify({ name, type: 'checking' }) });
    return (await res.json()).id;
}

beforeEach(async () => {
    await resetDb();
    const user = await createTestUser();
    cookies = await signIn(user.email, user.password);
    accountId = await createAccount(hdrs());
});

const row = (overrides = {}) => ({
    accountId, sourceType: 'bill', sourceId: 7, occurrenceDate: '2026-03-31', postedDate: '2026-04-02',
    amount: -45.5, name: 'Rent', category: 'Housing', ...overrides
});

const post = (body, headers = hdrs()) => fetch(`${baseUrl}/api/posted-transactions`, { method: 'POST', headers, body: JSON.stringify(body) });
const list = (headers = { Cookie: cookies }) => fetch(`${baseUrl}/api/posted-transactions`, { headers }).then(r => r.json());

test('POST stores a valid row and returns it with camelCase fields and a row version', async () => {
    const res = await post(row({ memo: 'March rent', transferGroupId: 'g1', bankRef: 'ref-1' }));
    assert.equal(res.status, 201);
    const body = await res.json();
    assert.equal(body.sourceType, 'bill');
    assert.equal(body.sourceId, 7);
    assert.equal(body.occurrenceDate, '2026-03-31');
    assert.equal(body.postedDate, '2026-04-02');
    assert.equal(body.amount, -45.5);
    assert.equal(body.autoPosted, false);
    assert.equal(body.transferGroupId, 'g1');
    assert.equal(body.bankRef, 'ref-1');
    assert.equal(body.rowVersion, 1);
});

test('counterpartAccountId is stored and returned (#811)', async () => {
    const res = await post(row({ counterpartAccountId: accountId }));
    assert.equal(res.status, 201);
    assert.equal((await res.json()).counterpartAccountId, accountId);
    const plain = await (await post(row({ occurrenceDate: '2026-04-30' }))).json();
    assert.equal(plain.counterpartAccountId, null);
});

test('postedDate defaults to the occurrence date', async () => {
    const res = await post(row({ postedDate: undefined }));
    assert.equal(res.status, 201);
    assert.equal((await res.json()).postedDate, '2026-03-31');
});

test('invalid payloads are 400 and store nothing', async () => {
    const bad = [
        row({ amount: 0 }), row({ amount: 'abc' }), row({ amount: 2e9 }),
        row({ sourceType: 'mystery' }), row({ sourceType: 'manual' }), row({ sourceType: 'interest' }),
        row({ occurrenceDate: '2026-02-30' }), row({ occurrenceDate: undefined }),
        row({ name: '' }), row({ accountId: undefined })
    ];
    for (const body of bad) {
        const res = await post(body);
        assert.equal(res.status, 400, JSON.stringify(body));
    }
    assert.deepEqual(await list(), []);
});

test('an account the caller does not own is a 400', async () => {
    const other = await createTestUser('other@example.com', 'another correct horse battery');
    const otherCookies = await signIn(other.email, other.password);
    const otherAccount = await createAccount(headersFor(otherCookies), 'Theirs');
    const res = await post(row({ accountId: otherAccount }));
    assert.equal(res.status, 400);
});

test('GET returns only the caller\'s rows', async () => {
    await post(row());
    const other = await createTestUser('other@example.com', 'another correct horse battery');
    const otherCookies = await signIn(other.email, other.password);
    assert.deepEqual(await list({ Cookie: otherCookies }), []);
    assert.equal((await list()).length, 1);
});

test('a second POST of the same occurrence is a 400, not a 500', async () => {
    assert.equal((await post(row())).status, 201);
    const again = await post(row({ amount: -99 }));
    assert.equal(again.status, 400);
    assert.match((await again.json()).error.message, /already posted/);
    assert.equal((await list()).length, 1);
});

test('PATCH changes postedDate and bumps the row version; a stale version is a 409', async () => {
    const created = await (await post(row())).json();
    const url = `${baseUrl}/api/posted-transactions/${created.id}`;
    const ok = await fetch(url, { method: 'PATCH', headers: hdrs(), body: JSON.stringify({ postedDate: '2026-04-05', rowVersion: 1 }) });
    assert.equal(ok.status, 200);
    const updated = await ok.json();
    assert.equal(updated.postedDate, '2026-04-05');
    assert.equal(updated.rowVersion, 2);
    const stale = await fetch(url, { method: 'PATCH', headers: hdrs(), body: JSON.stringify({ postedDate: '2026-04-09', rowVersion: 1 }) });
    assert.equal(stale.status, 409);
    assert.equal((await list())[0].postedDate, '2026-04-05');
});

test('PATCH can re-point a row at a restored source (undo of a delete, #812)', async () => {
    const created = await (await post(row())).json();
    const url = `${baseUrl}/api/posted-transactions/${created.id}`;
    const res = await fetch(url, { method: 'PATCH', headers: hdrs(), body: JSON.stringify({ sourceId: 777 }) });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).sourceId, 777);
    assert.equal((await list())[0].sourceId, 777);
});

test('PATCH of sourceId onto an occurrence that is already posted is a 400 (negative)', async () => {
    await post(row({ sourceId: 777 }));
    const other = await (await post(row())).json();
    const res = await fetch(`${baseUrl}/api/posted-transactions/${other.id}`, {
        method: 'PATCH', headers: hdrs(), body: JSON.stringify({ sourceId: 777 })
    });
    assert.equal(res.status, 400);
    assert.equal((await list()).length, 2);
});

test('PATCH that would collide with another occurrence is a 400', async () => {
    await post(row());
    const second = await (await post(row({ occurrenceDate: '2026-04-30' }))).json();
    const res = await fetch(`${baseUrl}/api/posted-transactions/${second.id}`, {
        method: 'PATCH', headers: hdrs(), body: JSON.stringify({ occurrenceDate: '2026-03-31' })
    });
    assert.equal(res.status, 400);
});

test('PATCH cannot move a row onto an account the caller does not own', async () => {
    const created = await (await post(row())).json();
    const other = await createTestUser('other@example.com', 'another correct horse battery');
    const otherAccount = await createAccount(headersFor(await signIn(other.email, other.password)), 'Theirs');
    const res = await fetch(`${baseUrl}/api/posted-transactions/${created.id}`, {
        method: 'PATCH', headers: hdrs(), body: JSON.stringify({ accountId: otherAccount })
    });
    assert.equal(res.status, 400);
});

test('DELETE removes the row, and another user cannot delete it', async () => {
    const created = await (await post(row())).json();
    const url = `${baseUrl}/api/posted-transactions/${created.id}`;
    const other = await createTestUser('other@example.com', 'another correct horse battery');
    const otherCookies = await signIn(other.email, other.password);
    assert.equal((await fetch(url, { method: 'DELETE', headers: headersFor(otherCookies) })).status, 404);
    assert.equal((await list()).length, 1);
    const del = await fetch(url, { method: 'DELETE', headers: hdrs() });
    assert.ok([200, 204].includes(del.status));
    assert.deepEqual(await list(), []);
});

test('create, update and delete each write an audit row', async () => {
    const created = await (await post(row())).json();
    const url = `${baseUrl}/api/posted-transactions/${created.id}`;
    await fetch(url, { method: 'PATCH', headers: hdrs(), body: JSON.stringify({ memo: 'changed' }) });
    await fetch(url, { method: 'DELETE', headers: hdrs() });
    const { rows } = await pool.query(`SELECT op FROM audit_log WHERE table_name = 'posted_transactions' ORDER BY id`);
    assert.deepEqual(rows.map(r => r.op), ['create', 'update', 'delete']);
});

test('deleting the account removes its posted rows', async () => {
    await post(row());
    await pool.query('DELETE FROM accounts WHERE id = $1', [accountId]);
    assert.deepEqual(await list(), []);
});

test('a read-only API token can GET but not write', async () => {
    await post(row());
    const made = await fetch(`${baseUrl}/api/api-tokens`, { method: 'POST', headers: hdrs(), body: JSON.stringify({ name: 'Dash' }) });
    assert.equal(made.status, 201);
    const { token } = await made.json();
    const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
    const read = await fetch(`${baseUrl}/api/posted-transactions`, { headers: auth });
    assert.equal(read.status, 200);
    assert.equal((await read.json()).length, 1);
    const write = await fetch(`${baseUrl}/api/posted-transactions`, { method: 'POST', headers: auth, body: JSON.stringify(row({ sourceId: 8 })) });
    assert.equal(write.status, 403);
    assert.equal((await list()).length, 1);
});
