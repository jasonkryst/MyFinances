import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// 401(k) loans: debtType 'retirementLoan' with retirementAccountId, incomeId,
// loanPayments and paycheckPayment on /api/debts, and their import.

let server, baseUrl, session;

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
    const user = await createTestUser();
    const res = await loginTestUser(baseUrl, user.email, user.password);
    const cookies = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    session = { Cookie: cookies, 'X-CSRF-Token': cookies.match(/csrf=([^;]+)/)[1], 'Content-Type': 'application/json' };
});

async function api(method, path, body) {
    const res = await fetch(`${baseUrl}${path}`, { method, headers: session, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
}

async function setup({ owner = true } = {}) {
    const personId = (await api('POST', '/api/persons', { name: 'Sam' })).body.id;
    const otherPersonId = (await api('POST', '/api/persons', { name: 'Alex' })).body.id;
    const accountId = (await api('POST', '/api/accounts', {
        name: 'Work 401k', type: 'Retirement', retirementSubtype: '401k', startingBalance: 50000, personIds: owner ? [personId] : [],
    })).body.id;
    const incomeId = (await api('POST', '/api/incomes', { name: 'Job', firstPayDate: '2026-01-02', amount: 2000, frequency: 'biweekly', personId })).body.id;
    const otherIncomeId = (await api('POST', '/api/incomes', { name: 'Alex job', firstPayDate: '2026-01-02', amount: 2000, frequency: 'biweekly', personId: otherPersonId })).body.id;
    return { personId, otherPersonId, accountId, incomeId, otherIncomeId };
}

const loan = (s, extra = {}) => ({
    name: '401k loan', debtType: 'retirementLoan', accountBalance: 5000, originalBalance: 5000, interestRate: 8.5,
    retirementAccountId: s.accountId, incomeId: s.incomeId, loanPayments: 130, paycheckPayment: 61.5, ...extra,
});

test('a valid loan round-trips', async () => {
    const s = await setup();
    const res = await api('POST', '/api/debts', loan(s));
    assert.equal(res.status, 201);
    const stored = (await api('GET', '/api/debts')).body.find(d => d.id === res.body.id);
    assert.equal(stored.debtType, 'retirementLoan');
    assert.equal(stored.retirementAccountId, s.accountId);
    assert.equal(stored.incomeId, s.incomeId);
    assert.equal(stored.loanPayments, 130);
    assert.equal(Number(stored.paycheckPayment), 61.5);
});

test('a plain debt stores null loan fields', async () => {
    const res = await api('POST', '/api/debts', { name: 'Visa', accountBalance: 100 });
    assert.equal(res.status, 201);
    assert.equal(res.body.retirementAccountId, null);
    assert.equal(res.body.incomeId, null);
    assert.equal(res.body.loanPayments, null);
    assert.equal(res.body.paycheckPayment, null);
});

test('an income of another person than the account owner is a 400 with a plain message', async () => {
    const s = await setup();
    const res = await api('POST', '/api/debts', loan(s, { incomeId: s.otherIncomeId }));
    assert.equal(res.status, 400);
    assert.match(res.body.error.message, /401\(k\)/);
});

test('an unassigned account accepts any of the user\'s incomes', async () => {
    const s = await setup({ owner: false });
    assert.equal((await api('POST', '/api/debts', loan(s, { incomeId: s.otherIncomeId }))).status, 201);
});

test('a loan on a non-401(k) account, without an income, or with a bad term or payment is a 400', async () => {
    const s = await setup();
    const checking = (await api('POST', '/api/accounts', { name: 'Checking', type: 'Checking' })).body.id;
    for (const extra of [
        { retirementAccountId: checking }, { retirementAccountId: null }, { incomeId: null },
        { loanPayments: 0 }, { loanPayments: null }, { paycheckPayment: 0 }, { paycheckPayment: null },
    ]) {
        const res = await api('POST', '/api/debts', loan(s, extra));
        assert.equal(res.status, 400, JSON.stringify(extra));
    }
});

test('another user\'s account or income is a 400', async () => {
    const s = await setup();
    const other = await createTestUser('other@example.com');
    const login = await loginTestUser(baseUrl, other.email, other.password);
    const cookies = login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    const otherHeaders = { Cookie: cookies, 'X-CSRF-Token': cookies.match(/csrf=([^;]+)/)[1], 'Content-Type': 'application/json' };
    const res = await fetch(`${baseUrl}/api/debts`, { method: 'POST', headers: otherHeaders, body: JSON.stringify(loan(s)) });
    assert.equal(res.status, 400);
});

test('deleting the account is blocked with a 409 and a plain message while a loan references it', async () => {
    const s = await setup();
    const debtId = (await api('POST', '/api/debts', loan(s))).body.id;
    const blocked = await api('DELETE', `/api/accounts/${s.accountId}`);
    assert.equal(blocked.status, 409);
    assert.match(blocked.body.error.message, /loan/i);
    assert.ok((await api('GET', '/api/accounts')).body.some(a => a.id === s.accountId), 'account still there');
    // Nothing was written to the change log for the blocked delete.
    const { rows } = await pool.query(`SELECT 1 FROM audit_log WHERE table_name = 'accounts' AND op = 'delete'`);
    assert.equal(rows.length, 0);
    assert.equal((await api('DELETE', `/api/debts/${debtId}`)).status, 204);
    assert.equal((await api('DELETE', `/api/accounts/${s.accountId}`)).status, 204);
});

test('deleting an account no loan references still works, and a failing delete elsewhere is unchanged', async () => {
    const id = (await api('POST', '/api/accounts', { name: 'Checking', type: 'Checking' })).body.id;
    assert.equal((await api('DELETE', `/api/accounts/${id}`)).status, 204);
    assert.equal((await api('DELETE', `/api/accounts/${id}`)).status, 404);
});

test('deleting the income nulls income_id, and the loan can still be paid down but not re-saved without an income', async () => {
    const s = await setup();
    const res = await api('POST', '/api/debts', loan(s));
    assert.equal((await api('DELETE', `/api/incomes/${s.incomeId}`)).status, 204);
    const after = (await api('GET', '/api/debts')).body.find(d => d.id === res.body.id);
    assert.equal(after.incomeId, null);
    assert.equal(after.debtType, 'retirementLoan');
    // A balance update touches no loan field: allowed.
    const paid = await api('PATCH', `/api/debts/${res.body.id}`, { accountBalance: 4900 });
    assert.equal(paid.status, 200);
    // Touching a loan field needs a valid income again.
    assert.equal((await api('PATCH', `/api/debts/${res.body.id}`, { loanPayments: 120 })).status, 400);
    const newIncome = (await api('POST', '/api/incomes', { name: 'New job', firstPayDate: '2026-02-01', amount: 100, frequency: 'monthly', personId: s.personId })).body.id;
    assert.equal((await api('PATCH', `/api/debts/${res.body.id}`, { incomeId: newIncome })).status, 200);
});

test('a PATCH that moves a loan to another owner\'s income is a 400', async () => {
    const s = await setup();
    const id = (await api('POST', '/api/debts', loan(s))).body.id;
    assert.equal((await api('PATCH', `/api/debts/${id}`, { incomeId: s.otherIncomeId })).status, 400);
});

// ─── Import ──────────────────────────────────────────────────────────────────

function backup(debtExtra = {}) {
    return {
        persons: [{ id: 5, name: 'Sam' }],
        accounts: [{ id: 1, name: 'Work 401k', type: 'Retirement', retirementSubtype: '401k', personIds: [5] }],
        incomes: [{ id: 7, name: 'Paycheck', amount: 2000, firstPayDate: '2026-08-01', frequency: 'biweekly', personId: 5, retirementAccountId: 1 }],
        debts: [{
            id: 3, name: '401k loan', debtType: 'retirementLoan', accountBalance: 5000, originalBalance: 5000, interestRate: 8,
            retirementAccountId: 1, incomeId: 7, loanPayments: 130, paycheckPayment: 61.5, ...debtExtra,
        }],
    };
}

const postImport = (body) => fetch(`${baseUrl}/api/import`, { method: 'POST', headers: session, body: JSON.stringify(body) });

test('import (replace): both links are remapped to the stored ids', async () => {
    const res = await postImport({ mode: 'replace', data: backup() });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).warnings, []);
    const [account] = (await api('GET', '/api/accounts')).body;
    const [income] = (await api('GET', '/api/incomes')).body;
    const [debt] = (await api('GET', '/api/debts')).body;
    assert.equal(debt.debtType, 'retirementLoan');
    assert.equal(debt.retirementAccountId, account.id);
    assert.equal(debt.incomeId, income.id);
    assert.equal(debt.loanPayments, 130);
});

