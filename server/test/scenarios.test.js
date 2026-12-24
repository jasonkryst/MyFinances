import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// #957: saved scenarios. Only the changes are stored; the ids inside them are
// read by the owner's browser alone, so they are not foreign keys.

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

async function send(method, path, body, c = cookies) {
    const res = await fetch(`${baseUrl}${path}`, { method, headers: headersFor(c), body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
}

const extra = { kind: 'debtExtra', debtId: 7, amount: 200 };

test('/api/scenarios: create, list, update, delete round trip', async () => {
    const created = await send('POST', '/api/scenarios', { name: '  Raise  ', adjustments: [extra], horizon: 24 });
    assert.equal(created.status, 201);
    assert.equal(created.body.name, 'Raise');
    assert.deepEqual(created.body.adjustments, [extra]);
    assert.equal(created.body.horizon, 24);

    const list = await send('GET', '/api/scenarios');
    assert.equal(list.body.length, 1);

    const patch = await send('PATCH', `/api/scenarios/${created.body.id}`, {
        name: 'Raise and refinance',
        adjustments: [extra, { kind: 'refinance', debtId: 7, from: '2027-01-01', ratePct: 4.5 }],
        rowVersion: created.body.rowVersion
    });
    assert.equal(patch.status, 200);
    assert.equal(patch.body.adjustments.length, 2);
    assert.equal(patch.body.horizon, 24);

    assert.equal((await send('DELETE', `/api/scenarios/${created.body.id}`)).status, 204);
    assert.equal((await send('GET', '/api/scenarios')).body.length, 0);
});

test('/api/scenarios: a missing name is refused', async () => {
    assert.equal((await send('POST', '/api/scenarios', { adjustments: [extra] })).status, 400);
    assert.equal((await send('POST', '/api/scenarios', { name: '   ', adjustments: [extra] })).status, 400);
});

test('/api/scenarios: unknown kinds and extra fields are dropped, the horizon and list are bounded', async () => {
    const many = Array.from({ length: 30 }, () => extra);
    const res = await send('POST', '/api/scenarios', {
        name: 'Odd', horizon: 999,
        adjustments: [{ kind: 'deleteEverything' }, { ...extra, script: '<img onerror=x>' }, ...many]
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.horizon, 12);
    assert.equal(res.body.adjustments.length, 19, 'the first 20 entries are read, the unknown kind dropped');
    assert.deepEqual(res.body.adjustments[0], extra);
    // The table's own check backs the sanitizer.
    await assert.rejects(pool.query('UPDATE scenarios SET horizon = 7'));
});

test('/api/scenarios: one user cannot read, change or delete another\'s', async () => {
    const mine = (await send('POST', '/api/scenarios', { name: 'Mine', adjustments: [extra] })).body;
    const other = await createTestUser('other@example.com', 'another correct horse battery');
    const otherCookies = await login(other.email, other.password);
    assert.equal((await send('GET', '/api/scenarios', undefined, otherCookies)).body.length, 0);
    assert.equal((await send('PATCH', `/api/scenarios/${mine.id}`, { name: 'Theirs', rowVersion: mine.rowVersion }, otherCookies)).status, 404);
    assert.equal((await send('DELETE', `/api/scenarios/${mine.id}`, undefined, otherCookies)).status, 404);
    assert.equal((await send('GET', '/api/scenarios')).body[0].name, 'Mine');
});

test('import: a scenario\'s ids follow the imported debts, incomes and accounts', async () => {
    const res = await send('POST', '/api/import', { mode: 'replace', data: {
        accounts: [{ id: 11, name: 'Checking', type: 'Checking', startingBalance: 1000 }],
        incomes: [{ id: 22, name: 'Salary', amount: 3000, frequency: 'monthly', firstPayDate: '2026-08-01', accountId: 11 }],
        debts: [{ id: 33, name: 'Card', accountBalance: 2000, interestRate: 20, minimumPayment: 50 }],
        scenarios: [{ id: 44, name: 'Plan B', horizon: 60, adjustments: [
            { kind: 'incomeChange', incomeId: 22, from: '2027-01-01', amount: 3500 },
            { kind: 'oneOff', name: 'Bonus', date: '2027-02-01', amount: 500, accountId: 11 },
            { kind: 'debtExtra', debtId: 33, amount: 100 },
            { kind: 'debtExtra', debtId: 999, amount: 100 }
        ] }]
    } });
    assert.ok(res.status < 300, JSON.stringify(res.body));
    const [account] = (await send('GET', '/api/accounts')).body;
    const [income] = (await send('GET', '/api/incomes')).body;
    const [debt] = (await send('GET', '/api/debts')).body;
    const [scenario] = (await send('GET', '/api/scenarios')).body;
    assert.equal(scenario.horizon, 60);
    const [inc, one, ext, gone] = scenario.adjustments;
    assert.equal(Number(inc.incomeId), Number(income.id));
    assert.equal(Number(one.accountId), Number(account.id));
    assert.equal(Number(ext.debtId), Number(debt.id));
    assert.equal(gone.debtId, null, 'a debt not in the file leaves the change unlinked');
});
