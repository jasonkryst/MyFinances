import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// #932: tags on manual transactions, recurring templates, debts and posted rows.

let server, baseUrl, cookies;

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
    cookies = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
});

async function send(method, path, body) {
    const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Cookie: cookies, 'X-CSRF-Token': cookies.match(/csrf=([^;]+)/)[1] },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
}

async function account() {
    return (await send('POST', '/api/accounts', { name: 'Checking', type: 'Checking', startingBalance: 100 })).body.id;
}

test('every tagged record type stores normalized tags and keeps them on an unrelated edit', async () => {
    const accountId = await account();
    const raw = ['  Denver   trip ', 'denver TRIP', 'work;2027', '', '<b>x</b>'];
    const want = ['Denver trip', 'work 2027', 'bx/b'];
    const made = {
        '/api/manual-transactions': { accountId, date: '2027-01-12', amount: -40, name: 'Flight', tags: raw },
        '/api/recurring-templates': { name: 'Gym', type: 'subscription', amount: 30, frequency: 'monthly', dayOfMonth: 3, accountId, tags: raw },
        '/api/debts': { name: 'Card', debtType: 'creditCard', accountBalance: 500, minimumPayment: 25, interestRate: 20, dueDate: 9, tags: raw }
    };
    for (const [path, body] of Object.entries(made)) {
        const created = await send('POST', path, body);
        assert.equal(created.status, 201, `${path} ${JSON.stringify(created.body)}`);
        assert.deepEqual(created.body.tags, want, path);
        const patched = await send('PATCH', `${path}/${created.body.id}`, { name: 'Renamed', rowVersion: created.body.rowVersion });
        assert.equal(patched.status, 200, path);
        assert.deepEqual(patched.body.tags, want, `${path}: an edit without tags keeps them`);
        const cleared = await send('PATCH', `${path}/${created.body.id}`, { tags: [], rowVersion: patched.body.rowVersion });
        assert.deepEqual(cleared.body.tags, [], `${path}: tags can be removed`);
    }
});

test('a posted row keeps its tags', async () => {
    const accountId = await account();
    const tmpl = (await send('POST', '/api/recurring-templates', { name: 'Vet', type: 'subscription', amount: 40, frequency: 'monthly', dayOfMonth: 12, accountId })).body;
    const res = await send('POST', '/api/posted-transactions', {
        accountId, sourceType: 'recurring', sourceId: tmpl.id, occurrenceDate: '2027-01-12', amount: -40, name: 'Bank row', tags: ['Vet']
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.deepEqual(res.body.tags, ['Vet']);
});

test('at most ten tags are kept, and the table refuses more', async () => {
    const accountId = await account();
    const tags = Array.from({ length: 15 }, (_, i) => `t${i}`);
    const res = await send('POST', '/api/manual-transactions', { accountId, date: '2027-01-12', amount: -1, name: 'Many', tags });
    assert.deepEqual(res.body.tags, tags.slice(0, 10));
    await assert.rejects(pool.query(`UPDATE manual_transactions SET tags = $1`, [tags]), /tags_count/);
    for (const table of ['recurring_templates', 'debts', 'posted_transactions']) {
        const { rows } = await pool.query(
            `SELECT 1 FROM pg_constraint WHERE conname = $1`, [`${table}_tags_count`]);
        assert.equal(rows.length, 1, table);
    }
});

test('import carries tags; a backup without them imports with none', async () => {
    const res = await send('POST', '/api/import', { mode: 'replace', data: {
        accounts: [{ id: 1, name: 'Checking', type: 'Checking', startingBalance: 100 }],
        manualTransactions: [
            { id: 2, accountId: 1, date: '2027-01-12', amount: -40, name: 'Tagged', tags: ['Trip'] },
            { id: 3, accountId: 1, date: '2027-01-13', amount: -10, name: 'Old' }
        ]
    } });
    assert.ok(res.status < 300, JSON.stringify(res.body));
    const rows = (await send('GET', '/api/manual-transactions')).body;
    assert.deepEqual(Object.fromEntries(rows.map(r => [r.name, r.tags])), { Tagged: ['Trip'], Old: [] });
});

test('the saved Ledger tag filter round-trips through plan settings', async () => {
    const res = await send('PATCH', '/api/plan-settings', { ledgerSettings: { tagFilter: ' Denver  trip ' } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((await send('GET', '/api/plan-settings')).body.ledgerSettings.tagFilter, 'Denver trip');
});

test('migration 079: up and down are idempotent, a rollback keeps the records, up restores the columns', async () => {
    const accountId = await account();
    await send('POST', '/api/manual-transactions', { accountId, date: '2027-01-12', amount: -40, name: 'Kept', tags: ['Trip'] });
    const mig = await import('../migrations/1755600000079_add-tags.js');
    const run = async (fn) => {
        const stmts = [];
        await fn({ sql: s => stmts.push(s) });
        for (const s of stmts) await pool.query(s);
    };
    const tagged = async () => (await pool.query(
        "SELECT table_name FROM information_schema.columns WHERE column_name = 'tags' AND table_schema = 'public' ORDER BY table_name")).rows.map(r => r.table_name);
    const all = ['debts', 'manual_transactions', 'posted_transactions', 'recurring_templates'];
    try {
        assert.deepEqual(await tagged(), all);
        await run(mig.up); // idempotent
        await run(mig.down);
        assert.deepEqual(await tagged(), []);
        await run(mig.down); // down is idempotent too
        assert.equal((await pool.query("SELECT name FROM manual_transactions")).rows[0].name, 'Kept');
    } finally {
        await run(mig.up);
    }
    assert.deepEqual(await tagged(), all);
    assert.deepEqual((await pool.query('SELECT tags FROM manual_transactions')).rows[0].tags, [], 'the rollback dropped the tags');
});
