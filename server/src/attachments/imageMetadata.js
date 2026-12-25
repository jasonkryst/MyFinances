// #934: remove location and other metadata from an uploaded photo before it
// is stored, without re-encoding the image (no image library, the pixels are
// untouched). A file that cannot be walked is refused (`UNPARSABLE_IMAGE`),
// never stored half-stripped.
//   JPEG  drop APP1 (Exif, XMP), APP13 (IPTC) and COM; keep an Orientation
//         other than 1 in a minimal Exif block so photos keep their rotation.
//   PNG   drop eXIf, tEXt, zTXt and iTXt (XMP lives in iTXt).
//   WebP  drop the EXIF and XMP chunks, clear their VP8X flags, fix the size.
//   HEIC  zero the Exif (and XMP) items' bytes in place: same length, so every
//         offset in the file stays valid.
//   PDF   returned unchanged.

function unparsable() {
    const err = new Error('The image could not be read');
    err.code = 'UNPARSABLE_IMAGE';
    return err;
}
function need(cond) { if (!cond) throw unparsable(); }

/** The bytes to store. Throws an error with code UNPARSABLE_IMAGE. */
export function stripImageMetadata(buf, mime) {
    try {
        switch (mime) {
            case 'image/jpeg': return stripJpeg(buf);
            case 'image/png': return stripPng(buf);
            case 'image/webp': return stripWebp(buf);
            case 'image/heic': return zeroHeicMetadata(buf);
            default: return buf;
        }
    } catch (err) {
        // An out-of-range read means a length field lied.
        if (err.code === 'UNPARSABLE_IMAGE') throw err;
        if (err instanceof RangeError || err.code === 'ERR_OUT_OF_RANGE' || err.code === 'ERR_BUFFER_OUT_OF_BOUNDS') throw unparsable();
        throw err;
    }
}

// ── JPEG ────────────────────────────────────────────────────────────────────

function exifOrientation(payload) {
    // 'Exif\0\0' then a TIFF header; anything unexpected means "no orientation".
    if (payload.length < 14 || payload.toString('latin1', 0, 6) !== 'Exif\0\0') return null;
    const tiff = payload.subarray(6);
    const order = tiff.toString('latin1', 0, 2);
    if (order !== 'II' && order !== 'MM') return null;
    const le = order === 'II';
    const r16 = at => (le ? tiff.readUInt16LE(at) : tiff.readUInt16BE(at));
    const r32 = at => (le ? tiff.readUInt32LE(at) : tiff.readUInt32BE(at));
    try {
        if (r16(2) !== 42) return null;
        const ifd = r32(4);
        const count = r16(ifd);
        for (let k = 0; k < count; k++) {
            const entry = ifd + 2 + k * 12;
            if (r16(entry) === 0x0112 && r16(entry + 2) === 3) {
                const value = r16(entry + 8);
                return value >= 1 && value <= 8 ? value : null;
            }
        }
    } catch { return null; }
    return null;
}

function minimalExif(orientation) {
    const body = Buffer.alloc(6 + 8 + 2 + 12 + 4);
    body.write('Exif\0\0', 0, 'latin1');
    body.write('MM', 6, 'latin1');
    body.writeUInt16BE(42, 8);
    body.writeUInt32BE(8, 10);
    body.writeUInt16BE(1, 14);
    body.writeUInt16BE(0x0112, 16);
    body.writeUInt16BE(3, 18);
    body.writeUInt32BE(1, 20);
    body.writeUInt16BE(orientation, 24);
    const head = Buffer.from([0xFF, 0xE1, 0, 0]);
    head.writeUInt16BE(body.length + 2, 2);
    return Buffer.concat([head, body]);
}

/**
 * Where the main image ends, from its first start-of-scan at `sos`: just past
 * its end-of-image marker. Phones append more images after it (MPF secondary
 * images, HDR gain maps, maker trailers), each with its own Exif and GPS, so
 * nothing after it is kept. Inside scan data a 0xFF is always followed by 0x00
 * (stuffing) or a restart marker; any other marker is a segment between scans
 * (a progressive image's tables, the next scan), skipped by its length so its
 * bytes are never mistaken for the end. A file cut off before the end is kept
 * to its last byte.
 */
