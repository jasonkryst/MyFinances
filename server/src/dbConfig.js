// How the server connects to Postgres (#96). Pure, so it can be tested without
// a database. The pool, the startup migration runner and the scripts all use
// this one config, so they cannot disagree about TLS.

// TLS is skipped only for the hosts this app's own deployment paths produce:
// `postgres` (the compose service name, set by docker-entrypoint.sh) and the
// loopback addresses used for bare-Node development (server/README.md). Any
// other host, such as a managed provider (Neon, Supabase, RDS, ...), is
// reached over TLS with full certificate validation. A provider that signs
// with its own CA (RDS, Azure, ...) is trusted by pointing NODE_EXTRA_CA_CERTS
// at the CA file (DEPLOYMENT.md, "Managed PostgreSQL"), not by turning
// validation off.
//
// An explicit `sslmode` in DATABASE_URL still wins, because the driver reads
// it after this config: `require` and `verify-full` change nothing,
// `no-verify` and `disable` weaken the connection and are the operator's
// choice to make (and are not recommended).
export const LOCAL_DB_HOSTS = new Set(['postgres', 'localhost', '127.0.0.1', '::1', '[::1]']);

// The host of a DATABASE_URL. Throws on a URL that is not one, so a typo stops
// the server at start-up instead of failing on the first query.
export function databaseHost(databaseUrl) {
    return new URL(databaseUrl).hostname;
}

export function sslFor(databaseUrl) {
    return !LOCAL_DB_HOSTS.has(databaseHost(databaseUrl));
}

// The `pg` connection settings (also accepted by node-pg-migrate's `databaseUrl`).
export function buildConnectionConfig(databaseUrl) {
    return { connectionString: databaseUrl, ssl: sslFor(databaseUrl) };
}
