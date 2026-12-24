import express from 'express';
import rateLimit from 'express-rate-limit';
import { pool } from '../db.js';
import { sanitizeTag, renameTagInList } from '../sanitizers/index.js';
import { serializeQueries } from '../importStore.js';
import manualTransactionsRouter from './manualTransactions.js';
import recurringTemplatesRouter from './recurringTemplates.js';
import debtsRouter from './debts.js';
import postedTransactionsRouter from './postedTransactions.js';

// #932: rename a tag, or merge it into another, across every tagged record of
// the user's, in one transaction. Each record goes through its route's own
// patchRecord (sanitizer, validity, ownership, row version, audit row). A record
// that fails its own checks, or that another write changed meanwhile, is left
// as it was and counted as skipped; the rest still change.

const router = express.Router();

// A rename touches every tagged row of the user's in one transaction: one user,
// one budget, like the import.
export const TAG_RENAME_RATE_LIMIT = { windowMs: 60 * 1000, max: 30 };
const renameLimiter = rateLimit({
    ...TAG_RENAME_RATE_LIMIT,
    keyGenerator: req => `user:${req.userId}`,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many tag renames, try again later' } }
});

// Every collection that carries tags (TAG_SOURCES and posted rows, src/tags.js).
export const TAGGED_RESOURCES = [
    { name: 'manualTransactions', config: manualTransactionsRouter.crudConfig },
    { name: 'recurringTemplates', config: recurringTemplatesRouter.crudConfig },
    { name: 'debts', config: debtsRouter.crudConfig },
    { name: 'postedTransactions', config: postedTransactionsRouter.crudConfig }
];

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

function badRequest(res, message) {
    return res.status(400).json({ error: { code: 'VALIDATION_FAILED', message } });
}

router.post('/rename', renameLimiter, async (req, res, next) => {
    const body = isPlainObject(req.body) ? req.body : {};
    const from = sanitizeTag(body.from);
    const to = sanitizeTag(body.to);
    if (!from || !to) return badRequest(res, 'from and to are required');

    const client = await pool.connect();
    let rollbackFailed = false;
    try {
        await client.query('BEGIN');
        // One rename per user at a time, and none while an import runs.
        await client.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [req.userId]);
        const db = serializeQueries(client);
        const updated = {};
        let skipped = 0;
        for (const { name, config } of TAGGED_RESOURCES) {
            updated[name] = 0;
            // Only the records holding the tag; the rule itself decides (and
            // returns null for a record that does not hold it after all).
            const { rows } = await db.query(
                `SELECT id, row_version, tags FROM ${config.table}
                  WHERE user_id = $1 AND EXISTS (SELECT 1 FROM unnest(tags) AS t(v) WHERE lower(t.v) = lower($2))
                  ORDER BY id`,
                [req.userId, from]
            );
            for (const row of rows) {
                const tags = renameTagInList(row.tags, from, to);
                if (!tags) continue;
                await db.query('SAVEPOINT tag_rename');
                const result = await config.patchRecord(req.userId, row.id, { tags }, { expectedVersion: row.row_version, db });
                if (result.row) {
                    await db.query('RELEASE SAVEPOINT tag_rename');
                    updated[name] += 1;
                } else {
                    await db.query('ROLLBACK TO SAVEPOINT tag_rename');
                    skipped += 1;
                }
            }
        }
        await client.query('COMMIT');
        res.json({ from, to, updated, skipped });
    } catch (err) {
        try {
            await client.query('ROLLBACK');
        } catch (rollbackErr) {
            rollbackFailed = true;
            console.error('Tag rename rollback failed:', rollbackErr);
        }
        next(err);
    } finally {
        // A client whose ROLLBACK failed is destroyed, not returned to the pool.
        client.release(rollbackFailed);
    }
});

export default router;
