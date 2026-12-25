// #934: import a backup zip. The archive is checked whole before anything is
// written: only data.json, attachments.json and attachments/<id> may be in it
// (no other name, no path, no repeat), at most MAX_ENTRIES entries, each file
// within the per-file limit and all of them within the user's free space.
// Then the data imports in one transaction (importState), and each attachment
// is filed on the record its owner became, through saveUpload: typed by its
// bytes, stripped, counted against the quota. yauzl checks every entry's real
// size against the one it declares (validateEntrySizes), so a lying entry is
// cut off rather than trusted.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import yauzl from 'yauzl';
import { attachmentConfig, tempDir, saveUpload, usedBytes, OWNER_TYPES, AttachmentError } from './store.js';

export const MAX_ENTRIES = 10000; // attachment files; data.json and attachments.json come on top
const DATA_MAX_BYTES = 25 * 1024 * 1024; // the JSON import's own limit
const LIST_MAX_BYTES = 5 * 1024 * 1024;
const FILE_ENTRY = /^attachments\/([1-9]\d{0,14})$/;

class ZipInvalid extends AttachmentError {
    constructor(message) { super({ status: 400, code: 'ZIP_INVALID', message }); }
}

const openZip = file => new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, autoClose: false, validateEntrySizes: true, strictFileNames: true, decodeStrings: true }, (err, zip) => {
        if (err) reject(new ZipInvalid('This is not a backup zip'));
        else resolve(zip);
    });
});

function listEntries(zip) {
    return new Promise((resolve, reject) => {
        const entries = [];
        zip.on('entry', e => { entries.push(e); zip.readEntry(); });
        zip.on('end', () => resolve(entries));
        zip.on('error', () => reject(new ZipInvalid('The zip could not be read')));
        zip.readEntry();
    });
}

const openEntry = (zip, entry) => new Promise((resolve, reject) => {
    zip.openReadStream(entry, (err, stream) => (err ? reject(err) : resolve(stream)));
});

async function readEntry(zip, entry, what) {
    try {
        const parts = [];
        for await (const part of await openEntry(zip, entry)) parts.push(part);
        return Buffer.concat(parts);
    } catch {
        throw new ZipInvalid(`${what} in the zip is damaged`);
    }
}

// The checked plan: the entries by name, and the files' declared total.
function checkEntries(entries, maxBytes) {
    const byName = new Map();
    let declared = 0;
    let files = 0;
    for (const e of entries) {
        const name = e.fileName;
        if (name === 'attachments/') continue; // a folder entry some tools add
        if (byName.has(name)) throw new ZipInvalid(`The zip holds ${name} twice`);
        if (e.isEncrypted()) throw new ZipInvalid('The zip is encrypted');
        if (name === 'data.json') {
            if (e.uncompressedSize > DATA_MAX_BYTES) throw new AttachmentError({ status: 413, code: 'FILE_TOO_LARGE', message: 'data.json is larger than 25 MB' });
        } else if (name === 'attachments.json') {
            if (e.uncompressedSize > LIST_MAX_BYTES) throw new ZipInvalid('attachments.json is too large');
        } else if (FILE_ENTRY.test(name)) {
            if (e.uncompressedSize > maxBytes) {
                throw new AttachmentError({ status: 413, code: 'FILE_TOO_LARGE', message: `A file in the zip is larger than ${Math.round(maxBytes / (1024 * 1024))} MB` });
            }
            declared += e.uncompressedSize;
            if (++files > MAX_ENTRIES) throw new ZipInvalid(`A backup zip holds at most ${MAX_ENTRIES} files`);
        } else {
            throw new ZipInvalid('The zip holds something other than a MyFinances backup');
        }
        byName.set(name, e);
    }
    if (!byName.has('data.json')) throw new ZipInvalid('The zip has no data.json');
    return { byName, declared };
}

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const rejected = (fileName, reason) => ({ recordType: 'Attachment', recordName: String(fileName || 'file').slice(0, 120), kind: 'rejected', reason });

