// #934: uploads are typed by their first bytes, never by name or Content-Type.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sniffFileType, THUMBNAIL_TYPES } from '../src/attachments/fileType.js';

const b = (...parts) => Buffer.concat(parts.map(p => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))));
const ftyp = brand => b([0, 0, 0, 24], 'ftyp', brand, [0, 0, 0, 0], 'mif1', brand);

test('each accepted type is recognised by its magic bytes', () => {
    assert.equal(sniffFileType(b([0xFF, 0xD8, 0xFF, 0xE0], 'rest')), 'image/jpeg');
    assert.equal(sniffFileType(b([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A], 'IHDR')), 'image/png');
    assert.equal(sniffFileType(b('RIFF', [1, 2, 3, 4], 'WEBPVP8 ')), 'image/webp');
    assert.equal(sniffFileType(b('%PDF-1.7\n')), 'application/pdf');
    for (const brand of ['heic', 'heix', 'mif1', 'msf1', 'heim', 'heis', 'hevc', 'hevx']) {
        assert.equal(sniffFileType(ftyp(brand)), 'image/heic', brand);
    }
});

test('anything else is refused, whatever it is called', () => {
    for (const bad of [
        b('<html><script>alert(1)</script>'), b('<svg xmlns="http://www.w3.org/2000/svg">'),
        b('GIF89a....'), b('RIFF', [1, 2, 3, 4], 'WAVEfmt '), ftyp('isom'), b('PK', [3, 4]),
        b(''), b([0xFF, 0xD8]), b('%PD'), b(' %PDF-1.4'),
    ]) {
        assert.equal(sniffFileType(bad), null, JSON.stringify(bad.toString('latin1')));
    }
});

test('only the first 64 bytes are read', () => {
    const long = Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(10 * 1024 * 1024)]);
    assert.equal(sniffFileType(long), 'application/pdf');
    assert.equal(sniffFileType(null), null);
});

test('thumbnails exist only for the image types a browser can draw', () => {
    assert.deepEqual(THUMBNAIL_TYPES, ['image/jpeg', 'image/png', 'image/webp']);
});
