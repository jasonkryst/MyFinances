export const shorthands = undefined;

// #759: per-account failed sign-in counter, so brute-force protection survives
// a restart and covers an account attacked from many addresses. email_key is a
// SHA-256 of the normalized email (see auth/loginThrottle.js), so the table
// holds no addresses, and an unknown address is throttled like a real one
// (a different answer would reveal which accounts exist). locked_until is set
// from the 5th consecutive failure on and doubles up to a cap; a success clears
// the row, and the hourly prune job deletes idle ones.
//
// MIGRATION SAFETY NOTE: down() drops the table, forgetting every running
// throttle (nobody is locked out afterwards). No account data is touched.
export async function up(pgm) {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS login_throttle (
            email_key text PRIMARY KEY,
            failed_count integer NOT NULL DEFAULT 0 CHECK (failed_count >= 0),
            last_failed_at timestamptz NOT NULL DEFAULT now(),
            locked_until timestamptz
        );
        CREATE INDEX IF NOT EXISTS login_throttle_last_failed_at_idx ON login_throttle (last_failed_at);
    `);
}

export async function down(pgm) {
    pgm.sql('DROP TABLE IF EXISTS login_throttle');
}
