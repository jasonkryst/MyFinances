// Daily 401(k) loan balance sync (#851): the per-user function, the job and
// the shared patchRecord write path it uses.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';
import { syncLoansForUser, retirementLoanSyncJob } from '../src/jobs/retirementLoanSync.js';
import { runJob } from '../src/jobs/runner.js';
import { dayPeriodKey } from '../src/jobs/periods.js';
import { JOBS } from '../src/jobs/index.js';
import debtsRouter from '../src/routes/debts.js';

let server, base, session, userId;
const quiet = { log() {}, error() {} };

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
    await pool.query(`DELETE FROM job_runs WHERE job_name = 'retirement-loan-sync'`);
    const user = await createTestUser();
    userId = user.id;
    session = await signIn(user.email, user.password);
});

const get = async (path, headers = session) => (await fetch(`${base}${path}`, { headers })).json();
const patch = (path, body, headers = session) => fetch(`${base}${path}`, { method: 'PATCH', headers, body: JSON.stringify(body) });

// 2026-01-02 is a Friday: biweekly paydays Jan 2, 16, 30, ... The loan is 26
// deductions of $100 at 0%, so the balance after n paydays is 2600 - 100n.
async function seed(debtExtra = {}, headers = session) {
    const res = await fetch(`${base}/api/import`, { method: 'POST', headers, body: JSON.stringify({ mode: 'replace', data: {
        persons: [{ id: 5, name: 'Sam' }],
        accounts: [
            { id: 1, name: 'Work 401k', type: 'Retirement', retirementSubtype: '401k', personIds: [5] },
            { id: 2, name: 'Checking', type: 'Checking', startingBalance: 1000 }
        ],
        incomes: [{ id: 7, name: 'Paycheck', amount: 2000, firstPayDate: '2026-01-02', frequency: 'biweekly', personId: 5, accountId: 2, retirementAccountId: 1 }],
        debts: [{
            id: 3, name: '401k loan', debtType: 'retirementLoan', accountBalance: 2600, originalBalance: 2600, interestRate: 0,
            retirementAccountId: 1, incomeId: 7, loanPayments: 26, paycheckPayment: 100, debtStartDate: '2026-01-01',
            updatedAt: '2026-01-01', ...debtExtra
        }]
    } }) });
    assert.equal(res.status, 200, await res.clone().text());
}
const loan = async (headers = session) => (await get('/api/debts', headers))[0];
const history = async () => (await get('/api/balance-history')).filter(e => e.debtId != null);

test('lowers the balance to the schedule, dated the last payday, with history and an audit row', async () => {
    await seed();
    const before = await loan();
    const result = await retirementLoanSyncJob.run({ now: new Date(2026, 0, 20, 9), log: quiet });
    assert.deepEqual(result, { users: 1, updated: 1, conflicts: 0, failed: 0 });
    const after = await loan();
    assert.equal(after.accountBalance, 2400);
    assert.equal(after.originalBalance, 2600);
    assert.equal(after.updatedAt, '2026-01-16');
    assert.equal(after.balanceAsOf, '2026-01-16');
    assert.equal(after.paidOffOn, null);
    assert.equal(after.rowVersion, before.rowVersion + 1);
    const entries = await history();
    assert.ok(entries.some(e => e.date === '2026-01-16' && e.balance === 2400), JSON.stringify(entries));
    const audit = await pool.query(`SELECT count(*)::int AS n FROM audit_log WHERE table_name = 'debts' AND op = 'update'`);
    assert.equal(audit.rows[0].n, 1);
});

test('a second run the same or a later day with no new payday changes nothing (idempotent)', async () => {
    await seed();
    await syncLoansForUser(userId, new Date(2026, 0, 20, 9), quiet);
    const once = await loan();
    const again = await syncLoansForUser(userId, new Date(2026, 0, 21, 9), quiet);
    assert.deepEqual(again, { updated: 0, conflicts: 0, failed: 0 });
    assert.equal((await loan()).rowVersion, once.rowVersion);
    assert.equal((await history()).filter(e => e.date === '2026-01-16').length, 1);
});

test('before the first payday nothing changes (negative)', async () => {
    await seed();
    const r = await syncLoansForUser(userId, new Date(2026, 0, 1, 23), quiet);
    assert.equal(r.updated, 0);
    assert.equal((await loan()).accountBalance, 2600);
});

