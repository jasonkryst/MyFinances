// Posted transactions (#810): the table's own guarantees, independent of the route.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { resetDb, createTestUser } from './helpers/testDb.js';

after(async () => { await pool.end(); });

let userId;
let accountId;

beforeEach(async () => {
    await resetDb();
    userId = (await createTestUser()).id;
    accountId = (await pool.query(
        `INSERT INTO accounts (user_id, name, type) VALUES ($1, 'Checking', 'checking') RETURNING id`, [userId]
    )).rows[0].id;
});

function insert({ type = 'bill', sourceId = 7, date = '2026-03-31', account = accountId } = {}) {
    return pool.query(
        `INSERT INTO posted_transactions (user_id, account_id, source_type, source_id, occurrence_date, posted_date, amount, name)
         VALUES ($1, $2, $3, $4, $5, $5, -10, 'Rent') RETURNING *`,
        [userId, account, type, sourceId, date]
    );
}

test('a valid row is stored with the documented defaults', async () => {
    const { rows } = await insert();
    assert.equal(rows[0].row_version, 1);
    assert.equal(rows[0].auto_posted, false);
    assert.equal(rows[0].category, 'Other');
    assert.equal(rows[0].bank_ref, null);
    assert.equal(rows[0].transfer_group_id, null);
});

test('every listed source type is accepted and others are rejected by the CHECK', async () => {
    for (const type of ['income', 'bonus', 'debt', 'bill', 'expense', 'transfer', 'recurring', 'savings']) {
        await insert({ type, sourceId: 1 });
    }
    await assert.rejects(insert({ type: 'manual' }), /posted_transactions_source_type_check/);
    await assert.rejects(insert({ type: 'interest' }), /posted_transactions_source_type_check/);
});

test('one occurrence is one row: the same key twice violates the unique index', async () => {
    await insert();
    await assert.rejects(insert(), /posted_transactions_occurrence_key/);
    await insert({ date: '2026-04-30' });
    await insert({ sourceId: 8 });
});

test('rows without a source id are never unique-constrained', async () => {
    await insert({ sourceId: null });
    await insert({ sourceId: null });
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM posted_transactions');
    assert.equal(rows[0].n, 2);
});

test('deleting the account cascades its rows, and a source id needs no matching record', async () => {
    await insert({ sourceId: 999999 });
    await pool.query('DELETE FROM accounts WHERE id = $1', [accountId]);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM posted_transactions');
    assert.equal(rows[0].n, 0);
});

test('deleting the user cascades their rows', async () => {
    await insert();
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM posted_transactions');
    assert.equal(rows[0].n, 0);
});

test('migration 059: counterpart_account_id has no foreign key, down drops only the column, both are idempotent', async () => {
    const mig = await import('../migrations/1755600000059_add-posted-counterpart-account.js');
    const run = async (fn) => {
        const stmts = [];
        await fn({ sql: s => stmts.push(s) });
        for (const s of stmts) await pool.query(s);
    };
    const hasCol = async () => (await pool.query(
        `SELECT 1 FROM information_schema.columns WHERE table_name = 'posted_transactions' AND column_name = 'counterpart_account_id'`)).rowCount === 1;
    await insert();
    try {
        assert.equal(await hasCol(), true);
        // No foreign key: an account id that does not exist is accepted.
        await pool.query(`UPDATE posted_transactions SET counterpart_account_id = 999999`);
        await run(mig.up);
        await run(mig.down);
        assert.equal(await hasCol(), false);
        await run(mig.down);
        assert.equal((await pool.query('SELECT 1 FROM posted_transactions')).rowCount, 1);
    } finally {
        await run(mig.up);
    }
    assert.equal(await hasCol(), true);
});

test('migration: up is idempotent, down drops the table, up restores it', async () => {
    const mig = await import('../migrations/1755600000058_add-posted-transactions.js');
    // Later migrations that alter the table must be re-applied after it is recreated.
    const later = await import('../migrations/1755600000059_add-posted-counterpart-account.js');
    const cutover = await import('../migrations/1755600000060_remove-covered-cleared-rows.js');
    const tags = await import('../migrations/1755600000079_add-tags.js'); // #932
    const run = async (fn) => {
        const stmts = [];
        await fn({ sql: s => stmts.push(s) });
        for (const s of stmts) await pool.query(s);
    };
    const exists = async () => (await pool.query("SELECT to_regclass('public.posted_transactions') AS t")).rows[0].t !== null;
    try {
        await run(mig.up);
        assert.equal(await exists(), true);
        await run(mig.down);
        assert.equal(await exists(), false);
        await run(mig.down);
    } finally {
        await run(mig.up);
        await run(later.up);
        await run(cutover.up); // a no-op on the recreated empty table, but must not fail
        await run(tags.up);
    }
    assert.equal(await exists(), true);
});
