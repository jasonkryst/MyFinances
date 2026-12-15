export const shorthands = undefined;

// How each debt is paid: 'minimum' (the default, so existing debts project
// exactly as before), 'fixed' (payment_amount every month) or 'statement'
// (the whole statement, usually about payment_amount). Idempotent.
export async function up(pgm) {
    pgm.sql(`ALTER TABLE debts ADD COLUMN IF NOT EXISTS payment_method text NOT NULL DEFAULT 'minimum';`);
    pgm.sql(`ALTER TABLE debts ADD COLUMN IF NOT EXISTS payment_amount numeric;`);
    pgm.sql(`
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conname = 'debts_payment_method_check' AND conrelid = 'debts'::regclass
            ) THEN
                ALTER TABLE debts
                    ADD CONSTRAINT debts_payment_method_check
                    CHECK (payment_method IN ('minimum', 'fixed', 'statement'));
            END IF;
        END $$;
    `);
}

// MIGRATION SAFETY NOTE: a rollback drops how each debt is paid and its amount.
// Balances and minimums are kept; every projection goes back to the minimum.
export async function down(pgm) {
    pgm.sql(`ALTER TABLE debts DROP CONSTRAINT IF EXISTS debts_payment_method_check;`);
    pgm.sql(`ALTER TABLE debts DROP COLUMN IF EXISTS payment_amount;`);
    pgm.sql(`ALTER TABLE debts DROP COLUMN IF EXISTS payment_method;`);
}
