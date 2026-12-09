// Encrypting the TOTP secret at rest (#682). A time-based code can only be
// checked with the secret, so the secret has to be recoverable; it is stored
// AES-256-GCM encrypted under a key derived from a server secret
// (TOTP_ENCRYPTION_KEY) that never reaches the database, so a copy of the
// database alone does not reveal it. The user's id is bound in as authenticated
// data, so a ciphertext copied onto another account does not decrypt.
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';

export const MIN_TOTP_KEY_LENGTH = 32;
const VERSION = 'v1';

// The configured key, or null when it is missing or too short to be a secret.
export function totpEncryptionKey(env = process.env) {
    const key = env.TOTP_ENCRYPTION_KEY;
    return typeof key === 'string' && key.length >= MIN_TOTP_KEY_LENGTH ? key : null;
}

function derive(key) {
    return Buffer.from(hkdfSync('sha256', key, 'myfinances-totp-v1', 'secret-encryption', 32));
}

const b64 = buf => buf.toString('base64url');

// `secret` is a Buffer; `userId` is bound as authenticated data. Returns a
// string safe to store in a text column.
export function encryptSecret(secret, key, userId) {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', derive(key), iv);
    cipher.setAAD(Buffer.from(String(userId)));
    const ciphertext = Buffer.concat([cipher.update(secret), cipher.final()]);
    return [VERSION, b64(iv), b64(ciphertext), b64(cipher.getAuthTag())].join('.');
}

// The secret as a Buffer, or null for anything that does not decrypt: a wrong
// key, a different user, a tampered or malformed value. It never throws, so a
// bad row fails the sign-in closed instead of crashing the route.
export function decryptSecret(token, key, userId) {
    try {
        const parts = String(token ?? '').split('.');
        if (parts.length !== 4 || parts[0] !== VERSION) return null;
        const [, iv, ciphertext, tag] = parts.map((p, i) => (i === 0 ? p : Buffer.from(p, 'base64url')));
        if (iv.length !== 12 || tag.length !== 16) return null;
        const decipher = createDecipheriv('aes-256-gcm', derive(key), iv);
        decipher.setAAD(Buffer.from(String(userId)));
        decipher.setAuthTag(tag);
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    } catch {
        return null;
    }
}
