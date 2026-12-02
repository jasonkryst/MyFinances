export const shorthands = undefined;

export async function up(pgm) {
    // The day a Cleared Ledger row really posted (YYYY-MM-DD); null means it
    // posted on its scheduled date. The cleared_key never changes with it.
    pgm.sql(`
        ALTER TABLE ledger_cleared_transactions ADD COLUMN IF NOT EXISTS posted_date DATE;
    `);
}

// MIGRATION SAFETY NOTE: down() drops posted_date, which permanently discards
// every recorded posted date. The Cleared entries themselves stay, so a
// rollback keeps which rows are cleared but moves them back to their scheduled
// dates in the running balance.
export async function down(pgm) {
    pgm.sql(`
        ALTER TABLE ledger_cleared_transactions DROP COLUMN IF EXISTS posted_date;
    `);
}