// One attachments.json item, or null when it is unusable.
function listItem(raw) {
    if (!isPlainObject(raw)) return null;
    const { id, ownerType, ownerId, fileName } = raw;
    if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(ownerId) || ownerId <= 0) return null;
    return { id, ownerType: String(ownerType ?? ''), ownerId, fileName: typeof fileName === 'string' ? fileName : 'file' };
}

/**
 * Import the zip at `zipPath` for `userId`. Resolves to
 * { warnings, skipped, attachments: { imported, skipped } }.
 */
// The collections and plan values a backup can carry: a data.json with none of them holds no data.
function holdsData(data) {
    return Object.entries(data).some(([key, value]) => {
        if (['version', 'exportedAt', 'monthEndDueDates', 'strategy', 'ledgerSettings', 'forecastSettings'].includes(key)) return false;
        if (Array.isArray(value)) return value.length > 0;
        if (isPlainObject(value)) return Object.keys(value).length > 0;
        return value != null && value !== '';
    });
}

export async function importBackupZip(userId, mode, zipPath, importState) {
    const { maxBytes, quotaBytes } = attachmentConfig();
    const zip = await openZip(zipPath);
    try {
        // Up front, before the directory is read: data.json, attachments.json and a folder entry on top.
        if (zip.entryCount > MAX_ENTRIES + 3) throw new ZipInvalid(`A backup zip holds at most ${MAX_ENTRIES} files`);
        const { byName, declared } = checkEntries(await listEntries(zip), maxBytes);
        const free = quotaBytes - (mode === 'replace' ? 0 : await usedBytes(userId));
        if (declared > free) throw new AttachmentError({ status: 413, code: 'QUOTA_EXCEEDED', message: 'The attachments in this zip do not fit in your storage' });

        let data;
        try { data = JSON.parse((await readEntry(zip, byName.get('data.json'), 'data.json')).toString('utf8')); } catch (err) {
            throw err instanceof ZipInvalid ? err : new ZipInvalid('data.json is not a backup');
        }
        if (!isPlainObject(data)) throw new ZipInvalid('data.json is not a backup');
        let list = [];
        if (byName.has('attachments.json')) {
            try { list = JSON.parse((await readEntry(zip, byName.get('attachments.json'), 'attachments.json')).toString('utf8')); } catch (err) {
                throw err instanceof ZipInvalid ? err : new ZipInvalid('attachments.json is damaged');
            }
            if (!Array.isArray(list) || list.length > MAX_ENTRIES) throw new ZipInvalid('attachments.json is damaged');
        }

        // Replacing everything with nothing would only wipe the account (the JSON
        // import refuses that in the browser, which cannot look inside a zip).
        if (mode === 'replace' && !holdsData(data)) throw new ZipInvalid('data.json holds no data');

        const strategy = isPlainObject(data.strategy) ? data.strategy : null;
        // A replace also removes the attachments there were, once it committed.
        const result = await importState(userId, { mode, data, strategy });

        // The data is in. From here on nothing may fail the request: a file that
        // cannot be stored is a warning, so the answer always says what happened.
        const warnings = [...result.warnings];
        const counts = { imported: 0, skipped: 0 };
        const skip = (name, reason) => { counts.skipped++; warnings.push(rejected(name, reason)); };
        let dir;
        try {
            dir = await tempDir();
        } catch (err) {
            console.error('Zip import: no temp folder for the files:', err);
            for (const raw of list) skip(listItem(raw)?.fileName ?? raw?.fileName, 'The file could not be stored.');
            return { warnings, skipped: result.skipped, attachments: counts };
        }
        for (const raw of list) {
            const item = listItem(raw);
            if (!item) { skip(raw?.fileName, 'The entry in attachments.json is damaged.'); continue; }
            const entry = byName.get(`attachments/${item.id}`);
            const ownerId = OWNER_TYPES.includes(item.ownerType) ? result.idMaps?.[item.ownerType]?.[String(item.ownerId)] : undefined;
            if (!entry) { skip(item.fileName, 'The file is not in the zip.'); continue; }
            if (ownerId == null) { skip(item.fileName, 'Its record was not imported.'); continue; }
            const tempPath = path.join(dir, randomUUID());
            try {
                await pipeline(await openEntry(zip, entry), fs.createWriteStream(tempPath, { mode: 0o600 }));
            } catch {
                await fs.promises.rm(tempPath, { force: true });
                skip(item.fileName, 'The file in the zip is damaged.');
                continue;
            }
            try {
                const row = await saveUpload({ userId, ownerType: item.ownerType, ownerId, tempPath, fileName: item.fileName, dedupe: true });
                if (row) counts.imported++;
                else skip(item.fileName, 'The same file is already attached to this record.');
            } catch (err) {
                if (!(err instanceof AttachmentError)) console.error('Zip import: storing a file failed:', err);
                skip(item.fileName, err instanceof AttachmentError ? err.message : 'The file could not be stored.');
            }
        }
        return { warnings, skipped: result.skipped, attachments: counts };
    } finally {
        zip.close();
    }
}

