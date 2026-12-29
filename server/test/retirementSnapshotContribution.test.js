import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// A retirement snapshot's contribution is optional: null means "not entered",
// 0 is a real zero.

let server, baseUrl, cookies, user;

before(() => {
    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server.close();
    await pool.end();
});

beforeEach(async () => {
    await resetDb();
    user = await createTestUser();
    const res = await loginTestUser(baseUrl, user.email, user.password);
    cookies = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
});

async function send(method, path, body) {
    const headers = { 'Content-Type': 'application/json', Cookie: cookies, 'X-CSRF-Token': cookies.match(/csrf=([^;]+)/)[1] };
    const res = await fetch(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
}

const addAccount = (name, retirementSubtype) =>
    send('POST', '/api/accounts', { name, type: 'Retirement', retirementSubtype, startingBalance: 0 }).then(r => r.body);

test('a blank contribution round-trips as null and a typed 0 as 0', async () => {
    const account = await addAccount('Work 401k', '401k');
    for (const [date, contribution] of [['2026-10-26', null], ['2026-11-28', 0], ['2026-12-27', 400.25]]) {
        const created = await send('POST', '/api/retirement-snapshots', { accountId: account.id, date, balance: 100, contribution });
        assert.equal(created.status, 201);
    }
    const { body } = await send('GET', '/api/retirement-snapshots');
    const byDate = Object.fromEntries(body.map(s => [s.date, s.contribution === null ? null : Number(s.contribution)]));
    assert.deepEqual(byDate, { '2026-10-26': null, '2026-11-28': 0, '2026-12-27': 400.25 });
});

test('the migration blanks existing zeros except on pensions, once, and rolls back', async () => {
    const { up, down } = await import('../migrations/1755600000083_nullable-snapshot-contribution.js');
    const plan = (await addAccount('Work 401k', '401k')).id;
    const pension = (await addAccount('City Pension', 'Pension')).id;
    const client = await pool.connect();
    const run = async fn => {
        const sql = [];
        await fn({ sql: s => sql.push(s) });
        for (const s of sql) await client.query(s);
    };
    const contributions = async () => {
        const { rows } = await client.query('SELECT date, contribution FROM retirement_snapshots ORDER BY date');
        return rows.map(r => (r.contribution === null ? null : Number(r.contribution)));
    };
    try {
        await client.query('BEGIN');
        await run(down); // the column as it was before the migration
        await client.query(
            `INSERT INTO retirement_snapshots (user_id, account_id, date, balance, contribution, annual_salary) VALUES
             ($1, $2, '2026-01-01', 10, 0, NULL), ($1, $2, '2026-02-01', 10, 400.25, NULL),
             ($1, $3, '2026-03-01', 0, 0, NULL), ($1, $3, '2026-04-01', 0, 0, 80000), ($1, NULL, '2026-05-01', 10, 0, NULL)`,
            [user.id, plan, pension]);
        await run(up);
        assert.deepEqual(await contributions(), [null, 400.25, 0, 0, null]);
        // A zero typed after the migration survives a second run.
        await client.query(`UPDATE retirement_snapshots SET contribution = 0 WHERE date = '2026-01-01'`);
        await run(up);
        assert.deepEqual(await contributions(), [0, 400.25, 0, 0, null]);
        await run(down);
        assert.deepEqual(await contributions(), [0, 400.25, 0, 0, 0]);
    } finally {
        await client.query('ROLLBACK');
        client.release();
    }
});
