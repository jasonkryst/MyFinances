// #911: the server runs as an unprivileged database role, not as the superuser
// the official Postgres image creates from POSTGRES_USER. A superuser can run
// `COPY ... TO PROGRAM` (a shell in the Postgres container) and read server
// files; the app role can only use the app's own tables, which it owns, so
// migrations still run as it.
//
// server/scripts/ensure-app-role.js calls ensureAppRole() at every start of the
// bundled stack, connected as the superuser: it creates the role (or brings it
// back in line), grants it the schema and hands it every object in it. The
// backups keep using the superuser. With DATABASE_URL set (a managed database)
// none of this runs.

import { createHmac } from 'node:crypto';

export const APP_ROLE = 'myfinances_app';

// The role's password comes from POSTGRES_PASSWORD, so there is no new setting
// to keep; changing POSTGRES_PASSWORD changes it at the next start. The trailing
// CR/LF is dropped as the entrypoint drops it (#656).
export function appRolePassword(postgresPassword) {
    const secret = String(postgresPassword ?? '').replace(/[\r\n]+$/, '');
    if (!secret) throw new Error('POSTGRES_PASSWORD is empty');
    return createHmac('sha256', secret).update(`${APP_ROLE}:v1`).digest('hex');
}

// The superuser URL with the app role's name and password in place.
export function appRoleUrl(adminUrl, password) {
    const url = new URL(adminUrl);
    url.username = APP_ROLE;
    url.password = password; // hex, nothing to encode
    return url.toString();
}

// Idempotent; serialized by an advisory lock so a `docker compose run server ...`
// beside the running server can't race it. `client` is a pg Client or PoolClient
// connected as a superuser (or the database owner with CREATEROLE).
export async function ensureAppRole(client, password, { schema = 'public' } = {}) {
    if (!/^[0-9a-f]{64}$/.test(password)) throw new Error('unexpected app role password shape');
    await client.query('BEGIN');
    try {
        await client.query("SELECT pg_advisory_xact_lock(hashtext('myfinances_app_role'))");
        const { rows } = await client.query('SELECT 1 FROM pg_roles WHERE rolname = $1', [APP_ROLE]);
        // The password is hex (checked above), so it is safe as a literal; DDL takes no parameters.
        const attrs = `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD '${password}'`;
        await client.query(rows.length ? `ALTER ROLE ${APP_ROLE} WITH ${attrs}` : `CREATE ROLE ${APP_ROLE} WITH ${attrs}`);

        const { rows: [{ db }] } = await client.query('SELECT current_database() AS db');
        await client.query(`GRANT CONNECT, TEMPORARY ON DATABASE "${db.replace(/"/g, '""')}" TO ${APP_ROLE}`);
        await client.query(`GRANT USAGE, CREATE ON SCHEMA ${quoteIdent(schema)} TO ${APP_ROLE}`);

        // Tables, views and partitioned/foreign tables first: a table's owned
        // sequences and indexes move with it. Then any sequence left over.
        const moved = await transferOwnership(client, schema, `c.relkind IN ('r', 'p', 'v', 'm', 'f')`, 'TABLE');
        moved.push(...await transferOwnership(client, schema,
            `c.relkind = 'S' AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype IN ('a', 'i'))`,
            'SEQUENCE'));
        await client.query('COMMIT');
        return { created: rows.length === 0, moved };
    } catch (err) {
        await client.query('ROLLBACK').catch(() => {});
        throw err;
    }
}

async function transferOwnership(client, schema, kindFilter, keyword) {
    const { rows } = await client.query(
        `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = $1 AND ${kindFilter} AND pg_get_userbyid(c.relowner) <> $2
          ORDER BY c.relname`,
        [schema, APP_ROLE]);
    for (const { relname } of rows) {
        await client.query(`ALTER ${keyword} ${quoteIdent(schema)}.${quoteIdent(relname)} OWNER TO ${APP_ROLE}`);
    }
    return rows.map(r => r.relname);
}

function quoteIdent(name) {
    return `"${String(name).replace(/"/g, '""')}"`;
}
