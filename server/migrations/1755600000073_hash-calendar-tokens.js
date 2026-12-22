/* eslint-disable camelcase */

export const shorthands = undefined;

// #913: the calendar feed token is stored as its SHA-256 (hex), like sessions,
// API tokens and reset tokens, so a database dump or backup can no longer be
// used to read anyone's feed. Existing tokens are hashed in place, so every
// current calendar subscription keeps working; the plaintext column is emptied
// (and left in place, unused, so an older image rolled back reads "no token").
export async function up(pgm) {
    pgm.sql(`
        ALTER TABLE plan_settings ADD COLUMN IF NOT EXISTS calendar_token_hash text;
        UPDATE plan_settings
           SET calendar_token_hash = encode(sha256(convert_to(calendar_token, 'UTF8')), 'hex'),
               calendar_token = NULL
         WHERE calendar_token IS NOT NULL;
        CREATE UNIQUE INDEX IF NOT EXISTS plan_settings_calendar_token_hash_key
            ON plan_settings (calendar_token_hash) WHERE calendar_token_hash IS NOT NULL;
    `);
}

// MIGRATION SAFETY NOTE: a hash cannot be turned back into the token, so a
// rollback ends every calendar subscription: each user regenerates the link
// from the Calendar Feed dialog. No financial data is involved.
export async function down(pgm) {
    pgm.sql(`
        DROP INDEX IF EXISTS plan_settings_calendar_token_hash_key;
        ALTER TABLE plan_settings DROP COLUMN IF EXISTS calendar_token_hash;
    `);
}
