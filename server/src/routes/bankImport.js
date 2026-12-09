import express from 'express';
import rateLimit from 'express-rate-limit';
import { pool } from '../db.js';
import { loadUserState } from '../jobs/loadUserState.js';
import { serializeQueries, ImportRejection } from '../importStore.js';
import { bankImportKey, fingerprintFor } from '../bankImportKey.js';
import postedTransactionsRouter from './postedTransactions.js';
import manualTransactionsRouter from './manualTransactions.js';
import { planBankImport } from '../../../src/bankImportPlan.js';
import { fingerprintInput, DIGEST_PATTERN } from '../../../src/bankMatchCore.js';
import { BANK_IMPORT_MAX_ROWS } from '../../../src/bankCsvCore.js';

// Bank CSV import (#269, #814). The browser parses the file and sends only
// date, signed cents, a digest of the description and an occurrence number per
// row (never the description), so this route never holds a merchant name. It
// decides every match itself over the user's own data, so the browser cannot
// force one. `dryRun: true` answers with the plan and writes nothing (the
// preview); without it the same plan is applied in one transaction, all or
// nothing, through the posted and manual transaction routes' own insert paths
// (sanitizer, validity, ownership and audit). The body is never logged.
const importLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    keyGenerator: req => `user:${req.userId}`,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many bank imports, try again later' } }
});

const { insertRecord: insertPosted } = postedTransactionsRouter.crudConfig;
const { insertRecord: insertManual } = manualTransactionsRouter.crudConfig;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_ABS_CENTS = 1e12;
const MAX_OCCURRENCE = 99999;

const router = express.Router();

function badRequest(res, message, extra = {}) {
    return res.status(400).json({ error: { code: 'VALIDATION_FAILED', message, ...extra } });
}

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);

// The request body, checked. Returns { error } or the clean values. Rows are
// rebuilt field by field so nothing but the five known fields is carried on.
export function parseBankImportBody(body) {
    if (!isPlainObject(body)) return { error: 'body must be an object' };
    const accountId = Number(body.accountId);
    if (!Number.isSafeInteger(accountId) || accountId <= 0) return { error: 'accountId must be an account id' };
    if (!Array.isArray(body.rows)) return { error: 'rows must be a list' };
    if (body.rows.length === 0) return { error: 'rows must not be empty' };
    if (body.rows.length > BANK_IMPORT_MAX_ROWS) return { error: `at most ${BANK_IMPORT_MAX_ROWS} rows per import` };
    const rows = [];
    for (let i = 0; i < body.rows.length; i++) {
        const r = body.rows[i];
        if (!isPlainObject(r)) return { error: `rows[${i}] must be an object` };
        if (typeof r.date !== 'string' || !ISO_DATE.test(r.date) || Number.isNaN(Date.parse(`${r.date}T00:00:00Z`))
            || new Date(`${r.date}T00:00:00Z`).toISOString().slice(0, 10) !== r.date) {
            return { error: `rows[${i}].date must be a YYYY-MM-DD date` };
        }
        if (!Number.isSafeInteger(r.cents) || r.cents === 0 || Math.abs(r.cents) > MAX_ABS_CENTS) {
            return { error: `rows[${i}].cents must be a non-zero whole number of cents` };
        }
        if (typeof r.digest !== 'string' || !DIGEST_PATTERN.test(r.digest)) {
            return { error: `rows[${i}].digest must be 32 lower-case hex characters` };
        }
        const n = r.n === undefined ? 0 : r.n;
        if (!Number.isInteger(n) || n < 0 || n > MAX_OCCURRENCE) return { error: `rows[${i}].n must be a small whole number` };
        rows.push({ date: r.date, cents: r.cents, digest: r.digest, n });
    }
    const excluded = [];
    if (body.excluded !== undefined) {
        if (!Array.isArray(body.excluded)) return { error: 'excluded must be a list of row numbers' };
        for (const e of body.excluded) {
            if (!Number.isInteger(e) || e < 0 || e >= rows.length) return { error: 'excluded holds a row number that does not exist' };
            excluded.push(e);
        }
    }
    const decisions = {};
    if (body.decisions !== undefined) {
        if (!isPlainObject(body.decisions)) return { error: 'decisions must be an object' };
        for (const [k, v] of Object.entries(body.decisions)) {
            const index = Number(k);
            if (!/^\d+$/.test(k) || index >= rows.length) return { error: 'decisions holds a row number that does not exist' };
            if (v === 'new' || v === 'skip' || v === 'dismiss') { decisions[index] = v; continue; }
            if (isPlainObject(v) && typeof v.link === 'string' && v.link.length > 0 && v.link.length <= 200) {
                decisions[index] = { link: v.link };
                continue;
            }
            return { error: "a decision must be 'new', 'skip', 'dismiss' or { link: <item key> }" };
        }
    }
    if (body.dryRun !== undefined && typeof body.dryRun !== 'boolean') return { error: 'dryRun must be true or false' };
    return { accountId, rows, excluded, decisions, dryRun: body.dryRun === true };
}

