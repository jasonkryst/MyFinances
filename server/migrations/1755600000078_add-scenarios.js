export const shorthands = undefined;

// #957: saved scenarios (Plan > Scenarios). Only the changes are stored; the
// app recomputes Baseline beside Scenario each time one is opened. A change
// names an income, debt or account by id inside the JSON (no FK cascade, like
// assets.linked_debt_ids): one whose record is gone is shown as not applying.
export async function up(pgm) {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS scenarios (
            id bigserial PRIMARY KEY,
            user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            name text NOT NULL,
            adjustments jsonb NOT NULL DEFAULT '[]'::jsonb,
            horizon integer NOT NULL DEFAULT 12 CHECK (horizon IN (12, 24, 60)),
            created_at timestamptz NOT NULL DEFAULT now(),
            row_version integer NOT NULL DEFAULT 1
        );
        CREATE INDEX IF NOT EXISTS idx_scenarios_user_id ON scenarios (user_id);
    `);
}

// MIGRATION SAFETY NOTE: a rollback drops every saved scenario. Nothing else
// refers to them, and no financial record is touched.
export async function down(pgm) {
    pgm.sql('DROP TABLE IF EXISTS scenarios;');
}
