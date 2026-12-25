import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';
import { up, down } from '../migrations/1755600000082_add-person-birth-month.js';

// #971: a person's optional birth month ('YYYY-MM', never a full date).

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

async function api(method, path, body) {
    const res = await fetch(`${baseUrl}${path}`, { method, headers: headersFor(cookies), body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => null) };
}

beforeEach(async () => {
    await resetDb();
    const user = await createTestUser();
    const login = await loginTestUser(baseUrl, user.email, user.password);
    cookies = login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
});

async function run(fn) {
    const statements = [];
    await fn({ sql: s => statements.push(s) });
    for (const s of statements) await pool.query(s);
}

const person = async id => (await api('GET', '/api/persons')).body.find(p => p.id === id);

test('a birth month round-trips through create and edit', async () => {
    const created = await api('POST', '/api/persons', { name: 'Ann', birthMonth: '1980-03' });
    assert.equal(created.status, 201);
    assert.equal((await person(created.body.id)).birthMonth, '1980-03');

    const p = await person(created.body.id);
    const patched = await api('PATCH', `/api/persons/${p.id}`, { ...p, birthMonth: '1979-11' });
    assert.equal(patched.status, 200);
    assert.equal((await person(p.id)).birthMonth, '1979-11');

    const p2 = await person(p.id);
    await api('PATCH', `/api/persons/${p.id}`, { ...p2, birthMonth: null });
    assert.equal((await person(p.id)).birthMonth, null);
});

test('a person without a birth month has null, and a full date keeps only its month', async () => {
    const plain = await api('POST', '/api/persons', { name: 'Bob' });
    assert.equal((await person(plain.body.id)).birthMonth, null);
    const full = await api('POST', '/api/persons', { name: 'Cy', birthMonth: '1985-07-19' });
    assert.equal((await person(full.body.id)).birthMonth, '1985-07');
    const { rows } = await pool.query('SELECT birth_month FROM persons WHERE id = $1', [full.body.id]);
    assert.equal(rows[0].birth_month, '1985-07', 'the day is never stored');
});

test('a malformed or future birth month is stored as none (negative)', async () => {
    for (const bad of ['1980-13', '1899-12', '2999-01', 'March 1980', 19800301, '<script>']) {
        const res = await api('POST', '/api/persons', { name: `P ${String(bad).slice(0, 10)}`, birthMonth: bad });
        assert.equal(res.status, 201, String(bad));
        assert.equal((await person(res.body.id)).birthMonth, null, String(bad));
    }
});

test('the table refuses any other shape, whatever writes it (negative)', async () => {
    const created = await api('POST', '/api/persons', { name: 'Dee' });
    for (const bad of ['1980-3', '1980-03-01', '1980-13', 'abcd-ef', '']) {
        await assert.rejects(
            pool.query('UPDATE persons SET birth_month = $1 WHERE id = $2', [bad, created.body.id]),
            /persons_birth_month_shape/, bad);
    }
    await pool.query('UPDATE persons SET birth_month = $1 WHERE id = $2', ['1980-03', created.body.id]);
});

test('the change history records a birth month change', async () => {
    const created = await api('POST', '/api/persons', { name: 'Eve' });
    const p = await person(created.body.id);
    await api('PATCH', `/api/persons/${p.id}`, { ...p, birthMonth: '1990-05' });
    const { rows } = await pool.query(
        "SELECT before, after FROM audit_log WHERE table_name = 'persons' AND row_id = $1 AND op = 'update' ORDER BY id DESC LIMIT 1",
        [String(p.id)]);
    assert.ok(rows.length, 'an audit row for the edit');
    assert.equal(rows[0].after.birthMonth ?? rows[0].after.birth_month, '1990-05');
});

test('up() is idempotent and down() drops the column, then restores it', async () => {
    const col = async () => (await pool.query(
        "SELECT 1 FROM information_schema.columns WHERE table_name = 'persons' AND column_name = 'birth_month'")).rowCount;
    await run(up);
    assert.equal(await col(), 1);
    try {
        await run(down);
        assert.equal(await col(), 0);
        await run(down);
    } finally {
        await run(up);
        await run(up);
    }
    assert.equal(await col(), 1);
});
