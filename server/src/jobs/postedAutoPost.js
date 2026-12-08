// Opt-in auto-post of a closed month (#690, #813). For each user who turned on
// the autoPostClosedMonths setting (off by default), the unposted, uncleared,
// postable occurrences of the latest closed month are stored as posted rows at
// their scheduled date and amount with autoPosted = true; the Ledger marks them
// and offers Confirm. The values come from the same pure code the browser runs
// (src/postedAutoPost.js over loadUserState) and every row goes through the
// posted route's own insertRecord (sanitizer, validity, ownership, audit row).
//
// A month is "closed" once it ended more than 14 days ago (the late-item slip
// lookback), and a user with the slip setting on is never posted for. The job's
// period key is that closed month, so it runs once per closed month: enabling
// the setting later never rewrites older months, and a row the user removes is
// not recreated. Idempotent: an occurrence that already has a row is skipped,
// so a retried run after a failure creates nothing twice. Never started from
// createApp(); JOBS_ENABLED=false turns it off with the other jobs.

import { pool, query } from '../db.js';
import { buildAutoPostRows, closedMonthFor } from '../../../src/postedAutoPost.js';
import { AUTO_POST_CLOSED_MONTHS } from '../../../src/settingsSchema.js';
import postedTransactionsRouter from '../routes/postedTransactions.js';
import { serializeQueries } from '../importStore.js';
import { loadUserState } from './loadUserState.js';

const { insertRecord } = postedTransactionsRouter.crudConfig;

const pad = n => String(n).padStart(2, '0');

// The server's local calendar day, the same clock the period key uses.
function localISO(now) {
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

// Posts one user's closed month. The user row is locked first so this and an
// import or the converter run one after the other. Resolves to { created, failed, skipped }.
export async function autoPostForUser(userId, now = new Date()) {
    const client = await pool.connect();
    let rollbackFailed = false;
    try {
        await client.query('BEGIN');
        await client.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
        const db = serializeQueries(client);
        const app = await loadUserState(userId, db);
        const { rows, skipped } = buildAutoPostRows(app, localISO(now), now.toISOString());
        let created = 0;
        let failed = 0;
        for (const row of rows) {
            // A savepoint per row: one refused row (or a race on the unique key)
            // must not abort the rest.
            await db.query('SAVEPOINT auto_post_row');
            try {
                const { error } = await insertRecord(userId, row, db);
                if (error) throw new Error(error);
                await db.query('RELEASE SAVEPOINT auto_post_row');
                created++;
            } catch (err) {
                await db.query('ROLLBACK TO SAVEPOINT auto_post_row');
                failed++;
            }
        }
        await client.query('COMMIT');
        return { created, failed, skipped };
    } catch (err) {
        try {
            await client.query('ROLLBACK');
        } catch (rollbackErr) {
            rollbackFailed = true;
            console.error('Auto-post rollback failed:', rollbackErr);
        }
        throw err;
    } finally {
        client.release(rollbackFailed);
    }
}

export const postedAutoPostJob = {
    name: 'posted-auto-post',
    // The closed month ('YYYY-MM'): changes once a month, 15 days after it ends.
    periodKey(now) {
        const m = closedMonthFor(localISO(now));
        return `${m.year}-${pad(m.month + 1)}`;
    },
    async run({ now = new Date(), log = console } = {}) {
        const { rows } = await query(
            `SELECT user_id FROM settings WHERE key = $1 AND value = 'true'::jsonb ORDER BY user_id`,
            [AUTO_POST_CLOSED_MONTHS]
        );
        const counts = { users: 0, created: 0, failed: 0, skipped: 0 };
        const errors = [];
        // One user's failure must not stop the others; the period is then marked
        // failed and retried, which skips every occurrence already posted.
        for (const { user_id: id } of rows) {
            try {
                const r = await autoPostForUser(id, now);
                counts.users++;
                counts.created += r.created;
                counts.failed += r.failed;
                counts.skipped += r.skipped;
            } catch (err) {
                errors.push(`user ${id}: ${err?.message || err}`);
                log.error(`[jobs] posted-auto-post failed for user ${id}:`, err);
            }
        }
        if (errors.length) throw new Error(`posted-auto-post failed for ${errors.length} user(s): ${errors.join('; ')}`);
        return counts;
    },
};
