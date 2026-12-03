import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// A recurring template can repeat every other year ('biennial'): the sanitizer
// keeps it and the database's frequency CHECK constraint accepts it.

let server, baseUrl, cookies, accountId;

before(() => {
    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server.close();
    await pool.end();
});

function headers() {
    const csrf = cookies.match(/csrf=([^;]+)/)[1];
    return { 'Content-Type': 'application/json', Cookie: cookies, 'X-CSRF-Token': csrf };
}

async function api(method, path, body) {
    const res = await fetch(`${baseUrl}${path}`, { method, headers: headers(), body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
}

beforeEach(async () => {
    await resetDb();
    const user = await createTestUser();
    const login = await loginTestUser(baseUrl, user.email, user.password);
    cookies = login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    accountId = (await api('POST', '/api/accounts', { name: 'Checking', type: 'checking', startingBalance: 0, interestRate: 0 })).body.id;
});

test('a biennial recurring template is stored and returned', async () => {
    const res = await api('POST', '/api/recurring-templates', {
        name: 'Registration', type: 'subscription', amount: 120, frequency: 'biennial', dayOfMonth: 5,
        startDate: '2026-12-05', category: 'Other', accountId,
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.frequency, 'biennial');
    const list = await api('GET', '/api/recurring-templates');
    assert.equal(list.body.find(t => t.id === res.body.id).frequency, 'biennial');
});

test('switching an existing template to biennial persists', async () => {
    const created = await api('POST', '/api/recurring-templates', {
        name: 'Domain', type: 'subscription', amount: 20, frequency: 'yearly', dayOfMonth: 1,
        startDate: '2026-03-01', category: 'Other', accountId,
    });
    assert.equal(created.status, 201);
    const patched = await api('PATCH', `/api/recurring-templates/${created.body.id}`, { frequency: 'biennial', rowVersion: created.body.rowVersion });
    assert.equal(patched.status, 200, JSON.stringify(patched.body));
    assert.equal(patched.body.frequency, 'biennial');
});

test('an unknown frequency still falls back to monthly', async () => {
    const res = await api('POST', '/api/recurring-templates', {
        name: 'Odd', type: 'subscription', amount: 5, frequency: 'every-third-year', dayOfMonth: 1, category: 'Other', accountId,
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.frequency, 'monthly');
});
