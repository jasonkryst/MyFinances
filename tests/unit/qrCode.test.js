// QR encoder (#682): every symbol is decoded back with a real reader (jsQR), so the
// tests prove what a phone camera would read, not just the encoder's own idea of it.
import jsQR from 'jsqr';
import { encodeQr, qrSvgPath, versionFor, QR_MAX_BYTES, QR_MAX_VERSION } from '../../src/qrCode.js';
import { otpauthUri, generateSecret } from '../../server/src/auth/totp.js';

// Draws the matrix as black on white pixels with a quiet zone, the way a screen would.
function decode(qr, scale = 6, quiet = 4) {
    const side = (qr.size + quiet * 2) * scale;
    const data = new Uint8ClampedArray(side * side * 4).fill(255);
    for (let y = 0; y < qr.size; y++) {
        for (let x = 0; x < qr.size; x++) {
            if (!qr.modules[y][x]) continue;
            for (let dy = 0; dy < scale; dy++) {
                for (let dx = 0; dx < scale; dx++) {
                    const i = (((y + quiet) * scale + dy) * side + (x + quiet) * scale + dx) * 4;
                    data[i] = data[i + 1] = data[i + 2] = 0;
                }
            }
        }
    }
    const result = jsQR(data, side, side);
    return result ? result.data : null;
}

const roundTrips = text => expect(decode(encodeQr(text))).toBe(text);

describe('encodeQr round trips through a real reader', () => {
    test('short ASCII text', () => {
        roundTrips('hello');
        roundTrips('A');
        roundTrips('0123456789');
    });
    test('an otpauth link, the real payload', () => {
        const uri = otpauthUri({ secret: generateSecret(), account: 'someone@example.com', issuer: 'MyFinances' });
        expect(uri.length).toBeGreaterThan(100);
        roundTrips(uri);
    });
    test('a link with an awkward account name', () => {
        roundTrips(otpauthUri({ secret: generateSecret(), account: 'jo+bank & co@example.co.uk', issuer: 'MyFinances' }));
    });
    test('non-ASCII text is sent as UTF-8', () => {
        roundTrips('Zażółć gęślą jaźń');
        roundTrips('café ☕ 日本語');
    });
    test('every version from 1 to 10, at its smallest and largest text', () => {
        const seen = new Set();
        for (let length = 1; length <= QR_MAX_BYTES; length += 7) {
            const text = 'x'.repeat(length - 1) + String.fromCharCode(97 + (length % 26));
            const qr = encodeQr(text);
            seen.add(qr.version);
            expect(decode(qr)).toBe(text);
        }
        expect(seen.size).toBe(QR_MAX_VERSION);
        roundTrips('y'.repeat(QR_MAX_BYTES));
    });
    test('different texts with the same length differ', () => {
        const a = encodeQr('aaaaaaaaaa');
        const b = encodeQr('bbbbbbbbbb');
        expect(a.modules).not.toEqual(b.modules);
    });
});

describe('encodeQr shape', () => {
    test('is a square of 17 + 4 x version modules', () => {
        const qr = encodeQr('hello');
        expect(qr.version).toBe(1);
        expect(qr.size).toBe(21);
        expect(qr.modules).toHaveLength(21);
        expect(qr.modules.every(row => row.length === 21)).toBe(true);
    });
    test('has the three finder patterns, the timing lines and the dark module', () => {
        const { modules, size } = encodeQr('shape check for the fixed patterns');
        for (const [ox, oy] of [[0, 0], [size - 7, 0], [0, size - 7]]) {
            for (let d = 0; d < 7; d++) {
                expect(modules[oy][ox + d]).toBe(true);
                expect(modules[oy + 6][ox + d]).toBe(true);
                expect(modules[oy + d][ox]).toBe(true);
                expect(modules[oy + d][ox + 6]).toBe(true);
            }
            expect(modules[oy + 3][ox + 3]).toBe(true);
            expect(modules[oy + 1][ox + 1]).toBe(false);
        }
        for (let i = 8; i < size - 8; i++) {
            expect(modules[6][i]).toBe(i % 2 === 0);
            expect(modules[i][6]).toBe(i % 2 === 0);
        }
        expect(modules[size - 8][8]).toBe(true);
    });
    test('the same text always gives the same symbol', () => {
        expect(encodeQr('repeatable').modules).toEqual(encodeQr('repeatable').modules);
    });
    test('an empty or missing text is still a valid symbol', () => {
        expect(encodeQr('').version).toBe(1);
        expect(encodeQr(null).version).toBe(1);
        expect(encodeQr(undefined).size).toBe(21);
    });
});

describe('limits', () => {
    test('versionFor picks the smallest version that fits', () => {
        expect(versionFor(0)).toBe(1);
        expect(versionFor(14)).toBe(1);
        expect(versionFor(15)).toBe(2);
        expect(versionFor(26)).toBe(2);
        expect(versionFor(27)).toBe(3);
        expect(versionFor(QR_MAX_BYTES)).toBe(10);
        expect(versionFor(QR_MAX_BYTES + 1)).toBe(0);
    });
    test('text that is too long is refused, never truncated (negative)', () => {
        expect(() => encodeQr('x'.repeat(QR_MAX_BYTES + 1))).toThrow(RangeError);
        expect(() => encodeQr('é'.repeat(120))).toThrow(/too long/);
    });
});

describe('qrSvgPath', () => {
    test('draws one run per command inside a quiet zone, and the viewBox covers it', () => {
        const qr = { size: 3, modules: [[true, true, false], [false, true, false], [true, false, true]] };
        expect(qrSvgPath(qr, 1)).toEqual({ size: 5, d: 'M1 1h2v1h-2zM2 2h1v1h-1zM1 3h1v1h-1zM3 3h1v1h-1z' });
    });
    test('defaults to the standard four-module quiet zone', () => {
        const out = qrSvgPath(encodeQr('hello'));
        expect(out.size).toBe(29);
        expect(out.d.startsWith('M4 4h7')).toBe(true);
    });
    test('an all-light matrix draws nothing', () => {
        expect(qrSvgPath({ size: 2, modules: [[false, false], [false, false]] }, 0)).toEqual({ size: 2, d: '' });
    });
});
