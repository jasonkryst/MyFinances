// Cleared-to-posted conversion on the server (#811): the per-user converter, the
// monthly job, and the hook that runs after an import.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';
import { convertClearedForUser, safeConvertAfterImport, postedBackfillJob } from '../src/jobs/postedBackfill.js';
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
const putKeyed = (path, key, body) => fetch(`${base}${path}/${encodeURIComponent(key)}`, { method: 'PUT', headers: session, body: JSON.stringify(body) });
const AT = '2026-11-16T10:00:00.000Z';

async function seed() {
    const res = await postImport({ mode: 'replace', data: {
        accounts: [
            { id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000 },
            { id: 2, name: 'Savings', type: 'Savings', startingBalance: 5000 }
        ],
        bills: [{ id: 1, name: 'Rent', amount: 1200, dueDay: 15, category: 'Housing', accountId: 1 }],
        incomes: [{ id: 1, name: 'Paycheck', amount: 2000, firstPayDate: '2026-01-02', frequency: 'monthly', accountId: 1 }],
        transfers: [{ id: 1, fromAccountId: 1, toAccountId: 2, amount: 100, date: '2026-11-10' }]
    } });
    assert.equal(res.status, 200, await res.clone().text());
    const [checking, savings] = await get('/api/accounts');
    const [bill] = await get('/api/bills');
    const [income] = await get('/api/incomes');
    const [transfer] = await get('/api/transfers');
    return { checking, savings, bill, income, transfer };
}

test('converts Cleared keys into rows with the snapshot, override and posted date', async () => {
    const { checking, savings, bill, income, transfer } = await seed();
    const billKey = `bill|${bill.id}|${checking.id}|2026-11-15`;
    const incomeKey = `income|${income.id}|${checking.id}|2026-11-02`;
    await putKeyed('/api/ledger-cleared', billKey, { clearedAt: AT, postedDate: '2026-11-17' });
    await putKeyed('/api/ledger-cleared', incomeKey, { clearedAt: AT });
    await putKeyed('/api/ledger-cleared', `transfer|${transfer.id}|${checking.id}|2026-11-10`, { clearedAt: AT });
    await putKeyed('/api/ledger-cleared', `transfer|${transfer.id}|${savings.id}|2026-11-10`, { clearedAt: AT });
    await putKeyed('/api/ledger-overrides', billKey, { amount: -1311.25, originalAmount: -1200, date: '2026-11-15' });

    const result = await convertClearedForUser(userId);
    assert.equal(result.created, 4);
    assert.equal(result.failed, 0);
    assert.deepEqual(result.unresolved, []);

    const rows = await get('/api/posted-transactions');
    assert.equal(rows.length, 4);
    const rent = rows.find(r => r.sourceType === 'bill');
    assert.equal(rent.amount, -1311.25);
    assert.equal(rent.name, 'Rent');
    assert.equal(rent.category, 'Housing');
    assert.equal(rent.occurrenceDate, '2026-11-15');
    assert.equal(rent.postedDate, '2026-11-17');
    assert.equal(rent.sourceId, bill.id);
    assert.equal(rent.accountId, checking.id);
    assert.equal(rows.find(r => r.sourceType === 'income').amount, 2000);
    const legs = rows.filter(r => r.sourceType === 'transfer');
    assert.equal(legs[0].transferGroupId, legs[1].transferGroupId);
    assert.ok(legs[0].transferGroupId);
    assert.deepEqual(legs.map(l => l.counterpartAccountId).sort(), [checking.id, savings.id].sort());
});

