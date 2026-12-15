import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { up, down } from '../migrations/1755600000065_add-debt-payment-method.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// How each debt is paid: minimum, a fixed amount or the statement balance.

let server, baseUrl, cookies, accountId;

before(() => {
    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server.close();
    await pool.end();
});

async function api(method, path, body) {
    const csrf = cookies.match(/csrf=([^;]+)/)[1];
    const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Cookie: cookies, 'X-CSRF-Token': csrf },
        body: body ? JSON.stringify(body) : undefined,
    });
    return { status: res.status, body: await res.json().catch(() => null) };
}

beforeEach(async () => {
    await resetDb();
    const user = await createTestUser();
    const login = await loginTestUser(baseUrl, user.email, user.password);
    cookies = login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    accountId = (await api('POST', '/api/accounts', { name: 'Checking', type: 'Checking', startingBalance: 5000, interestRate: 0 })).body.id;
});

const debt = (extra) => ({ name: 'Card', category: 'Credit Card', debtType: 'creditCard', accountBalance: 1200, minimumPayment: 35, interestRate: 20, dueDate: 28, accountId, ...extra });
const pair = (d) => [d.paymentMethod, d.paymentAmount];

test('POST and GET round-trip the method and amount', async () => {
    const created = await api('POST', '/api/debts', debt({ paymentMethod: 'statement', paymentAmount: 800 }));
    assert.equal(created.status, 201);
    assert.deepEqual(pair(created.body), ['statement', 800]);
    const list = await api('GET', '/api/debts');
    assert.deepEqual(pair(list.body.find(d => d.id === created.body.id)), ['statement', 800]);
});

test('an old-shape POST gets the minimum method', async () => {
    assert.deepEqual(pair((await api('POST', '/api/debts', debt())).body), ['minimum', null]);
});

test('PATCH of the method alone never leaves a stale or missing amount', async () => {
    const id = (await api('POST', '/api/debts', debt({ paymentMethod: 'statement', paymentAmount: 800 }))).body.id;
    const cleared = await api('PATCH', `/api/debts/${id}`, { paymentMethod: 'minimum' });
    assert.equal(cleared.status, 200);
    assert.deepEqual(pair(cleared.body), ['minimum', null]);
    const noAmount = await api('PATCH', `/api/debts/${id}`, { paymentMethod: 'fixed' });
    assert.deepEqual(pair(noAmount.body), ['minimum', null]);
    const row = (await api('GET', '/api/debts')).body.find(d => d.id === id);
    assert.deepEqual(pair(row), ['minimum', null]);
});

test('PATCH of another field keeps the method', async () => {
    const id = (await api('POST', '/api/debts', debt({ paymentMethod: 'fixed', paymentAmount: 150 }))).body.id;
    assert.deepEqual(pair((await api('PATCH', `/api/debts/${id}`, { minimumPayment: 200 })).body), ['fixed', 150]);
});

test('importing a debt without the fields gives the defaults, with them keeps them', async () => {
    const res = await api('POST', '/api/import', { mode: 'replace', data: {
        debts: [{ id: 1, ...debt({ name: 'Old', accountId: null }) }, { id: 2, ...debt({ name: 'New', accountId: null, paymentMethod: 'fixed', paymentAmount: 90 }) }],
    } });
    assert.ok(res.status < 300, JSON.stringify(res.body));
    const rows = (await api('GET', '/api/debts')).body;
    assert.deepEqual(pair(rows.find(d => d.name === 'Old')), ['minimum', null]);
    assert.deepEqual(pair(rows.find(d => d.name === 'New')), ['fixed', 90]);
});

test('migration 065 is idempotent and its down() reverses it (inside a rolled-back transaction)', async () => {
    const collect = async (fn) => { const s = []; await fn({ sql: (q) => s.push(q) }); return s; };
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const cols = async () => (await client.query(
            `SELECT 1 FROM information_schema.columns WHERE table_name = 'debts' AND column_name IN ('payment_method', 'payment_amount')`
        )).rowCount;
        for (const s of await collect(up)) await client.query(s);
        assert.equal(await cols(), 2);
        for (let i = 0; i < 2; i++) for (const s of await collect(down)) await client.query(s);
        assert.equal(await cols(), 0);
        for (const s of await collect(up)) await client.query(s);
        assert.equal(await cols(), 2);
    } finally {
        await client.query('ROLLBACK');
        client.release();
    }
});
