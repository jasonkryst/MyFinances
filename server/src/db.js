import pg from 'pg';

import { buildConnectionConfig } from './dbConfig.js';

const { Pool } = pg;

// node-postgres defaults to returning `numeric` as a string (to avoid
// float precision loss) and `date`/`timestamptz` as parsed JS Date objects
// (which shift with local timezone and don't round-trip through
// sanitizeDateISO()'s plain "YYYY-MM-DD" string check). Every resource
// here works with plain JSON, so return these as the raw wire text
// instead -- sanitize() functions already do their own numeric/date
// coercion on the way in.
pg.types.setTypeParser(20, val => (val === null ? null : parseInt(val, 10))); // bigint/bigserial
pg.types.setTypeParser(1700, val => (val === null ? null : parseFloat(val))); // numeric
pg.types.setTypeParser(1082, val => val); // date
pg.types.setTypeParser(1184, val => val); // timestamptz

if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL environment variable is required');
}

// One connection config for the pool, the start-up migrations and the scripts
// (see dbConfig.js for the TLS rule, #96).
export const connectionConfig = buildConnectionConfig(process.env.DATABASE_URL);

export const pool = new Pool({
    ...connectionConfig,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
    // Sent as `SET statement_timeout` on every new connection -- caps a
    // runaway/blocked query instead of holding a pool connection
    // indefinitely (docs/audit/database/DATABASE_AUDIT_2026-09-02.md M2).
    statement_timeout: 30000,
});

export function query(text, params) {
    return pool.query(text, params);
}
