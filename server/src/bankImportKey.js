// Bank CSV import (#269): the keyed hash that makes a bank row's fingerprint.
// The key is a server secret (BANK_IMPORT_KEY) that never reaches the database,
// so a stolen copy of the database cannot be brute-forced back to merchants.
// Without a key the import is switched off (the route answers 503); nothing
// else in the server needs it, so an upgrade never fails to start.
import { createHmac } from 'node:crypto';

export const MIN_KEY_LENGTH = 32;

// The configured key, or null when it is missing or too short to be a secret.
export function bankImportKey(env = process.env) {
    const key = env.BANK_IMPORT_KEY;
    return typeof key === 'string' && key.length >= MIN_KEY_LENGTH ? key : null;
}

// Hex HMAC-SHA-256 of `input` (see fingerprintInput in src/bankMatchCore.js).
export function fingerprintFor(key, input) {
    return createHmac('sha256', key).update(String(input)).digest('hex');
}
