// A small QR code encoder (#682): the two-factor setup screen shows the
// otpauth:// link as a QR code. Pure, no imports and no DOM: it returns a matrix
// of dark and light modules and a path for drawing it. Byte mode only, error
// correction level M, versions 1 to 10 (up to 213 bytes), which is far more than
// a setup link needs. Tests decode its output with a real reader (jsQR).
//
// The algorithm is the one in ISO/IEC 18004: Reed-Solomon codewords over GF(256),
// interleaved blocks, function patterns, the zigzag data placement, the eight
// masks scored by the four penalty rules, format and version information.

export const QR_MAX_VERSION = 10;
export const QR_MAX_BYTES = 213;

// Error correction level M: codewords per block and number of blocks, by version.
const ECC_PER_BLOCK = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const NUM_BLOCKS = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const FORMAT_LEVEL_M = 0; // the two-bit level indicator for M

function rawDataModules(version) {
    let result = (16 * version + 128) * version + 64;
    if (version >= 2) {
        const numAlign = Math.floor(version / 7) + 2;
        result -= (25 * numAlign - 10) * numAlign - 55;
        if (version >= 7) result -= 36;
    }
    return result;
}

function dataCodewords(version) {
    return Math.floor(rawDataModules(version) / 8) - ECC_PER_BLOCK[version] * NUM_BLOCKS[version];
}

// GF(256) multiplication, reducing by x^8 + x^4 + x^3 + x^2 + 1.
function gfMultiply(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
        z = (z << 1) ^ ((z >>> 7) * 0x11D);
        z ^= ((y >>> i) & 1) * x;
    }
    return z;
}

function rsDivisor(degree) {
    const result = new Array(degree).fill(0);
    result[degree - 1] = 1;
    let root = 1;
    for (let i = 0; i < degree; i++) {
        for (let j = 0; j < degree; j++) {
            result[j] = gfMultiply(result[j], root);
            if (j + 1 < degree) result[j] ^= result[j + 1];
        }
        root = gfMultiply(root, 2);
    }
    return result;
}

function rsRemainder(data, divisor) {
    const result = divisor.map(() => 0);
    for (const b of data) {
        const factor = b ^ result.shift();
        result.push(0);
        divisor.forEach((coef, i) => { result[i] ^= gfMultiply(coef, factor); });
    }
    return result;
}

// The data codewords of `bytes` for `version`: mode, count, data, terminator and padding.
function dataBytes(bytes, version) {
    const bits = [];
    const push = (value, length) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
    push(0b0100, 4);
    push(bytes.length, version <= 9 ? 8 : 16);
    for (const b of bytes) push(b, 8);
    const capacity = dataCodewords(version) * 8;
    push(0, Math.min(4, capacity - bits.length));
    push(0, (8 - (bits.length % 8)) % 8);
    for (let pad = 0xEC; bits.length < capacity; pad ^= 0xEC ^ 0x11) push(pad, 8);
    const out = [];
    for (let i = 0; i < bits.length; i += 8) out.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    return out;
}

// Splits the data into blocks, appends each block's error correction and
// interleaves them, as the standard requires.
function withErrorCorrection(data, version) {
    const numBlocks = NUM_BLOCKS[version];
    const eccLen = ECC_PER_BLOCK[version];
    const rawCodewords = Math.floor(rawDataModules(version) / 8);
    const numShort = numBlocks - (rawCodewords % numBlocks);
    const shortLen = Math.floor(rawCodewords / numBlocks);
    const divisor = rsDivisor(eccLen);
    const blocks = [];
    for (let i = 0, k = 0; i < numBlocks; i++) {
        const len = shortLen - eccLen + (i < numShort ? 0 : 1);
        const chunk = data.slice(k, k + len);
        k += len;
        const ecc = rsRemainder(chunk, divisor);
        if (i < numShort) chunk.push(0); // placeholder so every block lines up; dropped below
        blocks.push({ chunk, ecc, short: i < numShort });
    }
    const result = [];
    for (let i = 0; i <= shortLen - eccLen; i++) {
        blocks.forEach(b => {
            if (i === shortLen - eccLen && b.short) return; // short blocks have no byte in the last data column
            result.push(b.chunk[i]);
        });
    }
    for (let i = 0; i < eccLen; i++) blocks.forEach(b => result.push(b.ecc[i]));
    return result;
}

