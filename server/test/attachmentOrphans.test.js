// #934: the nightly sweep. It removes attachment rows whose record went away
// by some path that did not delete them (a database cascade, an import that
// replaced the records), files with no row, and abandoned uploads. Anything
// younger than an hour is left alone, so an upload in flight is never touched.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-orphans-'));
process.env.ATTACHMENTS_DIR = DIR;

const { pool } = await import('../src/db.js');
const { resetDb, createTestUser } = await import('./helpers/testDb.js');
const { attachmentOrphansJob, ORPHAN_MIN_AGE_MS } = await import('../src/jobs/attachmentOrphans.js');
const { JOBS } = await import('../src/jobs/index.js');

let user;
const quiet = { info() {}, warn() {}, error() {} };
const HOUR_AGO = new Date(Date.now() - 2 * 60 * 60 * 1000);

after(async () => {
    await pool.end();
    fs.rmSync(DIR, { recursive: true, force: true });
});
beforeEach(async () => {
    await resetDb();
    await pool.query('TRUNCATE attachments RESTART IDENTITY CASCADE');
    fs.rmSync(DIR, { recursive: true, force: true });
    fs.mkdirSync(DIR, { recursive: true });
    user = await createTestUser('orphans@example.com');
});

function writeFile(rel, { old = true } = {}) {
    const abs = path.join(DIR, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, 'x');
    if (old) fs.utimesSync(abs, HOUR_AGO, HOUR_AGO);
    return abs;
}
async function row(ownerType, ownerId, rel) {
    writeFile(rel);
    const { rows } = await pool.query(
        `INSERT INTO attachments (user_id, owner_type, owner_id, file_name, mime, size, sha256, storage_path)
         VALUES ($1, $2, $3, 'f.pdf', 'application/pdf', 1, 'h', $4) RETURNING id`,
        [user.id, ownerType, ownerId, rel]
    );
    return rows[0].id;
}
async function aDebt() {
    const { rows } = await pool.query("INSERT INTO debts (user_id, name, account_balance, interest_rate, minimum_payment) VALUES ($1, 'Visa', 100, 10, 10) RETURNING id", [user.id]);
    return rows[0].id;
}
const count = async () => (await pool.query('SELECT count(*)::int AS n FROM attachments')).rows[0].n;

test('the sweep is registered and runs daily', () => {
    assert.ok(JOBS.includes(attachmentOrphansJob));
    assert.equal(attachmentOrphansJob.name, 'attachment-orphans');
    assert.equal(attachmentOrphansJob.periodKey(new Date(2026, 11, 24, 15)), attachmentOrphansJob.periodKey(new Date(2026, 11, 24, 2)));
    assert.equal(ORPHAN_MIN_AGE_MS, 60 * 60 * 1000);
});

test('a row whose record is gone is removed with its file; a live one stays', async () => {
    const live = await aDebt(); const dead = await aDebt();
    await row('debt', live, 'u-1/2026/01/01/live-1.pdf');
    await row('debt', dead, 'u-1/2026/01/01/dead-2.pdf');
    await pool.query('DELETE FROM debts WHERE id = $1', [dead]); // a path that skipped the route
    const out = await attachmentOrphansJob.run({ now: new Date(), log: quiet });
    assert.equal(out.rowsRemoved, 1);
    assert.equal(await count(), 1);
    assert.ok(fs.existsSync(path.join(DIR, 'u-1/2026/01/01/live-1.pdf')));
    assert.ok(!fs.existsSync(path.join(DIR, 'u-1/2026/01/01/dead-2.pdf')));
    const audit = (await pool.query("SELECT op FROM audit_log WHERE table_name = 'attachments'")).rows;
    assert.deepEqual(audit.map(a => a.op), ['delete']);
});

test('a file with no row is set aside in .orphaned once it is an hour old, never sooner', async () => {
    const live = await aDebt();
    await row('debt', live, 'u-1/2026/01/01/live-1.pdf');
    writeFile('u-1/2026/01/01/stray-9.pdf');
    writeFile('u-1/2026/01/01/inflight-10.pdf', { old: false });
    const out = await attachmentOrphansJob.run({ now: new Date(), log: quiet });
    assert.equal(out.filesSetAside, 1);
    assert.equal(out.filesPurged, 0);
    assert.ok(!fs.existsSync(path.join(DIR, 'u-1/2026/01/01/stray-9.pdf')));
    assert.ok(fs.existsSync(path.join(DIR, '.orphaned/u-1/2026/01/01/stray-9.pdf')), 'kept, out of the way');
    assert.ok(fs.existsSync(path.join(DIR, 'u-1/2026/01/01/inflight-10.pdf')));
    assert.ok(fs.existsSync(path.join(DIR, 'u-1/2026/01/01/live-1.pdf')));
});