test('import (merge): the links resolve to the created rows', async () => {
    const res = await postImport({ mode: 'merge', data: backup() });
    assert.equal(res.status, 200);
    const [account] = (await api('GET', '/api/accounts')).body;
    const [income] = (await api('GET', '/api/incomes')).body;
    const [debt] = (await api('GET', '/api/debts')).body;
    assert.equal(debt.retirementAccountId, account.id);
    assert.equal(debt.incomeId, income.id);
});

test('import: an unresolvable account or income imports a plain debt with a warning, never a failure', async () => {
    for (const extra of [{ retirementAccountId: 99 }, { incomeId: 99 }, { incomeId: null }, { loanPayments: 0 }]) {
        await resetDbSession();
        const res = await postImport({ mode: 'replace', data: backup(extra) });
        assert.equal(res.status, 200, JSON.stringify(extra));
        const { warnings } = await res.json();
        assert.ok(warnings.some(w => w.recordType === 'Debt' && w.field === 'debtType'), JSON.stringify(extra));
        const [debt] = (await api('GET', '/api/debts')).body;
        assert.equal(debt.name, '401k loan');
        assert.equal(debt.debtType, 'creditCard');
        assert.equal(debt.retirementAccountId, null);
        assert.equal(debt.incomeId, null);
    }
});

