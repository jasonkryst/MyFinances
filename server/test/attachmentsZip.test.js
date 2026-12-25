// #934: a backup zip holds the JSON backup and every attached file:
//   data.json, attachments.json ([{ id, ownerType, ownerId, fileName, mime, sha256, path }]),
//   attachments/<id>
// Export streams it; import checks the whole archive before writing anything,
// imports the data in one transaction, then files each attachment on the
// record its owner became, through the same typing, stripping and quota as an
// upload.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import yauzl from 'yauzl';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mf-attach-zip-'));
process.env.ATTACHMENTS_DIR = DIR;

const { createApp } = await import('../src/app.js');
const { pool } = await import('../src/db.js');
const { resetDb, createTestUser, loginTestUser } = await import('./helpers/testDb.js');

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
    delete process.env.ATTACHMENTS_QUOTA_MB;
    delete process.env.ATTACHMENTS_IMPORT_MAX_MB;
    // The rate limiters key on the user id and live as long as the app: give
    // each test users of its own (resetDb restarts the ids).
    await pool.query("SELECT setval('users_id_seq', $1)", [1000 * ++testRun]);
    user = await createTestUser('zip@example.com');
    cookies = await login(user.email, user.password);
});

const b = (...parts) => Buffer.concat(parts.map(p => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))));
const chunk = (type, data) => { const td = b(type, data); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td)); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); return b(len, td, crc); };
const PNG = b([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], chunk('IHDR', Buffer.alloc(13, 1)), chunk('IEND', b()));
const PDF = b('%PDF-1.4\n%%EOF');
const sha256 = buf => createHash('sha256').update(buf).digest('hex');
const tmpFiles = () => (fs.existsSync(path.join(DIR, '.tmp')) ? fs.readdirSync(path.join(DIR, '.tmp')) : []);
const count = async (table, c = null) => (await pool.query(`SELECT count(*)::int AS n FROM ${table}${c ? ` WHERE ${c}` : ''}`)).rows[0].n;

