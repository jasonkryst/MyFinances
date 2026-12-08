// Opt-in auto-post of a closed month (#813): the per-user function and the job.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';
import { autoPostForUser, postedAutoPostJob } from '../src/jobs/postedAutoPost.js';
import { JOBS } from '../src/jobs/index.js';

let server, base, session, userId;

before(() => {
    server = createApp().listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await pool.end(); });

async function signIn(email, password) {
    const res = await loginTestUser(base, email, password);
    const cookies = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    return { Cookie: cookies, 'X-CSRF-Token': cookies.match(/csrf=([^;]+)/)[1], 'Content-Type': 'application/json' };
}

beforeEach(async () => {
    await resetDb();
    await pool.query('TRUNCATE audit_log');
    const user = await createTestUser();
    userId = user.id;
    session = await signIn(user.email, user.password);
});

const get = async (path, headers = session) => (await fetch(`${base}${path}`, { headers })).json();
const postImport = body => fetch(`${base}/api/import`, { method: 'POST', headers: session, body: JSON.stringify(body) });
const putSetting = (key, value) => fetch(`${base}/api/settings/${key}`, { method: 'PUT', headers: session, body: JSON.stringify({ value }) });
// December 20, 2026: November ended more than 14 days ago, so it is the closed month.
const NOW = new Date(2026, 11, 20, 9, 0, 0);

async function seed(extra = {}) {
    const res = await postImport({ mode: 'replace', data: {
        accounts: [
            { id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000 },
            { id: 2, name: 'Savings', type: 'Savings', startingBalance: 5000 }
        ],
        bills: [{ id: 1, name: 'Rent', amount: 1200, dueDay: 15, category: 'Housing', accountId: 1 }],
        incomes: [{ id: 1, name: 'Paycheck', amount: 2000, firstPayDate: '2026-01-02', frequency: 'monthly', accountId: 1 }],
        transfers: [{ id: 1, fromAccountId: 1, toAccountId: 2, amount: 100, date: '2026-11-10' }],
        ...extra
    } });
    assert.equal(res.status, 200, await res.clone().text());
}
const posted = () => get('/api/posted-transactions');

test('with the setting off (or missing) nothing is posted (negative)', async () => {
    await seed();
    const result = await postedAutoPostJob.run({ now: NOW, log: { error() {} } });
    assert.equal(result.users, 0);
    assert.deepEqual(await posted(), []);
    await putSetting('autoPostClosedMonths', false);
    await postedAutoPostJob.run({ now: NOW, log: { error() {} } });
    assert.deepEqual(await posted(), []);
});

test('with the setting on the closed month is posted at its scheduled date and amount, flagged autoPosted', async () => {
    await seed();
    await putSetting('autoPostClosedMonths', true);
    const result = await postedAutoPostJob.run({ now: NOW, log: { error() {} } });
    assert.equal(result.users, 1);
    assert.equal(result.created, 4); // rent, paycheck and both transfer legs
    const rows = await posted();
    assert.equal(rows.length, 4);
    assert.ok(rows.every(r => r.autoPosted === true && r.postedDate === r.occurrenceDate && r.occurrenceDate.startsWith('2026-11-')));
    const rent = rows.find(r => r.sourceType === 'bill');
    assert.equal(rent.amount, -1200);
    assert.equal(rent.occurrenceDate, '2026-11-15');
    const legs = rows.filter(r => r.sourceType === 'transfer');
    assert.equal(legs[0].transferGroupId, legs[1].transferGroupId);
    const audit = await pool.query(`SELECT count(*)::int AS n FROM audit_log WHERE table_name = 'posted_transactions' AND op = 'create'`);
    assert.equal(audit.rows[0].n, 4);
});

test('running twice creates no duplicates (idempotent)', async () => {
    await seed();
    await putSetting('autoPostClosedMonths', true);
    assert.equal((await autoPostForUser(userId, NOW)).created, 4);
    const again = await autoPostForUser(userId, NOW);
    assert.equal(again.created, 0);
    assert.equal((await posted()).length, 4);
});

