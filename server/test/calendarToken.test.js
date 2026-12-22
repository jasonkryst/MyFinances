import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';
import { up as hashCalendarTokens } from '../migrations/1755600000073_hash-calendar-tokens.js';

// #913: the calendar feed token is stored only as its SHA-256, like sessions and
// API tokens. POST returns the raw token once; GET only says a link exists.

let server, baseUrl;
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

before(() => {
    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server.close();
    await pool.end();
});

beforeEach(() => resetDb());

async function signIn() {
    const user = await createTestUser();
    const res = await loginTestUser(baseUrl, user.email, user.password);
    const cookies = res.headers.getSetCookie().map(c => c.split(';')[0]);
    const csrf = cookies.find(c => c.startsWith('csrf=')).slice('csrf='.length);
    return { user, headers: { Cookie: cookies.join('; '), 'X-CSRF-Token': csrf } };
}

const createToken = async (me) => (await fetch(`${baseUrl}/api/calendar/token`, { method: 'POST', headers: me.headers })).json();
const tokenStatus = async (me) => (await fetch(`${baseUrl}/api/calendar/token`, { headers: me.headers })).json();
const feed = (token) => fetch(`${baseUrl}/calendar.ics?token=${token}`);

test('GET reports no link before one is created', async () => {
    const me = await signIn();
    assert.deepEqual(await tokenStatus(me), { active: false, token: null });
});

test('POST returns the token once; only its hash is stored and GET never returns it', async () => {
    const me = await signIn();
    const created = await createToken(me);
    assert.match(created.token, /^[0-9a-f]{32}$/);
    assert.equal(created.active, true);

    const { rows } = await pool.query(
        'SELECT calendar_token, calendar_token_hash FROM plan_settings WHERE user_id = $1', [me.user.id]);
    assert.equal(rows[0].calendar_token, null, 'no plaintext token in the database');
    assert.equal(rows[0].calendar_token_hash, sha256(created.token));

    assert.deepEqual(await tokenStatus(me), { active: true, token: null });

    const res = await feed(created.token);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /BEGIN:VCALENDAR/);
});

test('the stored hash itself does not open the feed', async () => {
    const me = await signIn();
    const { token } = await createToken(me);
    const res = await feed(sha256(token).slice(0, 32));
    assert.equal(res.status, 401);
    await res.arrayBuffer();
});

test('a new token stops the old link working', async () => {
    const me = await signIn();
    const first = await createToken(me);
    const second = await createToken(me);
    const oldRes = await feed(first.token);
    assert.equal(oldRes.status, 401);
    await oldRes.arrayBuffer();
    const newRes = await feed(second.token);
    assert.equal(newRes.status, 200);
    await newRes.arrayBuffer();
});

test('migration 073 hashes an existing plaintext token, so the subscription keeps working', async () => {
    const me = await signIn();
    const legacy = 'abcdef0123456789abcdef0123456789';
    await pool.query(
        `INSERT INTO plan_settings (user_id, calendar_token, calendar_token_hash) VALUES ($1, $2, NULL)
         ON CONFLICT (user_id) DO UPDATE SET calendar_token = $2, calendar_token_hash = NULL`,
        [me.user.id, legacy]);

    // Run the migration's own SQL again (it is idempotent) against this row.
    const statements = [];
    await hashCalendarTokens({ sql: (s) => statements.push(s) });
    for (const sql of statements) await pool.query(sql);

    const { rows } = await pool.query(
        'SELECT calendar_token, calendar_token_hash FROM plan_settings WHERE user_id = $1', [me.user.id]);
    assert.equal(rows[0].calendar_token, null);
    assert.equal(rows[0].calendar_token_hash, sha256(legacy));
    assert.deepEqual(await tokenStatus(me), { active: true, token: null });
    const res = await feed(legacy);
    assert.equal(res.status, 200);
    await res.arrayBuffer();
});
