export const shorthands = undefined;

// #929: retirement income streams (Social Security, pension, annuity, other).
// `options` holds one to three { startDate, monthlyAmount } (more than one only
// for Social Security: claiming options), and `chosen_option` the one the plan
// uses. The owner is a person; deleting the person keeps the stream.
export async function up(pgm) {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS retirement_incomes (
            id bigserial PRIMARY KEY,
            user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            person_id bigint REFERENCES persons(id) ON DELETE SET NULL,
            name text NOT NULL,
            kind text NOT NULL DEFAULT 'other',
            basis text NOT NULL DEFAULT 'today',
            cola_pct numeric NOT NULL DEFAULT 0,
            survivor_pct numeric,
            options jsonb NOT NULL DEFAULT '[]'::jsonb,
            chosen_option integer NOT NULL DEFAULT 0,
            archived boolean NOT NULL DEFAULT false,
            created_at timestamptz NOT NULL DEFAULT now(),
            row_version integer NOT NULL DEFAULT 1
        );
        CREATE INDEX IF NOT EXISTS idx_retirement_incomes_user_id ON retirement_incomes (user_id);
        CREATE INDEX IF NOT EXISTS idx_retirement_incomes_person_id ON retirement_incomes (person_id);
    `);
}

// MIGRATION SAFETY NOTE: a rollback drops every retirement income stream.
// Nothing else refers to them, and no financial record is touched.
export async function down(pgm) {
    pgm.sql('DROP TABLE IF EXISTS retirement_incomes;');
}
