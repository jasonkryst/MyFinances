export const shorthands = undefined;

// #853: the payoff plan the user committed to, and the month the Plan page's lump
// sums start in. The list used to be read as starting in whatever month it was
// opened, so every lump sum moved a month later each month. Nothing says which
// month an existing list was entered for; it keeps the months it shows today.
export async function up(pgm) {
    pgm.sql(`
        ALTER TABLE plan_settings
            ADD COLUMN IF NOT EXISTS committed_plan jsonb,
            ADD COLUMN IF NOT EXISTS stimulus_start_month text;
        UPDATE plan_settings SET stimulus_start_month = to_char(now(), 'YYYY-MM')
            WHERE stimulus_start_month IS NULL AND cardinality(per_month_stimulus) > 0;
    `);
}

// MIGRATION SAFETY NOTE: a rollback discards the commitment (projections return to
// the usual payments) and the lump sums' start month. The lump sums stay.
export async function down(pgm) {
    pgm.sql(`
        ALTER TABLE plan_settings
            DROP COLUMN IF EXISTS committed_plan,
            DROP COLUMN IF EXISTS stimulus_start_month;
    `);
}
