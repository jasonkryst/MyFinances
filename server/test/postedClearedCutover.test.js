// Posted transactions stage 3b (#812): migration 060 removes the legacy Cleared
// rows a posted row now covers, and its down() rebuilds them.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { resetDb, createTestUser } from './helpers/testDb.js';

after(async () => { await pool.end(); });

const mig = await import('../migrations/1755600000060_remove-covered-cleared-rows.js');

async function run(fn) {
    const stmts = [];
    await fn({ sql: s => stmts.push(s) });
    for (const s of stmts) await pool.query(s);
}

let userId;
let otherId;
let accountId;
let otherAccountId;

async function account(uid) {
    return (await pool.query(
        `INSERT INTO accounts (user_id, name, type) VALUES ($1, 'Checking', 'checking') RETURNING id`, [uid]
    )).rows[0].id;
}

function post(uid, acct, { type = 'bill', sourceId = 7, date = '2026-03-31', posted = date } = {}) {
    return pool.query(
        `INSERT INTO posted_transactions (user_id, account_id, source_type, source_id, occurrence_date, posted_date, amount, name, cleared_at)
         VALUES ($1, $2, $3, $4, $5, $6, -10, 'Rent', '2026-04-01T12:00:00Z')`,
        [uid, acct, type, sourceId, date, posted]
    );
}

function legacy(uid, key, { clearedAt = '2026-04-01T12:00:00Z', postedDate = null } = {}) {
    return pool.query(
        `INSERT INTO ledger_cleared_transactions (user_id, cleared_key, cleared_at, posted_date) VALUES ($1, $2, $3, $4)`,
        [uid, key, clearedAt, postedDate]
    );
}

const keys = async (uid) => (await pool.query(
    'SELECT cleared_key FROM ledger_cleared_transactions WHERE user_id = $1 ORDER BY cleared_key', [uid]
)).rows.map(r => r.cleared_key);

beforeEach(async () => {
    await resetDb();
    userId = (await createTestUser()).id;
    otherId = (await createTestUser('other@example.com')).id;
    accountId = await account(userId);
    otherAccountId = await account(otherId);
});

test('up removes only the legacy rows a posted row covers', async () => {
    await post(userId, accountId);
    await legacy(userId, `bill|7|${accountId}|2026-03-31`); // covered
    await legacy(userId, `bill|8|${accountId}|2026-03-31`); // orphan: no posted row
    await legacy(userId, `bill|7|${accountId}|2026-04-30`); // other occurrence of the same source
    await run(mig.up);
    assert.deepEqual(await keys(userId), [`bill|7|${accountId}|2026-04-30`, `bill|8|${accountId}|2026-03-31`]);
});

test("up never touches another user's rows, even for the same key text", async () => {
    await post(userId, accountId);
    // Same key text as the covered row, but owned by the other user, who has no posted row.
    await legacy(otherId, `bill|7|${accountId}|2026-03-31`);
    await legacy(userId, `bill|7|${accountId}|2026-03-31`);
    await run(mig.up);
    assert.deepEqual(await keys(userId), []);
    assert.deepEqual(await keys(otherId), [`bill|7|${accountId}|2026-03-31`]);
});

test('a posted row without a source id covers nothing (negative)', async () => {
    await post(userId, accountId, { sourceId: null });
    await legacy(userId, `bill||${accountId}|2026-03-31`);
    await legacy(userId, `bill|null|${accountId}|2026-03-31`);
    await run(mig.up);
    assert.equal((await keys(userId)).length, 2);
});

test('down rebuilds the covered key with its cleared_at and a differing posted_date', async () => {
    await post(userId, accountId, { posted: '2026-04-02' });
    await post(userId, accountId, { sourceId: 9, date: '2026-05-31' }); // posted on its scheduled date
    await run(mig.up);
    assert.deepEqual(await keys(userId), []);
    await run(mig.down);
    const { rows } = await pool.query(
        'SELECT cleared_key, cleared_at, posted_date::text AS posted_date FROM ledger_cleared_transactions WHERE user_id = $1 ORDER BY cleared_key', [userId]);
    assert.deepEqual(rows.map(r => r.cleared_key), [`bill|7|${accountId}|2026-03-31`, `bill|9|${accountId}|2026-05-31`]);
    assert.equal(rows[0].posted_date, '2026-04-02');
    assert.equal(rows[1].posted_date, null);
    assert.equal(new Date(rows[0].cleared_at).toISOString(), '2026-04-01T12:00:00.000Z');
});

test('down leaves existing legacy rows and other users alone, and skips rows with no source id', async () => {
    await post(userId, accountId);
    await post(userId, accountId, { sourceId: null, date: '2026-06-30' });
    await post(otherId, otherAccountId, { sourceId: 3 });
    await legacy(userId, `bill|7|${accountId}|2026-03-31`, { clearedAt: '2026-01-01T00:00:00Z' }); // already there
    await legacy(userId, `bill|99|${accountId}|2026-03-31`); // orphan
    await run(mig.down);
    const mine = await pool.query(
        'SELECT cleared_key, cleared_at FROM ledger_cleared_transactions WHERE user_id = $1 ORDER BY cleared_key', [userId]);
    assert.deepEqual(mine.rows.map(r => r.cleared_key), [`bill|7|${accountId}|2026-03-31`, `bill|99|${accountId}|2026-03-31`]);
    // ON CONFLICT DO NOTHING: the pre-existing row keeps its own cleared_at.
    assert.equal(new Date(mine.rows[0].cleared_at).toISOString(), '2026-01-01T00:00:00.000Z');
    assert.deepEqual(await keys(otherId), [`bill|3|${otherAccountId}|2026-03-31`]);
});

test('up, down and up again is stable, and up twice is a no-op', async () => {
    await post(userId, accountId);
    await legacy(userId, `bill|7|${accountId}|2026-03-31`);
    await run(mig.up);
    await run(mig.up);
    assert.deepEqual(await keys(userId), []);
    await run(mig.down);
    await run(mig.down);
    assert.equal((await keys(userId)).length, 1);
    await run(mig.up);
    assert.deepEqual(await keys(userId), []);
    assert.equal((await pool.query('SELECT 1 FROM posted_transactions')).rowCount, 1);
});
