// #934: photo location never reaches the volume. Metadata blocks are removed
// without re-encoding; HEIC's Exif item is zeroed in place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { stripImageMetadata } from '../src/attachments/imageMetadata.js';

const b = (...parts) => Buffer.concat(parts.map(p => (typeof p === 'string' ? Buffer.from(p, 'latin1') : Buffer.from(p))));
const u16 = (n, le = false) => { const x = Buffer.alloc(2); le ? x.writeUInt16LE(n) : x.writeUInt16BE(n); return x; };
const u32 = (n, le = false) => { const x = Buffer.alloc(4); le ? x.writeUInt32LE(n) : x.writeUInt32BE(n); return x; };
const has = (buf, needle) => buf.indexOf(Buffer.isBuffer(needle) ? needle : Buffer.from(needle, 'latin1')) !== -1;
const unparsable = err => err.code === 'UNPARSABLE_IMAGE';

// ── JPEG ────────────────────────────────────────────────────────────────────
const seg = (marker, payload) => b([0xFF, marker], u16(payload.length + 2), payload);
function exifPayload({ orientation = null, gps = true, le = false }) {
    const entries = [];
    if (orientation != null) entries.push([0x0112, 3, 1, b(u16(orientation, le), [0, 0])]);
    const ifd0Size = 2 + 12 * (entries.length + (gps ? 1 : 0)) + 4;
    const gpsOffset = 8 + ifd0Size;
    if (gps) entries.push([0x8825, 4, 1, u32(gpsOffset, le)]);
    const ifd0 = b(u16(entries.length, le), ...entries.map(([tag, type, count, value]) => b(u16(tag, le), u16(type, le), u32(count, le), value)), u32(0, le));
    const gpsIfd = gps ? b(u16(1, le), u16(0x0001, le), u16(2, le), u32(2, le), 'N', [0, 0, 0], u32(0, le), 'GPS-SECRET-51.5N') : b();
    return b('Exif', [0, 0], le ? 'II' : 'MM', le ? [0x2A, 0] : [0, 0x2A], u32(8, le), ifd0, gpsIfd);
}
function jpeg({ exif = null, app13 = false, com = false, xmp = false } = {}) {
    return b([0xFF, 0xD8],
        seg(0xE0, b('JFIF', [0, 1, 1, 0, 0, 1, 0, 1, 0, 0])),
        exif ? seg(0xE1, exifPayload(exif)) : b(),
        xmp ? seg(0xE1, b('http://ns.adobe.com/xap/1.0/', [0], '<x:xmpmeta>GPS-SECRET</x:xmpmeta>')) : b(),
        app13 ? seg(0xED, b('Photoshop 3.0', [0], 'IPTC-SECRET')) : b(),
        com ? seg(0xFE, b('COMMENT-SECRET')) : b(),
        seg(0xDB, Buffer.alloc(65, 1)),
        seg(0xDA, b([1, 1, 0, 0, 63, 0])), b([0x12, 0x34, 0xFF, 0x00, 0x56]), b([0xFF, 0xD9]));
}
const MIN_APP1 = o => b([0xFF, 0xE1], u16(2 + 6 + 8 + 2 + 12 + 4), 'Exif', [0, 0], 'MM', [0, 0x2A], u32(8), u16(1), u16(0x0112), u16(3), u32(1), u16(o), [0, 0], u32(0));

test('JPEG: GPS, XMP, IPTC and comments are removed and the image data is untouched', () => {
    const input = jpeg({ exif: { orientation: 1 }, xmp: true, app13: true, com: true });
    const out = stripImageMetadata(input, 'image/jpeg');
    for (const secret of ['GPS-SECRET', 'IPTC-SECRET', 'COMMENT-SECRET', 'Exif']) assert.ok(!has(out, secret), secret);
    assert.ok(!has(out, b([0x88, 0x25])));
    assert.deepEqual([...out.subarray(0, 2)], [0xFF, 0xD8]);
    assert.deepEqual([...out.subarray(-2)], [0xFF, 0xD9]);
    const scan = input.subarray(input.indexOf(b([0xFF, 0xDA])));
    assert.ok(out.subarray(-scan.length).equals(scan), 'everything from SOS on is copied as is');
    assert.ok(has(out, 'JFIF'), 'other segments stay');
});

