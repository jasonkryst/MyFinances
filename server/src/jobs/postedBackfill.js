// Cleared history to posted rows (#690, #811). For every user, each Cleared
// Ledger key that matches an occurrence the templates generate becomes a posted
// row, so past months stop following template edits. The values come from the
// same pure code the browser runs (src/postedBackfill.js over loadUserState),
// and every row goes through the route's own insertRecord (sanitizer, validity,
// ownership, audit row).
//
// Idempotent: a key that already has a row is skipped, so re-running creates
// nothing. The job's period key is the month, so it runs at the first start
// after a deploy and re-checks monthly (cheap when nothing is missing); the
// import route also runs it for the importing user. Keys that match nothing
// (their template was deleted or its day changed) are reported and left in
// place; Cleared keys are never deleted here.

import { pool, query } from '../db.js';
import { buildPostedRowsFromCleared } from '../../../src/postedBackfill.js';
import postedTransactionsRouter from '../routes/postedTransactions.js';
import { serializeQueries } from '../importStore.js';
import { loadUserState } from './loadUserState.js';
import { monthPeriodKey } from './periods.js';

const { insertRecord } = postedTransactionsRouter.crudConfig;

// Converts one user's Cleared history. The user row is locked first so a
// conversion and an import for the same user run one after the other, and the
// state is read inside the transaction so it matches what is then written.
// Resolves to { created, failed, unresolved, skipped }.
export async function convertClearedForUser(userId) {
    const client = await pool.connect();
    let rollbackFailed = false;
    try {
        await client.query('BEGIN');
        await client.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
        const db = serializeQueries(client);
        const app = await loadUserState(userId, db);
        const { rows, unresolved, skipped } = buildPostedRowsFromCleared(app);
        let created = 0;
        let failed = 0;
        for (const row of rows) {
            // A savepoint per row: one refused row (or a race on the unique key)
            // must not abort the rest.
            await db.query('SAVEPOINT posted_row');
            try {
                const { error } = await insertRecord(userId, row, db);
                if (error) throw new Error(error);
                await db.query('RELEASE SAVEPOINT posted_row');
                created++;
            } catch (err) {
                await db.query('ROLLBACK TO SAVEPOINT posted_row');
                failed++;
            }
        }
        await client.query('COMMIT');
        return { created, failed, unresolved, skipped };
    } catch (err) {
        try {
            await client.query('ROLLBACK');
        } catch (rollbackErr) {
            rollbackFailed = true;
            console.error('Posted conversion rollback failed:', rollbackErr);
        }
        throw err;
    } finally {
        client.release(rollbackFailed);
    }
}

// After an import: never fails the import (it has already committed); a failure
// is logged and the monthly job catches up.
export async function safeConvertAfterImport(userId, { convert = convertClearedForUser, log = console } = {}) {
    try {
        return await convert(userId);
    } catch (err) {
        log.error(`[jobs] posted conversion after import failed for user ${userId}:`, err);
        return null;
    }
}

export const postedBackfillJob = {
    name: 'posted-backfill',
    periodKey: monthPeriodKey,
    async run({ log = console, convert = convertClearedForUser } = {}) {
        const { rows } = await query('SELECT id FROM users ORDER BY id');
        const counts = { users: 0, created: 0, failed: 0, unresolved: 0, skipped: 0 };
        const errors = [];
        // One user's failure must not stop the others; the period is then marked
        // failed and retried, which skips every key already converted.
        for (const { id } of rows) {
            try {
                const r = await convert(id);
                counts.users++;
                counts.created += r.created;
                counts.failed += r.failed;
                counts.unresolved += r.unresolved.length;
                counts.skipped += r.skipped;
                if (r.unresolved.length) log.error?.(`[jobs] posted-backfill: user ${id} has ${r.unresolved.length} Cleared key(s) that match no occurrence (left as is)`);
            } catch (err) {
                errors.push(`user ${id}: ${err?.message || err}`);
                log.error(`[jobs] posted-backfill failed for user ${id}:`, err);
            }
        }
        if (errors.length) throw new Error(`posted-backfill failed for ${errors.length} user(s): ${errors.join('; ')}`);
        return counts;
    },
};
