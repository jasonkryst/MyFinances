export const shorthands = undefined;

// #874: a card's latest statement, the balance and the closing date it belongs
// to (null: none entered). Existing debts get null and look exactly as before.
// Idempotent.
export async function up(pgm) {
    pgm.sql(`ALTER TABLE debts ADD COLUMN IF NOT EXISTS statement_balance numeric;`);
    pgm.sql(`ALTER TABLE debts ADD COLUMN IF NOT EXISTS statement_closed_on date;`);
    pgm.sql(`
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = 'debts_statement_balance_check' AND conrelid = 'debts'::regclass
            ) THEN
                ALTER TABLE debts
                    ADD CONSTRAINT debts_statement_balance_check
                    CHECK (statement_balance IS NULL OR statement_balance >= 0);
            END IF;
        END $$;
    `);
}

// MIGRATION SAFETY NOTE: a rollback discards the latest statement entered on each
// card. Its payment goes back to the card's usual monthly amount.
export async function down(pgm) {
    pgm.sql(`ALTER TABLE debts DROP CONSTRAINT IF EXISTS debts_statement_balance_check;`);
    pgm.sql(`ALTER TABLE debts DROP COLUMN IF EXISTS statement_closed_on;`);
    pgm.sql(`ALTER TABLE debts DROP COLUMN IF EXISTS statement_balance;`);
}