test('a legacy loan (no balanceAsOf) is never raised above a lower entered balance (negative)', async () => {
    await seed({ accountBalance: 1000 });
    const r = await syncLoansForUser(userId, new Date(2026, 0, 20, 9), quiet);
    assert.equal(r.updated, 0);
    assert.equal((await loan()).accountBalance, 1000);
});

test('after an extra payment every later payday still deducts from the lower balance', async () => {
    // Schedule after Jan 2 and 16 is 2400; the user entered 2000 on Jan 20.
    await seed({ accountBalance: 2000, balanceAsOf: '2026-01-20' });
    const r = await syncLoansForUser(userId, new Date(2026, 1, 14, 9), quiet);
    assert.equal(r.updated, 1);
    const after = await loan();
    assert.equal(after.accountBalance, 1800); // Jan 30 and Feb 13
    assert.equal(after.balanceAsOf, '2026-02-13');
    // Its last deduction is now Oct 23 (20 more after Jan 16), not Dec 18.
    await retirementLoanSyncJob.run({ now: new Date(2026, 9, 24, 9), log: quiet });
    const paid = await loan();
    assert.equal(paid.accountBalance, 0);
    assert.equal(paid.paidOffOn, '2026-10-23');
});

test('the final deduction pays the loan off and records that payday; the job then skips the user', async () => {
    await seed();
    await retirementLoanSyncJob.run({ now: new Date(2027, 2, 1, 9), log: quiet });
    const paid = await loan();
    assert.equal(paid.accountBalance, 0);
    assert.equal(paid.paidOffOn, '2026-12-18');
    const next = await retirementLoanSyncJob.run({ now: new Date(2027, 2, 2, 9), log: quiet });
    assert.equal(next.users, 0);
});

test('archived loans and other debt types are left alone (negative)', async () => {
    await seed({ archived: true });
    const r = await retirementLoanSyncJob.run({ now: new Date(2026, 5, 1, 9), log: quiet });
    assert.equal(r.users, 0);
    assert.equal((await loan()).accountBalance, 2600);
});

test("each user's loans are synced only from their own incomes", async () => {
    await seed();
    const other = await createTestUser('other@example.com', 'another correct horse battery');
    const otherSession = await signIn(other.email, other.password);
    await seed({ accountBalance: 500 }, otherSession);
    const r = await retirementLoanSyncJob.run({ now: new Date(2026, 0, 20, 9), log: quiet });
    assert.equal(r.users, 2);
    assert.equal(r.updated, 1);
    assert.equal((await loan()).accountBalance, 2400);
    assert.equal((await loan(otherSession)).accountBalance, 500);
});

test('patchRecord refuses a stale row version (a user edit wins over the job)', async () => {
    await seed();
    const current = await loan();
    assert.equal((await patch(`/api/debts/${current.id}`, { notes: 'edited', rowVersion: current.rowVersion })).status, 200);
    const r = await debtsRouter.crudConfig.patchRecord(userId, current.id, { accountBalance: 1 }, { expectedVersion: current.rowVersion });
    assert.ok(r.conflict, 'expected a conflict');
    assert.equal((await loan()).accountBalance, 2600);
});

test('patchRecord answers notFound for another user\'s row (negative)', async () => {
    await seed();
    const mine = await loan();
    const other = await createTestUser('other2@example.com', 'another correct horse battery');
    const r = await debtsRouter.crudConfig.patchRecord(other.id, mine.id, { accountBalance: 1 });
    assert.deepEqual(r, { notFound: true });
    assert.equal((await loan()).accountBalance, 2600);
});

test('the job is registered and runs once per server day', async () => {
    assert.ok(JOBS.includes(retirementLoanSyncJob));
    assert.equal(dayPeriodKey(new Date(2026, 0, 20, 23)), '2026-01-20');
    await seed();
    const now = new Date(2026, 0, 20, 9);
    assert.equal((await runJob(retirementLoanSyncJob, now, quiet)).status, 'succeeded');
    assert.equal((await runJob(retirementLoanSyncJob, new Date(2026, 0, 20, 15), quiet)).status, 'skipped');
});