function imageEnd(buf, sos) {
    let i = sos;
    for (;;) {
        // At a marker with a length (the start of scan, or a segment between scans).
        if (i + 4 > buf.length) return buf.length;
        const len = buf.readUInt16BE(i + 2);
        i += 2 + len;
        // Scan data, up to the next marker that is neither stuffing nor a restart.
        for (;;) {
            if (i + 1 >= buf.length) return buf.length;
            if (buf[i] !== 0xFF) { i++; continue; }
            const next = buf[i + 1];
            if (next === 0x00 || (next >= 0xD0 && next <= 0xD7) || next === 0xFF) { i += next === 0xFF ? 1 : 2; continue; }
            if (next === 0xD9) return i + 2;
            break; // a segment between scans: read its length above
        }
    }
}

function stripJpeg(buf) {
    need(buf.length >= 4 && buf[0] === 0xFF && buf[1] === 0xD8);
    const keep = [];
    let orientation = null;
    let i = 2;
    for (;;) {
        need(i + 1 < buf.length && buf[i] === 0xFF);
        while (buf[i + 1] === 0xFF) { i++; need(i + 1 < buf.length); } // fill bytes
        const marker = buf[i + 1];
        need(marker !== 0x00 && marker !== 0xD8 && marker !== 0xD9); // no image data before the end
        if ((marker >= 0xD0 && marker <= 0xD7) || marker === 0x01) { keep.push(buf.subarray(i, i + 2)); i += 2; continue; }
        need(i + 4 <= buf.length);
        const len = buf.readUInt16BE(i + 2);
        need(len >= 2 && i + 2 + len <= buf.length);
        if (marker === 0xDA) { keep.push(buf.subarray(i, imageEnd(buf, i))); break; } // start of scan
        const payload = buf.subarray(i + 4, i + 2 + len);
        if (marker === 0xE1) {
            const o = exifOrientation(payload);
            if (o != null) orientation = o;
        } else if (marker === 0xE2 && payload.subarray(0, 4).toString('latin1') === 'MPF\0') {
            // The index of images appended after this one (cut off below): dropped.
        } else if (marker !== 0xED && marker !== 0xFE) {
            keep.push(buf.subarray(i, i + 2 + len));
        }
        i += 2 + len;
    }
    const parts = [buf.subarray(0, 2)];
    if (orientation != null && orientation !== 1) parts.push(minimalExif(orientation));
    return Buffer.concat([...parts, ...keep]);
}

// ── PNG ─────────────────────────────────────────────────────────────────────

const PNG_DROP = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt']);

function stripPng(buf) {
    need(buf.length >= 8);
    const keep = [buf.subarray(0, 8)];
    let i = 8;
    let ended = false;
    while (!ended) {
        need(i + 12 <= buf.length);
        const len = buf.readUInt32BE(i);
        need(len <= 0x7FFFFFFF && i + 12 + len <= buf.length);
        const type = buf.toString('latin1', i + 4, i + 8);
        if (!PNG_DROP.has(type)) keep.push(buf.subarray(i, i + 12 + len));
        ended = type === 'IEND';
        i += 12 + len;
    }
    return Buffer.concat(keep);
}

// ── WebP ────────────────────────────────────────────────────────────────────

const VP8X_EXIF = 0x08;
const VP8X_XMP = 0x04;

function stripWebp(buf) {
    need(buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP');
    const end = 8 + buf.readUInt32LE(4);
    need(end <= buf.length);
    const keep = [];
    let i = 12;
    while (i < end) {
        need(i + 8 <= end);
        const fourcc = buf.toString('latin1', i, i + 4);
        const size = buf.readUInt32LE(i + 4);
        const total = 8 + size + (size & 1);
        need(i + total <= end);
        if (fourcc === 'VP8X') {
            need(size >= 1);
            const copy = Buffer.from(buf.subarray(i, i + total));
            copy[8] &= ~(VP8X_EXIF | VP8X_XMP);
            keep.push(copy);
        } else if (fourcc !== 'EXIF' && fourcc !== 'XMP ') {
            keep.push(buf.subarray(i, i + total));
        }
        i += total;
    }
    const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), ...keep]);
    const head = Buffer.alloc(8);
    head.write('RIFF', 0, 'latin1');
    head.writeUInt32LE(body.length, 4);
    return Buffer.concat([head, body]);
}

// ── HEIC (ISOBMFF) ──────────────────────────────────────────────────────────

