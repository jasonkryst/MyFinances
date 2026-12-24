// #934: attachments. Files are typed by their bytes, stripped of location,
// stored under a browsable server-built path, downloaded only as attachments
// in a sandbox, and never reachable by another user or a read-only token.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-attach-'));
process.env.ATTACHMENTS_DIR = DIR;

const { createApp } = await import('../src/app.js');
const { pool } = await import('../src/db.js');
const { resetDb, createTestUser, loginTestUser } = await import('./helpers/testDb.js');
const { isDeniedPath } = await import('../src/auth/apiTokens.js');

let server, baseUrl, cookies, user;
let testRun = 0;

before(() => {
    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
    server.close();
    await pool.end();
    fs.rmSync(DIR, { recursive: true, force: true });
});

async function login(email, password) {
    const res = await loginTestUser(baseUrl, email, password);
    return res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
}
const auth = c => ({ Cookie: c, 'X-CSRF-Token': c.match(/csrf=([^;]+)/)[1] });

beforeEach(async () => {
    await resetDb();
    await pool.query('TRUNCATE attachments RESTART IDENTITY CASCADE');
    fs.rmSync(DIR, { recursive: true, force: true });
    fs.mkdirSync(DIR, { recursive: true });
    delete process.env.ATTACHMENTS_MAX_MB;
    delete process.env.ATTACHMENTS_QUOTA_MB;
    // The rate limiters key on the user id and live as long as the app: give
    // each test users of its own (resetDb restarts the ids).
    await pool.query("SELECT setval('users_id_seq', $1)", [1000 * ++testRun]);
    user = await createTestUser('Jason.K@example.com');
    cookies = await login(user.email, user.password);
});

async function json(method, p, body, c = cookies) {
    const res = await fetch(`${baseUrl}${p}`, { method, headers: { ...auth(c), 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function upload(ownerType, ownerId, bytes, name, c = cookies, type = 'application/octet-stream') {
    const form = new FormData();
    form.append('file', new Blob([bytes], { type }), name);
    const res = await fetch(`${baseUrl}/api/attachments?ownerType=${ownerType}&ownerId=${ownerId}`, { method: 'POST', headers: auth(c), body: form });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
}

const b = (...parts) => Buffer.concat(parts.map(p => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))));
const JPEG_WITH_GPS = b([0xFF, 0xD8, 0xFF, 0xE1, 0x00, 0x1D], 'Exif', [0, 0], 'MM GPS-SECRET 51.5N', [0, 0],
    [0xFF, 0xDA, 0x00, 0x08, 1, 1, 0, 0, 63, 0], 'scan', [0xFF, 0xD9]);
const chunk = (type, data) => { const td = b(type, data); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td)); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); return b(len, td, crc); };
const PNG = b([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], chunk('IHDR', Buffer.alloc(13, 1)), chunk('IEND', b()));
const PDF = b('%PDF-1.4\n%%EOF');
const sha256 = buf => createHash('sha256').update(buf).digest('hex');
const tmpFiles = () => (fs.existsSync(path.join(DIR, '.tmp')) ? fs.readdirSync(path.join(DIR, '.tmp')) : []);

async function aDebt(c = cookies) {
    return (await json('POST', '/api/debts', { name: 'Visa', accountBalance: 500, interestRate: 20, minimumPayment: 25 }, c)).body.id;
}

test('a JPEG is stored without its location, under the browsable path, with a sanitized name', async () => {
    const accountId = (await json('POST', '/api/accounts', { name: 'Checking', type: 'checking', startingBalance: 0, interestRate: 0 })).body.id;
    const tx = (await json('POST', '/api/manual-transactions', { accountId, date: '2026-03-05', amount: -42.5, name: 'Groceries', category: 'Food' })).body.id;
    const res = await upload('manualTransaction', tx, JPEG_WITH_GPS, '../../evil<script>Receipt.jpg');
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const row = res.body;
    assert.equal(row.mime, 'image/jpeg');
    assert.equal(row.hasThumbnail, true);
    assert.ok(!/[/<>\\]/.test(row.fileName), row.fileName);
    const { rows } = await pool.query('SELECT storage_path, sha256, size FROM attachments WHERE id = $1', [row.id]);
    assert.equal(rows[0].storage_path, `jason-k-${user.id}/2026/03/05/evil-script-receipt-${row.id}.jpg`);
    const stored = fs.readFileSync(path.join(DIR, rows[0].storage_path));
    assert.ok(!stored.includes(Buffer.from('GPS-SECRET')));
    assert.equal(rows[0].sha256, sha256(stored));
    assert.equal(Number(rows[0].size), stored.length);
    assert.deepEqual(tmpFiles(), []);
});

