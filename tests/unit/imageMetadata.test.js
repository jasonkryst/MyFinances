// #934: photo location never reaches the volume. Metadata blocks are removed
// without re-encoding; HEIC's Exif item is zeroed in place. The server module
// is pure, so it runs under Jest, where Stryker mutates it.
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { stripImageMetadata } from '../../server/src/attachments/imageMetadata.js';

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

// ── Adversarial inputs (#934 follow-up) ─────────────────────────────────────
// Every branch a crafted or odd file can reach: refused, or stripped with
// nothing after the image kept. Each case names what it would catch.

describe('JPEG: odd but valid layouts', () => {
    const DQT = seg(0xDB, Buffer.alloc(65, 1));
    const SCAN = b(seg(0xDA, b([1, 1, 0, 0, 63, 0])), [0x12, 0x34]);

    test('fill bytes before a marker are skipped, the segment kept', () => {
        const out = stripImageMetadata(b([0xFF, 0xD8, 0xFF, 0xFF], DQT, SCAN, [0xFF, 0xD9]), 'image/jpeg');
        assert.ok(out.equals(b([0xFF, 0xD8], DQT, SCAN, [0xFF, 0xD9])));
    });

    test('standalone markers (TEM, RST0..7) before the scan are kept', () => {
        const input = b([0xFF, 0xD8, 0xFF, 0x01, 0xFF, 0xD0, 0xFF, 0xD7], DQT, SCAN, [0xFF, 0xD9]);
        assert.ok(stripImageMetadata(input, 'image/jpeg').equals(input));
    });

    test('in scan data, stuffing, restart markers and fill bytes never end the image; the first real EOI does', () => {
        const scan = b(seg(0xDA, b([1, 1, 0, 0, 63, 0])), [0x01, 0xFF, 0x00, 0x02, 0xFF, 0xD0, 0xFF, 0xD7, 0x03, 0xFF, 0xFF, 0xD9]);
        const out = stripImageMetadata(b([0xFF, 0xD8], DQT, scan, 'TRAILER-SECRET'), 'image/jpeg');
        assert.ok(out.equals(b([0xFF, 0xD8], DQT, scan)));
    });

    test('a marker right after RST7 (FFD8 inside scan data) is read as a segment, not as image data', () => {
        // FF D8 is not a restart marker: it starts a "segment" whose length runs past the end, so the
        // image is kept to the last byte rather than cut at a made-up end.
        const scan = b(seg(0xDA, b([1, 1, 0, 0, 63, 0])), [0x01, 0xFF, 0xD8, 0x00]);
        const input = b([0xFF, 0xD8], DQT, scan);
        assert.ok(stripImageMetadata(input, 'image/jpeg').equals(input));
    });

    test('a segment between scans cut off before its length is kept to the end', () => {
        const input = b([0xFF, 0xD8], DQT, SCAN, [0xFF, 0xC4, 0x00]);
        assert.ok(stripImageMetadata(input, 'image/jpeg').equals(input));
    });

    test('an APP2 whose tag only starts like MPF stays', () => {
        const app2 = seg(0xE2, b('MPFX', 'keep-me'));
        const out = stripImageMetadata(b([0xFF, 0xD8], app2, DQT, SCAN, [0xFF, 0xD9]), 'image/jpeg');
        assert.ok(has(out, 'keep-me'));
    });

    test('APP13 and COM go even without any Exif', () => {
        const out = stripImageMetadata(jpeg({ app13: true, com: true }), 'image/jpeg');
        assert.ok(out.equals(jpeg()));
    });
});

describe('JPEG: refused', () => {
    const DQT = seg(0xDB, Buffer.alloc(65, 1));
    test.each([
        ['no start-of-image', b([0xFF, 0xD9, 0xFF, 0xD8])],
        ['too short', b([0xFF, 0xD8, 0xFF])],
        ['a byte other than FF where a marker belongs', b([0xFF, 0xD8, 0x12, 0xE0, 0, 2])],
        ['end-of-image before any scan', b([0xFF, 0xD8], DQT, [0xFF, 0xD9])],
        ['a second start-of-image', b([0xFF, 0xD8, 0xFF, 0xD8], DQT)],
        ['a stuffed zero where a marker belongs', b([0xFF, 0xD8, 0xFF, 0x00, 0, 4])],
        ['a segment length of 0', b([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x00, 0, 0])],
        ['a segment length of 1', b([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x01, 0, 0])],
        ['a segment that runs past the end', b([0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10, 1, 2, 3])],
        ['no scan at all', b([0xFF, 0xD8], DQT)],
        ['fill bytes to the end', b([0xFF, 0xD8, 0xFF, 0xFF, 0xFF])],
        ['a marker with no room for its length', b([0xFF, 0xD8, 0xFF, 0xE0, 0x00])],
    ])('%s', (_, input) => {
        assert.throws(() => stripImageMetadata(input, 'image/jpeg'), unparsable);
    });
});

