// #934: the attachments store. Every write to the volume goes through here:
// an upload is typed by its bytes, stripped of location, checked against the
// quota, renamed into its server-built path and recorded, all under a per-user
// lock so two uploads cannot both slip under the quota.
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pool } from '../db.js';
import { auditCteSql, recordJsonSql } from '../audit.js';
import { sniffFileType, THUMBNAIL_TYPES } from './fileType.js';
import { stripImageMetadata } from './imageMetadata.js';
import { attachmentPath } from './paths.js';

const MB = 1024 * 1024;
export const MAX_FILE_MB_CAP = 100;
const NAME_MAX = 120;
const LOCK_CLASS = 934; // pg_advisory_xact_lock(934, userId): one upload at a time per user

export const OWNER_TABLES = {
    manualTransaction: 'manual_transactions',
    postedTransaction: 'posted_transactions',
    debt: 'debts',
    account: 'accounts',
    reconciliation: 'reconciliations'
};
// The record's own date, for the folder; records without one use the upload date.
const OWNER_DATE_SQL = {
    manualTransaction: 'date',
    postedTransaction: 'posted_date',
    reconciliation: 'COALESCE(statement_end_date, date)',
    debt: 'NULL',
    account: 'NULL'
};
export const OWNER_TYPES = Object.keys(OWNER_TABLES);

// The audit log's copy of a row: what it is and where it hangs, never its bytes.
const AUDIT_COLUMNS = { id: 'id', ownerType: 'owner_type', ownerId: 'owner_id', fileName: 'file_name', mime: 'mime', size: 'size', createdAt: 'created_at' };
const ROW_SQL = 'id, owner_type, owner_id, file_name, mime, size, created_at';

export class AttachmentError extends Error {
    constructor({ status, code, message }) { super(message); this.status = status; this.code = code; }
}

function positiveMb(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) && n > 0 ? n : fallback;
}

/** Read from the environment on every call, so a restart (or a test) can change it. */
export function attachmentConfig() {
    return {
        dir: path.resolve(process.env.ATTACHMENTS_DIR || '/data/attachments'),
        // At most 100 MB: nginx's /api/attachments location lets 101m through.
        maxBytes: Math.floor(Math.min(positiveMb(process.env.ATTACHMENTS_MAX_MB, 10), MAX_FILE_MB_CAP) * MB),
        quotaBytes: Math.floor(positiveMb(process.env.ATTACHMENTS_QUOTA_MB, 1024) * MB),
        // A backup zip (#934 export/import): nginx's /api/import/zip allows 1100m.
        importMaxBytes: Math.floor(Math.min(positiveMb(process.env.ATTACHMENTS_IMPORT_MAX_MB, 1100), 1100) * MB)
    };
}

/** The absolute path of a stored attachment; refuses anything outside the volume. */
export function filePath(storagePath) {
    const { dir } = attachmentConfig();
    const abs = path.resolve(dir, storagePath);
    if (!abs.startsWith(dir + path.sep)) throw new Error('attachment path outside ATTACHMENTS_DIR');
    return abs;
}

export async function tempDir() {
    const dir = path.join(attachmentConfig().dir, '.tmp');
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    return dir;
}