function boxes(buf, from, to) {
    const out = [];
    let i = from;
    while (i < to) {
        need(i + 8 <= to);
        let size = buf.readUInt32BE(i);
        const type = buf.toString('latin1', i + 4, i + 8);
        let header = 8;
        if (size === 1) {
            need(i + 16 <= to);
            const big = buf.readBigUInt64BE(i + 8);
            need(big <= BigInt(Number.MAX_SAFE_INTEGER));
            size = Number(big);
            header = 16;
        } else if (size === 0) {
            size = to - i;
        }
        need(size >= header && i + size <= to);
        out.push({ type, start: i, content: i + header, end: i + size });
        i += size;
    }
    return out;
}

function readN(buf, at, n) {
    if (n === 0) return 0;
    if (n === 4) return buf.readUInt32BE(at);
    if (n === 8) { const v = buf.readBigUInt64BE(at); need(v <= BigInt(Number.MAX_SAFE_INTEGER)); return Number(v); }
    throw unparsable();
}

function cString(buf, at, end) {
    const stop = buf.indexOf(0, at);
    need(stop !== -1 && stop < end);
    return { text: buf.toString('utf8', at, stop), next: stop + 1 };
}

function metadataItemIds(buf, iinf) {
    const version = buf[iinf.content];
    let p = iinf.content + 4;
    p += version === 0 ? 2 : 4; // entry count: the child boxes are walked instead
    const ids = new Set();
    for (const infe of boxes(buf, p, iinf.end)) {
        if (infe.type !== 'infe') continue;
        const v = buf[infe.content];
        if (v < 2) continue; // no item_type before version 2: never an Exif item
        let q = infe.content + 4;
        const id = v === 2 ? buf.readUInt16BE(q) : buf.readUInt32BE(q);
        q += (v === 2 ? 2 : 4) + 2; // item id, protection index
        const itemType = buf.toString('latin1', q, q + 4);
        q += 4;
        if (itemType === 'Exif') ids.add(id);
        if (itemType === 'mime') {
            const name = cString(buf, q, infe.end);
            const contentType = cString(buf, name.next, infe.end);
            if (contentType.text === 'application/rdf+xml') ids.add(id); // XMP
        }
    }
    return ids;
}

function itemExtents(buf, iloc) {
    const version = buf[iloc.content];
    need(version <= 2);
    let p = iloc.content + 4;
    const offsetSize = buf[p] >> 4;
    const lengthSize = buf[p] & 0x0F;
    const baseOffsetSize = buf[p + 1] >> 4;
    const indexSize = version === 1 || version === 2 ? buf[p + 1] & 0x0F : 0;
    p += 2;
    const count = version < 2 ? buf.readUInt16BE(p) : buf.readUInt32BE(p);
    p += version < 2 ? 2 : 4;
    const items = new Map();
    for (let k = 0; k < count; k++) {
        const id = version < 2 ? buf.readUInt16BE(p) : buf.readUInt32BE(p);
        p += version < 2 ? 2 : 4;
        let method = 0;
        if (version === 1 || version === 2) { method = buf.readUInt16BE(p) & 0x0F; p += 2; }
        p += 2; // data reference index
        const base = readN(buf, p, baseOffsetSize); p += baseOffsetSize;
        const extentCount = buf.readUInt16BE(p); p += 2;
        const extents = [];
        for (let e = 0; e < extentCount; e++) {
            p += indexSize;
            const offset = readN(buf, p, offsetSize); p += offsetSize;
            const length = readN(buf, p, lengthSize); p += lengthSize;
            extents.push({ offset: base + offset, length });
        }
        need(p <= iloc.end);
        items.set(id, { method, extents });
    }
    return items;
}

function zeroHeicMetadata(buf) {
    const top = boxes(buf, 0, buf.length);
    const meta = top.find(x => x.type === 'meta');
    need(meta);
    const children = boxes(buf, meta.content + 4, meta.end);
    const iinf = children.find(x => x.type === 'iinf');
    const iloc = children.find(x => x.type === 'iloc');
    need(iinf && iloc);
    const idat = children.find(x => x.type === 'idat');
    const ids = metadataItemIds(buf, iinf);
    const out = Buffer.from(buf);
    if (ids.size === 0) return out;
    const extents = itemExtents(buf, iloc);
    for (const id of ids) {
        const item = extents.get(id);
        need(item && (item.method === 0 || (item.method === 1 && idat)));
        // Method 1 addresses idat's content only: an extent never reaches past it.
        const origin = item.method === 1 ? idat.content : 0;
        const limit = item.method === 1 ? idat.end : buf.length;
        for (const { offset, length } of item.extents) {
            need(length > 0 && origin + offset + length <= limit);
            out.fill(0, origin + offset, origin + offset + length);
        }
    }
    return out;
}
