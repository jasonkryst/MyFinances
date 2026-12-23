import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// #936: physical assets. linkedDebtIds is a foreign-key array to debts, and
// net worth snapshots gained a nullable property total.

let server, baseUrl, cookies;

before(() => {
    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server.close();
    await pool.end();
});

async function login(email, password) {
    const res = await loginTestUser(baseUrl, email, password);
    return res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
}

beforeEach(async () => {
    await resetDb();
    const user = await createTestUser();
    cookies = await login(user.email, user.password);
});

function headersFor(c) {
    return { 'Content-Type': 'application/json', Cookie: c, 'X-CSRF-Token': c.match(/csrf=([^;]+)/)[1] };
}

const send = (method, path, body, c = cookies) =>
    fetch(`${baseUrl}${path}`, { method, headers: headersFor(c), body: body === undefined ? undefined : JSON.stringify(body) });

async function createDebt(c = cookies, name = 'Mortgage') {
    const res = await send('POST', '/api/debts', { name, accountBalance: 300000, interestRate: 6, minimumPayment: 2000 }, c);
    assert.equal(res.status, 201);
    return (await res.json()).id;
}

test('/api/assets: create, list, update, delete round trip', async () => {
    const debtId = await createDebt();
    const res = await send('POST', '/api/assets', {
        name: 'Home', subtype: 'home', value: 400000, valueAsOf: '2026-01-03', linkedDebtIds: [debtId],
        valueHistory: [{ date: '2024-05-01', value: 380000 }]
    });
    assert.equal(res.status, 201);
    const created = await res.json();
    assert.equal(created.valueModel, 'appreciate');
    assert.equal(Number(created.annualRatePct), 3);
    assert.deepEqual(created.linkedDebtIds.map(Number), [Number(debtId)]);
    assert.deepEqual(created.valueHistory, [{ date: '2024-05-01', value: 380000 }]);
    assert.equal(created.valueAsOf, '2026-01-03');

    const list = await (await fetch(`${baseUrl}/api/assets`, { headers: { Cookie: cookies } })).json();
    assert.equal(list.length, 1);
    assert.equal(Number(list[0].value), 400000);

    const patch = await send('PATCH', `/api/assets/${created.id}`, { value: 410000, valueAsOf: '2026-06-01', soldOn: '2027-01-01', rowVersion: created.rowVersion });
    assert.equal(patch.status, 200);
    const patched = await patch.json();
    assert.equal(Number(patched.value), 410000);
    assert.equal(patched.soldOn, '2027-01-01');

    assert.equal((await send('DELETE', `/api/assets/${created.id}`)).status, 204);
    const after = await (await fetch(`${baseUrl}/api/assets`, { headers: { Cookie: cookies } })).json();
    assert.equal(after.length, 0);
});

test('/api/assets: rejects a missing name or as-of date', async () => {
    assert.equal((await send('POST', '/api/assets', { value: 1, valueAsOf: '2026-01-01' })).status, 400);
    assert.equal((await send('POST', '/api/assets', { name: 'Car', value: 1 })).status, 400);
});

test('/api/assets: a debt of another user cannot be linked', async () => {
    const other = await createTestUser('other@example.com', 'another correct horse battery');
    const otherCookies = await login(other.email, other.password);
    const foreignDebt = await createDebt(otherCookies);
    const res = await send('POST', '/api/assets', { name: 'Home', valueAsOf: '2026-01-01', linkedDebtIds: [foreignDebt] });
    assert.equal(res.status, 400);
});

test('/api/assets: an edit that leaves the links alone saves after a linked debt was deleted', async () => {
    const debtId = await createDebt();
    const created = await (await send('POST', '/api/assets', { name: 'Home', valueAsOf: '2026-01-01', linkedDebtIds: [debtId] })).json();
    assert.equal((await send('DELETE', `/api/debts/${debtId}`)).status, 204);
    const res = await send('PATCH', `/api/assets/${created.id}`, { value: 5, rowVersion: created.rowVersion });
    assert.equal(res.status, 200);
});

test('net-worth-snapshots: property total is null when absent and kept when sent', async () => {
    assert.equal((await send('PUT', '/api/net-worth-snapshots/2026-08-01', { totalAssets: 10, totalLiabilities: 0, netWorth: 10 })).status, 200);
    assert.equal((await send('PUT', '/api/net-worth-snapshots/2026-09-01', { totalAssets: 10, totalLiabilities: 0, netWorth: 10, propertyAssets: 0 })).status, 200);
    assert.equal((await send('PUT', '/api/net-worth-snapshots/2026-10-01', { totalAssets: 10, totalLiabilities: 0, netWorth: 10, propertyAssets: 7.5 })).status, 200);
    const rows = (await pool.query('SELECT date::text AS d, property_assets FROM net_worth_snapshots ORDER BY date')).rows;
    assert.deepEqual(rows.map(r => [r.d, r.property_assets === null ? null : Number(r.property_assets)]),
        [['2026-08-01', null], ['2026-09-01', 0], ['2026-10-01', 7.5]]);
});

// #946: a sale remembers what it settled; PATCH replaces the list and an empty
// list (Undo sale) clears it. Entries are sanitized, not rejected.
test('settledLoans round-trips, is sanitized, and clears on PATCH', async () => {
    const debtId = await createDebt();
    const created = await (await send('POST', '/api/assets', { name: 'Home', valueAsOf: '2026-01-01', linkedDebtIds: [debtId] })).json();
    const loans = [{ debtId, accountBalance: 250000, fixedAmount: null, fixedEndDate: null, balanceAsOf: '2026-05-01', archivedOn: null }];
    const res = await send('PATCH', `/api/assets/${created.id}`, { soldOn: '2026-06-01', settledLoans: [...loans, { debtId: 'junk' }] });
    assert.equal(res.status, 200);
    let [row] = await (await send('GET', '/api/assets')).json();
    assert.deepEqual(row.settledLoans, loans);
    assert.equal((await send('PATCH', `/api/assets/${created.id}`, { soldOn: null, settledLoans: [] })).status, 200);
    [row] = await (await send('GET', '/api/assets')).json();
    assert.deepEqual(row.settledLoans, []);
    assert.equal(row.soldOn, null);
});