test('import: a backup without any loan fields imports unchanged', async () => {
    const res = await postImport({ mode: 'replace', data: { debts: [{ id: 1, name: 'Visa', debtType: 'creditCard', accountBalance: 100 }] } });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).warnings, []);
    const [debt] = (await api('GET', '/api/debts')).body;
    assert.equal(debt.debtType, 'creditCard');
    assert.equal(debt.retirementAccountId, null);
});

test('import (replace) over existing data with a loan wipes loans before accounts and incomes', async () => {
    assert.equal((await postImport({ mode: 'replace', data: backup() })).status, 200);
    const again = await postImport({ mode: 'replace', data: backup() });
    assert.equal(again.status, 200);
    assert.equal((await api('GET', '/api/debts')).body.length, 1);
});

// A fresh user's data between loop iterations (the session stays valid).
async function resetDbSession() {
    for (const path of ['/api/debts', '/api/incomes', '/api/accounts', '/api/persons']) await api('DELETE', path);
}

test('API: a loan is persisted with its 401(k) owner as personIds, whatever the request said', async () => {
    const s = await setup();
    const res = await api('POST', '/api/debts', loan(s, { personIds: [s.otherPersonId], ownershipSplit: { [s.otherPersonId]: 1 } }));
    assert.equal(res.status, 201);
    assert.deepEqual(res.body.personIds, [s.personId]);
    assert.equal(res.body.ownershipSplit, null);
    const stored = (await api('GET', '/api/debts')).body.find(d => d.id === res.body.id);
    assert.deepEqual(stored.personIds, [s.personId]);
});

test('API: a PATCH touching a loan field re-aligns the owner; a notes PATCH leaves it as is', async () => {
    const s = await setup();
    const id = (await api('POST', '/api/debts', loan(s))).body.id;
    const patched = await api('PATCH', `/api/debts/${id}`, { personIds: [s.otherPersonId], loanPayments: 120 });
    assert.equal(patched.status, 200);
    assert.deepEqual(patched.body.personIds, [s.personId]);
    const note = await api('PATCH', `/api/debts/${id}`, { notes: 'hi' });
    assert.deepEqual(note.body.personIds, [s.personId]);
});

