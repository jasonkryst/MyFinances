import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { pool } from '../src/db.js';
import { APP_ROLE, appRolePassword, appRoleUrl, ensureAppRole } from '../src/dbAppRole.js';

// #911: the bundled stack runs the server as myfinances_app, not the superuser.
// These run ensureAppRole() against a scratch schema (the test database's own
// tables stay with the test user), then connect as the role to prove what it
// can and cannot do.

const SCHEMA = 'approle_test';
const PASSWORD = appRolePassword('test-postgres-password');

async function asAdmin(fn) {
    const client = await pool.connect();
    try { return await fn(client); } finally { client.release(); }
}

async function asApp(fn, password = PASSWORD) {
    const client = new pg.Client({ connectionString: appRoleUrl(process.env.DATABASE_URL, password) });
    await client.connect();
    try { return await fn(client); } finally { await client.end(); }
}

async function denied(client, sql) {
    await assert.rejects(client.query(sql), (err) => err.code === '42501', `expected permission denied: ${sql}`);
}

before(async () => {
    await asAdmin(async (c) => {
        await c.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
        await c.query(`CREATE SCHEMA ${SCHEMA}`);
        await c.query(`CREATE TABLE ${SCHEMA}.things (id serial PRIMARY KEY, name text)`);
        await c.query(`CREATE SEQUENCE ${SCHEMA}.loose_seq`);
        await c.query(`CREATE TABLE ${SCHEMA}.pgmigrations (id serial PRIMARY KEY, name text)`);
    });
});

after(async () => {
    await asAdmin(async (c) => {
        await c.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
        const { rows } = await c.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [APP_ROLE]);
        if (rows.length) {
            await c.query(`DROP OWNED BY ${APP_ROLE}`);
            await c.query(`DROP ROLE ${APP_ROLE}`);
        }
    });
    await pool.end();
});

test('the password is derived from POSTGRES_PASSWORD, stable, and ignores a trailing CR/LF', () => {
    assert.match(PASSWORD, /^[0-9a-f]{64}$/);
    assert.equal(appRolePassword('test-postgres-password\r\n'), PASSWORD);
    assert.notEqual(appRolePassword('another'), PASSWORD);
    assert.throws(() => appRolePassword(''), /empty/);
    assert.throws(() => appRolePassword(undefined), /empty/);
});

test('appRoleUrl swaps in the role and keeps host, port, database and options', () => {
    const url = appRoleUrl('postgres://myfinances:s%40cret@postgres:5432/myfinances?sslmode=disable', PASSWORD);
    const u = new URL(url);
    assert.equal(u.username, APP_ROLE);
    assert.equal(u.password, PASSWORD);
    assert.equal(u.host, 'postgres:5432');
    assert.equal(u.pathname, '/myfinances');
    assert.equal(u.searchParams.get('sslmode'), 'disable');
    assert.ok(!url.includes('s%40cret'));
});

test('creates an unprivileged role that owns every table and sequence in the schema', async () => {
    const result = await asAdmin(c => ensureAppRole(c, PASSWORD, { schema: SCHEMA }));
    assert.deepEqual(result.moved.sort(), ['loose_seq', 'pgmigrations', 'things'].sort());

    const { rows: [role] } = await pool.query(
        'SELECT rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls, rolcanlogin FROM pg_roles WHERE rolname = $1',
        [APP_ROLE]);
    assert.deepEqual(role, {
        rolsuper: false, rolcreatedb: false, rolcreaterole: false,
        rolreplication: false, rolbypassrls: false, rolcanlogin: true
    });

    const { rows } = await pool.query(
        `SELECT c.relname, pg_get_userbyid(c.relowner) AS owner FROM pg_class c
           JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND c.relkind IN ('r', 'S')`,
        [SCHEMA]);
    assert.ok(rows.length >= 4, 'tables plus their sequences');
    for (const r of rows) assert.equal(r.owner, APP_ROLE, `${r.relname} is owned by ${r.owner}`);
});

test('a second run changes nothing, and a new POSTGRES_PASSWORD takes effect', async () => {
    const again = await asAdmin(c => ensureAppRole(c, PASSWORD, { schema: SCHEMA }));
    assert.deepEqual(again, { created: false, moved: [] });

    // The test database trusts local connections, so compare the stored verifier.
    const verifier = async () => (await pool.query(
        'SELECT rolpassword FROM pg_authid WHERE rolname = $1', [APP_ROLE])).rows[0].rolpassword;
    const before = await verifier();
    assert.match(before, /^SCRAM-SHA-256\$/);
    await asAdmin(c => ensureAppRole(c, appRolePassword('rotated-password'), { schema: SCHEMA }));
    const rotated = await verifier();
    assert.notEqual(rotated, before, 'a new POSTGRES_PASSWORD sets a new role password');
    await asAdmin(c => ensureAppRole(c, PASSWORD, { schema: SCHEMA }));
    assert.notEqual(await verifier(), rotated);
});

test('the app role can do what the app and its migrations need', async () => {
    await asApp(async (c) => {
        await c.query(`INSERT INTO ${SCHEMA}.things (name) VALUES ('a')`);
        assert.equal((await c.query(`SELECT count(*)::int AS n FROM ${SCHEMA}.things`)).rows[0].n, 1);
        await c.query(`ALTER TABLE ${SCHEMA}.things ADD COLUMN IF NOT EXISTS extra text`);
        await c.query(`CREATE TABLE ${SCHEMA}.made_by_a_migration (id int)`);
        await c.query(`CREATE INDEX ON ${SCHEMA}.things (name)`);
        await c.query(`DROP TABLE ${SCHEMA}.made_by_a_migration`);
    });
});

test('the app role cannot run programs, read server files or make roles', async () => {
    await asApp(async (c) => {
        await denied(c, "COPY (SELECT 1) TO PROGRAM 'id'");
        await denied(c, "SELECT pg_read_file('/etc/passwd')");
        await denied(c, 'CREATE ROLE sneaky');
        await denied(c, 'CREATE DATABASE sneaky');
        await denied(c, 'ALTER SYSTEM SET log_statement = none');
    });
});

test('a table another role made is handed over at the next run', async () => {
    await pool.query(`CREATE TABLE ${SCHEMA}.restored_from_old_dump (id int)`);
    const { moved } = await asAdmin(c => ensureAppRole(c, PASSWORD, { schema: SCHEMA }));
    assert.deepEqual(moved, ['restored_from_old_dump']);
    await asApp(c => c.query(`INSERT INTO ${SCHEMA}.restored_from_old_dump VALUES (1)`));
});
