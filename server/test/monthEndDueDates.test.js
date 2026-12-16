// Month-end due dates (#876): migration 068 moves what was saved against a
// slipped date (May 1 for April's payment) to the month's last day, and an
// import of an older backup does the same.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

const mig = await import('../migrations/1755600000068_month-end-debt-due-dates.js');

async function run(fn) {
    const stmts = [];
    await fn({ sql: s => stmts.push(s) });
    for (const s of stmts) await pool.query(s);
}

let server, base, user, userId, accountId;
before(() => {
    server = createApp().listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await pool.end(); });

beforeEach(async () => {
    await resetDb();
    user = await createTestUser();
    userId = user.id;
    accountId = await account(userId);
});

const account = async uid => (await pool.query(
    `INSERT INTO accounts (user_id, name, type) VALUES ($1, 'Checking', 'checking') RETURNING id`, [uid])).rows[0].id;

const debt = async ({ uid = userId, due = 31, rule = 'none', type = 'creditCard' } = {}) => (await pool.query(
    `INSERT INTO debts (user_id, name, debt_type, due_date, weekend_rule) VALUES ($1, 'Visa', $2, $3, $4) RETURNING id`,
    [uid, type, due, rule])).rows[0].id;

const post = (sourceId, date, { uid = userId, acct = accountId, type = 'debt', posted = date } = {}) => pool.query(
    `INSERT INTO posted_transactions (user_id, account_id, source_type, source_id, occurrence_date, posted_date, amount, name)
     VALUES ($1, $2, $3, $4, $5, $6, -10, 'Visa')`, [uid, acct, type, sourceId, date, posted]);

const override = (key, { uid = userId, date = key.split('|').at(-1), amount = -80 } = {}) => pool.query(
    `INSERT INTO ledger_amount_overrides (user_id, override_key, amount, date) VALUES ($1, $2, $3, $4)`, [uid, key, amount, date]);

const clear = (key, posted = null, uid = userId) => pool.query(
    `INSERT INTO ledger_cleared_transactions (user_id, cleared_key, posted_date) VALUES ($1, $2, $3)`, [uid, key, posted]);

const rows = async sql => (await pool.query({ text: sql, rowMode: 'array' })).rows;
const postedRows = () => rows('SELECT occurrence_date::text, posted_date::text FROM posted_transactions ORDER BY id');
const overrides = () => rows('SELECT override_key, date::text FROM ledger_amount_overrides ORDER BY override_key');
const cleared = () => rows('SELECT cleared_key, posted_date::text FROM ledger_cleared_transactions ORDER BY cleared_key');

test('up moves an edited amount, a Cleared mark and a posted row, and keeps posted dates', async () => {
    const id = await debt();
    await post(id, '2026-05-01');
    await post(id, '2026-07-01', { posted: '2026-07-03' });
    await override(`debt|${id}|${accountId}|2026-05-01`);
    await clear(`debt|${id}|${accountId}|2026-10-01`);
    await clear(`debt|${id}|__unlinked__|2026-12-01`, '2026-12-02');
    await run(mig.up);
    assert.deepEqual(await postedRows(), [['2026-04-30', '2026-05-01'], ['2026-06-30', '2026-07-03']]);
    assert.deepEqual(await overrides(), [[`debt|${id}|${accountId}|2026-04-30`, '2026-04-30']]);
    assert.deepEqual((await cleared()).sort(), [
        [`debt|${id}|${accountId}|2026-09-30`, '2026-10-01'],
        [`debt|${id}|__unlinked__|2026-11-30`, '2026-12-02'],
    ].sort());
});

test('up handles each due day in February, leap years included', async () => {
    for (const [due, from, to] of [[31, '2026-03-03', '2026-02-28'], [30, '2026-03-02', '2026-02-28'], [29, '2026-03-01', '2026-02-28'],
        [31, '2028-03-02', '2028-02-29'], [30, '2028-03-01', '2028-02-29']]) {
        await pool.query('DELETE FROM posted_transactions');
        await post(await debt({ due }), from);
        await run(mig.up);
        assert.deepEqual(await postedRows(), [[to, from]], `due day ${due}`);
    }
});

test('up leaves every other date, debt and type alone', async () => {
    const late = await debt();
    const leap = await debt({ due: 29 });
    const others = [await debt({ rule: 'before' }), await debt({ type: 'retirementLoan' }), await debt({ due: 1 }), await debt({ due: null })];
    await post(late, '2026-05-31');
    await post(late, '2026-04-01'); // March has a 31st
    await post(late, '2026-05-02');
    await post(leap, '2028-03-01');
    await post(late, '2026-05-01', { type: 'bill' });
    await post(null, '2026-05-01');
    for (const id of others) {
        await post(id, '2026-05-01');
        await override(`debt|${id}|${accountId}|2026-05-01`);
        await clear(`debt|${id}|${accountId}|2026-05-01`);
    }
    const before = [await postedRows(), await overrides(), await cleared()];
    await run(mig.up);
    assert.deepEqual([await postedRows(), await overrides(), await cleared()], before);
});

