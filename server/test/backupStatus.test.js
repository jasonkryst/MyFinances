// Backup status (#582 part B): what the server reads from the read-only
// backup volume. Same rules as server/scripts/backup-healthcheck.sh.
import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { getBackupStatus, parseMaxAgeHours } from '../src/backupStatus.js';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

const NOW = new Date('2026-12-10T12:00:00Z');
const minutesAgo = m => new Date(NOW.getTime() - m * 60000);

async function tmpDir() {
    return fs.mkdtemp(path.join(os.tmpdir(), 'mf-backups-'));
}

// `from` is the clock the age counts back from: NOW for getBackupStatus calls
// that pass `now`, the real clock for the route, which reads `new Date()`.
async function writeDump(dir, name, { minutes = 60, bytes = 100, from = NOW } = {}) {
    const file = path.join(dir, name);
    await fs.writeFile(file, Buffer.alloc(bytes, 1));
    const t = new Date(from.getTime() - minutes * 60000);
    await fs.utimes(file, t, t);
    return file;
}

describe('getBackupStatus', () => {
    test('notConfigured when dir is empty', async () => {
        const s = await getBackupStatus({ dir: '', maxAgeHours: 26, now: NOW });
        assert.deepEqual(s, { state: 'notConfigured', newest: null, count: 0, maxAgeHours: 26 });
    });

    test('missing when the directory does not exist', async () => {
        const s = await getBackupStatus({ dir: path.join(os.tmpdir(), 'mf-no-such-dir-582'), maxAgeHours: 26, now: NOW });
        assert.equal(s.state, 'missing');
        assert.equal(s.newest, null);
        assert.equal(s.count, 0);
    });

    test('missing with no dumps', async () => {
        const dir = await tmpDir();
        await fs.writeFile(path.join(dir, 'notes.txt'), 'x');
        const s = await getBackupStatus({ dir, maxAgeHours: 26, now: NOW });
        assert.equal(s.state, 'missing');
        assert.equal(s.count, 0);
    });

    test('missing when only a .dump.partial exists', async () => {
        const dir = await tmpDir();
        await writeDump(dir, 'myfinances-20261210-020000.dump.partial', { minutes: 5 });
        const s = await getBackupStatus({ dir, maxAgeHours: 26, now: NOW });
        assert.equal(s.state, 'missing');
        assert.equal(s.count, 0);
    });

    test('missing when the newest dump is empty', async () => {
        const dir = await tmpDir();
        await writeDump(dir, 'myfinances-20261209-020000.dump', { minutes: 600 });
        await writeDump(dir, 'myfinances-20261210-020000.dump', { minutes: 10, bytes: 0 });
        const s = await getBackupStatus({ dir, maxAgeHours: 26, now: NOW });
        assert.equal(s.state, 'missing');
        assert.equal(s.newest.name, 'myfinances-20261210-020000.dump');
        assert.equal(s.newest.sizeBytes, 0);
    });

    test('ok just under the limit', async () => {
        const dir = await tmpDir();
        await writeDump(dir, 'myfinances-a.dump', { minutes: 26 * 60 - 1, bytes: 1234 });
        const s = await getBackupStatus({ dir, maxAgeHours: 26, now: NOW });
        assert.equal(s.state, 'ok');
        assert.equal(s.count, 1);
        assert.deepEqual(s.newest, {
            name: 'myfinances-a.dump',
            modifiedAt: minutesAgo(26 * 60 - 1).toISOString(),
            sizeBytes: 1234,
            ageMinutes: 26 * 60 - 1,
            version: null,
            beforeVersion: null,
            attachmentsBytes: null,
        });
        assert.equal(s.maxAgeHours, 26);
    });

    test('#934: the newest dump says how big the attachments tar beside it is', async () => {
        const dir = await tmpDir();
        await writeDump(dir, 'myfinances-20261209-020000-v8.47.0.dump', { minutes: 600 });
        await writeDump(dir, 'myfinances-20261209-020000-v8.47.0.attachments.tar', { minutes: 600, bytes: 4096 });
        await writeDump(dir, 'myfinances-20261210-020000-v8.47.0.dump', { minutes: 10 });
        const without = await getBackupStatus({ dir, maxAgeHours: 26, now: NOW });
        assert.equal(without.newest.name, 'myfinances-20261210-020000-v8.47.0.dump');
        assert.equal(without.newest.attachmentsBytes, null, 'the older tar is not the newest dump\'s');
        assert.equal(without.count, 2, 'a tar is not a backup of its own');
        await writeDump(dir, 'myfinances-20261210-020000-v8.47.0.attachments.tar', { minutes: 10, bytes: 2048 });
        await writeDump(dir, 'myfinances-20261210-020000-v8.47.0.attachments.tar.partial', { minutes: 1, bytes: 9 });
        const withTar = await getBackupStatus({ dir, maxAgeHours: 26, now: NOW });
        assert.equal(withTar.newest.attachmentsBytes, 2048);
        assert.equal(withTar.count, 2);
    });

    test('reads the version that made the newest dump from its name', async () => {
        for (const [name, version, beforeVersion] of [
            ['myfinances-20261217-020000-v8.33.0.dump', '8.33.0', null],
            ['myfinances-20261217-020000-v8.33.0-before-v8.34.0.dump', '8.33.0', '8.34.0'],
            ['myfinances-20261217-020000-unknown-before-v8.33.0.dump', null, '8.33.0'],
            ['myfinances-20261217-020000-unknown.dump', null, null],
            ['myfinances-20261217-020000.dump', null, null],
        ]) {
            const dir = await tmpDir();
            await writeDump(dir, name);
            const { newest } = await getBackupStatus({ dir, maxAgeHours: 26, now: NOW });
            assert.deepEqual([newest.version, newest.beforeVersion], [version, beforeVersion], name);
        }
    });

    test('stale exactly at the limit (whole minutes, like find -mmin)', async () => {
        const dir = await tmpDir();
        await writeDump(dir, 'myfinances-a.dump', { minutes: 26 * 60 });
        const s = await getBackupStatus({ dir, maxAgeHours: 26, now: NOW });
        assert.equal(s.state, 'stale');
        assert.equal(s.newest.ageMinutes, 26 * 60);
    });

    test('ageMinutes is whole minutes (rounded down)', async () => {
        const dir = await tmpDir();
        const file = await writeDump(dir, 'myfinances-a.dump');
        const t = new Date(NOW.getTime() - (90 * 60000 + 59000));
        await fs.utimes(file, t, t);
        const s = await getBackupStatus({ dir, maxAgeHours: 26, now: NOW });
        assert.equal(s.newest.ageMinutes, 90);
    });

    test('newest by modification time, ties broken by name', async () => {
        const dir = await tmpDir();
        await writeDump(dir, 'myfinances-z-old.dump', { minutes: 300 });
        await writeDump(dir, 'myfinances-b.dump', { minutes: 30 });
        await writeDump(dir, 'myfinances-c.dump', { minutes: 30 });
        const s = await getBackupStatus({ dir, maxAgeHours: 26, now: NOW });
        assert.equal(s.newest.name, 'myfinances-c.dump');
        assert.equal(s.count, 3);
    });

    test('count ignores .partial files, other names and directories', async () => {
        const dir = await tmpDir();
        await writeDump(dir, 'myfinances-a.dump');
        await writeDump(dir, 'myfinances-b.dump.partial');
        await writeDump(dir, 'other-c.dump');
        await fs.mkdir(path.join(dir, 'myfinances-d.dump'));
        const s = await getBackupStatus({ dir, maxAgeHours: 26, now: NOW });
        assert.equal(s.count, 1);
        assert.equal(s.newest.name, 'myfinances-a.dump');
    });

    test('a symlink to a dump is followed', async (t) => {
        const dir = await tmpDir();
        const real = await tmpDir();
        const target = await writeDump(real, 'payload', { minutes: 15, bytes: 50 });
        try {
            await fs.symlink(target, path.join(dir, 'myfinances-link.dump'));
        } catch (err) {
            if (err.code === 'EPERM') { t.skip('symlinks need privileges on this host'); return; }
            throw err;
        }
        const s = await getBackupStatus({ dir, maxAgeHours: 26, now: NOW });
        assert.equal(s.state, 'ok');
        assert.equal(s.newest.sizeBytes, 50);
    });
});

