export const shorthands = undefined;

// #934: receipts and documents attached to records. The files live on the
// attachments volume at `storage_path` (relative to ATTACHMENTS_DIR, built
// by the server: <user>/<yyyy>/<mm>/<dd>/<name>-<id>.<ext>); this table holds
// what the app shows and what it needs to find and check them. The owner is
// one of five tables, so owner_id is not a foreign key: deleting an owner
// detaches its attachments in the owner's route (detached_at, kept a day so
// Undo can bring them back with it), and a nightly job removes those and the
// rows whose owner went another way (a cascade).
export async function up(pgm) {
    pgm.sql(`
        CREATE TABLE IF NOT EXISTS attachments (
            id bigserial PRIMARY KEY,
            user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            owner_type text NOT NULL CHECK (owner_type IN ('manualTransaction', 'postedTransaction', 'debt', 'account', 'reconciliation')),
            owner_id bigint NOT NULL,
            file_name text NOT NULL,
            mime text NOT NULL,
            size bigint NOT NULL CHECK (size >= 0),
            sha256 text NOT NULL,
            storage_path text NOT NULL,
            created_at timestamptz NOT NULL DEFAULT now(),
            detached_at timestamptz,
            row_version integer NOT NULL DEFAULT 1
        );
        ALTER TABLE attachments ADD COLUMN IF NOT EXISTS detached_at timestamptz;
        CREATE INDEX IF NOT EXISTS idx_attachments_owner ON attachments (user_id, owner_type, owner_id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_attachments_storage_path ON attachments (storage_path);
        CREATE INDEX IF NOT EXISTS idx_attachments_detached ON attachments (detached_at) WHERE detached_at IS NOT NULL;
    `);
}

// MIGRATION SAFETY NOTE: a rollback drops the attachments table, so the app
// forgets every attachment. The files stay on the volume (a migration never
// touches it); restoring a backup taken before the rollback brings the rows back.
export async function down(pgm) {
    pgm.sql('DROP TABLE IF EXISTS attachments;');
}