test('up keeps an entry already on the corrected date and deletes nothing', async () => {
    const id = await debt();
    for (const date of ['2026-04-30', '2026-05-01']) {
        await post(id, date);
        await override(`debt|${id}|${accountId}|${date}`);
        await clear(`debt|${id}|${accountId}|${date}`);
    }
    const before = [await postedRows(), await overrides(), await cleared()];
    await run(mig.up);
    assert.deepEqual([await postedRows(), await overrides(), await cleared()], before);
});

test('up never uses another user\'s debt, and odd keys cannot stop it', async () => {
    const other = (await createTestUser('other@example.com')).id;
    const theirs = await debt({ uid: other });
    const mine = await debt();
    await override(`debt|${theirs}|${accountId}|2026-05-01`);
    await post(theirs, '2026-05-01');
    const odd = ['debt', 'debt|x|1|2026-05-01', `debt|${mine}|1|2026-13-01`, `debt|${mine}|1|0000-05-01`, `debt|${mine}|1|2026-02-30`,
        `debt|${mine}|2026-05-01`, `debt|${mine}|1|2026-05-01|x`, 'debt|99999999999999999999999999|1|2026-05-01'];
    for (const key of odd) { await override(key, { date: null }); await clear(key); }
    const before = [await postedRows(), await overrides(), await cleared()];
    await run(mig.up);
    assert.deepEqual([await postedRows(), await overrides(), await cleared()], before);
    await run(mig.down);
    assert.deepEqual([await postedRows(), await overrides(), await cleared()], before);
});

test('down puts the dates back where the old version looks, and up again restores them', async () => {
    const id = await debt();
    await post(id, '2026-05-01');
    await override(`debt|${id}|${accountId}|2026-05-01`);
    await clear(`debt|${id}|${accountId}|2026-05-01`);
    const before = [await postedRows(), await overrides(), await cleared()];
    await run(mig.up);
    const moved = [await postedRows(), await overrides(), await cleared()];
    await run(mig.up);
    assert.deepEqual([await postedRows(), await overrides(), await cleared()], moved, 'up twice changes nothing more');
    await run(mig.down);
    assert.deepEqual([await postedRows(), await overrides(), await cleared()], before);
    await run(mig.up);
    assert.deepEqual([await postedRows(), await overrides(), await cleared()], moved);
});

test('down leaves in-month dates alone', async () => {
    const id = await debt();
    await post(id, '2026-05-31');
    await override(`debt|${id}|${accountId}|2026-05-31`);
    await clear(`debt|${id}|${accountId}|2026-04-29`);
    const before = [await postedRows(), await overrides(), await cleared()];
    await run(mig.down);
    assert.deepEqual([await postedRows(), await overrides(), await cleared()], before);
});

test('importing an older backup moves the dates; one with the marker is left alone', async () => {
    const res = await loginTestUser(base, user.email, user.password);
    const cookies = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    const headers = { Cookie: cookies, 'X-CSRF-Token': cookies.match(/csrf=([^;]+)/)[1], 'Content-Type': 'application/json' };
    const data = {
        accounts: [{ id: 5, name: 'Checking', type: 'Checking', startingBalance: 1000 }],
        debts: [{ id: 9, name: 'Visa', category: 'Credit Card', debtType: 'creditCard', accountBalance: 3000, minimumPayment: 75, interestRate: 19.99, dueDate: 31, accountId: 5 }],
        ledgerAmountOverrides: { 'debt|9|5|2026-07-01': { amount: -80, date: '2026-07-01' } },
        ledgerClearedTransactions: { 'debt|9|5|2026-05-01': { clearedAt: '2026-05-01T12:00:00.000Z' } },
    };
    const send = async body => assert.equal((await fetch(`${base}/api/import`, { method: 'POST', headers, body: JSON.stringify(body) })).status, 200);

    await send({ mode: 'replace', data });
    // The Cleared mark becomes a posted row after an import (#811).
    assert.deepEqual(await postedRows(), [['2026-04-30', '2026-05-01']]);
    assert.deepEqual(await cleared(), []);
    assert.deepEqual((await overrides()).map(([k, d]) => [k.split('|').at(-1), d]), [['2026-06-30', '2026-06-30']]);

    await send({ mode: 'replace', data: { ...data, monthEndDueDates: true } });
    assert.deepEqual((await overrides()).map(([k, d]) => [k.split('|').at(-1), d]), [['2026-07-01', '2026-07-01']]);
    assert.deepEqual((await cleared()).map(([k]) => k.split('|').at(-1)), ['2026-05-01']);
});