test('API: a plain debt keeps the personIds it was sent', async () => {
    const s = await setup();
    const res = await api('POST', '/api/debts', { name: 'Visa', accountBalance: 10, personIds: [s.otherPersonId] });
    assert.deepEqual(res.body.personIds, [s.otherPersonId]);
});

test('API: a term above 1200 paychecks is a 400, not a 500', async () => {
    const s = await setup();
    assert.equal((await api('POST', '/api/debts', loan(s, { loanPayments: 1201 }))).status, 400);
    assert.equal((await api('POST', '/api/debts', loan(s, { loanPayments: 99999999999 }))).status, 400);
    assert.equal((await api('POST', '/api/debts', loan(s, { loanPayments: 1200 }))).status, 201);
});

test('API: an installment under one cent is a 400', async () => {
    const s = await setup();
    assert.equal((await api('POST', '/api/debts', loan(s, { paycheckPayment: 0.004 }))).status, 400);
});

test('two loans can share one income', async () => {
    const s = await setup();
    assert.equal((await api('POST', '/api/debts', loan(s))).status, 201);
    assert.equal((await api('POST', '/api/debts', loan(s, { name: 'Second' }))).status, 201);
});

test('import: a loan with the wrong personIds ends with the account owner', async () => {
    const data = backup({ personIds: [5, 6] });
    data.persons.push({ id: 6, name: 'Alex' });
    assert.equal((await postImport({ mode: 'replace', data })).status, 200);
    const sam = (await api('GET', '/api/persons')).body.find(p => p.name === 'Sam');
    const [debt] = (await api('GET', '/api/debts')).body;
    assert.deepEqual(debt.personIds, [sam.id]);
});

test('setting retirementLoanRanking: effective and stated persist, other values are a 400', async () => {
    assert.equal((await api('PUT', '/api/settings/retirementLoanRanking', { value: 'stated' })).status, 200);
    let list = (await api('GET', '/api/settings')).body;
    assert.equal(list.find(s => s.key === 'retirementLoanRanking').value, 'stated');
    assert.equal((await api('PUT', '/api/settings/retirementLoanRanking', { value: 'effective' })).status, 200);
    for (const bad of ['cheapest', '', 'Effective', 1, true, null]) {
        assert.equal((await api('PUT', '/api/settings/retirementLoanRanking', { value: bad })).status, 400, `rejects ${String(bad)}`);
    }
    list = (await api('GET', '/api/settings')).body;
    assert.equal(list.find(s => s.key === 'retirementLoanRanking').value, 'effective');
});

test('API: a PATCH sending only personIds or only ownershipSplit on a loan is aligned back to the account owner', async () => {
    const s = await setup();
    const id = (await api('POST', '/api/debts', loan(s))).body.id;
    const onlyPeople = await api('PATCH', `/api/debts/${id}`, { personIds: [s.otherPersonId] });
    assert.equal(onlyPeople.status, 200);
    assert.deepEqual(onlyPeople.body.personIds, [s.personId]);
    const onlySplit = await api('PATCH', `/api/debts/${id}`, { ownershipSplit: { [s.otherPersonId]: 1 } });
    assert.equal(onlySplit.status, 200);
    assert.deepEqual(onlySplit.body.personIds, [s.personId]);
    assert.equal(onlySplit.body.ownershipSplit, null);
    const stored = (await api('GET', '/api/debts')).body.find(d => d.id === id);
    assert.deepEqual(stored.personIds, [s.personId]);
    assert.equal(stored.ownershipSplit, null);
});

test('API: notes and balance PATCHes still work for a loan whose income was deleted', async () => {
    const s = await setup();
    const id = (await api('POST', '/api/debts', loan(s))).body.id;
    await api('DELETE', `/api/incomes/${s.incomeId}`);
    assert.equal((await api('PATCH', `/api/debts/${id}`, { notes: 'x' })).status, 200);
    assert.equal((await api('PATCH', `/api/debts/${id}`, { accountBalance: 4000 })).status, 200);
});

test('API: a PATCH of personIds on a plain debt is kept', async () => {
    const s = await setup();
    const id = (await api('POST', '/api/debts', { name: 'Visa', accountBalance: 10 })).body.id;
    const res = await api('PATCH', `/api/debts/${id}`, { personIds: [s.otherPersonId] });
    assert.deepEqual(res.body.personIds, [s.otherPersonId]);
});