/** The display name: no path, no markup characters, at most 120 characters. */
export function displayName(raw) {
    const base = String(raw ?? '').split(/[/\\]/).pop();
    // eslint-disable-next-line no-control-regex
    const clean = base.replace(/[\u0000-\u001f\u007f<>"`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
    return clean || 'file';
}

export function toClientRow(r) {
    return {
        id: r.id, ownerType: r.owner_type, ownerId: r.owner_id, fileName: r.file_name, mime: r.mime,
        size: Number(r.size), createdAt: r.created_at, hasThumbnail: THUMBNAIL_TYPES.includes(r.mime)
    };
}

/** Whether the record exists for this user, and its date for the folder. */
export async function findOwner(userId, ownerType, ownerId, db = pool) {
    const table = OWNER_TABLES[ownerType];
    if (!table) return null;
    const { rows } = await db.query(
        `SELECT ${OWNER_DATE_SQL[ownerType]}::text AS record_date FROM ${table} WHERE user_id = $1 AND id = $2`,
        [userId, ownerId]
    );
    return rows.length ? { recordDate: rows[0].record_date } : null;
}

export async function usedBytes(userId, db = pool) {
    const { rows } = await db.query('SELECT COALESCE(SUM(size), 0)::bigint AS used FROM attachments WHERE user_id = $1', [userId]);
    return Number(rows[0].used);
}

export async function usage(userId, db = pool) {
    const { maxBytes, quotaBytes } = attachmentConfig();
    return { used: await usedBytes(userId, db), quota: quotaBytes, maxFile: maxBytes };
}

async function removeQuietly(p) {
    try { await fs.rm(p, { force: true }); } catch { /* nothing to remove */ }
}

/**
 * Store the upload held in `tempPath` (removed in every case) on `ownerType`
 * `ownerId`. Returns the client row, or null with `dedupe` when the record
 * already holds a file with the same bytes (a zip imported twice). Throws
 * AttachmentError for a refusal.
 */
export async function saveUpload({ userId, ownerType, ownerId, tempPath, fileName, dedupe = false }) {
    let finalPath = null;
    let client = null;
    try {
        // Reading, typing, stripping and hashing need no database: a connection
        // (and the user's lock) is taken only for the quota check, the rename and the row.
        const raw = await fs.readFile(tempPath);
        const mime = sniffFileType(raw);
        if (!mime) throw new AttachmentError({ status: 415, code: 'UNSUPPORTED_FILE_TYPE', message: 'Only JPEG, PNG, WebP, HEIC and PDF files can be attached' });
        let bytes;
        try { bytes = stripImageMetadata(raw, mime); } catch (err) {
            if (err.code === 'UNPARSABLE_IMAGE') throw new AttachmentError({ status: 415, code: 'UNPARSABLE_IMAGE', message: 'The image could not be read; try saving it as a JPEG' });
            throw err;
        }
        const sha256 = createHash('sha256').update(bytes).digest('hex');
        const name = displayName(fileName);
        await fs.writeFile(tempPath, bytes, { mode: 0o600 }); // always: never trust that stripping copied

        client = await pool.connect();
        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock($1, $2::int)', [LOCK_CLASS, userId]);
        const owner = await findOwner(userId, ownerType, ownerId, client);
        if (!owner) throw new AttachmentError({ status: 404, code: 'NOT_FOUND', message: 'Record not found' });
        if (dedupe) {
            const { rowCount } = await client.query(
                'SELECT 1 FROM attachments WHERE user_id = $1 AND owner_type = $2 AND owner_id = $3 AND sha256 = $4 AND detached_at IS NULL',
                [userId, ownerType, ownerId, sha256]
            );
            if (rowCount > 0) {
                await client.query('ROLLBACK');
                return null;
            }
        }
        const { quotaBytes } = attachmentConfig();
        if ((await usedBytes(userId, client)) + bytes.length > quotaBytes) {
            throw new AttachmentError({ status: 413, code: 'QUOTA_EXCEEDED', message: 'Your attachment storage is full' });
        }
        const { rows: [{ email }] } = await client.query('SELECT email FROM users WHERE id = $1', [userId]);
        const { rows: [{ id }] } = await client.query("SELECT nextval(pg_get_serial_sequence('attachments', 'id'))::bigint AS id");
        const storagePath = attachmentPath({ userId, email, recordDate: owner.recordDate, fileName: name, id, mime });
        finalPath = filePath(storagePath);
        await fs.mkdir(path.dirname(finalPath), { recursive: true, mode: 0o700 });
        await fs.rename(tempPath, finalPath);
        const { rows } = await client.query(
            `WITH ins AS (
                INSERT INTO attachments (id, user_id, owner_type, owner_id, file_name, mime, size, sha256, storage_path)
                VALUES ($2, $1, $3, $4, $5, $6, $7, $8, $9) RETURNING ${ROW_SQL}
             ), ${auditCteSql({ table: 'attachments', op: 'create', source: 'ins', rowId: 'ins.id::text', after: recordJsonSql('ins', AUDIT_COLUMNS) })}
             SELECT * FROM ins`,
            [userId, id, ownerType, ownerId, name, mime, bytes.length, sha256, storagePath]
        );
        await client.query('COMMIT');
        finalPath = null;
        return toClientRow(rows[0]);
    } catch (err) {
        if (client) await client.query('ROLLBACK').catch(() => {});
        if (finalPath) await removeQuietly(finalPath);
        throw err;
    } finally {
        client?.release();
        await removeQuietly(tempPath);
    }
}

export async function listFor(userId, ownerType, ownerId, db = pool) {
    const { rows } = await db.query(
        `SELECT ${ROW_SQL}, storage_path FROM attachments WHERE user_id = $1 AND owner_type = $2 AND owner_id = $3 AND detached_at IS NULL ORDER BY id`,
        [userId, ownerType, ownerId]
    );
    // `exists`: whether the file is on the volume (a restore without its tar
    // leaves rows whose file is not), so the dialog can say so instead of
    // offering a download that fails. One record's files, checked in turn.
    const out = [];
    for (const r of rows) {
        let exists = false;
        try { exists = (await fs.lstat(filePath(r.storage_path))).isFile(); } catch { /* missing */ }
        out.push({ ...toClientRow(r), exists });
    }
    return out;
}

/** { ownerType: { ownerId: count } } for the paperclips, in one query. */
export async function summary(userId, db = pool) {
    const { rows } = await db.query(
        'SELECT owner_type, owner_id, count(*)::int AS n FROM attachments WHERE user_id = $1 AND detached_at IS NULL GROUP BY owner_type, owner_id',
        [userId]
    );
    const out = {};
    for (const r of rows) (out[r.owner_type] ||= {})[r.owner_id] = r.n;
    return out;
}

export async function getOne(userId, id, db = pool) {
    const { rows } = await db.query(`SELECT ${ROW_SQL}, storage_path FROM attachments WHERE user_id = $1 AND id = $2 AND detached_at IS NULL`, [userId, id]);
    return rows[0] || null;
}

async function deleteWhere(userId, whereSql, params, db) {
    const { rows } = await db.query(
        `WITH del AS (
            DELETE FROM attachments WHERE user_id = $1 AND ${whereSql} RETURNING ${ROW_SQL}, storage_path
         ), ${auditCteSql({ table: 'attachments', op: 'delete', source: 'del', rowId: 'del.id::text', before: recordJsonSql('del', AUDIT_COLUMNS) })}
         SELECT storage_path FROM del`,
        [userId, ...params]
    );
    for (const r of rows) await removeQuietly(filePath(r.storage_path));
    return rows.length;
}

// Rows and files that already have their audit row (detached ones): gone without another.
async function purgeWhere(whereSql, params, db) {
    const { rows } = await db.query(`DELETE FROM attachments WHERE ${whereSql} RETURNING storage_path`, params);
    for (const r of rows) await removeQuietly(filePath(r.storage_path));
    return rows.length;
}

const SWEEP_BATCH = 500;
const ownerIdList = ownerIds => (ownerIds || []).map(Number).filter(n => Number.isInteger(n) && n > 0);

/** Delete one attachment; false when this user has no such attachment. */
export async function deleteOne(userId, id, db = pool) {
    return (await deleteWhere(userId, 'id = $2 AND detached_at IS NULL', [id], db)) > 0;
}

/** Delete every attachment this user has (an import that replaces everything). */
export async function deleteAllAttachments(userId, db = pool) {
    await purgeWhere('user_id = $1 AND detached_at IS NOT NULL', [userId], db);
    return deleteWhere(userId, 'detached_at IS NULL', [], db);
}

/** Delete every attachment of these records now (an account: its delete cannot be undone). */
export async function deleteAttachmentsFor(userId, ownerType, ownerIds, db = pool) {
    const ids = ownerIdList(ownerIds);
    if (!OWNER_TABLES[ownerType] || ids.length === 0) return 0;
    await purgeWhere('user_id = $1 AND owner_type = $2 AND owner_id = ANY($3::bigint[]) AND detached_at IS NOT NULL', [userId, ownerType, ids], db);
    return deleteWhere(userId, 'owner_type = $2 AND owner_id = ANY($3::bigint[]) AND detached_at IS NULL', [ownerType, ids], db);
}

async function ownerExists(userId, ownerType, ownerId, db) {
    const table = OWNER_TABLES[ownerType]; // a constant of this module, never input
    if (!table) return false;
    const { rows } = await db.query(`SELECT 1 FROM ${table} WHERE user_id = $1 AND id = $2`, [userId, ownerId]);
    return rows.length > 0;
}

// A deleted record's files are kept this long after its delete, off every view
// but still counted in the quota, so Undo or Change history can bring them back
// with it (under its new id); the nightly job removes them after.
export const DETACHED_KEEP_MS = 24 * 60 * 60 * 1000;

/**
 * Take these records' attachments off them (the record was deleted): they stop
 * showing at once, and the audit row says deleted now. Returns the count.
 */
export async function detachAttachmentsFor(userId, ownerType, ownerIds, db = pool) {
    const ids = ownerIdList(ownerIds);
    if (!OWNER_TABLES[ownerType] || ids.length === 0) return 0;
    const { rows } = await db.query(
        `WITH det AS (
            UPDATE attachments SET detached_at = now()
            WHERE user_id = $1 AND owner_type = $2 AND owner_id = ANY($3::bigint[]) AND detached_at IS NULL
            RETURNING ${ROW_SQL}
         ), ${auditCteSql({ table: 'attachments', op: 'delete', source: 'det', rowId: 'det.id::text', before: recordJsonSql('det', AUDIT_COLUMNS) })}
         SELECT count(*)::int AS n FROM det`,
        [userId, ownerType, ids]
    );
    return rows[0].n;
}

/**
 * Put the files a deleted record had back on the record that replaced it (Undo,
 * Change history). Only this user's detached files of that record move, and
 * only onto a record of this user. Returns the count; null when `toId` is not
 * one of this user's records.
 */
export async function reattachAttachments(userId, ownerType, fromId, toId, db = pool) {
    if (!(await ownerExists(userId, ownerType, toId, db))) return null;
    const { rows } = await db.query(
        `WITH re AS (
            UPDATE attachments SET owner_id = $4, detached_at = NULL, row_version = row_version + 1
            WHERE user_id = $1 AND owner_type = $2 AND owner_id = $3 AND detached_at IS NOT NULL
            RETURNING ${ROW_SQL}
         ), ${auditCteSql({ table: 'attachments', op: 'create', source: 're', rowId: 're.id::text', after: recordJsonSql('re', AUDIT_COLUMNS) })}
         SELECT count(*)::int AS n FROM re`,
        [userId, ownerType, fromId, toId]
    );
    return rows[0].n;
}

/** Remove what was detached more than DETACHED_KEEP_MS ago, rows and files. Returns the count. */
export async function purgeDetachedAttachments(nowMs = Date.now(), db = pool) {
    let removed = 0;
    for (;;) {
        const n = await purgeWhere(
            `id IN (SELECT id FROM attachments WHERE detached_at < to_timestamp($1 / 1000.0) LIMIT ${SWEEP_BATCH})`,
            [nowMs - DETACHED_KEEP_MS], db
        );
        removed += n;
        if (n < SWEEP_BATCH) return removed;
    }
}

// ── Clean-up (#934): what a delete by another path left behind ──────────────

// Anything younger is left alone: an upload is written to its folder a moment
// before its row commits, and .tmp holds uploads still arriving.
export const ORPHAN_MIN_AGE_MS = 60 * 60 * 1000;
// A file no row names is moved here, not deleted, and kept this long: a wrong or
// empty database, or a restore of an older dump without its tar, must never cost
// the files themselves. Moving one back puts it in place again.
export const ORPHANED_DIR = '.orphaned';
export const ORPHAN_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

// The owner tables are this module's constants, never input.
// A detached row's record is gone by design: it waits its day instead.
const ORPHAN_SQL = 'detached_at IS NULL AND (' + Object.entries(OWNER_TABLES).map(([type, table]) =>
    `(owner_type = '${type}' AND NOT EXISTS (SELECT 1 FROM ${table} o WHERE o.id = attachments.owner_id AND o.user_id = attachments.user_id))`
).join(' OR ') + ')';

/**
 * Delete the attachments (rows and files) whose record is gone: for one user
 * (an account delete took its transactions with it in the database) or, with
 * no user, for everyone (the nightly sweep). Returns the count.
 */
export async function deleteOrphanAttachments(userId = null, db = pool) {
    const users = userId != null
        ? [userId]
        : (await db.query('SELECT DISTINCT user_id FROM attachments')).rows.map(r => r.user_id);
    let removed = 0;
    for (const u of users) removed += await deleteWhere(u, `(${ORPHAN_SQL})`, [], db);
    return removed;
}

async function listFiles(dir, out = []) {
    let entries;
    try { entries = await fs.readdir(dir, { withFileTypes: true }); } catch (err) {
        if (err.code === 'ENOENT') return out;
        throw err;
    }
    for (const e of entries) {
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) await listFiles(abs, out); // a link is neither: never followed
        else if (e.isFile()) out.push(abs);
    }
    return out;
}

async function olderThan(files, cutoff) {
    const old = [];
    for (const abs of files) {
        try { if ((await fs.stat(abs)).mtimeMs < cutoff) old.push(abs); } catch { /* gone meanwhile */ }
    }
    return old;
}

async function setAside(dir, abs, rel, nowMs) {
    const target = path.join(dir, ORPHANED_DIR, rel);
    try {
        await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
        await fs.rename(abs, target);
        // The 30 days count from now, not from the upload.
        const now = new Date(nowMs);
        await fs.utimes(target, now, now);
        return true;
    } catch (err) {
        console.error('Attachment sweep: could not set a file aside:', err.message);
        return false;
    }
}

/**
 * Abandoned uploads in .tmp go once they are ORPHAN_MIN_AGE_MS old. Files no
 * row names are moved to .orphaned (same path below it) once that old, and
 * removed from there ORPHAN_KEEP_MS later.
 * Returns { filesSetAside, filesPurged, tempRemoved }.
 */
export async function sweepAttachmentFiles(nowMs = Date.now(), db = pool) {
    const { dir } = attachmentConfig();
    const cutoff = nowMs - ORPHAN_MIN_AGE_MS;
    const tmp = path.join(dir, '.tmp');
    let tempRemoved = 0;
    for (const abs of await olderThan(await listFiles(tmp), cutoff)) {
        await removeQuietly(abs);
        tempRemoved++;
    }
    let filesPurged = 0;
    for (const abs of await olderThan(await listFiles(path.join(dir, ORPHANED_DIR)), nowMs - ORPHAN_KEEP_MS)) {
        await removeQuietly(abs);
        filesPurged++;
    }
    let top;
    try { top = await fs.readdir(dir, { withFileTypes: true }); } catch (err) {
        if (err.code === 'ENOENT') return { filesSetAside: 0, filesPurged, tempRemoved };
        throw err;
    }
    const files = [];
    for (const e of top) if (e.isDirectory() && e.name !== '.tmp' && e.name !== ORPHANED_DIR) await listFiles(path.join(dir, e.name), files);
    const candidates = await olderThan(files, cutoff);
    let filesSetAside = 0;
    for (let i = 0; i < candidates.length; i += SWEEP_BATCH) {
        const batch = candidates.slice(i, i + SWEEP_BATCH);
        const rel = batch.map(abs => path.relative(dir, abs).split(path.sep).join('/'));
        const { rows } = await db.query('SELECT storage_path FROM attachments WHERE storage_path = ANY($1::text[])', [rel]);
        const known = new Set(rows.map(r => r.storage_path));
        for (let j = 0; j < batch.length; j++) {
            if (known.has(rel[j])) continue;
            if (await setAside(dir, batch[j], rel[j], nowMs)) filesSetAside++;
        }
    }
    return { filesSetAside, filesPurged, tempRemoved };
}
