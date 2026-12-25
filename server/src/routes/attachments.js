// #934: receipts and documents on records. POST streams one file (multipart)
// to a temp file with the size cap enforced as it arrives, then the store
// types it by its bytes, strips location and files it. Downloads are always
// attachments under a sandbox CSP with nosniff, so a hostile PDF can never
// run in the app's origin; thumbnails (JPEG, PNG and WebP only) are served
// inline under the same headers. Another user's attachment is 404.
import express from 'express';
import rateLimit from 'express-rate-limit';
import busboy from 'busboy';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { THUMBNAIL_TYPES } from '../attachments/fileType.js';
import {
    OWNER_TYPES, AttachmentError, attachmentConfig, tempDir, findOwner, saveUpload,
    listFor, summary, usage, getOne, deleteOne, filePath, toClientRow, reattachAttachments
} from '../attachments/store.js';

const router = express.Router();

const limiter = (max, what) => rateLimit({
    windowMs: 60 * 1000,
    max,
    keyGenerator: req => `user:${req.userId}`,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: `Too many ${what}, try again later` } }
});
export const ATTACHMENT_RATE_LIMITS = { upload: 30, read: 300, delete: 60 };
const uploadLimiter = limiter(ATTACHMENT_RATE_LIMITS.upload, 'uploads');
const readLimiter = limiter(ATTACHMENT_RATE_LIMITS.read, 'requests');
const deleteLimiter = limiter(ATTACHMENT_RATE_LIMITS.delete, 'deletes');

const SANDBOX_HEADERS = {
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "sandbox; default-src 'none'",
    'Cache-Control': 'private, no-store'
};

const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });
const isId = v => typeof v === 'string' && /^\d{1,15}$/.test(v) && Number(v) > 0;
const isBodyId = v => Number.isSafeInteger(v) && v > 0;

function owner(query) {
    const { ownerType, ownerId } = query;
    if (!OWNER_TYPES.includes(ownerType) || !isId(ownerId)) return null;
    return { ownerType, ownerId: Number(ownerId) };
}

