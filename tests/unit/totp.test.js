// Optional TOTP second factor (#682): the RFC vectors and the verification rules.
import {
    base32Encode, base32Decode, hotp, timeStep, totp, verifyTotp, generateSecret, otpauthUri,
    TOTP_PERIOD_SECONDS, TOTP_DIGITS, TOTP_SECRET_BYTES, TOTP_DRIFT_STEPS
} from '../../server/src/auth/totp.js';

// RFC 4226 appendix D and RFC 6238 appendix B use this ASCII secret.
const RFC_SECRET = Buffer.from('12345678901234567890', 'ascii');

describe('constants', () => {
    test('are what authenticator apps expect', () => {
        expect(TOTP_PERIOD_SECONDS).toBe(30);
        expect(TOTP_DIGITS).toBe(6);
        expect(TOTP_SECRET_BYTES).toBe(20);
        expect(TOTP_DRIFT_STEPS).toBe(1);
    });
});

describe('base32', () => {
    test('encodes the RFC 4648 vectors without padding', () => {
        const vectors = { '': '', f: 'MY', fo: 'MZXQ', foo: 'MZXW6', foob: 'MZXW6YQ', fooba: 'MZXW6YTB', foobar: 'MZXW6YTBOI' };
        for (const [plain, encoded] of Object.entries(vectors)) expect(base32Encode(Buffer.from(plain))).toBe(encoded);
    });
    test('decodes them back, ignoring case, spaces, hyphens and padding', () => {
        expect(base32Decode('MZXW6YTBOI').toString()).toBe('foobar');
        expect(base32Decode('mzxw 6ytb-oi').toString()).toBe('foobar');
        expect(base32Decode('MZXW6===').toString()).toBe('foo');
        expect(base32Decode('MY').toString()).toBe('f');
    });
    test('a secret round-trips', () => {
        const secret = generateSecret();
        expect(base32Decode(base32Encode(secret)).equals(secret)).toBe(true);
        expect(base32Encode(RFC_SECRET)).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    });
    test('refuses what is not base32 (negative)', () => {
        for (const bad of ['', '   ', 'M', 'MZX', 'MZXW6Y', 'MZXW1', 'MZXW8', 'MZ$Q', null, undefined]) {
            expect(base32Decode(bad)).toBeNull();
        }
    });
});

describe('hotp (RFC 4226 appendix D)', () => {
    const expected = ['755224', '287082', '359152', '969429', '338314', '254676', '287922', '162583', '399871', '520489'];
    test.each(expected.map((code, counter) => [counter, code]))('counter %i is %s', (counter, code) => {
        expect(hotp(RFC_SECRET, counter)).toBe(code);
    });
    test('keeps leading zeros and honours the digit count', () => {
        expect(hotp(RFC_SECRET, 1, 8)).toBe('94287082');
        expect(hotp(RFC_SECRET, 37117013, 6)).toMatch(/^\d{6}$/);
    });
});

describe('totp (RFC 6238 appendix B, SHA-1, last six digits)', () => {
    test.each([
        [59, '287082'], [1111111109, '081804'], [1111111111, '050471'],
        [1234567890, '005924'], [2000000000, '279037'], [20000000000, '353130']
    ])('at %i seconds', (seconds, code) => {
        expect(totp(RFC_SECRET, seconds * 1000)).toBe(code);
    });
    test('timeStep counts 30-second periods', () => {
        expect(timeStep(0)).toBe(0);
        expect(timeStep(29999)).toBe(0);
        expect(timeStep(30000)).toBe(1);
        expect(timeStep(59000)).toBe(1);
        expect(timeStep(90000, 60)).toBe(1);
    });
});

describe('verifyTotp', () => {
    const now = 1111111109 * 1000; // step 37037036
    const step = timeStep(now);

    test('accepts the code for this step and reports the step', () => {
        expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, step), now)).toEqual({ ok: true, step });
    });
    test('accepts one step either side for clock drift, and not two (negative)', () => {
        expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, step - 1), now)).toEqual({ ok: true, step: step - 1 });
        expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, step + 1), now)).toEqual({ ok: true, step: step + 1 });
        expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, step - 2), now)).toEqual({ ok: false });
        expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, step + 2), now)).toEqual({ ok: false });
    });
    test('a custom drift widens or removes the window', () => {
        expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, step - 2), now, -1, 2)).toEqual({ ok: true, step: step - 2 });
        expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, step - 1), now, -1, 0)).toEqual({ ok: false });
    });
    test('a code at or before the last accepted step is a replay and is refused (negative)', () => {
        const code = hotp(RFC_SECRET, step);
        expect(verifyTotp(RFC_SECRET, code, now, step)).toEqual({ ok: false });
        expect(verifyTotp(RFC_SECRET, code, now, step + 1)).toEqual({ ok: false });
        expect(verifyTotp(RFC_SECRET, code, now, step - 1)).toEqual({ ok: true, step });
        // An older code in the window stays refused once a newer step was used.
        expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, step - 1), now, step)).toEqual({ ok: false });
    });
    test('the default last step accepts a first use', () => {
        expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, step), now).ok).toBe(true);
    });
    test('spaces in the typed code are ignored; anything else that is not six digits is refused (negative)', () => {
        const code = hotp(RFC_SECRET, step);
        expect(verifyTotp(RFC_SECRET, `${code.slice(0, 3)} ${code.slice(3)}`, now).ok).toBe(true);
        for (const bad of ['', '12345', '1234567', 'abcdef', '12 34 5x', `${code}x`, null, undefined, 123456, {}]) {
            expect(verifyTotp(RFC_SECRET, bad, now)).toEqual({ ok: false });
        }
    });
    test('a wrong code, and a code for another secret, are refused (negative)', () => {
        const right = hotp(RFC_SECRET, step);
        const wrong = right === '000000' ? '000001' : '000000';
        expect(verifyTotp(RFC_SECRET, wrong, now)).toEqual({ ok: false });
        expect(verifyTotp(Buffer.from('another secret!!!!!!'), right, now)).toEqual({ ok: false });
    });
    test('the very first steps do not look at negative counters', () => {
        expect(verifyTotp(RFC_SECRET, hotp(RFC_SECRET, 0), 0)).toEqual({ ok: true, step: 0 });
        expect(verifyTotp(RFC_SECRET, '000000', 0).step).not.toBe(-1);
    });
});

describe('generateSecret', () => {
    test('is 20 random bytes each time', () => {
        const a = generateSecret();
        const b = generateSecret();
        expect(a).toHaveLength(20);
        expect(Buffer.isBuffer(a)).toBe(true);
        expect(a.equals(b)).toBe(false);
    });
});

describe('otpauthUri', () => {
    test('carries the secret, issuer and the fixed parameters, with the label encoded', () => {
        const uri = otpauthUri({ secret: RFC_SECRET, account: 'me+bank@example.com', issuer: 'My Finances' });
        expect(uri.startsWith('otpauth://totp/My%20Finances:me%2Bbank%40example.com?')).toBe(true);
        const params = new URL(uri).searchParams;
        expect(params.get('secret')).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
        expect(params.get('issuer')).toBe('My Finances');
        expect(params.get('algorithm')).toBe('SHA1');
        expect(params.get('digits')).toBe('6');
        expect(params.get('period')).toBe('30');
    });
});
