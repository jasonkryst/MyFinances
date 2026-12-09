// Time-based one-time passwords (#682, RFC 4226 and RFC 6238): HMAC-SHA-1, 6
// digits, 30-second steps, what every authenticator app supports. Pure apart
// from node:crypto, so Jest and Stryker can exercise every branch. Nothing here
// logs, stores or reads the environment; the routes decide what to do with a
// result. Codes are compared in constant time.

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const TOTP_PERIOD_SECONDS = 30;
export const TOTP_DIGITS = 6;
export const TOTP_SECRET_BYTES = 20;
// Steps either side of "now" that still verify, for a phone clock that is a
// little off. One step is 30 seconds each way.
export const TOTP_DRIFT_STEPS = 1;

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

// RFC 4648 base32 without padding, upper case (what authenticator apps show).
export function base32Encode(bytes) {
    let bits = 0;
    let value = 0;
    let out = '';
    for (const byte of bytes) {
        value = (value << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            out += BASE32[(value >>> (bits - 5)) & 31];
            bits -= 5;
        }
    }
    if (bits > 0) out += BASE32[(value << (5 - bits)) & 31];
    return out;
}

// The bytes of a base32 string, ignoring case, spaces, hyphens and trailing
// "=" padding; null for any other character or an impossible length.
export function base32Decode(text) {
    const clean = String(text ?? '').toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
    if (clean.length === 0) return null;
    // 1, 3 and 6 leftover characters can never come from whole bytes.
    if ([1, 3, 6].includes(clean.length % 8)) return null;
    let bits = 0;
    let value = 0;
    const out = [];
    for (const ch of clean) {
        const idx = BASE32.indexOf(ch);
        if (idx < 0) return null;
        value = (value << 5) | idx;
        bits += 5;
        if (bits >= 8) {
            out.push((value >>> (bits - 8)) & 255);
            bits -= 8;
        }
    }
    return Buffer.from(out);
}

// RFC 4226 HOTP: the `digits`-digit code of `secret` (a Buffer) at `counter`.
export function hotp(secret, counter, digits = TOTP_DIGITS) {
    const message = Buffer.alloc(8);
    message.writeBigUInt64BE(BigInt(counter));
    const mac = createHmac('sha1', secret).update(message).digest();
    const offset = mac[mac.length - 1] & 15;
    const binary = ((mac[offset] & 127) << 24) | (mac[offset + 1] << 16) | (mac[offset + 2] << 8) | mac[offset + 3];
    return String(binary % (10 ** digits)).padStart(digits, '0');
}

// The 30-second step number a moment falls in (`nowMs` is epoch milliseconds).
export function timeStep(nowMs, period = TOTP_PERIOD_SECONDS) {
    return Math.floor(nowMs / 1000 / period);
}

export function totp(secret, nowMs) {
    return hotp(secret, timeStep(nowMs));
}

function sameCode(a, b) {
    const x = Buffer.from(a);
    const y = Buffer.from(b);
    return x.length === y.length && timingSafeEqual(x, y);
}

// Checks a typed code against the secret. `lastStep` is the newest step already
// accepted for this account (-1 for none): a code at or before it is refused,
// so one code can never be used twice, even inside its own window. Returns
// { ok: true, step } (store `step` as the new last step) or { ok: false }.
// Every step in the window is compared, whether or not an earlier one matched,
// so the time taken does not reveal which step a code belongs to.
export function verifyTotp(secret, code, nowMs, lastStep = -1, drift = TOTP_DRIFT_STEPS) {
    const typed = String(code ?? '').replace(/\s/g, '');
    if (!new RegExp(`^\\d{${TOTP_DIGITS}}$`).test(typed)) return { ok: false };
    const current = timeStep(nowMs);
    let accepted = null;
    for (let step = current - drift; step <= current + drift; step++) {
        if (step < 0) continue;
        const match = sameCode(typed, hotp(secret, step));
        if (match && step > lastStep && accepted === null) accepted = step;
    }
    return accepted === null ? { ok: false } : { ok: true, step: accepted };
}

export function generateSecret() {
    return randomBytes(TOTP_SECRET_BYTES);
}

// The otpauth:// link an authenticator app reads (a QR code carries it).
export function otpauthUri({ secret, account, issuer }) {
    const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
    const params = new URLSearchParams({
        secret: base32Encode(secret),
        issuer,
        algorithm: 'SHA1',
        digits: String(TOTP_DIGITS),
        period: String(TOTP_PERIOD_SECONDS)
    });
    return `otpauth://totp/${label}?${params.toString()}`;
}
