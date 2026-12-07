// Posted transactions (#810) through POST /api/import: ids are remapped, bad
// rows are rejected without failing the whole import, and a merge skips an
// occurrence that is already posted.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

let server, base, session;

before(() => {
    server = createApp().listen(0);
    base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); await pool.end(); });

beforeEach(async () => {
    await resetDb();
    const user = await createTestUser();
    const res = await loginTestUser(base, user.email, user.password);
    const cookies = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    session = { Cookie: cookies, 'X-CSRF-Token': cookies.match(/csrf=([^;]+)/)[1], 'Content-Type': 'application/json' };
});

const get = async path => (await fetch(`${base}${path}`, { headers: session })).json();
const postImport = body => fetch(`${base}/api/import`, { method: 'POST', headers: session, body: JSON.stringify(body) });

const posted = (overrides = {}) => ({
    id: 1, accountId: 5, sourceType: 'bill', sourceId: 3, occurrenceDate: '2026-08-01',
    postedDate: '2026-08-02', amount: -1200, name: 'Rent', category: 'Housing', ...overrides
});

// The file's ids (account 5, bill 3, debt 9) differ from the server's on purpose.
const backup = (postedTransactions) => ({
    accounts: [{ id: 5, name: 'Checking', type: 'Checking', startingBalance: 1000 }],
    bills: [{ id: 3, name: 'Rent', amount: 1200, dueDay: 1, category: 'Housing', accountId: 5 }],
    debts: [{ id: 9, name: 'Visa', category: 'Credit Card', debtType: 'creditCard', accountBalance: 3000, minimumPayment: 75, interestRate: 19.99, accountId: 5 }],
    postedTransactions
});

test('replace: rows are created with the new account and source ids', async () => {
    const res = await postImport({ mode: 'replace', data: backup([
        posted(),
        posted({ id: 2, sourceType: 'debt', sourceId: 9, occurrenceDate: '2026-08-10', amount: -75, name: 'Visa' })
    ]) });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.warnings, []);
    const [account] = await get('/api/accounts');
    const [bill] = await get('/api/bills');
    const [debt] = await get('/api/debts');
    const rows = await get('/api/posted-transactions');
    assert.equal(rows.length, 2);
    const rent = rows.find(r => r.sourceType === 'bill');
    const visa = rows.find(r => r.sourceType === 'debt');
    assert.equal(rent.accountId, account.id);
    assert.equal(rent.sourceId, bill.id);
    assert.equal(visa.sourceId, debt.id);
    assert.equal(rent.postedDate, '2026-08-02');
    assert.equal(rent.amount, -1200);
});

test('replace wipes the previous posted rows', async () => {
    await postImport({ mode: 'replace', data: backup([posted()]) });
    await postImport({ mode: 'replace', data: backup([posted({ occurrenceDate: '2026-09-01' })]) });
    const rows = await get('/api/posted-transactions');
    assert.deepEqual(rows.map(r => r.occurrenceDate), ['2026-09-01']);
});

test('a row for an account that is not in the file is dropped with a warning, the import still succeeds', async () => {
    const res = await postImport({ mode: 'replace', data: backup([posted(), posted({ id: 2, accountId: 99, sourceId: 4 })]) });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.warnings.some(w => w.recordType === 'Posted transaction' && w.kind === 'rejected'));
    assert.equal((await get('/api/posted-transactions')).length, 1);
});

test('two rows for one occurrence import as one, with a warning, and never a 500', async () => {
    const res = await postImport({ mode: 'replace', data: backup([posted({ amount: -1 }), posted({ id: 2, amount: -2 })]) });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.warnings.some(w => /duplicate/i.test(w.reason || '')));
    const rows = await get('/api/posted-transactions');
    assert.equal(rows.length, 1);
    assert.equal(rows[0].amount, -1);
});

test('an invalid row (zero amount, unknown type, impossible date) is rejected, a good one kept', async () => {
    const res = await postImport({ mode: 'replace', data: backup([
        posted({ id: 1, amount: 0 }),
        posted({ id: 2, sourceType: 'mystery', occurrenceDate: '2026-08-05' }),
        posted({ id: 3, occurrenceDate: '2026-02-30' }),
        posted({ id: 4, occurrenceDate: '2026-08-07' })
    ]) });
    assert.equal(res.status, 200);
    const rows = await get('/api/posted-transactions');
    assert.deepEqual(rows.map(r => r.occurrenceDate), ['2026-08-07']);
});

test('a source that is not in the file keeps the row with no source id and a coerced warning', async () => {
    const res = await postImport({ mode: 'replace', data: backup([posted({ sourceId: 999 })]) });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.warnings.some(w => w.recordType === 'Posted transaction' && w.kind === 'coerced' && w.field === 'sourceId'));
    const [row] = await get('/api/posted-transactions');
    assert.equal(row.sourceId, null);
});

test('two unmapped-source rows for the same date both import (no unique clash)', async () => {
    const res = await postImport({ mode: 'replace', data: backup([
        posted({ id: 1, sourceId: 998 }), posted({ id: 2, sourceId: 999 })
    ]) });
    assert.equal(res.status, 200);
    assert.equal((await get('/api/posted-transactions')).length, 2);
});

test('transfer legs keep sharing a group id, which is regenerated', async () => {
    await postImport({ mode: 'replace', data: backup([
        posted({ id: 1, transferGroupId: 'gA' }),
        posted({ id: 2, transferGroupId: 'gA', sourceType: 'debt', sourceId: 9, name: 'Visa' })
    ]) });
    const rows = await get('/api/posted-transactions');
    assert.equal(rows[0].transferGroupId, rows[1].transferGroupId);
    assert.notEqual(rows[0].transferGroupId, 'gA');
});

test('merge: importing the same file again posts nothing new and reports the skips', async () => {
    const file = backup([
        posted(),
        posted({ id: 2, sourceType: 'debt', sourceId: 9, occurrenceDate: '2026-08-10', amount: -75, name: 'Visa' })
    ]);
    assert.equal((await postImport({ mode: 'replace', data: file })).status, 200);
    const res = await postImport({ mode: 'merge', data: file });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.skipped.postedTransactions, 2);
    assert.equal((await get('/api/posted-transactions')).length, 2);
});

test('merge: a new occurrence for an existing bill is added alongside the old one', async () => {
    await postImport({ mode: 'replace', data: backup([posted()]) });
    const res = await postImport({ mode: 'merge', data: backup([posted(), posted({ id: 2, occurrenceDate: '2026-09-01' })]) });
    assert.equal(res.status, 200);
    const rows = await get('/api/posted-transactions');
    assert.deepEqual(rows.map(r => r.occurrenceDate).sort(), ['2026-08-01', '2026-09-01']);
    const [bill] = await get('/api/bills');
    assert.ok(rows.every(r => r.sourceId === bill.id));
});

test('a backup without the field imports as before and leaves no posted rows', async () => {
    const res = await postImport({ mode: 'replace', data: backup(undefined) });
    assert.equal(res.status, 200);
    assert.deepEqual(await get('/api/posted-transactions'), []);
});
