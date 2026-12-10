// Encrypting the TOTP secret at rest (#682) and the recovery codes.
import { totpEncryptionKey, encryptSecret, decryptSecret, MIN_TOTP_KEY_LENGTH } from '../../server/src/auth/totpCrypto.js';
import {
    generateRecoveryCode, generateRecoveryCodes, formatRecoveryCode, normalizeRecoveryCode,
    RECOVERY_ALPHABET, RECOVERY_CODE_COUNT, RECOVERY_CODE_LENGTH
} from '../../server/src/auth/recoveryCodes.js';

const KEY = 'a-test-totp-encryption-key-0123456789';
const SECRET = Buffer.from('12345678901234567890');

describe('totpEncryptionKey', () => {
    test('is the configured value when it is long enough', () => {
        expect(MIN_TOTP_KEY_LENGTH).toBe(32);
        expect(totpEncryptionKey({ TOTP_ENCRYPTION_KEY: KEY })).toBe(KEY);
        expect(totpEncryptionKey({ TOTP_ENCRYPTION_KEY: 'x'.repeat(32) })).toBe('x'.repeat(32));
    });
    test('is null when missing, short or not a string (negative)', () => {
        expect(totpEncryptionKey({})).toBeNull();
        expect(totpEncryptionKey({ TOTP_ENCRYPTION_KEY: 'x'.repeat(31) })).toBeNull();
        expect(totpEncryptionKey({ TOTP_ENCRYPTION_KEY: '' })).toBeNull();
        expect(totpEncryptionKey({ TOTP_ENCRYPTION_KEY: 12345 })).toBeNull();
    });
    test('reads the real environment by default', () => {
        const before = process.env.TOTP_ENCRYPTION_KEY;
        process.env.TOTP_ENCRYPTION_KEY = KEY;
        try { expect(totpEncryptionKey()).toBe(KEY); } finally {
            if (before === undefined) delete process.env.TOTP_ENCRYPTION_KEY; else process.env.TOTP_ENCRYPTION_KEY = before;
        }
    });
});

describe('encryptSecret and decryptSecret', () => {
    test('round-trips for the same key and user', () => {
        const token = encryptSecret(SECRET, KEY, 7);
        expect(decryptSecret(token, KEY, 7).equals(SECRET)).toBe(true);
    });
    test('the stored text carries a version and no part of the secret', () => {
        const token = encryptSecret(SECRET, KEY, 7);
        expect(token.split('.')).toHaveLength(4);
        expect(token.startsWith('v1.')).toBe(true);
        expect(token).toMatch(/^[A-Za-z0-9_.-]+$/);
        expect(token).not.toContain(SECRET.toString('base64url'));
        expect(token).not.toContain(SECRET.toString('hex'));
    });
    test('every encryption is different (a fresh nonce), yet each decrypts', () => {
        const a = encryptSecret(SECRET, KEY, 7);
        const b = encryptSecret(SECRET, KEY, 7);
        expect(a).not.toBe(b);
        expect(decryptSecret(b, KEY, 7).equals(SECRET)).toBe(true);
    });
    test('another key does not decrypt it (negative)', () => {
        expect(decryptSecret(encryptSecret(SECRET, KEY, 7), `${KEY}-other`, 7)).toBeNull();
    });
    test('another user does not decrypt it, even with the right key (negative)', () => {
        expect(decryptSecret(encryptSecret(SECRET, KEY, 7), KEY, 8)).toBeNull();
        expect(decryptSecret(encryptSecret(SECRET, KEY, 7), KEY, '7').equals(SECRET)).toBe(true);
    });
    test('a changed byte anywhere fails closed (negative)', () => {
        const [v, iv, ct, tag] = encryptSecret(SECRET, KEY, 7).split('.');
        const flip = s => (s[0] === 'A' ? 'B' : 'A') + s.slice(1);
        for (const parts of [[v, flip(iv), ct, tag], [v, iv, flip(ct), tag], [v, iv, ct, flip(tag)]]) {
            expect(decryptSecret(parts.join('.'), KEY, 7)).toBeNull();
        }
    });
    test('malformed values return null instead of throwing (negative)', () => {
        const good = encryptSecret(SECRET, KEY, 7);
        const [v, iv, ct, tag] = good.split('.');
        for (const bad of [null, undefined, '', 'nope', 'v2.a.b.c', `${v}.${iv}.${ct}`, `${v}.${iv}.${ct}.${tag}.x`,
            `${v}.AAAA.${ct}.${tag}`, `${v}.${iv}.${ct}.AAAA`, 12345]) {
            expect(decryptSecret(bad, KEY, 7)).toBeNull();
        }
    });
});

describe('recovery codes', () => {
    test('a code is ten characters from the unambiguous alphabet', () => {
        expect(RECOVERY_CODE_LENGTH).toBe(10);
        expect(RECOVERY_ALPHABET).toHaveLength(31);
        for (const ambiguous of '01ILO') expect(RECOVERY_ALPHABET).not.toContain(ambiguous);
        for (let i = 0; i < 50; i++) {
            const code = generateRecoveryCode();
            expect(code).toHaveLength(10);
            expect([...code].every(ch => RECOVERY_ALPHABET.includes(ch))).toBe(true);
        }
    });
    test('a set is ten distinct codes by default', () => {
        const set = generateRecoveryCodes();
        expect(RECOVERY_CODE_COUNT).toBe(10);
        expect(set).toHaveLength(10);
        expect(new Set(set).size).toBe(10);
        expect(generateRecoveryCodes(3)).toHaveLength(3);
        expect(generateRecoveryCodes()).not.toEqual(set);
    });
    test('every position of the alphabet is used (no modulo skew toward the first characters)', () => {
        const seen = new Set();
        for (let i = 0; i < 400; i++) for (const ch of generateRecoveryCode()) seen.add(ch);
        expect(seen.size).toBe(31);
    });
    test('formats as two groups of five', () => {
        expect(formatRecoveryCode('ABCDEFGHJK')).toBe('ABCDE-FGHJK');
        expect(formatRecoveryCode('short')).toBe('short');
        expect(formatRecoveryCode(null)).toBe('');
    });
    test('typed text normalises regardless of case, spaces and hyphens', () => {
        expect(normalizeRecoveryCode('abcde-fghjk')).toBe('ABCDEFGHJK');
        expect(normalizeRecoveryCode(' ABCDE FGHJK ')).toBe('ABCDEFGHJK');
        expect(normalizeRecoveryCode('ABCDEFGHJK')).toBe('ABCDEFGHJK');
        expect(normalizeRecoveryCode(formatRecoveryCode('ABCDEFGHJK'))).toBe('ABCDEFGHJK');
    });
    test('what cannot be a recovery code is refused, and look-alikes are not guessed (negative)', () => {
        for (const bad of ['', 'ABCDE-FGHJ', 'ABCDEFGHJKM', 'ABCDE-FGHJ0', 'ABCDE-FGHJI', 'ABCDE-FGHJL', 'ABCDE-FGHJO', 'ABCDE_FGHJK',
            '123456', null, undefined]) {
            expect(normalizeRecoveryCode(bad)).toBeNull();
        }
    });
});