function alignmentPositions(version) {
    if (version === 1) return [];
    const numAlign = Math.floor(version / 7) + 2;
    const size = version * 4 + 17;
    const step = Math.ceil((version * 4 + 4) / (numAlign * 2 - 2)) * 2;
    const result = [6];
    for (let pos = size - 7; result.length < numAlign; pos -= step) result.splice(1, 0, pos);
    return result;
}

const getBit = (x, i) => ((x >>> i) & 1) !== 0;

class Matrix {
    constructor(version) {
        this.version = version;
        this.size = version * 4 + 17;
        this.modules = Array.from({ length: this.size }, () => new Array(this.size).fill(false));
        this.isFunction = Array.from({ length: this.size }, () => new Array(this.size).fill(false));
        this.drawFunctionPatterns();
    }

    setFunction(x, y, dark) {
        this.modules[y][x] = dark;
        this.isFunction[y][x] = true;
    }

    drawFunctionPatterns() {
        const n = this.size;
        for (let i = 0; i < n; i++) {
            this.setFunction(6, i, i % 2 === 0);
            this.setFunction(i, 6, i % 2 === 0);
        }
        for (const [cx, cy] of [[3, 3], [n - 4, 3], [3, n - 4]]) {
            for (let dy = -4; dy <= 4; dy++) {
                for (let dx = -4; dx <= 4; dx++) {
                    const dist = Math.max(Math.abs(dx), Math.abs(dy));
                    const x = cx + dx;
                    const y = cy + dy;
                    if (x >= 0 && x < n && y >= 0 && y < n) this.setFunction(x, y, dist !== 2 && dist !== 4);
                }
            }
        }
        const align = alignmentPositions(this.version);
        for (let i = 0; i < align.length; i++) {
            for (let j = 0; j < align.length; j++) {
                const corner = (i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0);
                if (corner) continue;
                for (let dy = -2; dy <= 2; dy++) {
                    for (let dx = -2; dx <= 2; dx++) this.setFunction(align[i] + dx, align[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
                }
            }
        }
        this.drawFormat(0);
        this.drawVersion();
    }

    drawFormat(mask) {
        const n = this.size;
        const data = (FORMAT_LEVEL_M << 3) | mask;
        let rem = data;
        for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
        const bits = ((data << 10) | rem) ^ 0x5412;
        for (let i = 0; i <= 5; i++) this.setFunction(8, i, getBit(bits, i));
        this.setFunction(8, 7, getBit(bits, 6));
        this.setFunction(8, 8, getBit(bits, 7));
        this.setFunction(7, 8, getBit(bits, 8));
        for (let i = 9; i < 15; i++) this.setFunction(14 - i, 8, getBit(bits, i));
        for (let i = 0; i < 8; i++) this.setFunction(n - 1 - i, 8, getBit(bits, i));
        for (let i = 8; i < 15; i++) this.setFunction(8, n - 15 + i, getBit(bits, i));
        this.setFunction(8, n - 8, true); // the always-dark module
    }

    drawVersion() {
        if (this.version < 7) return;
        let rem = this.version;
        for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1F25);
        const bits = (this.version << 12) | rem;
        for (let i = 0; i < 18; i++) {
            const dark = getBit(bits, i);
            const a = this.size - 11 + (i % 3);
            const b = Math.floor(i / 3);
            this.setFunction(a, b, dark);
            this.setFunction(b, a, dark);
        }
    }

    drawCodewords(data) {
        const n = this.size;
        let i = 0;
        for (let right = n - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5;
            for (let vert = 0; vert < n; vert++) {
                for (let j = 0; j < 2; j++) {
                    const x = right - j;
                    const upward = ((right + 1) & 2) === 0;
                    const y = upward ? n - 1 - vert : vert;
                    if (!this.isFunction[y][x] && i < data.length * 8) {
                        this.modules[y][x] = getBit(data[i >>> 3], 7 - (i & 7));
                        i++;
                    }
                }
            }
        }
    }

    applyMask(mask) {
        for (let y = 0; y < this.size; y++) {
            for (let x = 0; x < this.size; x++) {
                let invert;
                switch (mask) {
                    case 0: invert = (x + y) % 2 === 0; break;
                    case 1: invert = y % 2 === 0; break;
                    case 2: invert = x % 3 === 0; break;
                    case 3: invert = (x + y) % 3 === 0; break;
                    case 4: invert = (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0; break;
                    case 5: invert = ((x * y) % 2) + ((x * y) % 3) === 0; break;
                    case 6: invert = (((x * y) % 2) + ((x * y) % 3)) % 2 === 0; break;
                    default: invert = (((x + y) % 2) + ((x * y) % 3)) % 2 === 0;
                }
                if (!this.isFunction[y][x] && invert) this.modules[y][x] = !this.modules[y][x];
            }
        }
    }

    // The four penalty rules of the standard; the mask with the lowest total wins.
    penalty() {
        const n = this.size;
        const m = this.modules;
        let score = 0;
        const lines = [];
        for (let i = 0; i < n; i++) {
            lines.push(m[i].map(Number).join(''));
            lines.push(m.map(row => Number(row[i])).join(''));
        }
        for (const line of lines) {
            for (const run of line.match(/0+|1+/g)) if (run.length >= 5) score += 3 + (run.length - 5);
            for (const pattern of ['00001011101', '10111010000']) {
                for (let at = line.indexOf(pattern); at !== -1; at = line.indexOf(pattern, at + 1)) score += 40;
            }
        }
        for (let y = 0; y < n - 1; y++) {
            for (let x = 0; x < n - 1; x++) {
                if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) score += 3;
            }
        }
        const dark = m.reduce((sum, row) => sum + row.filter(Boolean).length, 0);
        const total = n * n;
        score += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
        return score;
    }
}

// The smallest version (1 to 10) that holds `byteLength` bytes, or 0 when none does.
export function versionFor(byteLength) {
    for (let v = 1; v <= QR_MAX_VERSION; v++) {
        if (4 + (v <= 9 ? 8 : 16) + 8 * byteLength <= dataCodewords(v) * 8) return v;
    }
    return 0;
}

// Encodes `text` (UTF-8 bytes). Returns { size, version, modules } where
// modules[y][x] is true for a dark module. Throws when the text is too long.
export function encodeQr(text) {
    const bytes = Array.from(new TextEncoder().encode(String(text ?? '')));
    const version = versionFor(bytes.length);
    if (version === 0) throw new RangeError(`QR text too long (${bytes.length} bytes, most is ${QR_MAX_BYTES})`);
    const codewords = withErrorCorrection(dataBytes(bytes, version), version);
    const matrix = new Matrix(version);
    matrix.drawCodewords(codewords);
    let best = 0;
    let bestScore = Infinity;
    for (let mask = 0; mask < 8; mask++) {
        matrix.applyMask(mask);
        matrix.drawFormat(mask);
        const score = matrix.penalty();
        if (score < bestScore) { best = mask; bestScore = score; }
        matrix.applyMask(mask); // XOR again: undo
    }
    matrix.applyMask(best);
    matrix.drawFormat(best);
    return { size: matrix.size, version, modules: matrix.modules };
}

// An SVG path for the dark modules, one horizontal run per command, inside a
// quiet zone of `quiet` modules (the standard asks for four). Returns
// { size, d } where `size` is the width and height of the viewBox.
export function qrSvgPath(qr, quiet = 4) {
    let d = '';
    for (let y = 0; y < qr.size; y++) {
        let x = 0;
        while (x < qr.size) {
            if (!qr.modules[y][x]) { x++; continue; }
            let end = x;
            while (end < qr.size && qr.modules[y][end]) end++;
            d += `M${x + quiet} ${y + quiet}h${end - x}v1h-${end - x}z`;
            x = end;
        }
    }
    return { size: qr.size + quiet * 2, d };
}
