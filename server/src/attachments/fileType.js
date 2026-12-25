// #934: what an upload really is, from its first bytes. The file name, its
// extension and the client's Content-Type are never consulted: a file that
// is not one of these types is refused, whatever it is called.

export const THUMBNAIL_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

const HEIC_BRANDS = new Set(['heic', 'heix', 'mif1', 'msf1', 'heim', 'heis', 'hevc', 'hevx']);
const PNG_SIGNATURE = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];

const startsWith = (buf, bytes, at = 0) => buf.length >= at + bytes.length && bytes.every((x, k) => buf[at + k] === x);
const ascii = (buf, from, to) => (buf.length >= to ? buf.toString('latin1', from, to) : '');

/** The mime type of an accepted upload, or null. Reads at most 64 bytes. */
export function sniffFileType(buf) {
    if (!Buffer.isBuffer(buf)) return null;
    const head = buf.subarray(0, 64);
    if (startsWith(head, [0xFF, 0xD8, 0xFF])) return 'image/jpeg';
    if (startsWith(head, PNG_SIGNATURE)) return 'image/png';
    if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return 'image/webp';
    if (ascii(head, 0, 5) === '%PDF-') return 'application/pdf';
    if (ascii(head, 4, 8) === 'ftyp' && HEIC_BRANDS.has(ascii(head, 8, 12))) return 'image/heic';
    return null;
}
