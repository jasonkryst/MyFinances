export const shorthands = undefined;

// Bank CSV import (#269): the column mapping an account's bank uses, so the
// second import from the same bank is one click. Only header names and
// formats (which column is the date, day-first or month-first, whether
// charges are positive); never a row of data. Idempotent.
export async function up(pgm) {
    pgm.sql(`
        ALTER TABLE accounts ADD COLUMN IF NOT EXISTS bank_import_profile jsonb;
    `);
}

// MIGRATION SAFETY NOTE: rolling back drops the column, so every saved bank
// column mapping is lost (the next import asks for the mapping again). No
// transaction data is affected.
export async function down(pgm) {
    pgm.sql(`
        ALTER TABLE accounts DROP COLUMN IF EXISTS bank_import_profile;
    `);
}
