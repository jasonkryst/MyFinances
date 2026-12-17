import { createApp } from './app.js';
import { runner as migrate } from 'node-pg-migrate';
import { isEmailConfigured } from './email/transport.js';
import { startJobScheduler } from './jobs/runner.js';
import { JOBS } from './jobs/index.js';
import { pool, connectionConfig } from './db.js';
import { installShutdownHandlers } from './shutdown.js';
import { recordAppVersion } from './appVersion.js';

async function main() {
    // Run any pending migrations before accepting connections. node-pg-migrate
    // tracks applied migrations in the pgmigrations table, so this is safe to
    // call on every startup (idempotent). Fail fast if migration fails so the
    // container doesn't serve against a broken schema.
    await migrate({
        // The same connection settings as the pool, so migrations use TLS exactly when
        // the pool does (a plain URL gave the runner an unencrypted connection, #96).
        databaseUrl: connectionConfig,
        dir: 'migrations',
        direction: 'up',
        migrationsTable: 'pgmigrations',
        log: msg => console.log('[migrate]', msg),
    });
    await recordAppVersion(pool);

    const app = createApp();
    const port = process.env.PORT || 4000;
    if (isEmailConfigured() && !process.env.SMTP_FROM) {
        console.warn('[email] SMTP_HOST is set but SMTP_FROM is empty — outgoing mail will likely be rejected by your SMTP provider.');
    }
    const server = app.listen(port, () => console.log(`myfinances-server listening on ${port}`));
    // Background jobs (#579): monthly net-worth snapshot and session pruning.
    // Started only here, never from createApp(), so tests don't run them.
    // JOBS_ENABLED=false turns them off.
    const scheduler = startJobScheduler({ jobs: JOBS });
    // SIGTERM/SIGINT: drain requests, stop jobs, close the pool (#752).
    installShutdownHandlers({ server, scheduler, pool });
}

main().catch(err => {
    console.error('Startup failed:', err);
    process.exit(1);
});
