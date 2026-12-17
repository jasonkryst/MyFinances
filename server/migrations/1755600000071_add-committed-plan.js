export const shorthands = undefined;

// #853: the payoff plan the user committed to, and the month the Plan page's lump
// sums start in. The list used to be read as starting in whatever month it was
// opened, so every lump sum moved a month later each month. Nothing says which
// month an existing list was entered for; it keeps the months it shows today.
// A debt's added and archived days say which of the plan's months it was part of;
// they are unknown (null) for existing debts.
export async function up(pgm) {
    pgm.sql(`
        ALTER TABLE plan_settings
            ADD COLUMN IF NOT EXISTS committed_plan jsonb,
            ADD COLUMN IF NOT EXISTS stimulus_start_month text;
        UPDATE plan_settings SET stimulus_start_month = to_char(now(), 'YYYY-MM')
            WHERE stimulus_start_month IS NULL AND cardinality(per_month_stimulus) > 0;
        ALTER TABLE debts
            ADD COLUMN IF NOT EXISTS added_on date,
            ADD COLUMN IF NOT EXISTS archived_on date;
    `);
}

// MIGRATION SAFETY NOTE: a rollback discards the commitment (projections return to
// the usual payments), the lump sums' start month and the days debts were added and
// archived. The lump sums stay.
export async function down(pgm) {
    pgm.sql(`
        ALTER TABLE plan_settings
            DROP COLUMN IF EXISTS committed_plan,
            DROP COLUMN IF EXISTS stimulus_start_month;
        ALTER TABLE debts
            DROP COLUMN IF EXISTS added_on,
            DROP COLUMN IF EXISTS archived_on;
    `);
}