// RFC 5987: the name as UTF-8, percent-encoded, so no quoting can break the header.
function contentDisposition(name) {
    const encoded = encodeURIComponent(name).replace(/['()*]/g, c => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    return `attachment; filename*=UTF-8''${encoded}`;
}

// Stream the one file part to `tempPath`. Resolves { fileName, tooLarge } or
// { fileName: null } when there was no file; rejects when the client goes away.
function receiveFile(req, maxBytes, tempPath) {
    return new Promise((resolve, reject) => {
        let bb;
        try {
            bb = busboy({ headers: req.headers, limits: { files: 1, fileSize: maxBytes, fields: 0, parts: 1 } });
        } catch {
            reject(new AttachmentError({ status: 400, code: 'BAD_REQUEST', message: 'Send the file as multipart/form-data' }));
            return;
        }
        let fileName = null;
        let tooLarge = false;
        let writing = null;
        let fileStream = null;
        let settled = false;
        const done = (fn, value) => { if (!settled) { settled = true; fn(value); } };
        bb.on('file', (_field, file, info) => {
            if (fileName !== null) { file.resume(); return; }
            fileName = info.filename || 'file';
            fileStream = file;
            file.on('limit', () => { tooLarge = true; });
            writing = pipeline(file, fs.createWriteStream(tempPath, { mode: 0o600 }));
        });
        bb.on('error', () => done(reject, new AttachmentError({ status: 400, code: 'BAD_REQUEST', message: 'The upload could not be read' })));
        bb.on('close', async () => {
            try { if (writing) await writing; done(resolve, { fileName, tooLarge }); } catch (err) { done(reject, err); }
        });
        req.on('close', () => {
            if (req.complete || settled) return;
            fileStream?.destroy(new Error('client aborted'));
            const aborted = new AttachmentError({ status: 400, code: 'BAD_REQUEST', message: 'The upload was interrupted' });
            (writing || Promise.resolve()).catch(() => {}).finally(() => done(reject, aborted));
        });
        req.pipe(bb);
    });
}

router.post('/', uploadLimiter, async (req, res, next) => {
    const target = owner(req.query);
    if (!target) return fail(res, 400, 'BAD_REQUEST', 'ownerType and ownerId are required');
    let tempPath = null;
    let reply;
    try {
        const found = await findOwner(req.userId, target.ownerType, target.ownerId);
        if (!found) return fail(res, 404, 'NOT_FOUND', 'Record not found');
        const { maxBytes } = attachmentConfig();
        tempPath = path.join(await tempDir(), randomUUID());
        const { fileName, tooLarge } = await receiveFile(req, maxBytes, tempPath);
        if (fileName === null) {
            reply = { status: 400, code: 'BAD_REQUEST', message: 'No file was sent' };
        } else if (tooLarge) {
            reply = { status: 413, code: 'FILE_TOO_LARGE', message: `Files can be at most ${Math.round(maxBytes / (1024 * 1024))} MB` };
        } else {
            const row = await saveUpload({ userId: req.userId, ...target, tempPath, fileName });
            tempPath = null; // saveUpload removed it
            reply = { status: 201, row };
        }
    } catch (err) {
        if (!(err instanceof AttachmentError)) reply = { error: err };
        else reply = { status: err.status, code: err.code, message: err.message };
    }
    // The temp file goes before the answer does, so nothing is left once the client hears back.
    if (tempPath) await fs.promises.rm(tempPath, { force: true }).catch(() => {});
    if (reply.error) return next(reply.error);
    if (reply.row) return res.status(201).json(reply.row);
    // req.destroyed is true once the body has been read; only the socket says the client left.
    if (!res.headersSent && !req.socket.destroyed) fail(res, reply.status, reply.code, reply.message);
});

router.get('/', readLimiter, async (req, res, next) => {
    const target = owner(req.query);
    if (!target) return fail(res, 400, 'BAD_REQUEST', 'ownerType and ownerId are required');
    try { res.json(await listFor(req.userId, target.ownerType, target.ownerId)); } catch (err) { next(err); }
});

router.get('/summary', readLimiter, async (req, res, next) => {
    try { res.json(await summary(req.userId)); } catch (err) { next(err); }
});

router.get('/usage', readLimiter, async (req, res, next) => {
    try { res.json(await usage(req.userId)); } catch (err) { next(err); }
});

async function sendFile(req, res, next, { inline }) {
    try {
        if (!isId(req.params.id)) return fail(res, 404, 'NOT_FOUND', 'Attachment not found');
        const row = await getOne(req.userId, Number(req.params.id));
        if (!row || (inline && !THUMBNAIL_TYPES.includes(row.mime))) return fail(res, 404, 'NOT_FOUND', 'Attachment not found');
        const abs = filePath(row.storage_path);
        // lstat: a link put in a file's place is never followed out of the volume.
        let stat;
        try { stat = await fs.promises.lstat(abs); } catch { stat = null; }
        if (!stat?.isFile()) return fail(res, 410, 'FILE_MISSING', 'The file for this attachment is missing');
        res.set({
            ...SANDBOX_HEADERS,
            'Content-Type': row.mime,
            'Content-Length': String(stat.size),
            'Content-Disposition': inline ? 'inline' : contentDisposition(toClientRow(row).fileName)
        });
        await pipeline(fs.createReadStream(abs), res);
    } catch (err) {
        if (!res.headersSent) next(err); else res.destroy(err);
    }
}

router.get('/:id', readLimiter, (req, res, next) => sendFile(req, res, next, { inline: false }));
router.get('/:id/thumbnail', readLimiter, (req, res, next) => sendFile(req, res, next, { inline: true }));

// Undo and Change history re-create a deleted record under a new id: its
// files, detached by the delete and kept a day, move to it.
router.post('/reattach', deleteLimiter, async (req, res, next) => {
    const { ownerType, fromId, toId } = req.body || {};
    if (!OWNER_TYPES.includes(ownerType) || !isBodyId(fromId) || !isBodyId(toId)) {
        return fail(res, 400, 'BAD_REQUEST', 'ownerType, fromId and toId are required');
    }
    try {
        const reattached = await reattachAttachments(req.userId, ownerType, fromId, toId);
        if (reattached === null) return fail(res, 404, 'NOT_FOUND', 'Record not found');
        res.json({ reattached });
    } catch (err) { next(err); }
});

router.delete('/:id', deleteLimiter, async (req, res, next) => {
    try {
        if (!isId(req.params.id)) return fail(res, 404, 'NOT_FOUND', 'Attachment not found');
        if (!(await deleteOne(req.userId, Number(req.params.id)))) return fail(res, 404, 'NOT_FOUND', 'Attachment not found');
        res.status(204).end();
    } catch (err) { next(err); }
});

export default router;
