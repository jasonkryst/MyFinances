export const shorthands = undefined;

// #873: the day of the month a card's statement closes (null: not entered).
// Existing debts get null and look exactly as before. Idempotent.
export async function up(pgm) {
    pgm.sql(`ALTER TABLE debts ADD COLUMN IF NOT EXISTS statement_day integer;`);
    pgm.sql(`
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = 'debts_statement_day_check' AND conrelid = 'debts'::regclass
            ) THEN
                ALTER TABLE debts
                    ADD CONSTRAINT debts_statement_day_check
                    CHECK (statement_day IS NULL OR statement_day BETWEEN 1 AND 31);
            END IF;
        END $$;
    `);
}

// MIGRATION SAFETY NOTE: a rollback discards every closing day entered. No
// balance, payment or projection depends on it.
export async function down(pgm) {
    pgm.sql(`ALTER TABLE debts DROP CONSTRAINT IF EXISTS debts_statement_day_check;`);
    pgm.sql(`ALTER TABLE debts DROP COLUMN IF EXISTS statement_day;`);
}
