// The second factor's storage (#682): the tables' own guarantees, independent of any route.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { resetDb, createTestUser } from './helpers/testDb.js';

after(async () => { await pool.end(); });

let userId;

beforeEach(async () => {
    await resetDb();
    userId = (await createTestUser()).id;
});

const count = async table => Number((await pool.query(`SELECT count(*) FROM ${table}`)).rows[0].count);

test('a user starts with no second factor', async () => {
    const { rows } = await pool.query('SELECT totp_secret_enc, totp_enabled_at, totp_last_step FROM users WHERE id = $1', [userId]);
    assert.deepEqual(rows[0], { totp_secret_enc: null, totp_enabled_at: null, totp_last_step: null });
});

test('there is one pending enrolment per user, and a second replaces nothing silently (negative)', async () => {
    await pool.query(`INSERT INTO totp_enrolments (user_id, secret_enc) VALUES ($1, 'v1.a.b.c')`, [userId]);
    await assert.rejects(
        pool.query(`INSERT INTO totp_enrolments (user_id, secret_enc) VALUES ($1, 'v1.d.e.f')`, [userId]),
        /duplicate key|unique/i
    );
    assert.equal(await count('totp_enrolments'), 1);
});

test('an enrolment needs a secret and an existing user (negative)', async () => {
    await assert.rejects(pool.query('INSERT INTO totp_enrolments (user_id) VALUES ($1)', [userId]), /null value|not-null/i);
    await assert.rejects(pool.query(`INSERT INTO totp_enrolments (user_id, secret_enc) VALUES (999999, 'x')`), /foreign key/i);
});

test('recovery codes start unused and are many per user', async () => {
    for (let i = 0; i < 10; i++) await pool.query(`INSERT INTO recovery_codes (user_id, code_hash) VALUES ($1, $2)`, [userId, `hash${i}`]);
    const { rows } = await pool.query('SELECT used_at FROM recovery_codes WHERE user_id = $1', [userId]);
    assert.equal(rows.length, 10);
    assert.ok(rows.every(r => r.used_at === null));
});

test('a pending login holds its attempts and expiry, and the id is unique (negative)', async () => {
    await pool.query(`INSERT INTO totp_pending_logins (id_hash, user_id, expires_at) VALUES ('abc', $1, now() + interval '5 minutes')`, [userId]);
    const { rows } = await pool.query(`SELECT attempts, meta FROM totp_pending_logins WHERE id_hash = 'abc'`);
    assert.equal(rows[0].attempts, 0);
    assert.equal(rows[0].meta, null);
    await assert.rejects(
        pool.query(`INSERT INTO totp_pending_logins (id_hash, user_id, expires_at) VALUES ('abc', $1, now())`, [userId]),
        /duplicate key|unique/i
    );
});

test('deleting the user removes every second-factor row with it', async () => {
    await pool.query(`INSERT INTO totp_enrolments (user_id, secret_enc) VALUES ($1, 'x')`, [userId]);
    await pool.query(`INSERT INTO recovery_codes (user_id, code_hash) VALUES ($1, 'h')`, [userId]);
    await pool.query(`INSERT INTO totp_pending_logins (id_hash, user_id, expires_at) VALUES ('t', $1, now())`, [userId]);
    await pool.query('DELETE FROM users WHERE id = $1', [userId]);
    for (const table of ['totp_enrolments', 'recovery_codes', 'totp_pending_logins']) assert.equal(await count(table), 0, table);
});

test('migrating down and up again is clean, and both directions are idempotent', async () => {
    const mig = await import('../migrations/1755600000063_add-totp-two-factor.js');
    const run = async fn => {
        const stmts = [];
        await fn({ sql: text => stmts.push(text) });
        for (const text of stmts) await pool.query(text);
    };
    const has = async () => (await pool.query(
        `SELECT to_regclass('totp_enrolments') AS e, to_regclass('recovery_codes') AS r, to_regclass('totp_pending_logins') AS p,
                (SELECT count(*) FROM information_schema.columns WHERE table_name = 'users' AND column_name LIKE 'totp_%') AS c`)).rows[0];
    try {
        await run(mig.up); // idempotent
        let now = await has();
        assert.ok(now.e && now.r && now.p);
        assert.equal(Number(now.c), 3);
        await run(mig.down);
        now = await has();
        assert.deepEqual([now.e, now.r, now.p, Number(now.c)], [null, null, null, 0]);
        await run(mig.down); // down is idempotent too
    } finally {
        await run(mig.up);
        await resetDb();
    }
});
