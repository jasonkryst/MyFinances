import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { up, down } from '../migrations/1755600000069_add-debt-statements.js';
import { buildIcs } from '../../src/calendarCore.js';
import { getPreviousStatementClose } from '../../src/weekendRule.js';
import { dateToISO } from '../../src/utils.js';
import { generateIcsFromDbRows } from '../src/calendarGenerator.js';
import { loadUserState } from '../src/jobs/loadUserState.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// #874, #880: a card's statements, each a balance and the closing date it belongs to.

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
const statements = [{ balance: 900.5, closedOn: '2026-11-09' }, { balance: 812.4, closedOn: '2026-12-09' }];
const stored = async (id) => (await api('GET', '/api/debts')).body.find(d => d.id === id).statements;

test('statements round-trip, survive other edits and can be removed', async () => {
    const created = await api('POST', '/api/debts', card({ statements }));
    assert.equal(created.status, 201);
    assert.deepEqual(created.body.statements, statements);
    const id = created.body.id;
    await api('PATCH', `/api/debts/${id}`, { minimumPayment: 40, paymentMethod: 'minimum' });
    assert.deepEqual(await stored(id), statements);
    await api('PATCH', `/api/debts/${id}`, { statements: [] });
    assert.deepEqual(await stored(id), []);
});

test('a PATCH naming only the statements stores them, without bad entries', async () => {
    const id = (await api('POST', '/api/debts', card())).body.id;
    assert.deepEqual(await stored(id), []);
    await api('PATCH', `/api/debts/${id}`, { statements: [...statements, { balance: -1, closedOn: '2027-01-09' }, { balance: 5, closedOn: 'soon' }] });
    assert.deepEqual(await stored(id), statements);
});

test('an import keeps the statements, and turns the one in an older backup into the first', async () => {
    const send = async (extra) => {
        const res = await api('POST', '/api/import', { mode: 'replace', data: { debts: [{ id: 1, ...card({ accountId: null, ...extra }) }] } });
        assert.ok(res.status < 300, JSON.stringify(res.body));
        assert.deepEqual(res.body.warnings, []);
        return (await api('GET', '/api/debts')).body[0].statements;
    };
    assert.deepEqual(await send({ statements }), statements);
    assert.deepEqual(await send({ statementBalance: 812.4, statementClosedOn: '2026-12-09' }), [statements[1]]);
});

test('the server feed shows the same payments as the browser one', async () => {
    const now = new Date();
    const closed = getPreviousStatementClose({ statementDay: 9 }, dateToISO(now));
    const id = (await api('POST', '/api/debts', card({ statements: [{ balance: 812.4, closedOn: closed }] }))).body.id;
    const amounts = ics => ics.replace(/\r\n /g, '').split('BEGIN:VEVENT').filter(b => b.includes(`UID:debt-${id}-`))
        .map(b => `${b.match(/UID:debt-\d+-(\d{8})/)[1]} ${b.match(/(Statement balance|Planned payment): \$[\d,.]+\d/)?.[0]}`);
    const server = amounts(await generateIcsFromDbRows(userId, 'http://localhost'));
    const state = await loadUserState(userId);
    assert.deepEqual(server, amounts(buildIcs({ now, ...state, accounts: state.accounts, detailed: true })));
    assert.equal(server.filter(a => a.includes('Statement balance: $812.40')).length, 1);
});

test('migration 069 keeps the stored statement both ways and can run twice (inside a rolled-back transaction)', async () => {
    const collect = async (fn) => { const s = []; await fn({ sql: (q) => s.push(q) }); return s; };
    const ids = [];
    for (const extra of [{ statements }, { statements: [statements[0]] }, {}]) ids.push((await api('POST', '/api/debts', card(extra))).body.id);
    const client = await pool.connect();
    const run = async (fn) => { for (const s of await collect(fn)) await client.query(s); };
    const rows = async (cols) => (await client.query({ text: `SELECT ${cols} FROM debts WHERE id = ANY($1) ORDER BY id`, values: [ids], rowMode: 'array' })).rows;
    const columns = async () => (await client.query(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'debts' AND column_name LIKE 'statement%' ORDER BY 1`
    )).rows.map(r => r.column_name);
    try {
        await client.query('BEGIN');
        await run(down);
        assert.deepEqual(await columns(), ['statement_balance', 'statement_closed_on', 'statement_day']);
        assert.deepEqual(await rows('statement_balance::float, statement_closed_on::text'), [[812.4, '2026-12-09'], [900.5, '2026-11-09'], [null, null]]);
        await run(down);
        await run(up);
        const after = [[[statements[1]]], [[statements[0]]], [[]]];
        assert.deepEqual(await columns(), ['statement_day', 'statements']);
        assert.deepEqual(await rows('statements'), after);
        await run(up);
        assert.deepEqual(await rows('statements'), after);
    } finally {
        await client.query('ROLLBACK');
        client.release();
    }
});
