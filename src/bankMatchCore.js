// Bank CSV import (#269, #814): pure matching and fingerprint inputs. No
// imports and no DOM; the server runs the same code, so it recomputes every
// match itself and the browser cannot force one. The rule is: a bank row is
// matched only when exactly one projected occurrence fits and no other row
// wants that occurrence. Anything else is left for the owner.

export const MATCH_TOLERANCE_DAYS = 3;

// Descriptions are compared and hashed in one canonical form: Unicode-folded,
// lower case, spaces collapsed, and the field separator removed.
export function normalizeDescription(text) {
    return String(text ?? '').normalize('NFKC').toLowerCase().replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
}

// The number of this identical row (same date, amount and description) among
// the earlier rows of the file, starting at 0. Two real $4.50 coffees on one
// day get 0 and 1; the same file imported again gets the same numbers.
export function withOccurrenceNumbers(rows) {
    const seen = new Map();
    return (Array.isArray(rows) ? rows : []).map(row => {
        const key = `${row.date}|${row.cents}|${normalizeDescription(row.description)}`;
        const n = seen.get(key) || 0;
        seen.set(key, n + 1);
        return { ...row, n };
    });
}

// A description reaches the server only as this digest: the first 32 hex
// characters of the SHA-256 of its normalised text, computed in the browser.
// The server never sees merchant names, and cannot store what it never got.
export const DIGEST_PATTERN = /^[0-9a-f]{32}$/;

// The digest a description is sent as (see DIGEST_PATTERN): the first 16 bytes
// of the SHA-256 of its normalised text, as 32 hex characters. `subtle` is a
// SubtleCrypto (the browser's crypto.subtle); it is a parameter so the logic can
// run anywhere. Rejects when none is available (an insecure page).
export async function descriptionDigest(description, subtle = globalThis.crypto && globalThis.crypto.subtle) {
    if (!subtle) throw new Error('crypto-unavailable');
    const bytes = new TextEncoder().encode(normalizeDescription(description));
    const hash = new Uint8Array(await subtle.digest('SHA-256', bytes));
    return Array.from(hash.slice(0, 16), b => b.toString(16).padStart(2, '0')).join('');
}

// The text the server keys its HMAC over: account, date, signed cents, the
// description digest and the occurrence number. Nothing in it is free text.
export function fingerprintInput(accountId, row) {
    return [accountId, row.date, row.cents, row.digest, row.n ?? 0].join('|');
}

function dayNumber(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso ?? ''));
    if (!m) return null;
    return Math.round(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000);
}

// rows: [{ id, date, cents }] for one account. occurrences: [{ key, date, cents }]
// the account's projected, unposted occurrences (date is the scheduled date,
// cents the signed amount). Returns one result per row, in order:
//   { id, status: 'matched', key }
//   { id, status: 'ambiguous', candidates: [keys] }  more than one fit, or the
//                                                    occurrence is wanted by another row
//   { id, status: 'none' }                           nothing fits
export function matchBankRows(rows, occurrences, toleranceDays = MATCH_TOLERANCE_DAYS) {
    const occ = (Array.isArray(occurrences) ? occurrences : [])
        .map(o => ({ key: o.key, cents: o.cents, day: dayNumber(o.date) }))
        .filter(o => o.day !== null);
    const candidatesOf = (Array.isArray(rows) ? rows : []).map(row => {
        const day = dayNumber(row.date);
        if (day === null) return [];
        return occ.filter(o => o.cents === row.cents && Math.abs(o.day - day) <= toleranceDays).map(o => o.key);
    });
    const wantedBy = new Map();
    candidatesOf.forEach(keys => keys.forEach(k => wantedBy.set(k, (wantedBy.get(k) || 0) + 1)));
    return (Array.isArray(rows) ? rows : []).map((row, i) => {
        const keys = candidatesOf[i];
        if (keys.length === 0) return { id: row.id, status: 'none' };
        if (keys.length === 1 && wantedBy.get(keys[0]) === 1) return { id: row.id, status: 'matched', key: keys[0] };
        return { id: row.id, status: 'ambiguous', candidates: keys };
    });
}
