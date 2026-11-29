export const shorthands = undefined;

export async function up(pgm) {
    // Account owners, shaped like debts: person_ids (empty = unassigned) and a
    // nullable { "<personId>": fraction } split (NULL = equal share).
    pgm.sql(`
        ALTER TABLE accounts ADD COLUMN IF NOT EXISTS person_ids INTEGER[] NOT NULL DEFAULT '{}';
        ALTER TABLE accounts ADD COLUMN IF NOT EXISTS ownership_split jsonb;
        CREATE INDEX IF NOT EXISTS idx_accounts_person_ids ON accounts USING GIN (person_ids);

        -- The 401(k) an income's contribution goes to (the link lives on the income).
        ALTER TABLE incomes ADD COLUMN IF NOT EXISTS retirement_account_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL;
        CREATE INDEX IF NOT EXISTS idx_incomes_retirement_account_id ON incomes(retirement_account_id);
    `);
}

// MIGRATION SAFETY NOTE: down() drops the columns, which permanently discards
// every account's saved owners and custom ownership split and every income's
// link to a retirement account. Accounts and incomes themselves are untouched;
// the frontend works without these fields (accounts unassigned, no link).
export async function down(pgm) {
    pgm.sql(`
        DROP INDEX IF EXISTS idx_incomes_retirement_account_id;
        ALTER TABLE incomes DROP COLUMN IF EXISTS retirement_account_id;
        DROP INDEX IF EXISTS idx_accounts_person_ids;
        ALTER TABLE accounts DROP COLUMN IF EXISTS ownership_split;
        ALTER TABLE accounts DROP COLUMN IF EXISTS person_ids;
    `);
}
