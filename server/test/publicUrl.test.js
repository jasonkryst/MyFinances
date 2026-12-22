import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { pool } from '../src/db.js';
import { originFrom, requestOrigin, configuredPublicOrigin, MAX_ORIGIN_LENGTH } from '../src/publicUrl.js';

// SEC-06: the pure parts of publicUrl.js. The database parts (rememberOrigin,
// linkOriginFor) are covered through the routes in forgotPassword.test.js.

after(() => pool.end());

const quietLog = () => {
    const lines = [];
    return { lines, warn: (m) => lines.push(m) };
};

test('originFrom accepts hostnames, IPs and ports, and lower-cases them', () => {
    assert.equal(originFrom('https', 'Finances.Example.com'), 'https://finances.example.com');
    assert.equal(originFrom('http', '192.168.1.5:32900'), 'http://192.168.1.5:32900');
    assert.equal(originFrom('http', '[fd00::5]:32900'), 'http://[fd00::5]:32900');
    assert.equal(originFrom('http', 'localhost'), 'http://localhost');
});

test('originFrom refuses other schemes and anything that is not a bare host', () => {
    for (const host of ['', 'a b', 'evil.example/path', 'user@evil.example', 'evil.example\r\nX: 1', 'evil.example?x', '-bad.example', 'x:99999999']) {
        assert.equal(originFrom('http', host), null, JSON.stringify(host));
    }
    assert.equal(originFrom('javascript', 'example.com'), null);
    assert.equal(originFrom('ftp', 'example.com'), null);
    assert.equal(originFrom(undefined, 'example.com'), null);
    assert.equal(originFrom('http', undefined), null);
    assert.equal(originFrom('http', `${'a'.repeat(63)}.${'b'.repeat(63)}.${'c'.repeat(63)}.${'d'.repeat(63)}.${'e'.repeat(63)}`), null,
        `longer than ${MAX_ORIGIN_LENGTH}`);
});

test('requestOrigin reads the protocol Express derived and the raw Host header', () => {
    const req = { protocol: 'https', get: (h) => (h === 'host' ? 'finances.example.com' : undefined) };
    assert.equal(requestOrigin(req), 'https://finances.example.com');
    assert.equal(requestOrigin({ protocol: 'http', get: () => undefined }), null);
    assert.equal(requestOrigin(undefined), null);
});

test('configuredPublicOrigin: unset or blank is null, silently', () => {
    const log = quietLog();
    assert.equal(configuredPublicOrigin({}, log), null);
    assert.equal(configuredPublicOrigin({ PUBLIC_URL: '  ' }, log), null);
    assert.deepEqual(log.lines, []);
});

test('configuredPublicOrigin keeps only the origin and warns about a path', () => {
    const log = quietLog();
    assert.equal(configuredPublicOrigin({ PUBLIC_URL: 'https://finances.example.com' }, log), 'https://finances.example.com');
    assert.equal(configuredPublicOrigin({ PUBLIC_URL: 'http://192.168.1.5:32900/' }, log), 'http://192.168.1.5:32900');
    assert.deepEqual(log.lines, []);
    assert.equal(configuredPublicOrigin({ PUBLIC_URL: 'https://example.com/app' }, log), 'https://example.com');
    assert.equal(log.lines.length, 1);
    assert.match(log.lines[0], /has a path/);
});

test('configuredPublicOrigin ignores an unusable value with one warning per value', () => {
    const log = quietLog();
    for (const bad of ['finances.example.com', 'ftp://example.com', 'https://user:pw@example.com', 'not a url']) {
        assert.equal(configuredPublicOrigin({ PUBLIC_URL: bad }, log), null, bad);
        assert.equal(configuredPublicOrigin({ PUBLIC_URL: bad }, log), null, bad);
    }
    assert.equal(log.lines.length, 4, 'each bad value is reported once');
    assert.ok(log.lines.every(l => l.includes('ignoring it')));
});
