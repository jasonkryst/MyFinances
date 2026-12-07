export const shorthands = undefined;

// Posted transactions (#811): the other account of a transfer leg. A recurring
// template's transfer legs are classified by isTransferLeg plus
// counterpartAccountId, so a posted row must carry the same fact or a posted
// transfer leg would be counted as income or an expense. Deliberately NOT a
// foreign key (like source_id): deleting the other account must not strip the
// flag from history. IF NOT EXISTS keeps a renumber safe.
export async function up(pgm) {
    pgm.sql(`
        ALTER TABLE posted_transactions ADD COLUMN IF NOT EXISTS counterpart_account_id bigint;
    `);
}

// MIGRATION SAFETY NOTE: down() drops counterpart_account_id, which permanently
// discards the pairing of every posted transfer leg. The rows themselves stay,
// so a rollback keeps the amounts but a recurring transfer leg would then read
// as an ordinary income or expense until the row is posted again.
export async function down(pgm) {
    pgm.sql(`
        ALTER TABLE posted_transactions DROP COLUMN IF EXISTS counterpart_account_id;
    `);
}
