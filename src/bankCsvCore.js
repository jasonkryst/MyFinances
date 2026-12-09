// Bank CSV import (#269): pure parsing and normalisation. It imports only the
// pure sanitizers and has no DOM, so Jest and Stryker can exercise every branch
// and the server can reuse it. The file is parsed in the browser and never uploaded; nothing here
// guesses: an ambiguous date or amount is reported, not interpreted.

import { sanitizeBankImportProfile, BANK_DATE_FORMATS, MAX_SKIP_LINES } from './sanitizers.js';

// The profile sanitizer lives with the other sanitizers (it is part of an account
// record, and sanitizers.js is already on the first-paint path); it is re-exported
// here for the import code.
export { sanitizeBankImportProfile, MAX_SKIP_LINES };

export const BANK_IMPORT_MAX_BYTES = 5 * 1024 * 1024;
export const BANK_IMPORT_MAX_ROWS = 5000;

const DELIMITERS = [',', ';', '\t', '|'];

// A delimiter found in the first non-empty line, outside quotes. Ties and
// no-delimiter files fall back to a comma.
export function detectDelimiter(text) {
    const body = String(text ?? '').replace(/^﻿/, '');
    const counts = new Map(DELIMITERS.map(d => [d, 0]));
    let inQuotes = false;
    let seen = false;
    for (const ch of body) {
        if (ch === '"') { inQuotes = !inQuotes; seen = true; continue; }
        if (!inQuotes && (ch === '\n' || ch === '\r')) {
            if (seen) break;
            continue;
        }
        seen = true;
        if (!inQuotes && counts.has(ch)) counts.set(ch, counts.get(ch) + 1);
    }
    let best = ',';
    let bestCount = 0;
    for (const d of DELIMITERS) {
        if (counts.get(d) > bestCount) { best = d; bestCount = counts.get(d); }
    }
    return best;
}

// RFC 4180: quoted fields, "" for a quote, delimiters and line breaks inside
// quotes, CRLF/LF/CR line ends, a leading BOM. Blank lines are skipped. Returns
// { rows } or { error: 'unterminated-quote' }.
export function parseCsv(text, delimiter = ',') {
    const src = String(text ?? '').replace(/^﻿/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;
    let quoted = false;
    const endField = () => { row.push(field); field = ''; quoted = false; };
    const endRow = () => {
        const wasQuoted = quoted;
        endField();
        if (!(row.length === 1 && row[0] === '' && !wasQuoted)) rows.push(row);
        row = [];
    };
    for (let i = 0; i < src.length; i++) {
        const ch = src[i];
        if (inQuotes) {
            if (ch === '"') {
                if (src[i + 1] === '"') { field += '"'; i++; } else inQuotes = false;
            } else field += ch;
        } else if (ch === '"' && field === '' && !quoted) {
            inQuotes = true;
            quoted = true;
        } else if (ch === delimiter) {
            endField();
        } else if (ch === '\r') {
            if (src[i + 1] === '\n') i++;
            endRow();
        } else if (ch === '\n') {
            endRow();
        } else field += ch;
    }
    if (inQuotes) return { error: 'unterminated-quote' };
    if (field !== '' || row.length > 0 || quoted) endRow();
    return { rows };
}

export const DATE_FORMATS = BANK_DATE_FORMATS;

function pad(n) { return String(n).padStart(2, '0'); }

function isRealDate(y, m, d) {
    if (!(y >= 1900 && y <= 2100) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return false;
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function expandYear(text) {
    if (text.length === 4) return Number(text);
    return 2000 + Number(text);
}

// "2026-12-09", "12/09/2026" (mdy) or "09/12/2026" (dmy), with / - . separators
// and 2-digit years as 20xx -> "YYYY-MM-DD", or null. 'iso' also accepts a
// year-first date with / or . separators.
export function parseBankDate(text, format) {
    const s = String(text ?? '').trim();
    if (!DATE_FORMATS.includes(format)) return null;
    if (format === 'iso') {
        const m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T ].*)?$/.exec(s);
        if (!m) return null;
        const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
        return isRealDate(y, mo, d) ? `${m[1]}-${pad(mo)}-${pad(d)}` : null;
    }
    const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})$/.exec(s);
    if (!m) return null;
    const [a, b] = [Number(m[1]), Number(m[2])];
    const y = expandYear(m[3]);
    const [mo, d] = format === 'mdy' ? [a, b] : [b, a];
    return isRealDate(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
}