test('a wrong or empty database never costs the files: they are set aside, not deleted', async () => {
    // No rows at all (a new database, a restore of an older dump without its tar).
    writeFile('u-1/2026/01/01/a-1.pdf');
    writeFile('u-2/2026/02/02/b-2.jpg');
    const out = await attachmentOrphansJob.run({ now: new Date(), log: quiet });
    assert.equal(out.filesSetAside, 2);
    assert.ok(fs.existsSync(path.join(DIR, '.orphaned/u-1/2026/01/01/a-1.pdf')));
    assert.ok(fs.existsSync(path.join(DIR, '.orphaned/u-2/2026/02/02/b-2.jpg')));
});

test('a file set aside is removed once it has been there 30 days; a newer one stays', async () => {
    const old = writeFile('.orphaned/u-1/2026/01/01/old-1.pdf');
    fs.utimesSync(old, new Date(Date.now() - 31 * 86400000), new Date(Date.now() - 31 * 86400000));
    const recent = writeFile('.orphaned/u-1/2026/01/01/recent-2.pdf');
    fs.utimesSync(recent, new Date(Date.now() - 29 * 86400000), new Date(Date.now() - 29 * 86400000));
    const out = await attachmentOrphansJob.run({ now: new Date(), log: quiet });
    assert.equal(out.filesPurged, 1);
    assert.equal(out.filesSetAside, 0, '.orphaned is never swept into itself');
    assert.ok(!fs.existsSync(old));
    assert.ok(fs.existsSync(recent));
});

test('abandoned uploads in .tmp go after an hour; fresh ones stay', async () => {
    writeFile('.tmp/old-upload');
    writeFile('.tmp/new-upload', { old: false });
    const out = await attachmentOrphansJob.run({ now: new Date(), log: quiet });
    assert.equal(out.tempRemoved, 1);
    assert.ok(!fs.existsSync(path.join(DIR, '.tmp/old-upload')));
    assert.ok(fs.existsSync(path.join(DIR, '.tmp/new-upload')));
});

test('a second run changes nothing', async () => {
    const dead = await aDebt();
    await row('debt', dead, 'u-1/2026/01/01/dead-2.pdf');
    await pool.query('DELETE FROM debts WHERE id = $1', [dead]);
    writeFile('u-1/2026/01/01/stray-9.pdf');
    writeFile('.tmp/old-upload');
    await attachmentOrphansJob.run({ now: new Date(), log: quiet });
    const again = await attachmentOrphansJob.run({ now: new Date(), log: quiet });
    assert.deepEqual(again, { rowsRemoved: 0, detachedRemoved: 0, filesSetAside: 0, filesPurged: 0, tempRemoved: 0 });
});

test('a missing attachments folder is not an error', async () => {
    fs.rmSync(DIR, { recursive: true, force: true });
    const out = await attachmentOrphansJob.run({ now: new Date(), log: quiet });
    assert.deepEqual(out, { rowsRemoved: 0, detachedRemoved: 0, filesSetAside: 0, filesPurged: 0, tempRemoved: 0 });
    fs.mkdirSync(DIR, { recursive: true });
});

test('a deleted record\'s files go a day after the delete, without a second audit row; newer ones stay', async () => {
    const d = await aDebt();
    const oldId = await row('debt', d, 'u-1/2026/01/01/old-1.pdf');
    const newId = await row('debt', d, 'u-1/2026/01/01/new-2.pdf');
    await pool.query("UPDATE attachments SET detached_at = now() - interval '25 hours' WHERE id = $1", [oldId]);
    await pool.query("UPDATE attachments SET detached_at = now() - interval '23 hours' WHERE id = $1", [newId]);
    const audits = async () => (await pool.query("SELECT count(*)::int AS n FROM audit_log WHERE table_name = 'attachments'")).rows[0].n;
    const before = await audits();
    const out = await attachmentOrphansJob.run({ now: new Date(), log: quiet });
    assert.equal(out.detachedRemoved, 1);
    assert.equal(await count(), 1);
    assert.ok(!fs.existsSync(path.join(DIR, 'u-1/2026/01/01/old-1.pdf')));
    assert.ok(fs.existsSync(path.join(DIR, 'u-1/2026/01/01/new-2.pdf')));
    assert.equal(await audits(), before);
    // A detached row whose record is gone is not an orphan: it waits its day.
    await pool.query('DELETE FROM debts WHERE id = $1', [d]);
    await attachmentOrphansJob.run({ now: new Date(), log: quiet });
    assert.equal(await count(), 1);
});
