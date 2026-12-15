import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { up, down } from '../migrations/1755600000066_add-debt-statement-day.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// #873: the day of the month a card's statement closes.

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

test('POST, GET and PATCH round-trip the closing day', async () => {
    const created = await api('POST', '/api/debts', debt({ statementDay: 9 }));
    assert.equal(created.status, 201);
    assert.equal(created.body.statementDay, 9);
    const id = created.body.id;
    assert.equal((await api('PATCH', `/api/debts/${id}`, { minimumPayment: 40 })).body.statementDay, 9);
    assert.equal((await api('GET', '/api/debts')).body.find(d => d.id === id).statementDay, 9);
    assert.equal((await api('PATCH', `/api/debts/${id}`, { statementDay: null })).body.statementDay, null);
});

test('a debt without a day, or with a bad one, stores none', async () => {
    assert.equal((await api('POST', '/api/debts', debt())).body.statementDay, null);
    assert.equal((await api('POST', '/api/debts', debt({ statementDay: 32 }))).body.statementDay, null);
});

test('an import keeps the closing day', async () => {
    const res = await api('POST', '/api/import', { mode: 'replace', data: {
        debts: [{ id: 1, ...debt({ accountId: null, statementDay: 31 }) }],
    } });
    assert.ok(res.status < 300, JSON.stringify(res.body));
    assert.equal((await api('GET', '/api/debts')).body[0].statementDay, 31);
});

test('the database CHECK rejects a day written directly (negative)', async () => {
    const id = (await api('POST', '/api/debts', debt())).body.id;
    await assert.rejects(pool.query('UPDATE debts SET statement_day = 32 WHERE id = $1', [id]), /debts_statement_day_check/);
});

test('migration 066 is idempotent and its down() reverses it (inside a rolled-back transaction)', async () => {
    const collect = async (fn) => { const s = []; await fn({ sql: (q) => s.push(q) }); return s; };
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const cols = async () => (await client.query(
            `SELECT 1 FROM information_schema.columns WHERE table_name = 'debts' AND column_name = 'statement_day'`
        )).rowCount;
        for (const s of await collect(up)) await client.query(s);
        assert.equal(await cols(), 1);
        for (let i = 0; i < 2; i++) for (const s of await collect(down)) await client.query(s);
        assert.equal(await cols(), 0);
        for (const s of await collect(up)) await client.query(s);
        assert.equal(await cols(), 1);
    } finally {
        await client.query('ROLLBACK');
        client.release();
    }
});