async function json(method, p, body, c = cookies) {
    const res = await fetch(`${baseUrl}${p}`, { method, headers: { ...auth(c), 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
}
async function upload(ownerType, ownerId, bytes, name, c = cookies) {
    const form = new FormData();
    form.append('file', new Blob([bytes]), name);
    const res = await fetch(`${baseUrl}/api/attachments?ownerType=${ownerType}&ownerId=${ownerId}`, { method: 'POST', headers: auth(c), body: form });
    return { status: res.status, body: await res.json() };
}
async function importZip(zip, mode = 'replace', c = cookies) {
    const res = await fetch(`${baseUrl}/api/import/zip?mode=${mode}`, { method: 'POST', headers: { ...auth(c), 'Content-Type': 'application/zip' }, body: zip });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
}

// A minimal ZIP writer, so a test can build what no zip library would write:
// unsafe names, sizes that lie, ten thousand entries. `declared` overrides the
// uncompressed size written in the headers; `deflate` compresses the entry.
function makeZip(entries) {
    const locals = []; const centrals = []; let offset = 0;
    for (const { name, data, declared, deflate = false } of entries) {
        const nameBuf = Buffer.from(name, 'utf8');
        const body = deflate ? zlib.deflateRawSync(data) : data;
        const size = declared ?? data.length;
        const crc = zlib.crc32(data);
        const head = Buffer.alloc(30);
        head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6);
        head.writeUInt16LE(deflate ? 8 : 0, 8); head.writeUInt16LE(0, 10); head.writeUInt16LE(0x21, 12);
        head.writeUInt32LE(crc, 14); head.writeUInt32LE(body.length, 18); head.writeUInt32LE(size, 22);
        head.writeUInt16LE(nameBuf.length, 26); head.writeUInt16LE(0, 28);
        const cen = Buffer.alloc(46);
        cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(0x0800, 8);
        cen.writeUInt16LE(deflate ? 8 : 0, 10); cen.writeUInt16LE(0, 12); cen.writeUInt16LE(0x21, 14);
        cen.writeUInt32LE(crc, 16); cen.writeUInt32LE(body.length, 20); cen.writeUInt32LE(size, 24);
        cen.writeUInt16LE(nameBuf.length, 28); cen.writeUInt32LE(offset, 42);
        locals.push(head, nameBuf, body); centrals.push(cen, nameBuf);
        offset += 30 + nameBuf.length + body.length;
    }
    const cd = Buffer.concat(centrals);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
    return Buffer.concat([...locals, cd, end]);
}

function readZip(buf) {
    return new Promise((resolve, reject) => {
        yauzl.fromBuffer(buf, { lazyEntries: true }, (err, zip) => {
            if (err) return reject(err);
            const out = {};
            zip.on('entry', entry => zip.openReadStream(entry, (e, s) => {
                if (e) return reject(e);
                const parts = [];
                s.on('data', d => parts.push(d)).on('end', () => { out[entry.fileName] = Buffer.concat(parts); zip.readEntry(); });
            }));
            zip.on('end', () => resolve(out)).on('error', reject);
            zip.readEntry();
        });
    });
}

const backupWith = debts => ({ version: '8.47.0', debts, accounts: [] });
const entry = (id, ownerType, ownerId, data, extra = {}) => ({
    meta: { id, ownerType, ownerId, fileName: `f${id}.pdf`, mime: 'application/pdf', sha256: sha256(data), path: `attachments/${id}`, ...extra },
    file: { name: `attachments/${id}`, data }
});
function backupZip(data, items, more = []) {
    return makeZip([
        { name: 'data.json', data: Buffer.from(JSON.stringify(data)) },
        { name: 'attachments.json', data: Buffer.from(JSON.stringify(items.map(i => i.meta))) },
        ...items.map(i => i.file),
        ...more
    ]);
}

test('export streams the backup, its attachments list and each file', async () => {
    const debt = (await json('POST', '/api/debts', { name: 'Visa', accountBalance: 500, interestRate: 20, minimumPayment: 25 })).body.id;
    const a = (await upload('debt', debt, PDF, 'Agreement.pdf')).body;
    const p = (await upload('debt', debt, PNG, 'Card.png')).body;
    const data = backupWith([{ id: debt, name: 'Visa' }]);
    const res = await fetch(`${baseUrl}/api/export/zip`, { method: 'POST', headers: { ...auth(cookies), 'Content-Type': 'application/json' }, body: JSON.stringify({ data }) });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/zip');
    assert.match(res.headers.get('content-disposition'), /^attachment; filename="myfinances-backup-\d{4}-\d{2}-\d{2}\.zip"$/);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    const files = await readZip(Buffer.from(await res.arrayBuffer()));
    assert.deepEqual(Object.keys(files).sort(), ['attachments.json', `attachments/${a.id}`, `attachments/${p.id}`, 'data.json'].sort());
    assert.deepEqual(JSON.parse(files['data.json']), data);
    const list = JSON.parse(files['attachments.json']);
    assert.deepEqual(list.map(x => x.id).sort(), [a.id, p.id].sort());
    for (const item of list) {
        assert.equal(item.path, `attachments/${item.id}`);
        assert.equal(item.ownerType, 'debt');
        assert.equal(item.ownerId, debt);
        assert.equal(sha256(files[item.path]), item.sha256);
    }
    assert.ok(files[`attachments/${p.id}`].equals(PNG));
});

test('export leaves out another user\'s files, and a file that is gone, instead of failing', async () => {
    const other = await createTestUser('other@example.com');
    const oc = await login(other.email, other.password);
    const theirDebt = (await json('POST', '/api/debts', { name: 'Theirs', accountBalance: 1, interestRate: 1, minimumPayment: 1 }, oc)).body.id;
    await upload('debt', theirDebt, PDF, 'theirs.pdf', oc);
    const debt = (await json('POST', '/api/debts', { name: 'Visa', accountBalance: 500, interestRate: 20, minimumPayment: 25 })).body.id;
    const gone = (await upload('debt', debt, PDF, 'gone.pdf')).body;
    const { rows } = await pool.query('SELECT storage_path FROM attachments WHERE id = $1', [gone.id]);
    fs.rmSync(path.join(DIR, rows[0].storage_path));
    const res = await fetch(`${baseUrl}/api/export/zip`, { method: 'POST', headers: { ...auth(cookies), 'Content-Type': 'application/json' }, body: JSON.stringify({ data: backupWith([]) }) });
    const files = await readZip(Buffer.from(await res.arrayBuffer()));
    assert.deepEqual(Object.keys(files).sort(), ['attachments.json', 'data.json']);
    assert.deepEqual(JSON.parse(files['attachments.json']), [], 'a file that is gone is not in the list');
});

test('a zip imports into a fresh user: the data, and each file on the record its owner became', async () => {
    const a = entry(7, 'debt', 41, PDF);
    const p = { ...entry(8, 'debt', 41, PNG), meta: { ...entry(8, 'debt', 41, PNG).meta, fileName: 'Card.png', mime: 'image/png' } };
    const res = await importZip(backupZip(backupWith([{ id: 41, name: 'Visa', accountBalance: 500, interestRate: 20, minimumPayment: 25 }]), [a, p]));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.attachments, { imported: 2, skipped: 0 });
    const { rows: [debt] } = await pool.query('SELECT id FROM debts WHERE user_id = $1', [user.id]);
    const { rows } = await pool.query('SELECT owner_type, owner_id, file_name, sha256, storage_path FROM attachments WHERE user_id = $1 ORDER BY file_name', [user.id]);
    assert.deepEqual(rows.map(r => [r.owner_type, r.owner_id, r.file_name]), [['debt', debt.id, 'Card.png'], ['debt', debt.id, 'f7.pdf']]);
    assert.ok(fs.readFileSync(path.join(DIR, rows[0].storage_path)).equals(PNG));
    assert.ok(fs.readFileSync(path.join(DIR, rows[1].storage_path)).equals(PDF));
    assert.deepEqual(tmpFiles(), []);
});

test('an attachment whose record was not imported is skipped with a warning', async () => {
    const orphan = entry(9, 'debt', 999, PDF);
    const badType = { ...entry(10, 'cat', 41, PDF) };
    const res = await importZip(backupZip(backupWith([{ id: 41, name: 'Visa', accountBalance: 1, interestRate: 1, minimumPayment: 1 }]), [orphan, badType]));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.attachments, { imported: 0, skipped: 2 });
    assert.ok(res.body.warnings.some(w => /f9\.pdf/.test(JSON.stringify(w))), JSON.stringify(res.body.warnings));
    assert.equal(await count('attachments'), 0);
    assert.equal(await count('debts'), 1, 'the data still imported');
});

