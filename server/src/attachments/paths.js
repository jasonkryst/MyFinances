// #934: where an attachment lives on the volume, in a layout a person can
// browse (owner decision): <emailslug>-<userId>/<yyyy>/<mm>/<dd>/<nameslug>-<id>.<ext>
// e.g. jason-3/2026/12/24/receipt-costco-142.jpg. Every part is built here:
// slugs hold only a-z, 0-9 and -, the ids are integers and the extension
// follows the sniffed type, so nothing a client sends can steer the path.
// The result is stored in the row (storage_path): later renames or record
// edits never move or orphan a file.

export const EXTENSION_BY_MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf' };
const NAME_MAX = 40;
const USER_MAX = 24;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Lower-case a-z, 0-9 and single dashes; accents folded, anything else dropped. */
export function slugify(text, max = NAME_MAX) {
    const folded = String(text ?? '').replace(/ß/g, 'ss').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
    return folded.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, max).replace(/-+$/, '');
}

function positiveInt(n, what) {
    if (!Number.isInteger(n) || n <= 0) throw new Error(`attachmentPath: ${what} must be a positive integer`);
    return n;
}

function dateParts(recordDate, now) {
    const m = typeof recordDate === 'string' ? ISO_DATE.exec(recordDate) : null;
    if (m) {
        const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
        if (d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3])) return [m[1], m[2], m[3]];
    }
    const d = now instanceof Date ? now : new Date();
    return [String(d.getUTCFullYear()), String(d.getUTCMonth() + 1).padStart(2, '0'), String(d.getUTCDate()).padStart(2, '0')];
}

/** The path relative to ATTACHMENTS_DIR, with forward slashes. */
export function attachmentPath({ userId, email, recordDate, fileName, id, mime, now }) {
    positiveInt(userId, 'userId');
    positiveInt(id, 'id');
    const ext = EXTENSION_BY_MIME[mime];
    if (!ext) throw new Error(`attachmentPath: no extension for ${mime}`);
    const local = typeof email === 'string' ? email.split('@')[0] : '';
    const user = `${slugify(local, USER_MAX) || 'user'}-${userId}`;
    const raw = String(fileName ?? '');
    const dot = raw.lastIndexOf('.');
    const name = slugify(dot > 0 ? raw.slice(0, dot) : raw) || 'file';
    return [user, ...dateParts(recordDate, now), `${name}-${id}.${ext}`].join('/');
}
