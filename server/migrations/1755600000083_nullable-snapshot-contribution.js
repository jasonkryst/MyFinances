export const shorthands = undefined;

// A retirement snapshot's contribution becomes optional: NULL means "not
// entered", 0 a real zero. The form used to save 0 for both, and the owner
// chose to read every existing 0 as "not entered". Pension rows keep theirs
// (their contribution is computed from the salary). The update runs only while
// the column is still NOT NULL, so running it again never erases a real zero.
export async function up(pgm) {
    pgm.sql(`
        DO $$ BEGIN
            IF EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = current_schema() AND table_name = 'retirement_snapshots'
                  AND column_name = 'contribution' AND is_nullable = 'NO'
            ) THEN
                ALTER TABLE retirement_snapshots
                    ALTER COLUMN contribution DROP NOT NULL,
                    ALTER COLUMN contribution DROP DEFAULT;
                UPDATE retirement_snapshots s SET contribution = NULL
                WHERE s.contribution = 0 AND s.annual_salary IS NULL
                  AND NOT EXISTS (
                      SELECT 1 FROM accounts a
                      WHERE a.id = s.account_id AND a.retirement_subtype = 'Pension'
                  );
            END IF;
        END $$;
    `);
}

// MIGRATION SAFETY NOTE: a rollback stores every "not entered" contribution as
// 0 again, so it can no longer be told from a real zero. Balances, dates and
// entered contributions are untouched.
export async function down(pgm) {
    pgm.sql(`
        UPDATE retirement_snapshots SET contribution = 0 WHERE contribution IS NULL;
        ALTER TABLE retirement_snapshots
            ALTER COLUMN contribution SET DEFAULT 0,
            ALTER COLUMN contribution SET NOT NULL;
    `);
}