test('unsafe or unexpected names refuse the whole zip before anything is written', async () => {
    for (const name of ['../x', '/etc/x', 'attachments/../../x', 'attachments/7/../../x', 'C:\\x', 'attachments\\7', 'other.txt', 'attachments/abc']) {
        const zip = backupZip(backupWith([{ id: 41, name: 'Visa', accountBalance: 1, interestRate: 1, minimumPayment: 1 }]), [], [{ name, data: PDF }]);
        const res = await importZip(zip);
        assert.equal(res.status, 400, name);
        assert.equal(res.body.error.code, 'ZIP_INVALID', name);
    }
    assert.equal(await count('debts'), 0);
    assert.equal(await count('attachments'), 0);
    assert.deepEqual(tmpFiles(), []);
});

test('a zip without data.json, a repeated name or something that is not a zip is refused', async () => {
    const noData = makeZip([{ name: 'attachments.json', data: Buffer.from('[]') }]);
    const twice = makeZip([{ name: 'data.json', data: Buffer.from('{}') }, { name: 'data.json', data: Buffer.from('{}') }]);
    for (const body of [noData, twice, Buffer.from('not a zip at all'), PDF]) {
        const res = await importZip(body);
        assert.equal(res.status, 400);
        assert.equal(res.body.error.code, 'ZIP_INVALID');
    }
    const badMode = await importZip(noData, 'sideways');
    assert.equal(badMode.status, 400);
    assert.deepEqual(tmpFiles(), []);
});

test('more than 10 000 entries is refused', async () => {
    const many = Array.from({ length: 10001 }, (_, i) => ({ name: `attachments/${i + 1}`, data: Buffer.from('x') }));
    const res = await importZip(makeZip([{ name: 'data.json', data: Buffer.from('{}') }, ...many]));
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'ZIP_INVALID');
    assert.equal(await count('attachments'), 0);
});

test('files that would not fit in the quota refuse the zip before anything is written', async () => {
    process.env.ATTACHMENTS_QUOTA_MB = '1';
    const big = entry(7, 'debt', 41, Buffer.concat([PDF, Buffer.alloc(700 * 1024)]));
    const big2 = entry(8, 'debt', 41, Buffer.concat([PDF, Buffer.alloc(700 * 1024)]));
    const res = await importZip(backupZip(backupWith([{ id: 41, name: 'Visa', accountBalance: 1, interestRate: 1, minimumPayment: 1 }]), [big, big2]));
    assert.equal(res.status, 413);
    assert.equal(res.body.error.code, 'QUOTA_EXCEEDED');
    assert.equal(await count('debts'), 0);
});

