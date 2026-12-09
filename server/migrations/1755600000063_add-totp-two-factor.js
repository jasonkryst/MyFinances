export const shorthands = undefined;

// Optional TOTP second factor (#682): storage only; nothing reads it yet.
//
// - users.totp_secret_enc: the secret, AES-256-GCM encrypted under a server key
//   that is never in the database (null = no second factor). totp_enabled_at
//   says since when; totp_last_step is the newest 30-second step already
//   accepted, so one code cannot be used twice.
// - totp_enrolments: a secret issued but not yet confirmed with a code. One per
//   user; confirming or cancelling deletes it.
// - recovery_codes: single-use codes, stored as argon2 hashes.
// - totp_pending_logins: the ticket between a correct password and a correct
//   code. Its own table, so it can never be mistaken for a session. The id is
//   stored hashed, like sessions.
// Idempotent (IF NOT EXISTS), so a renumber is safe.
export async function up(pgm) {
    pgm.sql(`
        ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_secret_enc text;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_enabled_at timestamptz;
        ALTER TABLE users ADD COLUMN IF NOT EXISTS totp_last_step bigint;

        CREATE TABLE IF NOT EXISTS totp_enrolments (
            user_id bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            secret_enc text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now()
        );

        CREATE TABLE IF NOT EXISTS recovery_codes (
            id bigserial PRIMARY KEY,
            user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            code_hash text NOT NULL,
            used_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS recovery_codes_user_id ON recovery_codes (user_id);

        CREATE TABLE IF NOT EXISTS totp_pending_logins (
            id_hash text PRIMARY KEY,
            user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            attempts integer NOT NULL DEFAULT 0,
            expires_at timestamptz NOT NULL,
            meta jsonb,
            created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS totp_pending_logins_expires_at ON totp_pending_logins (expires_at);
        CREATE INDEX IF NOT EXISTS totp_pending_logins_user_id ON totp_pending_logins (user_id);
    `);
}

// MIGRATION SAFETY NOTE: down() drops the second-factor columns and the three
// tables, so every account silently falls back to password-only sign-in and all
// recovery codes are lost. A user who had turned the factor on would have to
// enrol again. Nothing else is affected.
export async function down(pgm) {
    pgm.sql(`
        DROP TABLE IF EXISTS totp_pending_logins;
        DROP TABLE IF EXISTS recovery_codes;
        DROP TABLE IF EXISTS totp_enrolments;
        ALTER TABLE users DROP COLUMN IF EXISTS totp_last_step;
        ALTER TABLE users DROP COLUMN IF EXISTS totp_enabled_at;
        ALTER TABLE users DROP COLUMN IF EXISTS totp_secret_enc;
    `);
}
