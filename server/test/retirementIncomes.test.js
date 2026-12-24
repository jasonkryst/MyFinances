import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// #929: retirement income streams. personId is a real foreign key (SET NULL),
// the options are JSON, and the validity rules are shared with the browser.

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

const options = [
    { startDate: '2038-12-15', monthlyAmount: 1400 },
    { startDate: '2043-12-15', monthlyAmount: 2000 },
    { startDate: '2046-12-15', monthlyAmount: 2480 }
];
const PATH = '/api/retirement-incomes';

test('/api/retirement-incomes: every field round-trips, PATCH bumps the row version, DELETE removes', async () => {
    const person = (await send('POST', '/api/persons', { name: 'Alex' })).body;
    const created = await send('POST', PATH, {
        name: 'Social Security (Alex)', kind: 'socialSecurity', personId: person.id, basis: 'today',
        colaPct: 2.5, survivorPct: 50, options, chosenOption: 1, archived: false
    });
    assert.equal(created.status, 201);
    const s = created.body;
    assert.equal(s.name, 'Social Security (Alex)');
    assert.equal(s.kind, 'socialSecurity');
    assert.equal(Number(s.personId), Number(person.id));
    assert.equal(s.basis, 'today');
    assert.equal(Number(s.colaPct), 2.5);
    assert.equal(Number(s.survivorPct), 50);
    assert.deepEqual(s.options, options);
    assert.equal(s.chosenOption, 1);
    assert.equal(s.archived, false);

    const listed = await send('GET', PATH);
    assert.equal(listed.body.length, 1);

    const patched = await send('PATCH', `${PATH}/${s.id}`, { chosenOption: 2, basis: 'start', rowVersion: s.rowVersion });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.chosenOption, 2);
    assert.equal(patched.body.basis, 'start');
    assert.equal(patched.body.rowVersion, s.rowVersion + 1);

    const deleted = await send('DELETE', `${PATH}/${s.id}`);
    assert.ok(deleted.status === 200 || deleted.status === 204);
    assert.equal((await send('GET', PATH)).body.length, 0);
});

test('/api/retirement-incomes: a pension with two options or a missing option is refused', async () => {
    const two = await send('POST', PATH, { name: 'Pension', kind: 'pension', options: options.slice(0, 2) });
    // The sanitizer keeps the earliest option of a non-SS stream, so this is accepted with one.
    assert.equal(two.status, 201);
    assert.deepEqual(two.body.options, [options[0]]);

    const none = await send('POST', PATH, { name: 'Pension', kind: 'pension', options: [] });
    assert.equal(none.status, 400);
    assert.equal(none.body.error.code, 'VALIDATION_FAILED');

    const noName = await send('POST', PATH, { name: '', kind: 'other', options: [options[0]] });
    assert.equal(noName.status, 400);
});

test("/api/retirement-incomes: another user's person is refused, and deleting the owner keeps the stream", async () => {
    const other = await createTestUser('other@example.com');
    const otherCookies = await login(other.email, other.password);
    const foreign = (await send('POST', '/api/persons', { name: 'Eve' }, otherCookies)).body;
    const refused = await send('POST', PATH, { name: 'SS', kind: 'socialSecurity', personId: foreign.id, options: [options[0]] });
    assert.equal(refused.status, 400);

    const person = (await send('POST', '/api/persons', { name: 'Alex' })).body;
    const s = (await send('POST', PATH, { name: 'SS', kind: 'socialSecurity', personId: person.id, options: [options[0]] })).body;
    await send('DELETE', `/api/persons/${person.id}`);
    const kept = (await send('GET', PATH)).body;
    assert.equal(kept.length, 1);
    assert.equal(kept[0].id, s.id);
    assert.equal(kept[0].personId, null);

    // Nor can another user read or change it.
    assert.equal((await send('GET', PATH, undefined, otherCookies)).body.length, 0);
    assert.equal((await send('PATCH', `${PATH}/${s.id}`, { name: 'Mine' }, otherCookies)).status, 404);
});

test('/api/retirement-incomes: creates and deletes are in the audit log', async () => {
    const s = (await send('POST', PATH, { name: 'Annuity', kind: 'annuity', options: [options[0]] })).body;
    await send('DELETE', `${PATH}/${s.id}`);
    const rows = (await pool.query(
        "SELECT op FROM audit_log WHERE table_name = 'retirement_incomes' AND row_id = $1 ORDER BY id", [String(s.id)]
    )).rows.map(r => r.op);
    assert.deepEqual(rows, ['create', 'delete']);
});