describe('JPEG: which Orientation survives', () => {
    const withApp1 = (...payloads) => b([0xFF, 0xD8], ...payloads.map(p => seg(0xE1, p)), seg(0xDB, Buffer.alloc(65, 1)),
        seg(0xDA, b([1, 1, 0, 0, 63, 0])), [0x12], [0xFF, 0xD9]);
    const kept = out => (out[2] === 0xFF && out[3] === 0xE1 ? out.readUInt16BE(2 + 4 + 6 + 8 + 2 + 8) : null);

    test.each([[2], [3], [8]])('Orientation %i is kept', o => {
        assert.equal(kept(stripImageMetadata(withApp1(exifPayload({ orientation: o, gps: false })), 'image/jpeg')), o);
    });

    test.each([[0], [9], [1]])('Orientation %i adds no Exif block', o => {
        assert.equal(kept(stripImageMetadata(withApp1(exifPayload({ orientation: o, gps: false })), 'image/jpeg')), null);
    });

    test('the last Exif with an Orientation wins; an XMP APP1 after it does not reset it', () => {
        const xmp = b('http://ns.adobe.com/xap/1.0/', [0], '<x/>');
        assert.equal(kept(stripImageMetadata(withApp1(exifPayload({ orientation: 6 }), exifPayload({ orientation: 3 }), xmp), 'image/jpeg')), 3);
    });

    test('an Orientation entry that is not a SHORT is ignored', () => {
        const p = exifPayload({ orientation: 6, gps: false });
        p.writeUInt16BE(4, 6 + 8 + 2 + 2); // the entry's type: LONG
        assert.equal(kept(stripImageMetadata(withApp1(p), 'image/jpeg')), null);
    });

    test.each([
        ['a TIFF magic other than 42', p => p.writeUInt16BE(43, 6 + 2)],
        ['an unknown byte order', p => p.write('XX', 6, 'latin1')],
        ['an IFD offset past the end', p => p.writeUInt32BE(0xFFFF, 6 + 4)],
        ['an entry count past the end (no Orientation entry on the way)', p => { p.writeUInt16BE(500, 6 + 8); p.writeUInt16BE(0x0110, 6 + 8 + 2); }],
        ['no Exif header', p => p.write('Exix', 0, 'latin1')],
    ])('%s: no Orientation, and the file is still stripped', (_, spoil) => {
        const p = exifPayload({ orientation: 6 });
        spoil(p);
        const out = stripImageMetadata(withApp1(p), 'image/jpeg');
        assert.equal(kept(out), null);
        assert.ok(!has(out, 'GPS-SECRET'));
    });

    test('an Exif block too short to hold a TIFF header is no Orientation', () => {
        assert.equal(kept(stripImageMetadata(withApp1(b('Exif', [0, 0], 'MM', [0, 42], [0, 0])), 'image/jpeg')), null);
    });
});

describe('PNG: adversarial', () => {
    test('anything after IEND is dropped', () => {
        const out = stripImageMetadata(b(png([]), 'TRAILER-SECRET'), 'image/png');
        assert.ok(out.equals(png([])));
    });

    test.each(['eXIf', 'tEXt', 'zTXt', 'iTXt'])('%s alone is removed', type => {
        assert.ok(stripImageMetadata(png([chunk(type, b('SECRET'))]), 'image/png').equals(png([])));
    });

    test('chunk names are case-sensitive: TEXT and tIME stay', () => {
        const input = png([chunk('TEXT', b('a')), chunk('tIME', b([7, 0xEA, 12, 24, 0, 0, 0]))]);
        assert.ok(stripImageMetadata(input, 'image/png').equals(input));
    });

    test.each([
        ['shorter than its signature', b(PNG_SIG.subarray(0, 7))],
        ['a chunk header cut off', b(PNG_SIG, [0, 0, 0])],
        ['a length with the top bit set', b(PNG_SIG, u32(0x80000000), 'IHDR', Buffer.alloc(16))],
    ])('refused: %s', (_, input) => {
        assert.throws(() => stripImageMetadata(input, 'image/png'), unparsable);
    });
});