test('a zip larger than the import limit is cut off with 413', async () => {
    process.env.ATTACHMENTS_IMPORT_MAX_MB = '1';
    const res = await importZip(Buffer.concat([backupZip(backupWith([]), []), Buffer.alloc(1024 * 1024 + 10)]));
    assert.equal(res.status, 413);
    assert.equal(res.body.error.code, 'FILE_TOO_LARGE');
    assert.deepEqual(tmpFiles(), []);
});

test('an entry that holds more than its declared size is cut off and not stored', async () => {
    const real = Buffer.concat([PDF, Buffer.alloc(64 * 1024, 7)]);
    const meta = { id: 7, ownerType: 'debt', ownerId: 41, fileName: 'lies.pdf', mime: 'application/pdf', sha256: sha256(real), path: 'attachments/7' };
    const zip = makeZip([
        { name: 'data.json', data: Buffer.from(JSON.stringify(backupWith([{ id: 41, name: 'Visa', accountBalance: 1, interestRate: 1, minimumPayment: 1 }]))) },
        { name: 'attachments.json', data: Buffer.from(JSON.stringify([meta])) },
        { name: 'attachments/7', data: real, declared: 100, deflate: true }
    ]);
    const res = await importZip(zip);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.attachments, { imported: 0, skipped: 1 });
    assert.equal(await count('attachments'), 0);
    assert.deepEqual(tmpFiles(), []);
});

test('data.json that holds more than it declares refuses the zip', async () => {
    const data = Buffer.from(JSON.stringify(backupWith([{ id: 41, name: 'Visa', accountBalance: 1, interestRate: 1, minimumPayment: 1 }])));
    const res = await importZip(makeZip([{ name: 'data.json', data, declared: 5, deflate: true }]));
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, 'ZIP_INVALID');
    assert.equal(await count('debts'), 0);
});

test('a file whose bytes are not its type is skipped, like an upload would be', async () => {
    const html = Buffer.from('<html><script>alert(1)</script></html>');
    const res = await importZip(backupZip(backupWith([{ id: 41, name: 'Visa', accountBalance: 1, interestRate: 1, minimumPayment: 1 }]), [entry(7, 'debt', 41, html)]));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.attachments, { imported: 0, skipped: 1 });
    assert.equal(await count('attachments'), 0);
});

test('replace removes the attachments there were; merge adds without repeating one', async () => {
    const debt = (await json('POST', '/api/debts', { name: 'Old', accountBalance: 1, interestRate: 1, minimumPayment: 1 })).body.id;
    await upload('debt', debt, PNG, 'old.png');
    const { rows: [old] } = await pool.query('SELECT storage_path FROM attachments');
    const zip = backupZip(backupWith([{ id: 41, name: 'Visa', accountBalance: 1, interestRate: 1, minimumPayment: 1 }]), [entry(7, 'debt', 41, PDF)]);
    assert.equal((await importZip(zip, 'replace')).status, 200);
    const after = (await pool.query('SELECT file_name FROM attachments')).rows.map(r => r.file_name);
    assert.deepEqual(after, ['f7.pdf']);
    assert.ok(!fs.existsSync(path.join(DIR, old.storage_path)), 'the old file is gone');
    const again = await importZip(zip, 'merge');
    assert.equal(again.status, 200, JSON.stringify(again.body));
    assert.deepEqual(again.body.attachments, { imported: 0, skipped: 1 });
    assert.equal(await count('attachments'), 1, 'the same file on the same record is not added twice');
});

test('another user\'s data is untouched by an import', async () => {
    const other = await createTestUser('other@example.com');
    const oc = await login(other.email, other.password);
    const theirDebt = (await json('POST', '/api/debts', { name: 'Theirs', accountBalance: 1, interestRate: 1, minimumPayment: 1 }, oc)).body.id;
    await upload('debt', theirDebt, PDF, 'theirs.pdf', oc);
    await importZip(backupZip(backupWith([]), []), 'replace');
    assert.equal(await count('attachments', `user_id = ${other.id}`), 1);
    assert.equal(await count('debts', `user_id = ${other.id}`), 1);
});

