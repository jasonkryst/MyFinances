import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';
import { TAG_RENAME_RATE_LIMIT } from '../src/routes/tags.js';

// #932: POST /api/tags/rename renames or merges a tag on every tagged record,
// in one transaction, through each route's own patchRecord (audit row, row version).

let server, baseUrl;

before(() => {
    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server.close();
    await pool.end();
});

beforeEach(async () => { await resetDb(); });

async function signIn(email) {
    const user = email ? await createTestUser(email) : await createTestUser();
    const res = await loginTestUser(baseUrl, user.email, user.password);
    const cookies = res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    const send = async (method, path, body) => {
        const r = await fetch(`${baseUrl}${path}`, {
            method,
            headers: { 'Content-Type': 'application/json', Cookie: cookies, 'X-CSRF-Token': cookies.match(/csrf=([^;]+)/)[1] },
            body: body === undefined ? undefined : JSON.stringify(body)
        });
        const text = await r.text();
        return { status: r.status, body: text ? JSON.parse(text) : null };
    };
    return { user, send };
}

async function seed(send) {
    const accountId = (await send('POST', '/api/accounts', { name: 'Checking', type: 'Checking', startingBalance: 100 })).body.id;
    const flight = (await send('POST', '/api/manual-transactions', { accountId, date: '2027-01-12', amount: -40, name: 'Flight', tags: ['Travel', 'work'] })).body;
    const hotel = (await send('POST', '/api/manual-transactions', { accountId, date: '2027-01-13', amount: -90, name: 'Hotel', tags: ['travel', 'Trip'] })).body;
    const gym = (await send('POST', '/api/recurring-templates', { name: 'Gym', type: 'subscription', amount: 30, frequency: 'monthly', dayOfMonth: 3, accountId, tags: ['Health'] })).body;
    const card = (await send('POST', '/api/debts', { name: 'Card', debtType: 'creditCard', accountBalance: 500, minimumPayment: 25, interestRate: 20, dueDate: 9, tags: ['TRAVEL'] })).body;
    const posted = (await send('POST', '/api/posted-transactions', {
        accountId, sourceType: 'recurring', sourceId: gym.id, occurrenceDate: '2027-01-03', amount: -30, name: 'Gym', tags: ['travel']
    })).body;
    return { accountId, flight, hotel, gym, card, posted };
}

const tagsOf = async (table, id) => (await pool.query(`SELECT tags FROM ${table} WHERE id = $1`, [id])).rows[0].tags;

test('a rename changes every record that holds the tag, in any case, and nothing else', async () => {
    const { send } = await signIn();
    const s = await seed(send);
    const res = await send('POST', '/api/tags/rename', { from: 'travel', to: 'Denver trip' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body, {
        from: 'travel', to: 'Denver trip', skipped: 0,
        updated: { manualTransactions: 2, recurringTemplates: 0, debts: 1, postedTransactions: 1 }
    });
    assert.deepEqual(await tagsOf('manual_transactions', s.flight.id), ['Denver trip', 'work']);
    assert.deepEqual(await tagsOf('manual_transactions', s.hotel.id), ['Denver trip', 'Trip']);
    assert.deepEqual(await tagsOf('debts', s.card.id), ['Denver trip']);
    assert.deepEqual(await tagsOf('posted_transactions', s.posted.id), ['Denver trip']);
    assert.deepEqual(await tagsOf('recurring_templates', s.gym.id), ['Health'], 'a record without the tag is untouched');
});

test('merging into an existing tag leaves one tag on the record', async () => {
    const { send } = await signIn();
    const s = await seed(send);
    const res = await send('POST', '/api/tags/rename', { from: 'Trip', to: 'TRAVEL' });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.updated, { manualTransactions: 1, recurringTemplates: 0, debts: 0, postedTransactions: 0 });
    assert.deepEqual(await tagsOf('manual_transactions', s.hotel.id), ['TRAVEL']);
});

