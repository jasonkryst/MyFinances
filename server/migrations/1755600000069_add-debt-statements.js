export const shorthands = undefined;

// #880: a card's statements, a list of `{ balance, closedOn }`. The one statement
// #874 stored becomes the first entry, and its two columns go. Idempotent.
export async function up(pgm) {
    pgm.sql(`ALTER TABLE debts ADD COLUMN IF NOT EXISTS statements jsonb NOT NULL DEFAULT '[]'::jsonb;`);
    pgm.sql(`
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = current_schema() AND table_name = 'debts' AND column_name = 'statement_balance'
            ) THEN
                UPDATE debts
                SET statements = jsonb_build_array(jsonb_build_object(
                    'balance', statement_balance, 'closedOn', to_char(statement_closed_on, 'YYYY-MM-DD')))
                WHERE statement_balance IS NOT NULL AND statement_closed_on IS NOT NULL AND statements = '[]'::jsonb;
            END IF;
        END $$;
    `);
    pgm.sql(`ALTER TABLE debts DROP CONSTRAINT IF EXISTS debts_statement_balance_check;`);
    pgm.sql(`ALTER TABLE debts DROP COLUMN IF EXISTS statement_balance, DROP COLUMN IF EXISTS statement_closed_on;`);
}

// MIGRATION SAFETY NOTE: a rollback keeps only each card's latest statement and
// permanently discards the earlier ones. Their months go back to the card's usual
// amount unless the payment was marked Cleared or edited in the Ledger. Export a
// backup first to keep them.
export async function down(pgm) {
    pgm.sql(`
        ALTER TABLE debts
            ADD COLUMN IF NOT EXISTS statement_balance numeric,
            ADD COLUMN IF NOT EXISTS statement_closed_on date;
    `);
    pgm.sql(`
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = current_schema() AND table_name = 'debts' AND column_name = 'statements'
            ) THEN
                UPDATE debts
                SET statement_balance = (statements->-1->>'balance')::numeric,
                    statement_closed_on = (statements->-1->>'closedOn')::date
                WHERE jsonb_typeof(statements) = 'array' AND jsonb_array_length(statements) > 0;
            END IF;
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
    pgm.sql(`ALTER TABLE debts DROP COLUMN IF EXISTS statements;`);
}