test('a second conversion creates nothing, and each created row has an audit entry', async () => {
    const { checking, bill } = await seed();
    await putKeyed('/api/ledger-cleared', `bill|${bill.id}|${checking.id}|2026-11-15`, { clearedAt: AT });
    assert.equal((await convertClearedForUser(userId)).created, 1);
    const again = await convertClearedForUser(userId);
    assert.equal(again.created, 0);
    assert.equal(again.skipped, 0); // the covered legacy key was removed (#812 stage 3b)
    assert.equal((await get('/api/posted-transactions')).length, 1);
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM audit_log WHERE table_name = 'posted_transactions' AND op = 'create'`);
    assert.equal(rows[0].n, 1);
});

test('a converted key is removed from the legacy map and its row keeps the Cleared facts (#812 stage 3b)', async () => {
    const { checking, bill } = await seed();
    const billKey = `bill|${bill.id}|${checking.id}|2026-11-15`;
    await putKeyed('/api/ledger-cleared', billKey, { clearedAt: AT, postedDate: '2026-11-17' });
    await putKeyed('/api/ledger-cleared', `bill|999|${checking.id}|2026-11-15`, { clearedAt: AT }); // unresolved: stays
    await putKeyed('/api/ledger-cleared', `manual|1|${checking.id}|2026-11-03`, { clearedAt: AT }); // unpostable: stays
    await convertClearedForUser(userId);
    const left = (await pool.query('SELECT cleared_key FROM ledger_cleared_transactions')).rows.map(r => r.cleared_key);
    assert.equal(left.length, 2);
    assert.ok(!left.includes(billKey));
    const [row] = await get('/api/posted-transactions');
    assert.equal(row.postedDate, '2026-11-17');
    assert.equal(new Date(row.clearedAt).toISOString(), new Date(AT).toISOString());
    // A stale legacy key beside an existing row (left by a failed client delete) is cleaned on the next run.
    await putKeyed('/api/ledger-cleared', billKey, { clearedAt: AT });
    await convertClearedForUser(userId);
    assert.equal((await pool.query('SELECT 1 FROM ledger_cleared_transactions')).rowCount, 2);
    assert.equal((await get('/api/posted-transactions')).length, 1);
});

test('orphans are reported and left alone, manual keys are skipped, Cleared keys are never deleted', async () => {
    const { checking, bill } = await seed();
    await putKeyed('/api/ledger-cleared', `bill|${bill.id}|${checking.id}|2026-11-20`, { clearedAt: AT }); // wrong day
    await putKeyed('/api/ledger-cleared', `bill|999|${checking.id}|2026-11-15`, { clearedAt: AT });         // no such bill
    await putKeyed('/api/ledger-cleared', `manual|1|${checking.id}|2026-11-03`, { clearedAt: AT });
    const result = await convertClearedForUser(userId);
    assert.equal(result.created, 0);
    assert.equal(result.unresolved.length, 2);
    assert.equal(result.skipped, 1);
    assert.equal((await get('/api/ledger-cleared')).length, 3);
    assert.deepEqual(await get('/api/posted-transactions'), []);
});

test('a user with no Cleared history is a no-op, and other users are untouched', async () => {
    const { checking, bill } = await seed();
    await putKeyed('/api/ledger-cleared', `bill|${bill.id}|${checking.id}|2026-11-15`, { clearedAt: AT });
    const other = await createTestUser('other@example.com', 'another correct horse battery');
    const noHistory = await convertClearedForUser(other.id);
    assert.deepEqual({ created: noHistory.created, failed: noHistory.failed }, { created: 0, failed: 0 });
    await convertClearedForUser(userId);
    const { rows } = await pool.query('SELECT user_id FROM posted_transactions');
    assert.deepEqual([...new Set(rows.map(r => r.user_id))], [userId]);
});

test('the job converts every user and survives one whose conversion throws', async () => {
    const { checking, bill } = await seed();
    await putKeyed('/api/ledger-cleared', `bill|${bill.id}|${checking.id}|2026-11-15`, { clearedAt: AT });
    const other = await createTestUser('other@example.com', 'another correct horse battery');
    const seen = [];
    const logs = [];
    const convert = async id => {
        seen.push(id);
        if (id === userId) return convertClearedForUser(id);
        throw new Error('boom');
    };
    await assert.rejects(postedBackfillJob.run({ log: { error: (...a) => logs.push(a.join(' ')) }, convert }), /1 user/);
    assert.deepEqual(seen.sort(), [userId, other.id].sort());
    assert.equal((await get('/api/posted-transactions')).length, 1);
    assert.ok(logs.some(l => l.includes(String(other.id))));
});

test('the job is registered, has a monthly period key, and counts what it did', async () => {
    assert.ok(JOBS.includes(postedBackfillJob));
    assert.equal(postedBackfillJob.name, 'posted-backfill');
    assert.equal(postedBackfillJob.periodKey(new Date(2026, 11, 8)), '2026-12');
    const { checking, bill } = await seed();
    await putKeyed('/api/ledger-cleared', `bill|${bill.id}|${checking.id}|2026-11-15`, { clearedAt: AT });
    const counts = await postedBackfillJob.run({ log: { error() {} } });
    assert.equal(counts.created, 1);
    assert.equal(counts.users, 1);
    const second = await postedBackfillJob.run({ log: { error() {} } });
    assert.equal(second.created, 0);
});

test('importing an old backup (Cleared keys, no posted rows) ends with rows once the request returns', async () => {
    const res = await postImport({ mode: 'replace', data: {
        accounts: [{ id: 5, name: 'Checking', type: 'Checking', startingBalance: 1000 }],
        bills: [{ id: 3, name: 'Rent', amount: 1200, dueDay: 15, category: 'Housing', accountId: 5 }],
        ledgerClearedTransactions: { 'bill|3|5|2026-11-15': { clearedAt: AT, postedDate: '2026-11-16' } }
    } });
    assert.equal(res.status, 200);
    const rows = await get('/api/posted-transactions');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].postedDate, '2026-11-16');
    const [bill] = await get('/api/bills');
    assert.equal(rows[0].sourceId, bill.id);
});

test('a malformed legacy key in a backup is skipped and the good key still converts (negative, #812)', async () => {
    const res = await postImport({ mode: 'replace', data: {
        accounts: [{ id: 5, name: 'Checking', type: 'Checking', startingBalance: 1000 }],
        bills: [{ id: 3, name: 'Rent', amount: 1200, dueDay: 15, category: 'Housing', accountId: 5 }],
        ledgerClearedTransactions: {
            'bill|3|5|2026-11-15': { clearedAt: AT },
            'garbage': { clearedAt: AT },
            'bill|3|5|not-a-date': { clearedAt: AT },
            'bill|3|5': { clearedAt: AT }
        }
    } });
    assert.equal(res.status, 200, await res.clone().text());
    const rows = await get('/api/posted-transactions');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].occurrenceDate, '2026-11-15');
});

test('a backup with posted rows and no Cleared map imports as Cleared rows (positive, #812)', async () => {
    const res = await postImport({ mode: 'replace', data: {
        accounts: [{ id: 5, name: 'Checking', type: 'Checking', startingBalance: 1000 }],
        bills: [{ id: 3, name: 'Rent', amount: 1200, dueDay: 15, category: 'Housing', accountId: 5 }],
        postedTransactions: [{ accountId: 5, sourceType: 'bill', sourceId: 3, occurrenceDate: '2026-11-15',
            postedDate: '2026-11-15', amount: -1200, name: 'Rent', category: 'Housing', clearedAt: AT }]
    } });
    assert.equal(res.status, 200, await res.clone().text());
    assert.equal((await get('/api/posted-transactions')).length, 1);
    assert.deepEqual(await get('/api/ledger-cleared'), []);
});

test('importing a backup that already carries posted rows does not duplicate them', async () => {
    const data = {
        accounts: [{ id: 5, name: 'Checking', type: 'Checking', startingBalance: 1000 }],
        bills: [{ id: 3, name: 'Rent', amount: 1200, dueDay: 15, category: 'Housing', accountId: 5 }],
        ledgerClearedTransactions: { 'bill|3|5|2026-11-15': { clearedAt: AT } },
        postedTransactions: [{ id: 1, accountId: 5, sourceType: 'bill', sourceId: 3, occurrenceDate: '2026-11-15', postedDate: '2026-11-15', amount: -1250, name: 'Rent', category: 'Housing' }]
    };
    assert.equal((await postImport({ mode: 'replace', data })).status, 200);
    const rows = await get('/api/posted-transactions');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].amount, -1250);
});

test('safeConvertAfterImport swallows a failing conversion and reports it', async () => {
    const logs = [];
    const out = await safeConvertAfterImport(userId, { convert: async () => { throw new Error('db down'); }, log: { error: (...a) => logs.push(a.join(' ')) } });
    assert.equal(out, null);
    assert.equal(logs.length, 1);
    const ok = await safeConvertAfterImport(userId, { convert: async () => ({ created: 2 }), log: { error() {} } });
    assert.deepEqual(ok, { created: 2 });
});
