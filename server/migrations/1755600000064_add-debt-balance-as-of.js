export const shorthands = undefined;

// #851: debts.balance_as_of, the day a 401(k) loan's stored balance is accurate
// as of. Set when the balance is entered (add form, Update Balance, edits) and
// by the daily retirement-loan-sync job; every payday after it deducts from
// that balance, so an extra payment carries forward. Null for other debts and
// for a loan entered before this column (the original schedule applies until
// the first sync stamps it). Idempotent (IF NOT EXISTS), so a renumber is safe.
export async function up(pgm) {
    pgm.sql(`ALTER TABLE debts ADD COLUMN IF NOT EXISTS balance_as_of DATE;`);
}

// MIGRATION SAFETY NOTE: a rollback drops each loan's balance date. Balances are
// kept; loans then follow their original payroll schedule again (an extra
// payment is still reflected in the balance, but its earlier payoff date is
// no longer shown and the sync waits for the schedule to catch up).
export async function down(pgm) {
    pgm.sql(`ALTER TABLE debts DROP COLUMN IF EXISTS balance_as_of;`);
}