test('each changed record gets an audit row and a new row version', async () => {
    const { user, send } = await signIn();
    const s = await seed(send);
    await send('POST', '/api/tags/rename', { from: 'work', to: 'Job' });
    const audit = await pool.query(
        "SELECT table_name, row_id, before->'tags' AS before, after->'tags' AS after FROM audit_log WHERE user_id = $1 AND op = 'update'",
        [user.id]);
    assert.deepEqual(audit.rows.map(r => [r.table_name, r.row_id, r.before, r.after]),
        [['manual_transactions', String(s.flight.id), ['Travel', 'work'], ['Travel', 'Job']]]);
    const { rows } = await pool.query('SELECT row_version FROM manual_transactions WHERE id = $1', [s.flight.id]);
    assert.equal(rows[0].row_version, s.flight.rowVersion + 1);
    // The browser's stale copy now conflicts instead of undoing the rename.
    const stale = await send('PATCH', `/api/manual-transactions/${s.flight.id}`, { name: 'Flight 2', rowVersion: s.flight.rowVersion });
    assert.equal(stale.status, 409);
});

test("another user's records are never touched", async () => {
    const a = await signIn('a@example.com');
    const b = await signIn('b@example.com');
    const sa = await seed(a.send);
    await seed(b.send);
    const res = await b.send('POST', '/api/tags/rename', { from: 'travel', to: 'X' });
    assert.equal(res.status, 200);
    assert.deepEqual(await tagsOf('manual_transactions', sa.flight.id), ['Travel', 'work']);
    assert.deepEqual(await tagsOf('debts', sa.card.id), ['TRAVEL']);
});

test('a record that fails its own checks is skipped and the rest still change', async () => {
    const { send } = await signIn();
    const s = await seed(send);
    // A legacy row the sanitizer would now refuse (a manual transaction needs a non-zero amount).
    await pool.query('UPDATE manual_transactions SET amount = 0 WHERE id = $1', [s.flight.id]);
    const res = await send('POST', '/api/tags/rename', { from: 'travel', to: 'Trips' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.skipped, 1);
    assert.deepEqual(await tagsOf('manual_transactions', s.flight.id), ['Travel', 'work']);
    assert.deepEqual(await tagsOf('manual_transactions', s.hotel.id), ['Trips', 'Trip']);
    assert.deepEqual(await tagsOf('debts', s.card.id), ['Trips']);
});

test('an empty or missing name is a 400 and changes nothing', async () => {
    const { send } = await signIn();
    const s = await seed(send);
    for (const body of [{}, { from: 'travel' }, { from: 'travel', to: ' ;; ' }, { from: '', to: 'x' }, ['travel', 'x']]) {
        const res = await send('POST', '/api/tags/rename', body);
        assert.equal(res.status, 400, JSON.stringify(body));
        assert.equal(res.body.error.code, 'VALIDATION_FAILED');
    }
    assert.deepEqual(await tagsOf('manual_transactions', s.flight.id), ['Travel', 'work']);
});

test('a tag nobody holds changes nothing', async () => {
    const { send } = await signIn();
    await seed(send);
    const res = await send('POST', '/api/tags/rename', { from: 'nope', to: 'x' });
    assert.deepEqual(res.body.updated, { manualTransactions: 0, recurringTemplates: 0, debts: 0, postedTransactions: 0 });
});

// Last in the file: the limiter's budget is per user id and outlives resetDb.
test('renames are rate-limited per user', async () => {
    const { send } = await signIn();
    const statuses = [];
    for (let i = 0; i <= TAG_RENAME_RATE_LIMIT.max; i++) {
        statuses.push((await send('POST', '/api/tags/rename', { from: 'nope', to: 'x' })).status);
    }
    assert.ok(statuses.includes(429), statuses.join(','));
    const limited = await send('POST', '/api/tags/rename', { from: 'nope', to: 'x' });
    assert.equal(limited.status, 429);
    assert.equal(limited.body.error.code, 'RATE_LIMITED');
});