// The date format a column's sample values support: 'iso', 'mdy' or 'dmy' when
// the samples settle it, 'ambiguous' when day-first and month-first both fit
// every readable sample, null when they fit none. A few unreadable values (a
// stray footer line) are ignored; when more than half of the values are
// unreadable the column is not a date column. The mapping step makes the owner choose on 'ambiguous'; it
// is never decided silently.
export function guessDateFormat(samples) {
    const values = (Array.isArray(samples) ? samples : []).map(v => String(v ?? '').trim()).filter(Boolean);
    const readable = values.filter(v => DATE_FORMATS.some(f => parseBankDate(v, f)));
    if (readable.length === 0 || values.length - readable.length > values.length / 2) return null;
    if (readable.every(v => parseBankDate(v, 'iso'))) return 'iso';
    const mdy = readable.every(v => parseBankDate(v, 'mdy'));
    const dmy = readable.every(v => parseBankDate(v, 'dmy'));
    if (mdy && dmy) return 'ambiguous';
    if (mdy) return 'mdy';
    if (dmy) return 'dmy';
    return null;
}

// A bank amount -> signed integer cents, or null when it cannot be read
// exactly. Handles a currency symbol, a leading + or -, a trailing -,
// parentheses as negative, and thousands separators in either style. A single
// separator followed by three digits is only read as thousands when it is a
// comma ("1,234"); "1.234" is refused as ambiguous.
export function parseBankAmount(text) {
    let s = String(text ?? '').trim();
    if (s === '') return null;
    let negative = false;
    if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1).trim(); }
    if (s.endsWith('-')) { negative = !negative; s = s.slice(0, -1).trim(); }
    if (s.startsWith('-')) { negative = !negative; s = s.slice(1).trim(); }
    else if (s.startsWith('+')) s = s.slice(1).trim();
    s = s.replace(/^[$€£]\s*/, '').replace(/\s*(?:USD|EUR|GBP)$/i, '').replace(/[\s ]/g, '');
    if (s === '' || !/^[0-9.,]+$/.test(s) || !/\d/.test(s)) return null;

    const lastDot = s.lastIndexOf('.');
    const lastComma = s.lastIndexOf(',');
    let decimalIdx = -1;
    if (lastDot !== -1 && lastComma !== -1) {
        decimalIdx = Math.max(lastDot, lastComma);
        const thousands = lastDot > lastComma ? ',' : '.';
        if (s.slice(0, decimalIdx).includes(lastDot > lastComma ? '.' : ',')) return null;
        if (!groupsAreThousands(s.slice(0, decimalIdx), thousands)) return null;
    } else if (lastDot !== -1 || lastComma !== -1) {
        const sep = lastDot !== -1 ? '.' : ',';
        const idx = lastDot !== -1 ? lastDot : lastComma;
        const count = s.split(sep).length - 1;
        const after = s.length - idx - 1;
        if (count > 1) {
            if (!groupsAreThousands(s, sep)) return null;
        } else if (after === 3) {
            if (sep === '.') return null;
        } else if (after >= 1 && after <= 2) {
            decimalIdx = idx;
        } else return null;
    }

    let whole;
    let frac = '';
    if (decimalIdx === -1) whole = s.replace(/[.,]/g, '');
    else {
        whole = s.slice(0, decimalIdx).replace(/[.,]/g, '');
        frac = s.slice(decimalIdx + 1);
    }
    if (!/^\d*$/.test(whole) || !/^\d{0,2}$/.test(frac) || (whole === '' && frac === '')) return null;
    const cents = Number(whole || '0') * 100 + Number(frac.padEnd(2, '0'));
    if (!Number.isSafeInteger(cents)) return null;
    return negative ? -cents : cents;
}

// "1,234,567" with sep ',' : a 1-3 digit head, then groups of exactly three.
function groupsAreThousands(text, sep) {
    const parts = text.split(sep);
    if (parts.length < 2) return true;
    return /^\d{1,3}$/.test(parts[0]) && parts.slice(1).every(p => /^\d{3}$/.test(p));
}

