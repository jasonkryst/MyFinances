/* eslint-disable camelcase */

export const shorthands = undefined;

// #939: subscription review on recurring templates. subscription_review is null
// (follow the category), 'always' or 'never'; the three dates are reminders and
// the last "Reviewed, keep it". All optional, so existing rows need nothing.
export async function up(pgm) {
    pgm.sql(`
        ALTER TABLE recurring_templates ADD COLUMN IF NOT EXISTS subscription_review text;
        ALTER TABLE recurring_templates ADD COLUMN IF NOT EXISTS last_reviewed_on date;
        ALTER TABLE recurring_templates ADD COLUMN IF NOT EXISTS trial_ends_on date;
        ALTER TABLE recurring_templates ADD COLUMN IF NOT EXISTS cancel_by date;
        DO $$ BEGIN
            IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'recurring_templates_subscription_review_check') THEN
                ALTER TABLE recurring_templates ADD CONSTRAINT recurring_templates_subscription_review_check
                    CHECK (subscription_review IS NULL OR subscription_review IN ('always', 'never'));
            END IF;
        END $$;
    `);
}

// MIGRATION SAFETY NOTE: a rollback discards review dates, trial and cancel-by
// dates, and the per-template include/exclude overrides. Templates, amounts and
// schedules are untouched.
export async function down(pgm) {
    pgm.sql(`
        ALTER TABLE recurring_templates DROP CONSTRAINT IF EXISTS recurring_templates_subscription_review_check;
        ALTER TABLE recurring_templates DROP COLUMN IF EXISTS subscription_review;
        ALTER TABLE recurring_templates DROP COLUMN IF EXISTS last_reviewed_on;
        ALTER TABLE recurring_templates DROP COLUMN IF EXISTS trial_ends_on;
        ALTER TABLE recurring_templates DROP COLUMN IF EXISTS cancel_by;
    `);
}