test('JPEG: an Orientation other than 1 survives in a minimal Exif block, big- or little-endian', () => {
    for (const le of [false, true]) {
        const out = stripImageMetadata(jpeg({ exif: { orientation: 6, le } }), 'image/jpeg');
        assert.ok(out.subarray(2, 2 + MIN_APP1(6).length).equals(MIN_APP1(6)), `le=${le}`);
        assert.ok(!has(out, 'GPS-SECRET'));
    }
});

test('JPEG: no Exif at all means no APP1 is added', () => {
    const out = stripImageMetadata(jpeg(), 'image/jpeg');
    assert.ok(!has(out, b([0xFF, 0xE1])));
    assert.ok(out.equals(jpeg()));
});

test('JPEG: a truncated or broken file is refused', () => {
    const good = jpeg({ exif: { orientation: 6 } });
    assert.throws(() => stripImageMetadata(good.subarray(0, 30), 'image/jpeg'), unparsable);
    assert.throws(() => stripImageMetadata(b([0xFF, 0xD8, 0x00, 0x11]), 'image/jpeg'), unparsable);
    assert.throws(() => stripImageMetadata(b([0xFF, 0xD8, 0xFF, 0xE1, 0xFF, 0xFF, 0, 0]), 'image/jpeg'), unparsable);
});