// mapping: { dateCol, descCol, amountCol | (debitCol and creditCol), dateFormat,
//   invertSign, hasHeader, skipLines } with 0-based column indexes. `rows` is
//   parseCsv's output. Returns { rows: [{ line, date, cents, description }],
//   errors: [{ line, reason }], tooMany } where `line` is the 1-based line in
//   the file. A bank row is out (negative cents) or in (positive); invertSign
//   flips it for exports that list charges as positive.
export function mapBankRows(allRows, mapping) {
    const m = mapping || {};
    const skip = Math.max(0, Number(m.skipLines) || 0) + (m.hasHeader === false ? 0 : 1);
    const body = (Array.isArray(allRows) ? allRows : []).slice(skip);
    const out = { rows: [], errors: [], tooMany: false };
    if (body.length > BANK_IMPORT_MAX_ROWS) { out.tooMany = true; return out; }
    const split = Number.isInteger(m.debitCol) && Number.isInteger(m.creditCol);
    body.forEach((cells, i) => {
        const line = i + 1 + skip;
        const date = parseBankDate(cells[m.dateCol], m.dateFormat);
        if (!date) { out.errors.push({ line, reason: 'date' }); return; }
        let cents;
        if (split) {
            const debit = String(cells[m.debitCol] ?? '').trim();
            const credit = String(cells[m.creditCol] ?? '').trim();
            if (debit && credit) { out.errors.push({ line, reason: 'both-amounts' }); return; }
            if (!debit && !credit) { out.errors.push({ line, reason: 'amount' }); return; }
            const value = parseBankAmount(debit || credit);
            if (value === null) { out.errors.push({ line, reason: 'amount' }); return; }
            const magnitude = Math.abs(value);
            cents = debit ? -magnitude : magnitude;
        } else {
            cents = parseBankAmount(cells[m.amountCol]);
            if (cents === null) { out.errors.push({ line, reason: 'amount' }); return; }
        }
        if (m.invertSign) cents = -cents;
        const description = Number.isInteger(m.descCol) ? String(cells[m.descCol] ?? '').trim() : '';
        out.rows.push({ line, date, cents, description });
    });
    return out;
}

// --- Saved column mapping (a bank's layout, never its data) ----------------

function headerKey(text) {
    return String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
}

// A mapping (column indexes) plus the file's header row -> the profile to save,
// or null when a column has no header text to remember it by.
export function mappingToProfile(mapping, headerRow) {
    const m = mapping || {};
    const name = col => (Number.isInteger(col) && Array.isArray(headerRow) ? headerRow[col] : '');
    const split = Number.isInteger(m.debitCol) && Number.isInteger(m.creditCol);
    return sanitizeBankImportProfile({
        dateHeader: name(m.dateCol),
        descHeader: name(m.descCol),
        amountHeader: split ? '' : name(m.amountCol),
        debitHeader: split ? name(m.debitCol) : '',
        creditHeader: split ? name(m.creditCol) : '',
        dateFormat: m.dateFormat,
        invertSign: m.invertSign === true,
        skipLines: m.skipLines
    });
}

// A saved profile plus the file's header row -> a mapping, or null when the
// file does not have the columns the profile names (the owner maps by hand).
export function profileToMapping(profile, headerRow) {
    const p = sanitizeBankImportProfile(profile);
    if (!p || !Array.isArray(headerRow)) return null;
    const find = header => {
        if (!header) return -1;
        const want = headerKey(header);
        return headerRow.findIndex(h => headerKey(h) === want);
    };
    const dateCol = find(p.dateHeader);
    if (dateCol < 0) return null;
    const mapping = { dateCol, dateFormat: p.dateFormat, invertSign: p.invertSign, hasHeader: true, skipLines: p.skipLines };
    const descCol = find(p.descHeader);
    if (descCol >= 0) mapping.descCol = descCol;
    if (p.amountHeader) {
        const amountCol = find(p.amountHeader);
        if (amountCol < 0) return null;
        mapping.amountCol = amountCol;
    } else {
        const debitCol = find(p.debitHeader);
        const creditCol = find(p.creditHeader);
        if (debitCol < 0 || creditCol < 0) return null;
        mapping.debitCol = debitCol;
        mapping.creditCol = creditCol;
    }
    return mapping;
}

// Which columns a header row most likely holds, by common bank wording. Only
// the columns it finds are present; the owner confirms or corrects every one
// in the mapping step, so a wrong guess costs a click, not a wrong import.
export function guessColumns(headerRow) {
    const out = {};
    const names = (Array.isArray(headerRow) ? headerRow : []).map(h => String(h ?? '').toLowerCase());
    const find = (re, skip = () => false) => names.findIndex((n, i) => re.test(n) && !skip(i));
    const dateCol = find(/date/);
    if (dateCol >= 0) out.dateCol = dateCol;
    const debitCol = find(/debit|withdraw|money out|paid out/);
    const creditCol = find(/credit|deposit|money in|paid in/);
    const amountCol = find(/amount|amt|^value$/, i => i === debitCol || i === creditCol);
    if (amountCol >= 0) out.amountCol = amountCol;
    else if (debitCol >= 0 && creditCol >= 0) { out.debitCol = debitCol; out.creditCol = creditCol; }
    const descCol = find(/desc|memo|payee|merchant|narrat|detail|name|reference/, i => i === out.dateCol || i === amountCol);
    if (descCol >= 0) out.descCol = descCol;
    return out;
}
