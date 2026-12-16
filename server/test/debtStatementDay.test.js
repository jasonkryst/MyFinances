import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { up, down } from '../migrations/1755600000066_add-debt-statement-day.js';
import { buildIcs } from '../../src/calendarCore.js';
import { generateIcsFromDbRows } from '../src/calendarGenerator.js';
import { loadUserState } from '../src/jobs/loadUserState.js';
import { checkNotificationsForUser } from '../src/jobs/notifications.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// #873: the day of the month a card's statement closes.

let server, baseUrl, cookies, accountId, userId;
const quietLog = { error() {}, log() {}, warn() {}, info() {} };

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
    userId = user.id;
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

const closingCard = { name: 'Visa', accountBalance: 1920, creditLimit: 5000, interestRate: 0, minimumPayment: 0, statementDay: 20, balanceAsOf: '2026-11-15' };
const alerts = async () => (await pool.query("SELECT dedupe_key, params FROM notifications WHERE user_id = $1 AND type = 'statementClosing'", [userId])).rows;

test('the notifications job raises one alert per statement, only for a card that needs a payment', async () => {
    await api('POST', '/api/debts', debt(closingCard));
    await api('POST', '/api/debts', debt({ ...closingCard, name: 'Fine', accountBalance: 1000 }));
    for (let i = 0; i < 2; i++) await checkNotificationsForUser(userId, new Date(2026, 10, 15, 12), quietLog);
    const rows = await alerts();
    assert.equal(rows.length, 1);
    assert.match(rows[0].dedupe_key, /^statementClosing\|\d+\|2026-11-20$/);
    assert.equal(rows[0].params.amount, 420);
    const listed = await api('GET', '/api/notifications?type=statement&status=all');
    assert.deepEqual(listed.body.notifications.map(n => n.type), ['statementClosing']);
});

test('notifyStatementClosing false turns the alert off', async () => {
    assert.ok((await api('PUT', '/api/settings/notifyStatementClosing', { value: false })).status < 300);
    await api('POST', '/api/debts', debt(closingCard));
    await checkNotificationsForUser(userId, new Date(2026, 10, 15, 12), quietLog);
    assert.equal((await alerts()).length, 0);
});

test('the server feed has the same closing dates as the browser one', async () => {
    const id = (await api('POST', '/api/debts', debt({ ...closingCard, statementDay: 31 }))).body.id;
    const dates = ics => [...ics.matchAll(new RegExp(`UID:statement-${id}-(\\d{8})@myfinances`, 'g'))].map(m => m[1]);
    const server = dates(await generateIcsFromDbRows(userId, 'http://localhost'));
    const browser = dates(buildIcs({ now: new Date(), debts: (await loadUserState(userId)).debts }));
    assert.equal(server.length, 25);
    assert.deepEqual(server, browser);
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