// ── PNG ─────────────────────────────────────────────────────────────────────
const chunk = (type, data) => { const td = b(type, data); return b(u32(data.length), td, u32(zlib.crc32(td))); };
const PNG_SIG = b([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
const png = extra => b(PNG_SIG, chunk('IHDR', Buffer.alloc(13, 1)), ...extra, chunk('IDAT', b('pixels')), chunk('IEND', b()));
function chunks(buf) {
    const out = []; let i = 8;
    while (i < buf.length) {
        const len = buf.readUInt32BE(i); const type = buf.toString('latin1', i + 4, i + 8);
        const crcOk = zlib.crc32(buf.subarray(i + 4, i + 8 + len)) === buf.readUInt32BE(i + 8 + len);
        out.push({ type, crcOk }); i += 12 + len;
    }
    return out;
}

test('PNG: eXIf and text chunks (XMP lives in iTXt) are removed; the rest is intact', () => {
    const out = stripImageMetadata(png([chunk('eXIf', exifPayload({}).subarray(6)), chunk('tEXt', b('Comment', [0], 'COMMENT-SECRET')),
        chunk('zTXt', b('k', [0, 0], 'zz')), chunk('iTXt', b('XML:com.adobe.xmp', [0, 0, 0, 0, 0], 'GPS-SECRET'))]), 'image/png');
    assert.deepEqual(chunks(out).map(c => c.type), ['IHDR', 'IDAT', 'IEND']);
    assert.ok(chunks(out).every(c => c.crcOk));
    assert.ok(out.subarray(0, 8).equals(PNG_SIG));
    assert.ok(!has(out, 'SECRET'));
});

test('PNG: a chunk that runs past the end, or no IEND, is refused', () => {
    const good = png([]);
    assert.throws(() => stripImageMetadata(good.subarray(0, good.length - 6), 'image/png'), unparsable);
    const bad = Buffer.from(good); bad.writeUInt32BE(0x7FFFFFFF, 8);
    assert.throws(() => stripImageMetadata(bad, 'image/png'), unparsable);
    assert.throws(() => stripImageMetadata(b(PNG_SIG, chunk('IHDR', Buffer.alloc(13))), 'image/png'), unparsable);
});

// ── WebP ────────────────────────────────────────────────────────────────────
const rchunk = (fourcc, data) => b(fourcc, u32(data.length, true), data, data.length % 2 ? [0] : []);
function webp(extra, flags) {
    const body = b('WEBP', rchunk('VP8X', b([flags, 0, 0, 0], [9, 0, 0], [9, 0, 0])), rchunk('VP8 ', b('frame-data')), ...extra);
    return b('RIFF', u32(body.length, true), body);
}

test('WebP: EXIF and XMP chunks are removed, VP8X flags cleared and the RIFF size fixed', () => {
    const out = stripImageMetadata(webp([rchunk('EXIF', b('GPS-SECRET')), rchunk('XMP ', b('<x>GPS-SECRET</x>'))], 0x08 | 0x04 | 0x10), 'image/webp');
    assert.ok(!has(out, 'SECRET') && !has(out, 'EXIF') && !has(out, 'XMP '));
    assert.equal(out.readUInt32LE(4), out.length - 8);
    const vp8x = out.indexOf(b('VP8X'));
    assert.equal(out[vp8x + 8], 0x10, 'only the EXIF and XMP bits are cleared');
    assert.ok(has(out, 'frame-data'));
});

test('WebP: a chunk past the end is refused', () => {
    const good = webp([rchunk('EXIF', b('x'))], 0x08);
    assert.throws(() => stripImageMetadata(good.subarray(0, good.length - 3), 'image/webp'), unparsable);
});

// ── HEIC ────────────────────────────────────────────────────────────────────
const box = (type, ...payload) => { const p = b(...payload); return b(u32(p.length + 8), type, p); };
const fullbox = (type, version, ...payload) => box(type, [version, 0, 0, 0], ...payload);
const infe = (id, type) => fullbox('infe', 2, u16(id), u16(0), type, [0]);
function heic({ exifData = b('Exif', [0, 0], 'MM GPS-SECRET 51.5N'), withIloc = true } = {}) {
    const image = b('HEVC-IMAGE-BYTES');
    const build = (imageOffset, exifOffset) => {
        const iinf = fullbox('iinf', 0, u16(2), infe(1, 'hvc1'), infe(2, 'Exif'));
        const iloc = fullbox('iloc', 0, [0x44, 0x00], u16(2),
            u16(1), u16(0), u16(1), u32(imageOffset), u32(image.length),
            u16(2), u16(0), u16(1), u32(exifOffset), u32(exifData.length));
        return fullbox('meta', 0, fullbox('hdlr', 0, u32(0), 'pict', Buffer.alloc(13)), iinf, withIloc ? iloc : b());
    };
    const ftyp = box('ftyp', 'heic', u32(0), 'mif1', 'heic');
    const metaLen = build(0, 0).length;
    const mdatStart = ftyp.length + metaLen + 8;
    return b(ftyp, build(mdatStart, mdatStart + image.length), box('mdat', image, exifData));
}

test('HEIC: the Exif item is zeroed in place and every other byte is unchanged', () => {
    const input = heic();
    const out = stripImageMetadata(input, 'image/heic');
    assert.equal(out.length, input.length);
    assert.ok(!has(out, 'GPS-SECRET'));
    const at = input.indexOf(b('Exif', [0, 0], 'MM'));
    const len = b('Exif', [0, 0], 'MM GPS-SECRET 51.5N').length;
    assert.ok(out.subarray(at, at + len).every(x => x === 0));
    assert.ok(out.subarray(0, at).equals(input.subarray(0, at)));
    assert.ok(out.subarray(at + len).equals(input.subarray(at + len)));
    assert.ok(has(out, 'HEVC-IMAGE-BYTES'));
});

test('HEIC: a layout that cannot be read is refused rather than stored with its location', () => {
    assert.throws(() => stripImageMetadata(heic({ withIloc: false }), 'image/heic'), unparsable);
    assert.throws(() => stripImageMetadata(box('ftyp', 'heic', u32(0)), 'image/heic'), unparsable);
    const cut = heic(); assert.throws(() => stripImageMetadata(cut.subarray(0, cut.length - 5), 'image/heic'), unparsable);
});

test('PDF is returned unchanged', () => {
    const pdf = b('%PDF-1.4\n1 0 obj << >> endobj\n%%EOF');
    assert.ok(stripImageMetadata(pdf, 'application/pdf').equals(pdf));
});

// Review finding: phones append more images after the main one (MPF/MPO
// secondary images, HDR gain maps, maker trailers), each with its own Exif.
const SECOND_IMAGE = () => b([0xFF, 0xD8], seg(0xE1, exifPayload({ gps: true })), seg(0xDB, Buffer.alloc(65, 2)),
    seg(0xDA, b([1, 1, 0, 0, 63, 0])), b([0x77, 0x88]), b([0xFF, 0xD9]));

test('JPEG: images appended after the end of the main image are cut off, with their location', () => {
    const main = jpeg({ exif: { orientation: 1 } });
    const out = stripImageMetadata(b(main, SECOND_IMAGE(), 'SAMSUNG-TRAILER-GPS-SECRET'), 'image/jpeg');
    assert.ok(!has(out, 'GPS-SECRET'));
    assert.ok(!has(out, 'SAMSUNG-TRAILER'));
    assert.deepEqual([...out.subarray(-2)], [0xFF, 0xD9]);
    assert.equal(out.indexOf(b([0xFF, 0xD9])), out.length - 2, 'the first end-of-image marker is the last bytes');
});

test('JPEG: the MPF index (APP2 "MPF") goes; an ICC profile (APP2 "ICC_PROFILE") stays', () => {
    const input = b([0xFF, 0xD8], seg(0xE2, b('ICC_PROFILE', [0, 1, 1], 'ICC-DATA')), seg(0xE2, b('MPF', [0], 'MM-INDEX-SECRET')),
        seg(0xDB, Buffer.alloc(65, 1)), seg(0xDA, b([1, 1, 0, 0, 63, 0])), b([0x12, 0xFF, 0x00]), b([0xFF, 0xD9]), SECOND_IMAGE());
    const out = stripImageMetadata(input, 'image/jpeg');
    assert.ok(has(out, 'ICC-DATA'));
    assert.ok(!has(out, 'MM-INDEX-SECRET'));
    assert.ok(!has(out, 'GPS-SECRET'));
});

test('JPEG: a progressive image keeps every scan, the tables between them and its restart markers', () => {
    // A table between two scans whose bytes happen to read FF D9: only a real marker ends the image.
    const tableWithFFD9 = seg(0xC4, b([0x10], Buffer.alloc(15, 0), [1], [0xFF, 0xD9]));
    const scan1 = b(seg(0xDA, b([1, 1, 0, 0, 0, 0])), [0x11, 0xFF, 0x00, 0x22, 0xFF, 0xD0, 0x33]);
    const scan2 = b(seg(0xDA, b([1, 1, 0, 1, 63, 0])), [0x44, 0xFF, 0xD1, 0x55]);
    const input = b([0xFF, 0xD8], seg(0xDB, Buffer.alloc(65, 1)), scan1, tableWithFFD9, scan2, [0xFF, 0xD9], SECOND_IMAGE());
    const out = stripImageMetadata(input, 'image/jpeg');
    const body = b(scan1, tableWithFFD9, scan2, [0xFF, 0xD9]);
    assert.ok(out.subarray(-body.length).equals(body), 'both scans, the table and the restart markers are copied as they are');
    assert.ok(!has(out, 'GPS-SECRET'));
});

test('JPEG: a file cut off inside the image data is kept as it is (nothing after it to leak)', () => {
    const full = jpeg();
    const cut = full.subarray(0, full.length - 3);
    const out = stripImageMetadata(cut, 'image/jpeg');
    assert.ok(out.subarray(-6).equals(cut.subarray(-6)));
});
