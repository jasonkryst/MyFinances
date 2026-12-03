export const shorthands = undefined;

// A recurring template can repeat every other year ('biennial'). The frequency
// CHECK from migration 007 lists the allowed values, so widen it. The sanitizer
// allow-list in src/sanitizers.js (sanitizeRecurringTemplate) must stay in sync.
export async function up(pgm) {
    pgm.sql(`
        ALTER TABLE recurring_templates DROP CONSTRAINT IF EXISTS recurring_templates_frequency_check;
        ALTER TABLE recurring_templates
            ADD CONSTRAINT recurring_templates_frequency_check
                CHECK (frequency IN ('weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', 'biennial'));
    `);
}

// MIGRATION SAFETY NOTE: down() turns every 'biennial' template into 'yearly'
// first (the closest remaining cadence), so rolling back never fails on real
// rows; it discards the every-other-year spacing, so those templates then recur
// every year.
export async function down(pgm) {
    pgm.sql(`
        UPDATE recurring_templates SET frequency = 'yearly' WHERE frequency = 'biennial';
        ALTER TABLE recurring_templates DROP CONSTRAINT IF EXISTS recurring_templates_frequency_check;
        ALTER TABLE recurring_templates
            ADD CONSTRAINT recurring_templates_frequency_check
                CHECK (frequency IN ('weekly', 'biweekly', 'monthly', 'quarterly', 'yearly'));
    `);
}
