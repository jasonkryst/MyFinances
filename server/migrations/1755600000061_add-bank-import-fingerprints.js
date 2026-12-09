export const shorthands = undefined;

// Bank CSV import (#269, #814): one keyed hash per imported bank row, so
// importing the same statement again skips what it already brought in. The
// hash is an HMAC under a server secret of the account, date, amount and a
// digest of the description, so this table holds no amount, date or text, and a
// copy of the database alone cannot be turned back into merchant names.
// `target_id` points at the posted or manual row the import created, with no
// foreign key (the row may be un-posted or deleted later; the fingerprint must
// keep the bank row from coming back). Deleting the account or the user deletes
// its fingerprints. IF NOT EXISTS keeps a renumber safe.
export async function up(pgm) {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS bank_import_fingerprints (
            id bigserial PRIMARY KEY,
            user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            account_id bigint NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            fingerprint text NOT NULL,
            outcome text NOT NULL CHECK (outcome IN ('posted', 'manual', 'dismissed')),
            target_id bigint,
            imported_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE UNIQUE INDEX IF NOT EXISTS bank_import_fingerprints_unique
            ON bank_import_fingerprints (user_id, account_id, fingerprint);
    `);
}

// MIGRATION SAFETY NOTE: down() drops the table, which permanently forgets
// every bank row ever imported. Posted and manual transactions the import
// created stay, but re-importing the same statement afterwards would create
// them again (matched rows would find their occurrence already posted and
// import as new manual transactions).
export async function down(pgm) {
    pgm.sql(`
        DROP TABLE IF EXISTS bank_import_fingerprints;
    `);
}