// Stream the request body to `file`, at most `maxBytes`; past that, keep
// reading (so the client hears the answer) but write nothing more.
function receiveBody(req, file, maxBytes) {
    return new Promise((resolve, reject) => {
        const out = fs.createWriteStream(file, { mode: 0o600 });
        let size = 0;
        let tooLarge = false;
        let settled = false;
        const done = (fn, v) => { if (!settled) { settled = true; fn(v); } };
        req.on('data', part => {
            size += part.length;
            if (size > maxBytes) { tooLarge = true; return; }
            if (!out.write(part)) { req.pause(); out.once('drain', () => req.resume()); }
        });
        req.on('end', () => out.end(() => done(resolve, { tooLarge })));
        req.on('error', err => { out.destroy(); done(reject, err); });
        req.on('close', () => { if (!req.complete) { out.destroy(); done(reject, new AttachmentError({ status: 400, code: 'BAD_REQUEST', message: 'The upload was interrupted' })); } });
        out.on('error', err => done(reject, err));
    });
}

// Users with a zip import running in this process: each can stage a large zip
// and its files, so one at a time.
const running = new Set();

export async function handleZipImport(req, res, next, { importState, ImportRejection, badRequest }) {
    const mode = req.query.mode;
    if (mode !== 'replace' && mode !== 'merge') return badRequest(res, "mode must be 'replace' or 'merge'");
    if (running.has(req.userId)) {
        return res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'A backup import is already running' } });
    }
    running.add(req.userId);
    try {
        await runZipImport(req, res, next, { mode, importState, ImportRejection, badRequest });
    } finally {
        running.delete(req.userId);
    }
}

async function runZipImport(req, res, next, { mode, importState, ImportRejection, badRequest }) {
    const { importMaxBytes } = attachmentConfig();
    let zipPath = null;
    let reply;
    try {
        zipPath = path.join(await tempDir(), `${randomUUID()}.zip`);
        const { tooLarge } = await receiveBody(req, zipPath, importMaxBytes);
        if (tooLarge) {
            reply = { status: 413, body: { error: { code: 'FILE_TOO_LARGE', message: `A backup zip can be at most ${Math.round(importMaxBytes / (1024 * 1024))} MB` } } };
        } else {
            reply = { status: 200, body: await importBackupZip(req.userId, mode, zipPath, importState) };
        }
    } catch (err) {
        if (err instanceof AttachmentError) reply = { status: err.status, body: { error: { code: err.code, message: err.message } } };
        else if (err instanceof ImportRejection) reply = { reject: err };
        else reply = { error: err };
    }
    if (zipPath) await fs.promises.rm(zipPath, { force: true }).catch(() => {});
    if (reply.error) return next(reply.error);
    if (reply.reject) return badRequest(res, reply.reject.message, { collection: reply.reject.collection, index: reply.reject.index });
    if (!res.headersSent && !req.socket.destroyed) res.status(reply.status).json(reply.body);
}