describe('parseMaxAgeHours', () => {
    test('strips CR/LF', () => assert.equal(parseMaxAgeHours('26\r\n'), 26));
    test('a unit suffix falls back to 26', () => assert.equal(parseMaxAgeHours('170h'), 26));
    test('0 falls back to 26', () => assert.equal(parseMaxAgeHours('0'), 26));
    test('empty or missing falls back to 26', () => {
        assert.equal(parseMaxAgeHours(''), 26);
        assert.equal(parseMaxAgeHours(undefined), 26);
    });
    test('a whole number is kept', () => assert.equal(parseMaxAgeHours('48'), 48));
    test('a fraction falls back to 26', () => assert.equal(parseMaxAgeHours('1.5'), 26));
});

describe('GET /api/backups/status', () => {
    let server, baseUrl, cookies, dir;
    const saved = {};

    before(async () => {
        dir = await tmpDir();
        // The route uses the real clock: a dump dated from the fixed NOW turned
        // stale 26 hours after it (2026-12-11) and failed every run since.
        await writeDump(dir, 'myfinances-x.dump', { minutes: 5, from: new Date() });
        for (const k of ['BACKUP_DIR', 'BACKUP_MAX_AGE_HOURS']) saved[k] = process.env[k];
        process.env.BACKUP_DIR = dir;
        process.env.BACKUP_MAX_AGE_HOURS = '26';
        const app = createApp();
        server = app.listen(0);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(async () => {
        for (const [k, v] of Object.entries(saved)) {
            if (v === undefined) delete process.env[k]; else process.env[k] = v;
        }
        server.close();
        await pool.end();
    });

    beforeEach(async () => {
        await resetDb();
        const user = await createTestUser();
        const loginRes = await loginTestUser(baseUrl, user.email, user.password);
        cookies = loginRes.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    });

    test('401 without a session', async () => {
        const res = await fetch(`${baseUrl}/api/backups/status`);
        await res.text();
        assert.equal(res.status, 401);
    });

    test('200 with the status shape', async () => {
        const res = await fetch(`${baseUrl}/api/backups/status`, { headers: { Cookie: cookies } });
        const body = await res.json();
        assert.equal(res.status, 200);
        assert.equal(body.state, 'ok');
        assert.equal(body.count, 1);
        assert.equal(body.maxAgeHours, 26);
        assert.equal(body.newest.name, 'myfinances-x.dump');
        assert.equal(typeof body.newest.ageMinutes, 'number');
    });
});
