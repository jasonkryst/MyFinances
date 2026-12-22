/* eslint-disable camelcase */

export const shorthands = undefined;

// SEC-06: the origin (scheme and host) the owner last used the app on, set by a
// sign-in or a signed-in browser request. Password-reset links point there when
// PUBLIC_URL is not set, never at the Host header of the request that asks for
// the reset. Empty until the next sign-in or visit after the upgrade.
export async function up(pgm) {
    pgm.sql(`ALTER TABLE users ADD COLUMN IF NOT EXISTS last_origin text;`);
}

// MIGRATION SAFETY NOTE: a rollback discards the remembered origins; reset links
// then need PUBLIC_URL until the owner signs in again. No financial data is involved.
export async function down(pgm) {
    pgm.sql(`ALTER TABLE users DROP COLUMN IF EXISTS last_origin;`);
}