test('API: moving an income used by a loan to a person who does not own the 401(k) is a 400; other moves are fine', async () => {
    const s = await setup();
    const debtId = (await api('POST', '/api/debts', loan(s))).body.id;
    const blocked = await api('PATCH', `/api/incomes/${s.incomeId}`, { personId: s.otherPersonId });
    assert.equal(blocked.status, 400);
    assert.match(blocked.body.error.message, /401\(k\) loan/);
    assert.equal((await api('GET', '/api/incomes')).body.find(i => i.id === s.incomeId).personId, s.personId, 'unchanged');
    // Same person, an unassigned income and a PATCH that does not send personId are allowed.
    assert.equal((await api('PATCH', `/api/incomes/${s.incomeId}`, { personId: s.personId })).status, 200);
    assert.equal((await api('PATCH', `/api/incomes/${s.incomeId}`, { name: 'Renamed' })).status, 200);
    assert.equal((await api('PATCH', `/api/incomes/${s.incomeId}`, { personId: null })).status, 200);
    // An income no loan uses moves freely.
    assert.equal((await api('PATCH', `/api/incomes/${s.otherIncomeId}`, { personId: s.personId })).status, 200);
    assert.equal((await api('DELETE', `/api/debts/${debtId}`)).status, 204);
    assert.equal((await api('PATCH', `/api/incomes/${s.incomeId}`, { personId: s.otherPersonId })).status, 200);
});

test('API: an income used by a loan on an unassigned 401(k) can move to any person', async () => {
    const s = await setup({ owner: false });
    await api('POST', '/api/debts', loan(s));
    assert.equal((await api('PATCH', `/api/incomes/${s.incomeId}`, { personId: s.otherPersonId })).status, 200);
});

test('the loan-to-account foreign key is NO ACTION (refuses the delete) and the income key is SET NULL', async () => {
    const { rows } = await pool.query(
        `SELECT conname, confdeltype FROM pg_constraint WHERE conname IN ('debts_retirement_account_id_fkey', 'debts_income_id_fkey')`
    );
    const rule = Object.fromEntries(rows.map(r => [r.conname, r.confdeltype]));
    assert.equal(rule.debts_retirement_account_id_fkey, 'a');
    assert.equal(rule.debts_income_id_fkey, 'n');
});

test('paidOffOn round-trips on a paid-off loan, is cleared when the balance is above 0 and for other debts', async () => {
    const s = await setup();
    const id = (await api('POST', '/api/debts', loan(s, { accountBalance: 0, paidOffOn: '2026-02-10' }))).body.id;
    const get = async () => (await api('GET', '/api/debts')).body.find(d => d.id === id);
    assert.equal((await get()).paidOffOn, '2026-02-10');
    // Unrelated PATCHes (rename, note, archive) never touch it.
    assert.equal((await api('PATCH', `/api/debts/${id}`, { name: 'Renamed', notes: 'n', archived: true, updatedAt: '2026-06-15' })).status, 200);
    assert.equal((await get()).paidOffOn, '2026-02-10');
    // Raising the balance clears it, even if the request does not mention it.
    assert.equal((await api('PATCH', `/api/debts/${id}`, { accountBalance: 900 })).status, 200);
    assert.equal((await get()).paidOffOn, null);
    // A garbage date is stored as null; a date sent with a balance above 0 is dropped.
    assert.equal((await api('PATCH', `/api/debts/${id}`, { accountBalance: 0, paidOffOn: 'soon' })).status, 200);
    assert.equal((await get()).paidOffOn, null);
    assert.equal((await api('PATCH', `/api/debts/${id}`, { paidOffOn: '2026-03-01' })).status, 200);
    assert.equal((await get()).paidOffOn, '2026-03-01');
    assert.equal((await api('PATCH', `/api/debts/${id}`, { accountBalance: 5, paidOffOn: '2026-03-01' })).status, 200);
    assert.equal((await get()).paidOffOn, null);
    // Any other debt never keeps one.
    const card = await api('POST', '/api/debts', { name: 'Visa', accountBalance: 0, paidOffOn: '2026-02-10' });
    assert.equal(card.status, 201);
    assert.equal(card.body.paidOffOn, null);
});

