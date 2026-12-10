// Recovery codes for the second factor (#682): the way back when the phone is
// lost. Ten single-use codes, shown once and stored hashed (argon2, the
// project's password hasher, in the routes). Pure apart from node:crypto.
import { randomInt } from 'node:crypto';

export const RECOVERY_CODE_COUNT = 10;
export const RECOVERY_CODE_LENGTH = 10;
// No 0, 1, I, L or O: a code read off paper cannot be mistaken. 31 characters
// over 10 places is about 49.5 bits.
export const RECOVERY_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

// One code, as 10 unbroken characters. randomInt is unbiased (no modulo skew).
export function generateRecoveryCode() {
    let code = '';
    for (let i = 0; i < RECOVERY_CODE_LENGTH; i++) code += RECOVERY_ALPHABET[randomInt(RECOVERY_ALPHABET.length)];
    return code;
}

// A fresh set. Codes within a set are distinct.
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT) {
    const codes = new Set();
    while (codes.size < count) codes.add(generateRecoveryCode());
    return [...codes];
}

// 10 characters shown as two groups of five: "ABCDE-FGHJK".
export function formatRecoveryCode(code) {
    const c = String(code ?? '');
    return c.length === RECOVERY_CODE_LENGTH ? `${c.slice(0, 5)}-${c.slice(5)}` : c;
}

// What a person typed -> the canonical 10 characters, or null when it cannot
// be a recovery code (wrong length or characters). Case, spaces and hyphens do
// not matter; look-alike characters are not guessed at.
export function normalizeRecoveryCode(text) {
    const clean = String(text ?? '').toUpperCase().replace(/[\s-]/g, '');
    if (clean.length !== RECOVERY_CODE_LENGTH) return null;
    for (const ch of clean) if (!RECOVERY_ALPHABET.includes(ch)) return null;
    return clean;
}
