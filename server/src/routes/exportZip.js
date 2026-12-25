// #934: POST /api/export/zip. The browser sends the JSON backup it would
// otherwise download; the answer is a zip of it, attachments.json (what each
// file is and which record it hangs on) and every attached file, streamed as
// it is read. Files are stored without compression (photos and PDFs are
// compressed already). A file missing from the volume is left out of both.
import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'node:fs';
import { pipeline } from 'node:stream/promises';
import yazl from 'yazl';
import { pool } from '../db.js';
import { filePath } from '../attachments/store.js';
import { IMPORT_BODY_LIMIT } from './import.js';
import { dayPeriodKey } from '../jobs/periods.js';

const exportLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 10,
    keyGenerator: req => `user:${req.userId}`,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: { code: 'RATE_LIMITED', message: 'Too many exports, try again later' } }
});

const isPlainObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const router = express.Router();

router.post('/zip', exportLimiter, express.json({ limit: IMPORT_BODY_LIMIT }), async (req, res, next) => {
    const { data } = isPlainObject(req.body) ? req.body : {};
    if (!isPlainObject(data)) return res.status(400).json({ error: { code: 'VALIDATION_FAILED', message: 'data must be an object' } });
    try {
        const { rows } = await pool.query(
            'SELECT id, owner_type, owner_id, file_name, mime, sha256, created_at, storage_path FROM attachments WHERE user_id = $1 AND detached_at IS NULL ORDER BY id',
            [req.userId]
        );
        const present = [];
        for (const r of rows) {
            const abs = filePath(r.storage_path);
            try {
                const st = await fs.promises.stat(abs);
                if (st.isFile()) present.push({ r, abs, size: st.size });
            } catch { /* gone from the volume: left out */ }
        }
        const zip = new yazl.ZipFile();
        zip.addBuffer(Buffer.from(JSON.stringify(data)), 'data.json');
        zip.addBuffer(Buffer.from(JSON.stringify(present.map(({ r }) => ({
            id: r.id, ownerType: r.owner_type, ownerId: r.owner_id, fileName: r.file_name, mime: r.mime,
            sha256: r.sha256, createdAt: r.created_at, path: `attachments/${r.id}`
        })))), 'attachments.json');
        // Lazy: each file is opened when the zip reaches it, so a large library
        // never holds thousands of descriptors open at once.
        for (const { r, abs, size } of present) {
            zip.addReadStreamLazy(`attachments/${r.id}`, { compress: false, size, mtime: new Date(r.created_at) },
                cb => cb(null, fs.createReadStream(abs)));
        }
        zip.end();
        res.set({
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="myfinances-backup-${dayPeriodKey(new Date())}.zip"`,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff'
        });
        await pipeline(zip.outputStream, res);
    } catch (err) {
        if (!res.headersSent) next(err); else res.destroy(err);
    }
});

export default router;
