// Backup status (#582 part B): what the bundled backup service has written to
// the backup volume, which the server mounts read-only. File metadata only:
// the server never opens a dump. The rules match
// server/scripts/backup-healthcheck.sh, so Settings and `docker compose ps`
// never disagree: finished dumps are myfinances-*.dump (never .partial), the
// newest by modification time, empty means missing, and a dump is fresh only
// while its age in whole minutes is below the limit (find -mmin -N).

import fs from 'node:fs/promises';
import path from 'node:path';

export const DEFAULT_MAX_AGE_HOURS = 26;
const DUMP_NAME = /^myfinances-.*\.dump$/;
// The version in the name (#897): -v8.33.0.dump, or -v8.33.0-before-v8.34.0.dump
// (from before an update). "unknown" and older names without one give null.
const DUMP_VERSION = /-(?:v(\d+\.\d+\.\d+)|unknown)(?:-before-v(\d+\.\d+\.\d+))?\.dump$/;

// BACKUP_MAX_AGE_HOURS as the healthcheck reads it: CR/LF stripped (a .env
// saved on Windows), a positive whole number of hours, else the default.
export function parseMaxAgeHours(raw) {
    const s = String(raw ?? '').replace(/[\r\n]/g, '');
    if (!/^[0-9]+$/.test(s)) return DEFAULT_MAX_AGE_HOURS;
    const n = Number(s);
    return n > 0 ? n : DEFAULT_MAX_AGE_HOURS;
}

let warnedUnreadable = false;

async function listDumps(dir) {
    const names = await fs.readdir(dir);
    const dumps = [];
    for (const name of names) {
        if (!DUMP_NAME.test(name)) continue;
        let st;
        try {
            st = await fs.stat(path.join(dir, name)); // follows symlinks
        } catch {
            continue; // removed while listing, or a dangling link
        }
        if (st.isFile()) dumps.push({ name, mtimeMs: st.mtimeMs, size: st.size });
    }
    return dumps;
}

export async function getBackupStatus({ dir, maxAgeHours, now = new Date() }) {
    const hours = parseMaxAgeHours(maxAgeHours);
    const empty = state => ({ state, newest: null, count: 0, maxAgeHours: hours });
    if (!dir) return empty('notConfigured');

    let dumps;
    try {
        dumps = await listDumps(dir);
    } catch (err) {
        if (!warnedUnreadable) {
            warnedUnreadable = true;
            console.warn(`backup status: cannot read ${dir}: ${err.code || err.message}`);
        }
        return empty('missing');
    }
    if (dumps.length === 0) return empty('missing');

    dumps.sort((a, b) => b.mtimeMs - a.mtimeMs || (a.name < b.name ? 1 : a.name > b.name ? -1 : 0));
    const top = dumps[0];
    const ageMinutes = Math.max(0, Math.floor((now.getTime() - top.mtimeMs) / 60000));
    const versions = DUMP_VERSION.exec(top.name) || [];
    // #934: the attachments tar docker-backup.sh writes beside the dump.
    let attachmentsBytes = null;
    try {
        const st = await fs.stat(path.join(dir, top.name.replace(/\.dump$/, '.attachments.tar')));
        if (st.isFile()) attachmentsBytes = st.size;
    } catch { /* no tar beside this dump */ }
    const newest = {
        name: top.name,
        modifiedAt: new Date(top.mtimeMs).toISOString(),
        sizeBytes: top.size,
        ageMinutes,
        version: versions[1] || null,
        beforeVersion: versions[2] || null,
        attachmentsBytes,
    };
    let state;
    if (top.size === 0) state = 'missing';
    else state = ageMinutes < hours * 60 ? 'ok' : 'stale';
    return { state, newest, count: dumps.length, maxAgeHours: hours };
}

// The status for this server's configuration (BACKUP_DIR, BACKUP_MAX_AGE_HOURS).
export function backupStatusFromEnv(now = new Date()) {
    return getBackupStatus({
        dir: (process.env.BACKUP_DIR || '').replace(/[\r\n]/g, ''),
        maxAgeHours: process.env.BACKUP_MAX_AGE_HOURS,
        now,
    });
}
