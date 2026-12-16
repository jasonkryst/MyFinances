import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { up, down } from '../migrations/1755600000067_add-debt-statement-balance.js';
import { buildIcs } from '../../src/calendarCore.js';
import { getPreviousStatementClose } from '../../src/weekendRule.js';
import { dateToISO } from '../../src/utils.js';
import { generateIcsFromDbRows } from '../src/calendarGenerator.js';
import { loadUserState } from '../src/jobs/loadUserState.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// #874: a card's latest statement, the balance and the closing date it belongs to.

let server, baseUrl, cookies, accountId, userId;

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

const card = (extra) => ({
    name: 'Card', category: 'Credit Card', debtType: 'creditCard', accountBalance: 1920, minimumPayment: 35, interestRate: 20,
    dueDate: 5, accountId, paymentMethod: 'statement', paymentAmount: 1000, statementDay: 9, ...extra,
});
const statement = { statementBalance: 812.4, statementClosedOn: '2026-12-09' };
const pick = ({ statementBalance, statementClosedOn }) => ({ statementBalance, statementClosedOn });
const none = { statementBalance: null, statementClosedOn: null };
const stored = async (id) => pick((await api('GET', '/api/debts')).body.find(d => d.id === id));

test('a statement round-trips, survives other edits and can be cleared', async () => {
    const created = await api('POST', '/api/debts', card(statement));
    assert.equal(created.status, 201);
    assert.deepEqual(pick(created.body), statement);
    const id = created.body.id;
    await api('PATCH', `/api/debts/${id}`, { minimumPayment: 40 });
    assert.deepEqual(await stored(id), statement);
    await api('PATCH', `/api/debts/${id}`, none);
    assert.deepEqual(await stored(id), none);
});

test('a PATCH naming only the statement stores it', async () => {
    const id = (await api('POST', '/api/debts', card())).body.id;
    assert.deepEqual(await stored(id), none);
    await api('PATCH', `/api/debts/${id}`, { statementBalance: 0, statementClosedOn: '2026-12-09' });
    assert.deepEqual(await stored(id), { statementBalance: 0, statementClosedOn: '2026-12-09' });
});

test('an import keeps the statement', async () => {
    const res = await api('POST', '/api/import', { mode: 'replace', data: { debts: [{ id: 1, ...card({ accountId: null, ...statement }) }] } });
    assert.ok(res.status < 300, JSON.stringify(res.body));
    assert.deepEqual(pick((await api('GET', '/api/debts')).body[0]), statement);
});

test('the server feed shows the same payments as the browser one', async () => {
    const now = new Date();
    const closed = getPreviousStatementClose({ statementDay: 9 }, dateToISO(now));
    const id = (await api('POST', '/api/debts', card({ statementBalance: 812.4, statementClosedOn: closed }))).body.id;
    const amounts = ics => ics.replace(/\r\n /g, '').split('BEGIN:VEVENT').filter(b => b.includes(`UID:debt-${id}-`))
        .map(b => `${b.match(/UID:debt-\d+-(\d{8})/)[1]} ${b.match(/(Statement balance|Planned payment): \$[\d,.]+\d/)?.[0]}`);
    const server = amounts(await generateIcsFromDbRows(userId, 'http://localhost'));
    const state = await loadUserState(userId);
    assert.deepEqual(server, amounts(buildIcs({ now, ...state, accounts: state.accounts, detailed: true })));
    assert.equal(server.filter(a => a.includes('Statement balance: $812.40')).length, 1);
});

test('the database CHECK rejects a negative balance written directly (negative)', async () => {
    const id = (await api('POST', '/api/debts', card(statement))).body.id;
    await assert.rejects(pool.query('UPDATE debts SET statement_balance = -1 WHERE id = $1', [id]), /debts_statement_balance_check/);
});

test('migration 067 is idempotent and its down() reverses it (inside a rolled-back transaction)', async () => {
    const collect = async (fn) => { const s = []; await fn({ sql: (q) => s.push(q) }); return s; };
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const cols = async () => (await client.query(
            `SELECT 1 FROM information_schema.columns WHERE table_name = 'debts' AND column_name IN ('statement_balance', 'statement_closed_on')`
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
