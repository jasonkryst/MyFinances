export const shorthands = undefined;

// #936: physical assets (a home, a vehicle, land, valuables), kept apart from
// accounts so no cash figure reads them. linked_debt_ids is an array (no FK
// cascade, like person_ids): the app ignores an id whose debt is gone.
// net_worth_snapshots.property_assets is NULL for a snapshot saved before
// assets existed; the trend overlays property onto those when drawing.
export async function up(pgm) {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS assets (
            id bigserial PRIMARY KEY,
            user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            name text NOT NULL,
            subtype text NOT NULL DEFAULT 'other'
                CHECK (subtype IN ('home', 'vehicle', 'land', 'valuables', 'other')),
            value numeric NOT NULL DEFAULT 0,
            value_as_of date NOT NULL,
            value_model text NOT NULL DEFAULT 'manual'
                CHECK (value_model IN ('manual', 'appreciate', 'depreciate')),
            annual_rate_pct numeric NOT NULL DEFAULT 0,
            salvage_value numeric,
            purchase_price numeric,
            purchase_date date,
            linked_debt_ids integer[] NOT NULL DEFAULT '{}',
            value_history jsonb NOT NULL DEFAULT '[]'::jsonb,
            sold_on date,
            created_at timestamptz NOT NULL DEFAULT now(),
            row_version integer NOT NULL DEFAULT 1
        );
        CREATE INDEX IF NOT EXISTS idx_assets_user_id ON assets (user_id);
        ALTER TABLE net_worth_snapshots ADD COLUMN IF NOT EXISTS property_assets numeric;
    `);
}

// MIGRATION SAFETY NOTE: a rollback drops every asset (with its value history)
// and the property total of every net worth snapshot. Accounts, debts and the
// rest of each snapshot are untouched.
export async function down(pgm) {
    pgm.sql(`
        ALTER TABLE net_worth_snapshots DROP COLUMN IF EXISTS property_assets;
        DROP TABLE IF EXISTS assets;
    `);
}
