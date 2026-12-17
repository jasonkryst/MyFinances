export const shorthands = undefined;

// #897: the app versions that have started on this database, newest last. The
// pre-update backup compares the last one with its own version, and every backup
// is named after it.
export async function up(pgm) {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS app_versions (
            id serial PRIMARY KEY,
            version text NOT NULL,
            started_at timestamptz NOT NULL DEFAULT now()
        );
    `);
}

// MIGRATION SAFETY NOTE: a rollback discards the version history; the next backup
// is labelled "unknown". No financial data is involved.
export async function down(pgm) {
    pgm.sql(`DROP TABLE IF EXISTS app_versions;`);
}