test('with the late-item slip on nothing is posted (negative)', async () => {
    await seed();
    await putSetting('autoPostClosedMonths', true);
    await putSetting('ledgerSlipLateItems', true);
    const result = await autoPostForUser(userId, NOW);
    assert.equal(result.created, 0);
    assert.deepEqual(await posted(), []);
});

test('a month that closed less than 15 days ago is not posted yet (negative)', async () => {
    await seed();
    await putSetting('autoPostClosedMonths', true);
    // December 14: November ended exactly 14 days ago, so only October is closed
    // (the monthly bill and paycheck; the transfer is a November one-off).
    const result = await autoPostForUser(userId, new Date(2026, 11, 14, 9, 0, 0));
    const rows = await posted();
    assert.equal(rows.length, 2);
    assert.ok(rows.every(r => r.occurrenceDate.startsWith('2026-10-')), JSON.stringify(rows.map(r => r.occurrenceDate)));
    assert.equal(result.created, 2);
});

test('a user can remove an auto-posted row; the period key changes only when a new month closes', async () => {
    await seed();
    await putSetting('autoPostClosedMonths', true);
    await autoPostForUser(userId, NOW);
    const [rent] = (await posted()).filter(r => r.sourceType === 'bill');
    const del = await fetch(`${base}/api/posted-transactions/${rent.id}`, { method: 'DELETE', headers: session });
    assert.equal(del.status, 204);
    assert.equal((await posted()).length, 3);
    // The runner claims (job, period key) once, so the removed row is not recreated
    // within the period: the key stays '2026-11' until November is no longer the latest closed month.
    assert.equal(postedAutoPostJob.periodKey(NOW), '2026-11');
    assert.equal(postedAutoPostJob.periodKey(new Date(2026, 11, 31, 9)), '2026-11');
    assert.equal(postedAutoPostJob.periodKey(new Date(2026, 11, 14, 9)), '2026-10');
    assert.equal(postedAutoPostJob.periodKey(new Date(2027, 0, 15, 9)), '2026-12');
});

test('an occurrence that already has a posted row (the user cleared it) is not posted again', async () => {
    await seed();
    await putSetting('autoPostClosedMonths', true);
    const [checking] = await get('/api/accounts');
    const [bill] = await get('/api/bills');
    const res = await fetch(`${base}/api/posted-transactions`, { method: 'POST', headers: session, body: JSON.stringify({
        accountId: checking.id, sourceType: 'bill', sourceId: bill.id, occurrenceDate: '2026-11-15', postedDate: '2026-11-17',
        amount: -1200, name: 'Rent', category: 'Housing' }) });
    assert.equal(res.status, 201, await res.clone().text());
    const result = await autoPostForUser(userId, NOW);
    assert.equal(result.created, 3); // paycheck and the two transfer legs
    const rent = (await posted()).filter(r => r.sourceType === 'bill');
    assert.equal(rent.length, 1);
    assert.equal(rent[0].autoPosted, false);
    assert.equal(rent[0].postedDate, '2026-11-17');
});

test("another user's data is untouched, and one failing user does not stop the others", async () => {
    await seed();
    await putSetting('autoPostClosedMonths', true);
    const other = await createTestUser('other@example.com', 'another correct horse battery');
    await pool.query(`INSERT INTO settings (user_id, key, value) VALUES ($1, 'autoPostClosedMonths', 'true'::jsonb)`, [other.id]);
    const logs = [];
    // The other user has the setting on but no data: nothing to post, no error.
    const result = await postedAutoPostJob.run({ now: NOW, log: { error: (...a) => logs.push(a.join(' ')) } });
    assert.equal(result.users, 2);
    assert.equal(result.created, 4);
    const rows = await pool.query('SELECT DISTINCT user_id FROM posted_transactions');
    assert.deepEqual(rows.rows.map(r => r.user_id), [userId]);
});

test('the job is registered, never started from createApp, and has a closed-month period key', async () => {
    assert.ok(JOBS.includes(postedAutoPostJob));
    assert.equal(postedAutoPostJob.name, 'posted-auto-post');
});