test('import: paidOffOn survives replace and merge; the plain-debt fallback clears it', async () => {
    for (const mode of ['replace', 'merge']) {
        await resetDbSession();
        const res = await postImport({ mode, data: backup({ accountBalance: 0, paidOffOn: '2026-02-10' }) });
        assert.equal(res.status, 200);
        assert.equal((await api('GET', '/api/debts')).body[0].paidOffOn, '2026-02-10', mode);
    }
    await resetDbSession();
    const res = await postImport({ mode: 'replace', data: backup({ accountBalance: 0, paidOffOn: '2026-02-10', incomeId: 99 }) });
    assert.equal(res.status, 200);
    const [debt] = (await api('GET', '/api/debts')).body;
    assert.equal(debt.debtType, 'creditCard');
    assert.equal(debt.paidOffOn, null);
});

test('API: an account a loan references cannot be retyped away from 401(k) (type or subtype), with a plain 400', async () => {
    const s = await setup();
    await api('POST', '/api/debts', loan(s));
    const type = await api('PATCH', `/api/accounts/${s.accountId}`, { type: 'Savings' });
    assert.equal(type.status, 400);
    assert.equal(type.body.error.code, 'VALIDATION_FAILED');
    assert.match(type.body.error.message, /401\(k\) loan/);
    const subtype = await api('PATCH', `/api/accounts/${s.accountId}`, { retirementSubtype: 'ira' });
    assert.equal(subtype.status, 400);
    assert.match(subtype.body.error.message, /401\(k\) loan/);
    const both = await api('PATCH', `/api/accounts/${s.accountId}`, { type: 'Checking', retirementSubtype: null });
    assert.equal(both.status, 400);
    const row = (await api('GET', '/api/accounts')).body.find(a => a.id === s.accountId);
    assert.equal(row.type, 'Retirement');
    assert.equal(row.retirementSubtype, '401k');
});

test('API: other edits of a loan-backed 401(k) still work, and resending the same type is fine', async () => {
    const s = await setup();
    await api('POST', '/api/debts', loan(s));
    const ok = await api('PATCH', `/api/accounts/${s.accountId}`, { name: 'Renamed 401k', notes: 'n', startingBalance: 60000, type: 'Retirement', retirementSubtype: '401k' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.name, 'Renamed 401k');
    assert.equal(ok.body.startingBalance, 60000);
    const owner = await api('PATCH', `/api/accounts/${s.accountId}`, { personIds: [s.otherPersonId] });
    assert.equal(owner.status, 200);
});

test('API: an account with no loan can be retyped, and so can one whose loan was deleted', async () => {
    const s = await setup();
    const plain = (await api('POST', '/api/accounts', { name: 'Old 401k', type: 'Retirement', retirementSubtype: '401k' })).body.id;
    assert.equal((await api('PATCH', `/api/accounts/${plain}`, { type: 'Savings' })).status, 200);
    const debtId = (await api('POST', '/api/debts', loan(s))).body.id;
    assert.equal((await api('PATCH', `/api/accounts/${s.accountId}`, { retirementSubtype: 'ira' })).status, 400);
    assert.equal((await api('DELETE', `/api/debts/${debtId}`)).status, 204);
    assert.equal((await api('PATCH', `/api/accounts/${s.accountId}`, { retirementSubtype: 'ira' })).status, 200);
});

test('API: another user\'s loan row does not block retyping this user\'s account', async () => {
    const s = await setup();
    const debtId = (await api('POST', '/api/debts', loan(s))).body.id;
    const other = await createTestUser('other-loan@example.com');
    // Hand the loan to the other user while it still points at this user's account row.
    await pool.query('UPDATE debts SET user_id = $1 WHERE id = $2', [other.id, debtId]);
    const res = await api('PATCH', `/api/accounts/${s.accountId}`, { retirementSubtype: 'ira' });
    assert.equal(res.status, 200);
});
