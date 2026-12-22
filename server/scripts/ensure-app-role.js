// #911: run by docker-entrypoint.sh before the server starts, in the bundled
// stack only (no DATABASE_URL of the user's own). Connects as the superuser
// (ADMIN_DATABASE_URL), makes sure the unprivileged myfinances_app role exists
// and owns the app's tables (src/dbAppRole.js), and prints the URL the server
// should use instead. Nothing else goes to stdout; errors go to stderr.

import pg from 'pg';
import { appRolePassword, appRoleUrl, ensureAppRole, APP_ROLE } from '../src/dbAppRole.js';

const adminUrl = process.env.ADMIN_DATABASE_URL;
if (!adminUrl) {
    console.error('ensure-app-role: ADMIN_DATABASE_URL is not set');
    process.exit(1);
}

const password = appRolePassword(process.env.POSTGRES_PASSWORD);
const deadline = Date.now() + 60_000;

for (;;) {
    const client = new pg.Client({ connectionString: adminUrl });
    try {
        await client.connect();
        const { created, moved } = await ensureAppRole(client, password);
        if (created) console.error(`[db] created the ${APP_ROLE} database role (#911)`);
        if (moved.length) console.error(`[db] ${APP_ROLE} now owns ${moved.length} table(s) and sequence(s)`);
        await client.end();
        process.stdout.write(appRoleUrl(adminUrl, password));
        process.exit(0);
    } catch (err) {
        await client.end().catch(() => {});
        // Postgres may still be starting (a restart outside compose's health wait).
        const retryable = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', '57P03'].includes(err.code);
        if (!retryable || Date.now() > deadline) {
            console.error(`ensure-app-role: ${err.message}`);
            process.exit(1);
        }
        await new Promise(r => setTimeout(r, 2000));
    }
}