describe('WebP: adversarial', () => {
    test('an odd-sized chunk keeps its pad byte; an odd-sized EXIF goes with its pad', () => {
        const input = webp([rchunk('ICCP', b('abc')), rchunk('EXIF', b('GPS'))], 0x08 | 0x20);
        const out = stripImageMetadata(input, 'image/webp');
        assert.ok(has(out, b('ICCP', u32(3, true), 'abc', [0])));
        assert.ok(out.equals(webp([rchunk('ICCP', b('abc'))], 0x20)));
    });

    test('bytes after the RIFF size are dropped', () => {
        const good = webp([], 0);
        assert.ok(stripImageMetadata(b(good, 'TRAILER-SECRET'), 'image/webp').equals(good));
    });

    test('a file without VP8X loses its EXIF chunk too', () => {
        const body = b('WEBP', rchunk('VP8 ', b('frame')), rchunk('EXIF', b('GPS-SECRET')));
        const out = stripImageMetadata(b('RIFF', u32(body.length, true), body), 'image/webp');
        assert.ok(!has(out, 'GPS-SECRET'));
        assert.equal(out.readUInt32LE(4), out.length - 8);
    });

    test.each([
        ['not RIFF', () => { const x = webp([], 0); x.write('RIFX', 0, 'latin1'); return x; }],
        ['not WEBP', () => { const x = webp([], 0); x.write('WEBQ', 8, 'latin1'); return x; }],
        ['too short', () => b('RIFF', u32(4, true))],
        ['a RIFF size past the end', () => { const x = webp([], 0); x.writeUInt32LE(x.length, 4); return x; }],
        ['a chunk header cut off by the RIFF size', () => { const body = b('WEBP', 'VP8'); return b('RIFF', u32(body.length, true), body); }],
        ['an empty VP8X', () => { const body = b('WEBP', rchunk('VP8X', b())); return b('RIFF', u32(body.length, true), body); }],
    ])('refused: %s', (_, make) => {
        assert.throws(() => stripImageMetadata(make(), 'image/webp'), unparsable);
    });
});

