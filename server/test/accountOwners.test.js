import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// Account owners (personIds / ownershipSplit) and the income -> 401(k) link
// (incomes.retirementAccountId).

let server, baseUrl, cookies;

before(() => {
    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server.close();
    await pool.end();
});

function headersFor(c) {
    const csrf = c.match(/csrf=([^;]+)/)[1];
    return { 'Content-Type': 'application/json', Cookie: c, 'X-CSRF-Token': csrf };
}

async function apiAs(c, method, path, body) {
    const res = await fetch(`${baseUrl}${path}`, { method, headers: headersFor(c), body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
}
const api = (method, path, body) => apiAs(cookies, method, path, body);

async function loginCookies(user) {
    const login = await loginTestUser(baseUrl, user.email, user.password);
    return login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
}

let otherCookies;

beforeEach(async () => {
    await resetDb();
    cookies = await loginCookies(await createTestUser());
    otherCookies = await loginCookies(await createTestUser('other@example.com'));
});

const acct = (extra = {}) => ({ name: 'Joint', type: 'Checking', startingBalance: 0, interestRate: 0, ...extra });

test('an account with personIds and ownershipSplit round-trips', async () => {
    const p1 = (await api('POST', '/api/persons', { name: 'Ann' })).body.id;
    const p2 = (await api('POST', '/api/persons', { name: 'Bob' })).body.id;
    const res = await api('POST', '/api/accounts', acct({ personIds: [p1, p2], ownershipSplit: { [p1]: 0.7, [p2]: 0.3 } }));
    assert.equal(res.status, 201);
    const list = (await api('GET', '/api/accounts')).body;
    const a = list.find(x => x.id === res.body.id);
    assert.deepEqual(a.personIds, [p1, p2]);
    assert.deepEqual(a.ownershipSplit, { [p1]: 0.7, [p2]: 0.3 });
});

test('an account without owners defaults to no personIds and a null split', async () => {
    const res = await api('POST', '/api/accounts', acct());
    assert.equal(res.status, 201);
    const a = (await api('GET', '/api/accounts')).body.find(x => x.id === res.body.id);
    assert.deepEqual(a.personIds, []);
    assert.equal(a.ownershipSplit, null);
});

test("personIds naming another user's person is rejected", async () => {
    const foreign = (await apiAs(otherCookies, 'POST', '/api/persons', { name: 'Eve' })).body.id;
    const res = await api('POST', '/api/accounts', acct({ personIds: [foreign] }));
    assert.equal(res.status, 400);
});

test("an income retirementAccountId naming another user's account is rejected", async () => {
    const foreign = (await apiAs(otherCookies, 'POST', '/api/accounts', acct())).body.id;
    const res = await api('POST', '/api/incomes', { name: 'Pay', firstPayDate: '2026-01-01', amount: 100, retirementAccountId: foreign });
    assert.equal(res.status, 400);
});

test('an income retirementAccountId round-trips, and deleting the account nulls it', async () => {
    const accountId = (await api('POST', '/api/accounts', acct({ type: 'Retirement', retirementSubtype: '401k' }))).body.id;
    const inc = await api('POST', '/api/incomes', { name: 'Pay', firstPayDate: '2026-01-01', amount: 100, retirementAccountId: accountId });
    assert.equal(inc.status, 201);
    let row = (await api('GET', '/api/incomes')).body.find(x => x.id === inc.body.id);
    assert.equal(row.retirementAccountId, accountId);
    const del = await api('DELETE', `/api/accounts/${accountId}`);
    assert.equal(del.status, 204);
    row = (await api('GET', '/api/incomes')).body.find(x => x.id === inc.body.id);
    assert.equal(row.retirementAccountId, null);
});

test('deleting a person removes no account', async () => {
    const p = (await api('POST', '/api/persons', { name: 'Ann' })).body.id;
    const a = (await api('POST', '/api/accounts', acct({ personIds: [p] }))).body.id;
    const del = await api('DELETE', `/api/persons/${p}`);
    assert.equal(del.status, 204);
    const list = (await api('GET', '/api/accounts')).body;
    assert.ok(list.some(x => x.id === a));
});

const k401 = (extra = {}) => acct({ type: 'Retirement', retirementSubtype: '401k', ...extra });
const pay = (extra = {}) => ({ name: 'Pay', firstPayDate: '2026-01-01', amount: 100, ...extra });

test('a retirement account keeps only its first owner on write', async () => {
    const p1 = (await api('POST', '/api/persons', { name: 'Ann' })).body.id;
    const p2 = (await api('POST', '/api/persons', { name: 'Bob' })).body.id;
    const res = await api('POST', '/api/accounts', k401({ personIds: [p1, p2] }));
    assert.equal(res.status, 201);
    assert.deepEqual(res.body.personIds, [p1]);
    assert.equal(res.body.ownershipSplit, null);
});

test('an income link to a 401(k) owned by the income person is accepted', async () => {
    const p1 = (await api('POST', '/api/persons', { name: 'Ann' })).body.id;
    const a = (await api('POST', '/api/accounts', k401({ personIds: [p1] }))).body.id;
    const res = await api('POST', '/api/incomes', pay({ personId: p1, retirementAccountId: a }));
    assert.equal(res.status, 201);
});

test('an income link to a 401(k) owned by someone else is rejected with 400', async () => {
    const p1 = (await api('POST', '/api/persons', { name: 'Ann' })).body.id;
    const p2 = (await api('POST', '/api/persons', { name: 'Bob' })).body.id;
    const a = (await api('POST', '/api/accounts', k401({ personIds: [p1] }))).body.id;
    const res = await api('POST', '/api/incomes', pay({ personId: p2, retirementAccountId: a }));
    assert.equal(res.status, 400);
    assert.match(res.body.error.message, /401\(k\)/);
});

test('an income link to an unassigned 401(k) is accepted', async () => {
    const p2 = (await api('POST', '/api/persons', { name: 'Bob' })).body.id;
    const a = (await api('POST', '/api/accounts', k401())).body.id;
    const res = await api('POST', '/api/incomes', pay({ personId: p2, retirementAccountId: a }));
    assert.equal(res.status, 201);
});

test('an income link to a non-401(k) account is rejected with 400', async () => {
    const checking = (await api('POST', '/api/accounts', acct())).body.id;
    const ira = (await api('POST', '/api/accounts', acct({ type: 'Retirement', retirementSubtype: 'IRA' }))).body.id;
    assert.equal((await api('POST', '/api/incomes', pay({ retirementAccountId: checking }))).status, 400);
    assert.equal((await api('POST', '/api/incomes', pay({ retirementAccountId: ira }))).status, 400);
});

test('a PATCH changing the income person away from the account owner is rejected', async () => {
    const p1 = (await api('POST', '/api/persons', { name: 'Ann' })).body.id;
    const p2 = (await api('POST', '/api/persons', { name: 'Bob' })).body.id;
    const a = (await api('POST', '/api/accounts', k401({ personIds: [p1] }))).body.id;
    const inc = (await api('POST', '/api/incomes', pay({ personId: p1, retirementAccountId: a }))).body.id;
    assert.equal((await api('PATCH', `/api/incomes/${inc}`, { personId: p2 })).status, 400);
    assert.equal((await api('PATCH', `/api/incomes/${inc}`, { name: 'Renamed' })).status, 200);
});
