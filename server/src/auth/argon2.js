import argon2 from 'argon2';
import { randomBytes } from 'node:crypto';

export function hashPassword(password) {
    return argon2.hash(password, { type: argon2.argon2id });
}

export function verifyPassword(hash, password) {
    return argon2.verify(hash, password);
}

// #916: sign-in with an unknown email does the same argon2 work as a known one,
// against a throwaway hash made once with the same parameters, so the response
// time doesn't reveal which addresses have an account. Always resolves false.
let dummyHash = null;
export async function verifyAgainstDummy(password) {
    dummyHash ??= hashPassword(randomBytes(32).toString('base64url'));
    try {
        await argon2.verify(await dummyHash, String(password));
    } catch {
        // a malformed input still took the time
    }
    return false;
}