const pad = n => String(n).padStart(2, '0');

// The server's local calendar day, the clock the projection and auto-post use.
function localISO(now) {
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

router.post('/', importLimiter, async (req, res, next) => {
    const key = bankImportKey();
    if (!key) {
        return res.status(503).json({ error: {
            code: 'NOT_CONFIGURED',
            message: 'Bank import is not set up on this server. Set BANK_IMPORT_KEY (see DEPLOYMENT.md) and restart.'
        } });
    }
    const parsed = parseBankImportBody(req.body);
    if (parsed.error) return badRequest(res, parsed.error);
    const { accountId, rows, excluded, decisions, dryRun } = parsed;

    const client = await pool.connect();
    let rollbackFailed = false;
    try {
        await client.query('BEGIN');
        // One import per user at a time, and never interleaved with a backup
        // import or the auto-post job.
        await client.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [req.userId]);
        const db = serializeQueries(client);
        const app = await loadUserState(req.userId, db);

        const fingerprints = rows.map(r => fingerprintFor(key, fingerprintInput(accountId, r)));
        const { rows: stored } = await db.query(
            'SELECT fingerprint, outcome FROM bank_import_fingerprints WHERE user_id = $1 AND account_id = $2 AND fingerprint = ANY($3::text[])',
            [req.userId, accountId, fingerprints]
        );
        const known = new Map(stored.map(r => [r.fingerprint, r.outcome]));

        const now = new Date();
        const plan = planBankImport(app, rows, fingerprints, known, {
            accountId, excluded, decisions, todayISO: localISO(now), nowISO: now.toISOString()
        });
        if (plan.error === 'link') {
            await client.query('ROLLBACK');
            return res.status(400).json({ error: {
                code: 'LINK_INVALID',
                message: 'That row cannot be linked to the scheduled item chosen for it'
            } });
        }
        if (plan.error) {
            await client.query('ROLLBACK');
            const messages = {
                account: 'That account does not exist',
                span: 'That statement covers too many months; import it in smaller parts',
                fingerprints: 'The import could not be prepared',
                rows: 'The import could not be prepared',
                today: 'The import could not be prepared'
            };
            return plan.error === 'account'
                ? res.status(404).json({ error: { code: 'NOT_FOUND', message: messages.account } })
                : badRequest(res, messages[plan.error] || 'The import could not be prepared');
        }

        let created = { posted: 0, manual: 0, dismissed: 0 };
        if (!dryRun) {
            const account = app.accounts.find(a => Number(a.id) === accountId);
            const fail = (collection, index, error) => new ImportRejection(`${collection}: ${error}`, { collection, index });
            for (const row of plan.posted) {
                const { row: saved, error } = await insertPosted(req.userId, row, db);
                if (error) throw fail('postedTransactions', null, error);
                await storeFingerprint(db, req.userId, accountId, row.bankRef, 'posted', saved.id);
                created.posted++;
            }
            for (const m of plan.manual) {
                const record = {
                    accountId, date: m.date, amount: m.cents / 100, category: 'Other', memo: '',
                    name: `${account.name} bank import`
                };
                const { row: saved, error } = await insertManual(req.userId, record, db);
                if (error) throw fail('manualTransactions', m.index, error);
                await storeFingerprint(db, req.userId, accountId, fingerprints[m.index], 'manual', saved.id);
                created.manual++;
            }
            for (const index of plan.dismiss) {
                await storeFingerprint(db, req.userId, accountId, fingerprints[index], 'dismissed', null);
                created.dismissed++;
            }
            await client.query('COMMIT');
        } else {
            await client.query('ROLLBACK');
        }
        res.json({ dryRun, counts: plan.counts, results: plan.results, created });
    } catch (err) {
        try {
            await client.query('ROLLBACK');
        } catch (rollbackErr) {
            rollbackFailed = true;
            console.error('Bank import rollback failed:', rollbackErr.message);
        }
        if (err instanceof ImportRejection) return badRequest(res, err.message, { collection: err.collection });
        next(err);
    } finally {
        client.release(rollbackFailed);
    }
});

async function storeFingerprint(db, userId, accountId, fingerprint, outcome, targetId) {
    await db.query(
        `INSERT INTO bank_import_fingerprints (user_id, account_id, fingerprint, outcome, target_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, account_id, fingerprint) DO NOTHING`,
        [userId, accountId, fingerprint, outcome, targetId]
    );
}

export default router;
