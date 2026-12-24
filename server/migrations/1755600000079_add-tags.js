export const shorthands = undefined;

// #932: tags on manual transactions, recurring templates, debts and posted
// rows (a cleared Ledger row). The sanitizer normalizes each tag (1 to 30
// characters, case-insensitively unique); the table keeps the count bounded.
const TABLES = ['manual_transactions', 'recurring_templates', 'debts', 'posted_transactions'];

export async function up(pgm) {
    for (const table of TABLES) {
        pgm.sql(`
            ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}';
            DO $$ BEGIN
                ALTER TABLE ${table} ADD CONSTRAINT ${table}_tags_count CHECK (cardinality(tags) <= 10);
            EXCEPTION WHEN duplicate_object THEN NULL;
            END $$;
        `);
    }
}

// MIGRATION SAFETY NOTE: a rollback drops every tag. The records themselves,
// their categories and amounts are untouched.
export async function down(pgm) {
    for (const table of TABLES) {
        pgm.sql(`
            ALTER TABLE ${table} DROP CONSTRAINT IF EXISTS ${table}_tags_count;
            ALTER TABLE ${table} DROP COLUMN IF EXISTS tags;
        `);
    }
}
