// #934: the folder layout the owner chose, built only on the server:
// <emailslug>-<userId>/<yyyy>/<mm>/<dd>/<nameslug>-<id>.<ext>
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachmentPath, slugify, EXTENSION_BY_MIME } from '../src/attachments/paths.js';

const base = { userId: 3, email: 'Jason.K+bills@Example.com', recordDate: '2026-12-24', fileName: 'Receipt Costco.JPG', id: 142, mime: 'image/jpeg' };

test('the documented example', () => {
    assert.equal(attachmentPath(base), 'jason-k-bills-3/2026/12/24/receipt-costco-142.jpg');
});

test('the extension follows the detected type, never the name', () => {
    assert.equal(attachmentPath({ ...base, fileName: 'invoice.exe', mime: 'application/pdf' }), 'jason-k-bills-3/2026/12/24/invoice-142.pdf');
    assert.equal(attachmentPath({ ...base, fileName: 'photo.png.html', mime: 'image/png' }), 'jason-k-bills-3/2026/12/24/photo-png-142.png');
    assert.deepEqual(EXTENSION_BY_MIME, { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf' });
    assert.throws(() => attachmentPath({ ...base, mime: 'text/html' }));
});

test('no part of an uploaded name can leave its folder', () => {
    for (const evil of ['../../etc/passwd', '..\\..\\boot.ini', '/abs/path.jpg', 'a\0b.jpg', '....', '.hidden', 'C:\\x.jpg']) {
        const p = attachmentPath({ ...base, fileName: evil });
        assert.match(p, /^jason-k-bills-3\/2026\/12\/24\/[a-z0-9-]+-142\.jpg$/, evil);
        assert.ok(!p.includes('..'));
    }
});

test('names are slugs of a-z, 0-9 and -, at most 40 characters, "file" when nothing is left', () => {
    assert.equal(slugify('  Ünïcödé  Größe — 50% off!!  '), 'unicode-grosse-50-off');
    assert.equal(slugify('日本語'), '');
    assert.equal(attachmentPath({ ...base, fileName: '日本語.jpg' }), 'jason-k-bills-3/2026/12/24/file-142.jpg');
    assert.equal(attachmentPath({ ...base, fileName: '' }), 'jason-k-bills-3/2026/12/24/file-142.jpg');
    const long = attachmentPath({ ...base, fileName: `${'a'.repeat(100)}.jpg` }).split('/').pop();
    assert.equal(long, `${'a'.repeat(40)}-142.jpg`);
    assert.ok(!/^-|-$/.test(slugify('--a--')));
});

test('the user folder falls back to "user" when the email has no usable letters', () => {
    assert.equal(attachmentPath({ ...base, email: '+++@example.com' }).split('/')[0], 'user-3');
    assert.equal(attachmentPath({ ...base, email: null }).split('/')[0], 'user-3');
});

test('the date is the record date when it is a real date, else the upload date', () => {
    assert.equal(attachmentPath({ ...base, recordDate: '2026-03-05' }).split('/').slice(1, 4).join('/'), '2026/03/05');
    const now = new Date('2027-01-02T10:00:00Z');
    for (const bad of [null, undefined, '', '2026-13-40', '../../x', 'yesterday']) {
        assert.equal(attachmentPath({ ...base, recordDate: bad, now }).split('/').slice(1, 4).join('/'), '2027/01/02', String(bad));
    }
});

test('ids must be positive integers', () => {
    for (const bad of [0, -1, 1.5, '7', null]) assert.throws(() => attachmentPath({ ...base, id: bad }), String(bad));
    assert.throws(() => attachmentPath({ ...base, userId: '3/..' }));
});
