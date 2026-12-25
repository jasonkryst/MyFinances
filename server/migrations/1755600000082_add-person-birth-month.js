export const shorthands = undefined;

// #971: an optional birth month on a person ('YYYY-MM', never a full date), so
// Retirement can take and show ages. The sanitizer normalizes it; the CHECK
// keeps any other shape out of the table. NULL means no birth month.
export async function up(pgm) {
    pgm.sql(`
        ALTER TABLE persons ADD COLUMN IF NOT EXISTS birth_month text;
        DO $$ BEGIN
            ALTER TABLE persons ADD CONSTRAINT persons_birth_month_shape
                CHECK (birth_month IS NULL OR birth_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');
        EXCEPTION WHEN duplicate_object THEN NULL;
        END $$;
    `);
}

// MIGRATION SAFETY NOTE: a rollback drops every person's birth month. The
// dates Retirement stores (the target, income stream starts) are untouched.
export async function down(pgm) {
    pgm.sql(`
        ALTER TABLE persons DROP CONSTRAINT IF EXISTS persons_birth_month_shape;
        ALTER TABLE persons DROP COLUMN IF EXISTS birth_month;
    `);
}
