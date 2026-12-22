/* eslint-disable camelcase */

export const shorthands = undefined;

// #915: a browser that has signed in to an account before carries a long-lived
// random cookie; only its SHA-256 is stored here. Sign-in from that browser is
// not held up by the per-account lock (the per-address limit still applies),
// so someone who knows the owner's email can't keep the owner out.
export async function up(pgm) {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS trusted_devices (
            id text PRIMARY KEY,
            user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            created_at timestamptz NOT NULL DEFAULT now(),
            last_used_at timestamptz NOT NULL DEFAULT now(),
            expires_at timestamptz NOT NULL
        );
        CREATE INDEX IF NOT EXISTS trusted_devices_user_id_idx ON trusted_devices (user_id);
        CREATE INDEX IF NOT EXISTS trusted_devices_expires_at_idx ON trusted_devices (expires_at);
    `);
}

// MIGRATION SAFETY NOTE: a rollback forgets every trusted browser; each is
// trusted again at its next successful sign-in. No financial data is involved.
export async function down(pgm) {
    pgm.sql('DROP TABLE IF EXISTS trusted_devices;');
}