test('an attachment on a record without a date is filed under the upload date', async () => {
    const debt = await aDebt();
    const res = await upload('debt', debt, PDF, 'Loan agreement.pdf');
    assert.equal(res.status, 201);
    const today = new Date().toISOString().slice(0, 10).replace(/-/g, '/');
    const { rows } = await pool.query('SELECT storage_path FROM attachments');
    assert.equal(rows[0].storage_path, `jason-k-${user.id}/${today}/loan-agreement-${res.body.id}.pdf`);
});

test('a file whose bytes are not an accepted type is refused, whatever it is called', async () => {
    const debt = await aDebt();
    for (const [bytes, name] of [[b('<html><script>alert(1)</script>'), 'receipt.jpg'], [b('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'x.png'], [b('GIF89a'), 'a.gif']]) {
        const res = await upload('debt', debt, bytes, name, cookies, 'image/jpeg');
        assert.equal(res.status, 415, name);
        assert.equal(res.body.error.code, 'UNSUPPORTED_FILE_TYPE');
    }
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM attachments')).rows[0].n, 0);
    assert.deepEqual(tmpFiles(), []);
});

test('a broken image is refused rather than stored with its metadata', async () => {
    const res = await upload('debt', await aDebt(), b([0xFF, 0xD8, 0xFF, 0xE1, 0xFF, 0xFF, 1]), 'cut.jpg');
    assert.equal(res.status, 415);
    assert.equal(res.body.error.code, 'UNPARSABLE_IMAGE');
    assert.deepEqual(tmpFiles(), []);
});

test('a file over the size limit is cut off mid-stream with 413 and leaves nothing behind', async () => {
    process.env.ATTACHMENTS_MAX_MB = '1';
    const res = await upload('debt', await aDebt(), Buffer.concat([PDF, Buffer.alloc(1024 * 1024 + 10)]), 'big.pdf');
    assert.equal(res.status, 413);
    assert.equal(res.body.error.code, 'FILE_TOO_LARGE');
    assert.deepEqual(tmpFiles(), []);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM attachments')).rows[0].n, 0);
});

test('the quota counts what is already stored', async () => {
    process.env.ATTACHMENTS_QUOTA_MB = '1';
    const debt = await aDebt();
    assert.equal((await upload('debt', debt, Buffer.concat([PDF, Buffer.alloc(900 * 1024)]), 'a.pdf')).status, 201);
    const res = await upload('debt', debt, Buffer.concat([PDF, Buffer.alloc(200 * 1024)]), 'b.pdf');
    assert.equal(res.status, 413);
    assert.equal(res.body.error.code, 'QUOTA_EXCEEDED');
    const usage = await json('GET', '/api/attachments/usage');
    assert.equal(usage.status, 200);
    assert.equal(usage.body.quota, 1024 * 1024);
    assert.ok(usage.body.used >= 900 * 1024 && usage.body.used < 1024 * 1024);
    assert.equal(usage.body.maxFile, 10 * 1024 * 1024);
});

test('the largest-file setting is capped at 100 MB (nginx lets 101m through)', async () => {
    process.env.ATTACHMENTS_MAX_MB = '500';
    assert.equal((await json('GET', '/api/attachments/usage')).body.maxFile, 100 * 1024 * 1024);
    process.env.ATTACHMENTS_MAX_MB = 'lots';
    assert.equal((await json('GET', '/api/attachments/usage')).body.maxFile, 10 * 1024 * 1024);
});

test('an upload the client abandons leaves no temp file and no row', async () => {
    const debt = await aDebt();
    const controller = new AbortController();
    const boundary = 'abortboundary';
    const stream = new ReadableStream({
        start(ctl) {
            ctl.enqueue(new TextEncoder().encode(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="a.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4\n`));
            ctl.enqueue(new Uint8Array(64 * 1024));
            setTimeout(() => controller.abort(), 150);
        }
    });
    await fetch(`${baseUrl}/api/attachments?ownerType=debt&ownerId=${debt}`, {
        method: 'POST', headers: { ...auth(cookies), 'Content-Type': `multipart/form-data; boundary=${boundary}` }, body: stream, duplex: 'half', signal: controller.signal
    }).catch(() => {});
    for (let i = 0; i < 40 && tmpFiles().length; i++) await new Promise(r => setTimeout(r, 50));
    assert.deepEqual(tmpFiles(), []);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM attachments')).rows[0].n, 0);
});

test('a record of another user, an unknown owner type or a bad id is refused', async () => {
    const other = await createTestUser('other@example.com');
    const otherCookies = await login(other.email, other.password);
    const theirDebt = await aDebt(otherCookies);
    assert.equal((await upload('debt', theirDebt, PDF, 'x.pdf')).status, 404);
    assert.equal((await upload('cat', 1, PDF, 'x.pdf')).status, 400);
    assert.equal((await upload('debt', 'abc', PDF, 'x.pdf')).status, 400);
    assert.equal((await upload('debt', 999999, PDF, 'x.pdf')).status, 404);
    assert.deepEqual(tmpFiles(), []);
});

test('list and summary show only this user\'s attachments, per record', async () => {
    const d1 = await aDebt(); const d2 = await aDebt();
    await upload('debt', d1, PDF, 'a.pdf'); await upload('debt', d1, PNG, 'b.png'); await upload('debt', d2, PDF, 'c.pdf');
    const other = await createTestUser('other@example.com');
    const oc = await login(other.email, other.password);
    await upload('debt', await aDebt(oc), PDF, 'theirs.pdf', oc);
    const list = await json('GET', `/api/attachments?ownerType=debt&ownerId=${d1}`);
    assert.equal(list.status, 200);
    assert.deepEqual(list.body.map(r => r.fileName).sort(), ['a.pdf', 'b.png']);
    assert.deepEqual(Object.keys(list.body[0]).sort(), ['createdAt', 'fileName', 'hasThumbnail', 'id', 'mime', 'ownerId', 'ownerType', 'size']);
    const summary = await json('GET', '/api/attachments/summary');
    assert.deepEqual(summary.body, { debt: { [d1]: 2, [d2]: 1 } });
});

test('a download is always an attachment in a sandbox, and a thumbnail only for images', async () => {
    const debt = await aDebt();
    const pdf = (await upload('debt', debt, PDF, 'Statement Dec.pdf')).body;
    const png = (await upload('debt', debt, PNG, 'pic.png')).body;
    const res = await fetch(`${baseUrl}/api/attachments/${pdf.id}`, { headers: auth(cookies) });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    assert.equal(res.headers.get('content-disposition'), "attachment; filename*=UTF-8''Statement%20Dec.pdf");
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(res.headers.get('content-security-policy'), "sandbox; default-src 'none'");
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(PDF));
    const thumbPdf = await fetch(`${baseUrl}/api/attachments/${pdf.id}/thumbnail`, { headers: auth(cookies) });
    await thumbPdf.arrayBuffer();
    assert.equal(thumbPdf.status, 404);
    const thumb = await fetch(`${baseUrl}/api/attachments/${png.id}/thumbnail`, { headers: auth(cookies) });
    assert.equal(thumb.status, 200);
    assert.equal(thumb.headers.get('content-type'), 'image/png');
    assert.equal(thumb.headers.get('content-disposition'), 'inline');
    assert.equal(thumb.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(thumb.headers.get('content-security-policy'), "sandbox; default-src 'none'");
    assert.ok(Buffer.from(await thumb.arrayBuffer()).equals(PNG));
});

test('another user\'s attachment is 404 for download, thumbnail and delete', async () => {
    const mine = (await upload('debt', await aDebt(), PNG, 'p.png')).body;
    const other = await createTestUser('other@example.com');
    const oc = await login(other.email, other.password);
    for (const [method, p] of [['GET', `/api/attachments/${mine.id}`], ['GET', `/api/attachments/${mine.id}/thumbnail`], ['DELETE', `/api/attachments/${mine.id}`]]) {
        const res = await fetch(`${baseUrl}${p}`, { method, headers: auth(oc) });
        await res.arrayBuffer();
        assert.equal(res.status, 404, `${method} ${p}`);
    }
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM attachments')).rows[0].n, 1);
});

test('a row whose file is gone answers 410 FILE_MISSING', async () => {
    const row = (await upload('debt', await aDebt(), PDF, 'a.pdf')).body;
    const { rows } = await pool.query('SELECT storage_path FROM attachments WHERE id = $1', [row.id]);
    fs.rmSync(path.join(DIR, rows[0].storage_path));
    const res = await fetch(`${baseUrl}/api/attachments/${row.id}`, { headers: auth(cookies) });
    assert.equal(res.status, 410);
    assert.equal((await res.json()).error.code, 'FILE_MISSING');
});

test('delete removes the row and the file, and the audit row names it without its contents', async () => {
    const row = (await upload('debt', await aDebt(), PDF, 'a.pdf')).body;
    const { rows } = await pool.query('SELECT storage_path FROM attachments WHERE id = $1', [row.id]);
    const res = await fetch(`${baseUrl}/api/attachments/${row.id}`, { method: 'DELETE', headers: auth(cookies) });
    assert.equal(res.status, 204);
    assert.ok(!fs.existsSync(path.join(DIR, rows[0].storage_path)));
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM attachments')).rows[0].n, 0);
    const audit = (await pool.query("SELECT op, before, after FROM audit_log WHERE table_name = 'attachments' ORDER BY id")).rows;
    assert.deepEqual(audit.map(a => a.op), ['create', 'delete']);
    assert.equal(audit[1].before.fileName, 'a.pdf');
    assert.ok(!JSON.stringify(audit).includes('PDF-1.4'));
});

test('a read-only API token is refused on every attachments route', async () => {
    const row = (await upload('debt', await aDebt(), PNG, 'p.png')).body;
    const minted = await fetch(`${baseUrl}/api/api-tokens`, { method: 'POST', headers: { ...auth(cookies), 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Dashboard' }) });
    assert.equal(minted.status, 201);
    const { token } = await minted.json();
    const routes = [['GET', '/api/attachments?ownerType=debt&ownerId=1'], ['GET', '/api/attachments/summary'], ['GET', '/api/attachments/usage'],
        ['GET', `/api/attachments/${row.id}`], ['GET', `/api/attachments/${row.id}/thumbnail`], ['DELETE', `/api/attachments/${row.id}`], ['POST', '/api/attachments?ownerType=debt&ownerId=1']];
    for (const [method, p] of routes) {
        const res = await fetch(`${baseUrl}${p}`, { method, headers: { Authorization: `Bearer ${token}` } });
        await res.arrayBuffer();
        assert.equal(res.status, 403, `${method} ${p}`);
    }
    for (const p of ['/api/attachments', '/api/attachments/5', '/api/attachments/summary']) assert.equal(isDeniedPath(p), true, p);
    assert.equal((await pool.query('SELECT count(*)::int AS n FROM attachments')).rows[0].n, 1);
});

test('uploads are rate-limited per user', async () => {
    // A user id no earlier test used: the limiter keys on it and lives as long as the app.
    await pool.query("SELECT setval('users_id_seq', 5000)");
    const fresh = await createTestUser('limits@example.com');
    cookies = await login(fresh.email, fresh.password);
    const debt = await aDebt();
    let limited = null;
    for (let i = 0; i < 31 && !limited; i++) {
        const res = await upload('debt', debt, PDF, `f${i}.pdf`);
        if (res.status === 429) limited = res;
    }
    assert.ok(limited, 'the 31st upload in a minute is refused');
    assert.equal(limited.body.error.code, 'RATE_LIMITED');
});

// ── Task 3: attachments follow their record's delete ─────────────────────
const storedPaths = async () => (await pool.query('SELECT storage_path FROM attachments ORDER BY id')).rows.map(r => r.storage_path);

test('deleting a debt deletes its attachments and their files', async () => {
    const keep = await aDebt(); const gone = await aDebt();
    await upload('debt', keep, PDF, 'keep.pdf');
    await upload('debt', gone, PDF, 'gone.pdf'); await upload('debt', gone, PNG, 'gone.png');
    const before = await storedPaths();
    const res = await fetch(`${baseUrl}/api/debts/${gone}`, { method: 'DELETE', headers: auth(cookies) });
    assert.equal(res.status, 204);
    const after = await storedPaths();
    assert.equal(after.length, 1);
    assert.match(after[0], /keep-\d+\.pdf$/);
    for (const p of before.filter(x => !after.includes(x))) assert.ok(!fs.existsSync(path.join(DIR, p)), p);
    assert.ok(fs.existsSync(path.join(DIR, after[0])));
});

test('deleting every debt at once deletes all their attachments', async () => {
    await upload('debt', await aDebt(), PDF, 'a.pdf'); await upload('debt', await aDebt(), PDF, 'b.pdf');
    const before = await storedPaths();
    const res = await fetch(`${baseUrl}/api/debts`, { method: 'DELETE', headers: auth(cookies) });
    assert.equal(res.status, 204);
    assert.deepEqual(await storedPaths(), []);
    for (const p of before) assert.ok(!fs.existsSync(path.join(DIR, p)), p);
});

test('deleting an account deletes its attachments and its posted rows\' (which go with it); a manual transaction keeps its own', async () => {
    const accountId = (await json('POST', '/api/accounts', { name: 'Checking', type: 'checking', startingBalance: 0, interestRate: 0 })).body.id;
    // manual_transactions.account_id is ON DELETE SET NULL: the transaction stays.
    const tx = (await json('POST', '/api/manual-transactions', { accountId, date: '2026-03-05', amount: -10, name: 'Gas', category: 'Auto' })).body.id;
    // posted_transactions.account_id is ON DELETE CASCADE: the row goes with the account.
    const { rows: [posted] } = await pool.query(
        `INSERT INTO posted_transactions (user_id, account_id, source_type, source_id, occurrence_date, posted_date, amount, name)
         VALUES ($1, $2, 'recurring', 1, '2026-03-01', '2026-03-02', -20, 'Rent') RETURNING id`, [user.id, accountId]);
    await upload('account', accountId, PDF, 'statement.pdf');
    await upload('postedTransaction', posted.id, PNG, 'rent.png');
    await upload('manualTransaction', tx, PNG, 'receipt.png');
    const before = await storedPaths();
    const res = await fetch(`${baseUrl}/api/accounts/${accountId}`, { method: 'DELETE', headers: auth(cookies) });
    assert.equal(res.status, 204);
    const after = await storedPaths();
    assert.equal(after.length, 1, after.join(', '));
    assert.match(after[0], /receipt-\d+\.png$/);
    for (const p of before.filter(x => !after.includes(x))) assert.ok(!fs.existsSync(path.join(DIR, p)), p);
    assert.ok(fs.existsSync(path.join(DIR, after[0])));
});

test("one user's delete never touches another user's attachments", async () => {
    const other = await createTestUser('other@example.com');
    const oc = await login(other.email, other.password);
    await upload('debt', await aDebt(oc), PDF, 'theirs.pdf', oc);
    await upload('debt', await aDebt(), PDF, 'mine.pdf');
    await fetch(`${baseUrl}/api/debts`, { method: 'DELETE', headers: auth(cookies) });
    const left = await storedPaths();
    assert.equal(left.length, 1);
    assert.match(left[0], /^other-\d+\//);
    assert.ok(fs.existsSync(path.join(DIR, left[0])));
});

test('an import that replaces everything removes the attachments there were', async () => {
    const debt = await aDebt();
    await upload('debt', debt, PDF, 'old.pdf');
    const [old] = await storedPaths();
    const res = await json('POST', '/api/import', { mode: 'replace', data: { debts: [{ id: 1, name: 'New', accountBalance: 1, interestRate: 1, minimumPayment: 1 }] } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(await storedPaths(), []);
    assert.ok(!fs.existsSync(path.join(DIR, old)));
    const merge = await json('POST', '/api/import', { mode: 'merge', data: { debts: [] } });
    assert.equal(merge.status, 200);
});

test('a merge import keeps the attachments there are', async () => {
    const debt = await aDebt();
    await upload('debt', debt, PDF, 'keep.pdf');
    const res = await json('POST', '/api/import', { mode: 'merge', data: { debts: [{ id: 77, name: 'Other', accountBalance: 1, interestRate: 1, minimumPayment: 1 }] } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((await storedPaths()).length, 1);
});
