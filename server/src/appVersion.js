// The version this database last ran on (#897): server/scripts/pre-update-backup.sh
// reads it to see that an update is coming, and backups are named after it.
import { APP_VERSION } from '../../src/utils.js';

// One row per change of version, a downgrade included; a plain restart adds none.
export async function recordAppVersion(db, version = APP_VERSION) {
    await db.query(
        `INSERT INTO app_versions (version)
         SELECT $1::text
         WHERE $1::text IS DISTINCT FROM (SELECT version FROM app_versions ORDER BY id DESC LIMIT 1)`,
        [version]
    );
}
