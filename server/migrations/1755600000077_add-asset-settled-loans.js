export const shorthands = undefined;

// #946: the loans a property's sale settled, each with its values before the
// sale ({ debtId, accountBalance, fixedAmount, fixedEndDate, balanceAsOf,
// archivedOn }), so Undo sale can put them back exactly. Like
// linked_debt_ids, the debt ids carry no FK: the app skips a deleted debt.
export async function up(pgm) {
    pgm.sql(`ALTER TABLE assets ADD COLUMN IF NOT EXISTS settled_loans jsonb NOT NULL DEFAULT '[]'::jsonb;`);
}

// MIGRATION SAFETY NOTE: a rollback forgets what each sale settled. Sold
// properties and their archived loans stay as they are; Undo sale can then
// only move the property back, and loans must be restored by hand.
export async function down(pgm) {
    pgm.sql(`ALTER TABLE assets DROP COLUMN IF EXISTS settled_loans;`);
}