// Review findings: once the data has committed, the answer must say so.
test('a file that fails to store after the data committed is a warning on a 200, never a 500', async () => {
    // A plain file where the user's folder must go: every save fails with a filesystem error.
    fs.writeFileSync(path.join(DIR, `zip-${user.id}`), 'not a folder');
    const res = await importZip(backupZip(backupWith([{ id: 41, name: 'Visa', accountBalance: 500, interestRate: 20, minimumPayment: 25 }]), [entry(7, 'debt', 41, PDF)]));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.deepEqual(res.body.attachments, { imported: 0, skipped: 1 });
    assert.ok(res.body.warnings.some(w => w.recordType === 'Attachment' && w.recordName === 'f7.pdf'), JSON.stringify(res.body.warnings));
    assert.equal(await count('debts', `user_id = ${user.id}`), 1, 'the data is in');
    assert.equal(await count('attachments'), 0);
    assert.deepEqual(tmpFiles(), []);
});

test('a replace zip whose data.json holds no data is refused and changes nothing', async () => {
    const before = await json('POST', '/api/debts', { name: 'Keep me', accountBalance: 10, interestRate: 1, minimumPayment: 1 });
    assert.equal(before.status, 201);
    for (const data of [{ version: '8.47.0' }, { version: '8.47.0', debts: [], accounts: [], settings: [] }]) {
        const res = await importZip(backupZip(data, []));
        assert.equal(res.status, 400, JSON.stringify(res.body));
        assert.equal(res.body.error.code, 'ZIP_INVALID');
    }
    assert.equal(await count('debts', `user_id = ${user.id}`), 1);
    // Merging nothing is harmless, so it is allowed.
    assert.equal((await importZip(backupZip({ version: '8.47.0' }, []), 'merge')).status, 200);
});

test('a second zip import while one is running is turned away', async () => {
    // The first upload stays open until we end it.
    let release;
    const held = new Promise(r => { release = r; });
    const body = new ReadableStream({
        async start(controller) {
            controller.enqueue(new Uint8Array(Buffer.from('PK')));
            await held;
            controller.close();
        }
    });
    const first = fetch(`${baseUrl}/api/import/zip?mode=merge`, { method: 'POST', headers: { ...auth(cookies), 'Content-Type': 'application/zip' }, body, duplex: 'half' });
    let second;
    try {
        await new Promise(r => setTimeout(r, 300));
        second = await importZip(backupZip(backupWith([]), []), 'merge');
    } finally {
        release(); // never leave the first upload open, or the server cannot close
    }
    assert.equal(second.status, 429, JSON.stringify(second.body));
    assert.equal(second.body.error.code, 'RATE_LIMITED');
    const done = await first;
    await done.text();
    assert.equal(done.status, 400); // not a zip
    // Once it is over, the next one runs.
    assert.equal((await importZip(backupZip(backupWith([{ id: 2, name: 'After', accountBalance: 1, interestRate: 1, minimumPayment: 1 }]), []), 'merge')).status, 200);
});

test('a zip import sent with a JSON content type is answered, not left hanging', async () => {
    const res = await fetch(`${baseUrl}/api/import/zip?mode=merge`, {
        method: 'POST', headers: { ...auth(cookies), 'Content-Type': 'application/json' }, body: '{"a":1}', signal: AbortSignal.timeout(15000)
    });
    const body = await res.json();
    assert.equal(res.status, 400);
    assert.equal(body.error.code, 'ZIP_INVALID');
});

test('export opens one file at a time, however many there are', async () => {
    const debt = (await json('POST', '/api/debts', { name: 'Many', accountBalance: 1, interestRate: 1, minimumPayment: 1 })).body.id;
    for (let i = 0; i < 25; i++) {
        const res = await upload('debt', debt, Buffer.concat([PDF, Buffer.from(` ${i}`)]), `f${i}.pdf`);
        assert.equal(res.status, 201, JSON.stringify(res.body));
    }
    const original = fs.createReadStream;
    let open = 0;
    let most = 0;
    fs.createReadStream = function (...args) {
        const stream = original.apply(this, args);
        if (String(args[0]).startsWith(DIR)) {
            open++; most = Math.max(most, open);
            stream.once('close', () => { open--; });
        }
        return stream;
    };
    try {
        const res = await fetch(`${baseUrl}/api/export/zip`, { method: 'POST', headers: { ...auth(cookies), 'Content-Type': 'application/json' }, body: JSON.stringify({ data: { debts: [] } }) });
        assert.equal(res.status, 200);
        const names = Object.keys(await readZip(Buffer.from(await res.arrayBuffer())));
        assert.equal(names.filter(n => n.startsWith('attachments/')).length, 25);
    } finally {
        fs.createReadStream = original;
    }
    assert.ok(most <= 2, `at most 2 files open at once, saw ${most}`);
});
