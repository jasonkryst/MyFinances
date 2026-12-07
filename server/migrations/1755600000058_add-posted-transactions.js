export const shorthands = undefined;

// Posted transactions (#690, #810): a stored row for a Ledger occurrence that
// actually happened. source_id is deliberately NOT a foreign key: it points at
// one of several tables (bills, incomes, debts, ...) chosen by source_type, and
// the row must outlive its source. The unique index mirrors the legacy Ledger
// key (type|source|account|date) one-to-one and skips rows with no source id
// (an imported row whose source could not be mapped). IF NOT EXISTS keeps a
// renumber safe.
export async function up(pgm) {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS posted_transactions (
            id bigserial PRIMARY KEY,
            user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            account_id bigint NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            source_type text NOT NULL,
            source_id bigint,
            occurrence_date date NOT NULL,
            posted_date date NOT NULL,
            amount numeric NOT NULL,
            name text NOT NULL DEFAULT '',
            category text NOT NULL DEFAULT 'Other',
            memo text NOT NULL DEFAULT '',
            cleared_at timestamptz NOT NULL DEFAULT now(),
            transfer_group_id text,
            auto_posted boolean NOT NULL DEFAULT false,
            bank_ref text,
            created_at timestamptz NOT NULL DEFAULT now(),
            row_version integer NOT NULL DEFAULT 1,
            CONSTRAINT posted_transactions_source_type_check CHECK (
                source_type IN ('income', 'bonus', 'debt', 'bill', 'expense', 'transfer', 'recurring', 'savings')
            )
        );

        CREATE UNIQUE INDEX IF NOT EXISTS posted_transactions_occurrence_key
            ON posted_transactions (user_id, source_type, source_id, account_id, occurrence_date)
            WHERE source_id IS NOT NULL;

        CREATE INDEX IF NOT EXISTS idx_posted_transactions_account_posted
            ON posted_transactions (user_id, account_id, posted_date);
    `);
}

// MIGRATION SAFETY NOTE: down() drops the table and every posted transaction
// in it. Until the legacy Cleared and override maps are retired (a later stage),
// those maps still hold the same facts, so a rollback at this stage loses
// nothing the app reads. Export a JSON backup first if you need certainty.
export async function down(pgm) {
    pgm.sql(`DROP TABLE IF EXISTS posted_transactions;`);
}