describe('HEIC: adversarial', () => {
    const SECRET = b('Exif', [0, 0], 'MM GPS-SECRET');
    // A meta box with explicit iinf/iloc, then whatever follows (mdat, ...).
    function file({ iinf, iloc, idat = null, after = b(), metaVersion = 0 }) {
        const ftyp = box('ftyp', 'heic', u32(0), 'mif1');
        const meta = fullbox('meta', metaVersion, fullbox('hdlr', 0, u32(0), 'pict', Buffer.alloc(13)), iinf, iloc, idat || b());
        return b(ftyp, meta, after);
    }
    const iinf0 = (...items) => fullbox('iinf', 0, u16(items.length), ...items);
    // iloc v0/v1, 4-byte offsets and lengths, no base offset: [id, method, offset, length]
    const iloc = (version, ...items) => fullbox('iloc', version, [0x44, 0x00], u16(items.length),
        ...items.map(([id, method, offset, length]) => b(u16(id), version === 1 ? u16(method) : b(), u16(0), u16(1), u32(offset), u32(length))));
    // Offsets are found after building, by searching for the secret.
    function placed(make) {
        const probe = make(0);
        const at = probe.indexOf(SECRET);
        return make(at);
    }

    test('nothing to strip: the bytes come back unchanged, as a copy', () => {
        const input = file({ iinf: iinf0(infe(1, 'hvc1')), iloc: iloc(0, [1, 0, 0, 1]), after: box('mdat', b('x')) });
        const out = stripImageMetadata(input, 'image/heic');
        assert.ok(out.equals(input));
        assert.notEqual(out, input);
    });

    test('an XMP item (mime, application/rdf+xml) is zeroed; another mime item is not', () => {
        const xmpInfe = fullbox('infe', 2, u16(3), u16(0), 'mime', 'xmp', [0], 'application/rdf+xml', [0]);
        const jpgInfe = fullbox('infe', 2, u16(4), u16(0), 'mime', 'thumb', [0], 'image/jpeg', [0]);
        const make = at => file({ iinf: iinf0(xmpInfe, jpgInfe), iloc: iloc(0, [3, 0, at, SECRET.length], [4, 0, at + SECRET.length, 5]),
            after: box('mdat', SECRET, 'THUMB') });
        const out = stripImageMetadata(placed(make), 'image/heic');
        assert.ok(!has(out, 'GPS-SECRET'));
        assert.ok(has(out, 'THUMB'));
    });

    test('version 3 infe (32-bit ids) and version 1 iinf (32-bit count) are read', () => {
        const infe3 = fullbox('infe', 3, u32(7), u16(0), 'Exif', [0]);
        const make = at => file({ iinf: fullbox('iinf', 1, u32(1), infe3), iloc: iloc(0, [7, 0, at, SECRET.length]), after: box('mdat', SECRET) });
        assert.ok(!has(stripImageMetadata(placed(make), 'image/heic'), 'GPS-SECRET'));
    });

    test('an infe before version 2 has no item type and is skipped', () => {
        const old = fullbox('infe', 1, u16(1), u16(0), 'Exif', [0]);
        const input = file({ iinf: iinf0(old), iloc: iloc(0, [1, 0, 0, 1]), after: box('mdat', SECRET) });
        assert.ok(stripImageMetadata(input, 'image/heic').equals(input));
    });

    test('iloc version 2 (32-bit ids and counts), 8-byte offsets and a base offset', () => {
        const make = at => file({ iinf: iinf0(infe(9, 'Exif')),
            iloc: fullbox('iloc', 2, [0x88, 0x40], u32(1), u32(9), u16(0), u16(0), u32(2), u16(1), Buffer.alloc(4), u32(Math.max(at - 2, 0)), Buffer.alloc(4), u32(SECRET.length)),
            after: box('mdat', SECRET) });
        // version 2 also has an index size; it is 0 here (low nibble of the second byte).
        assert.ok(!has(stripImageMetadata(placed(make), 'image/heic'), 'GPS-SECRET'));
    });

    test('a 64-bit box size and a box that runs to the end (size 0) are read', () => {
        const make = at => {
            const meta = fullbox('meta', 0, fullbox('hdlr', 0, u32(0), 'pict', Buffer.alloc(13)), iinf0(infe(2, 'Exif')), iloc(0, [2, 0, at, SECRET.length]));
            const big = b(u32(1), 'free', [0, 0, 0, 0], u32(16));
            return b(box('ftyp', 'heic'), big, meta, u32(0), 'mdat', SECRET);
        };
        assert.ok(!has(stripImageMetadata(placed(make), 'image/heic'), 'GPS-SECRET'));
    });

    test('construction method 1 zeroes the item inside idat', () => {
        const idat = box('idat', 'pad', SECRET);
        const input = file({ iinf: iinf0(infe(2, 'Exif')), iloc: iloc(1, [2, 1, 3, SECRET.length]), idat });
        assert.ok(!has(stripImageMetadata(input, 'image/heic'), 'GPS-SECRET'));
    });

    test('construction method 1 cannot reach past idat', () => {
        const idat = box('idat', SECRET);
        const input = file({ iinf: iinf0(infe(2, 'Exif')), iloc: iloc(1, [2, 1, 0, SECRET.length + 8]), idat, after: box('mdat', 'IMAGE') });
        assert.throws(() => stripImageMetadata(input, 'image/heic'), unparsable);
    });

    test.each([
        ['construction method 2 (another item)', () => file({ iinf: iinf0(infe(2, 'Exif')), iloc: iloc(1, [2, 2, 0, 4]) })],
        ['construction method 1 without idat', () => file({ iinf: iinf0(infe(2, 'Exif')), iloc: iloc(1, [2, 1, 0, 4]) })],
        ['an Exif item missing from iloc', () => file({ iinf: iinf0(infe(2, 'Exif')), iloc: iloc(0, [1, 0, 0, 4]) })],
        ['an extent of length 0 (to the end)', () => file({ iinf: iinf0(infe(2, 'Exif')), iloc: iloc(0, [2, 0, 0, 0]) })],
        ['an extent past the end', () => file({ iinf: iinf0(infe(2, 'Exif')), iloc: iloc(0, [2, 0, 10, 100000]) })],
        ['iloc version 3', () => file({ iinf: iinf0(infe(2, 'Exif')), iloc: fullbox('iloc', 3, [0x44, 0], u16(0)) })],
        ['a 2-byte offset size', () => file({ iinf: iinf0(infe(2, 'Exif')), iloc: fullbox('iloc', 0, [0x24, 0], u16(1), u16(2), u16(0), u16(1), u16(0), u32(4)) })],
        ['an iloc that runs past its box', () => file({ iinf: iinf0(infe(2, 'Exif')), iloc: fullbox('iloc', 0, [0x44, 0], u16(1), u16(2), u16(0), u16(1)) })],
        ['no meta box', () => b(box('ftyp', 'heic'), box('mdat', SECRET))],
        ['a box smaller than its header', () => b(u32(4), 'ftyp')],
        ['a 64-bit size beyond what can be addressed', () => b(u32(1), 'mdat', [0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF])],
        ['a mime infe whose name never ends', () => file({ iinf: iinf0(fullbox('infe', 2, u16(3), u16(0), 'mime', 'no-terminator')), iloc: iloc(0, [3, 0, 0, 1]) })],
    ])('refused: %s', (_, make) => {
        assert.throws(() => stripImageMetadata(make(), 'image/heic'), unparsable);
    });
});

test('an unexpected error inside the stripper is not disguised as an unreadable image', () => {
    // A non-Buffer input fails with a TypeError, which is a bug, not a bad file.
    assert.throws(() => stripImageMetadata({ length: 10 }, 'image/png'), err => err.code !== 'UNPARSABLE_IMAGE');
});
