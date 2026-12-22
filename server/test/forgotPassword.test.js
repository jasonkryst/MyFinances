import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import http from 'node:http';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';
import { _setTransportOverride, _clearTransportOverride } from '../src/email/transport.js';

// #557: POST /auth/forgot-password. It always answers 200 { ok: true } so it
// never confirms whether an address is registered; only a known address gets
// a token row (hashed, one hour) and an email, and a failed send is tolerated.

const PASSWORD = 'correct horse battery staple';
const servers = [];

function startApp() {
    const server = createApp().listen(0);
    servers.push(server);
    return `http://127.0.0.1:${server.address().port}`;
}

function forgot(base, body) {
    return fetch(`${base}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
    });
}

async function tokenRows() {
    return (await pool.query('SELECT user_id, token_hash, expires_at, used_at FROM password_reset_tokens')).rows;
}

// SEC-06: reset links point at the origin the owner last signed in on, so the
// tests that expect an email sign in once first.
async function signIn(base, email) {
    const res = await loginTestUser(base, email, PASSWORD);
    assert.equal(res.status, 200);
    return res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
}

// A raw request, because fetch() won't send a Host header of our choosing.
function rawRequest(base, { method = 'GET', path, headers = {}, body }) {
    const { port } = new URL(base);
    return new Promise((resolve, reject) => {
        const req = http.request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
            let data = '';
            res.on('data', (c) => { data += c; });
            res.on('end', () => resolve({ status: res.statusCode, body: data }));
        });
        req.on('error', reject);
        if (body !== undefined) req.write(body);
        req.end();
    });
}

function forgotWithHost(base, email, host) {
    const body = JSON.stringify({ email });
    return rawRequest(base, {
        method: 'POST',
        path: '/auth/forgot-password',
        headers: { Host: host, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        body
    });
}

const linkIn = (mail) => `${mail.text || ''} ${mail.html || ''}`.match(/(https?:\/\/[^\s"<]+)\/\?reset_token=/)?.[1];

function withSmtp(sendMail) {
    process.env.SMTP_HOST = 'smtp.example.com';
    process.env.SMTP_FROM = 'noreply@example.com';
    _setTransportOverride({ sendMail });
}

beforeEach(async () => {
    await resetDb();
    _clearTransportOverride();
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_FROM;
});

after(async () => {
    for (const s of servers) s.close();
    _clearTransportOverride();
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_FROM;
    await pool.end();
});

test('an unknown email answers exactly like a known one and writes nothing', async () => {
    const sent = [];
    withSmtp(async (m) => { sent.push(m); return {}; });
    await createTestUser('known@example.com', PASSWORD);
    const base = startApp();
    await signIn(base, 'known@example.com');

    const unknown = await forgot(base, { email: 'nobody@example.com' });
    const known = await forgot(base, { email: 'known@example.com' });
    assert.equal(unknown.status, 200);
    assert.equal(known.status, 200);
    assert.deepEqual(await unknown.json(), await known.json(), 'same body, no enumeration');
    assert.equal((await tokenRows()).length, 1, 'only the known address got a token');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, 'known@example.com');
});

test('a missing, blank or non-string email is a plain 200 with no token', async () => {
    await createTestUser('known@example.com', PASSWORD);
    const base = startApp();
    for (const body of [{}, { email: '' }, { email: '   ' }, { email: 42 }]) {
        const res = await forgot(base, body);
        assert.equal(res.status, 200, JSON.stringify(body));
        assert.deepEqual(await res.json(), { ok: true });
    }
    assert.equal((await tokenRows()).length, 0);
});

test('a known email stores only the hash of a one-hour token, and the mailed link carries the raw token', async () => {
    const sent = [];
    withSmtp(async (m) => { sent.push(m); return {}; });
    const user = await createTestUser('known@example.com', PASSWORD);
    const base = startApp();
    await signIn(base, 'known@example.com');
    const before = Date.now();

    assert.equal((await forgot(base, { email: 'known@example.com' })).status, 200);
    const rows = await tokenRows();
    assert.equal(rows.length, 1);
    assert.equal(Number(rows[0].user_id), Number(user.id));
    assert.equal(rows[0].used_at, null);
    const ttl = new Date(rows[0].expires_at).getTime() - before;
    assert.ok(ttl > 59 * 60 * 1000 && ttl <= 61 * 60 * 1000, `expires in about an hour (${ttl} ms)`);

    const text = `${sent[0].text || ''} ${sent[0].html || ''}`;
    const raw = text.match(/reset_token=([0-9a-f]{64})/)?.[1];
    assert.ok(raw, 'the email contains a reset link');
    assert.notEqual(rows[0].token_hash, raw, 'the raw token is never stored');
    assert.equal(rows[0].token_hash, createHash('sha256').update(raw).digest('hex'));
});

test('a failed email send is logged and tolerated: still 200, and the token row stays', async () => {
    withSmtp(async () => { throw new Error('SMTP down'); });
    await createTestUser('known@example.com', PASSWORD);
    const base = startApp();
    await signIn(base, 'known@example.com');
    const errors = [];
    const original = console.error;
    console.error = (...args) => errors.push(args.map(String).join(' '));
    try {
        const res = await forgot(base, { email: 'known@example.com' });
        assert.equal(res.status, 200);
        assert.deepEqual(await res.json(), { ok: true });
    } finally {
        console.error = original;
    }
    assert.equal((await tokenRows()).length, 1);
    assert.ok(errors.some(e => e.includes('password reset email failed')), 'the failure is logged');
});

test('with SMTP unconfigured the request still succeeds and writes the token', async () => {
    await createTestUser('known@example.com', PASSWORD);
    const base = startApp();
    await signIn(base, 'known@example.com');
    const res = await forgot(base, { email: 'known@example.com' });
    assert.equal(res.status, 200);
    assert.equal((await tokenRows()).length, 1);
});

// --- SEC-06: where the link points ----------------------------------------------

async function lastOrigin(userId) {
    return (await pool.query('SELECT last_origin FROM users WHERE id = $1', [userId])).rows[0].last_origin;
}

test('SEC-06: a forged Host header never reaches the reset link', async () => {
    const sent = [];
    withSmtp(async (m) => { sent.push(m); return {}; });
    await createTestUser('known@example.com', PASSWORD);
    const base = startApp();
    await signIn(base, 'known@example.com');

    const res = await forgotWithHost(base, 'known@example.com', 'attacker.example');
    assert.equal(res.status, 200);
    assert.equal(sent.length, 1);
    assert.equal(linkIn(sent[0]), base, 'the link uses the origin the owner signed in on');
    assert.ok(!JSON.stringify(sent[0]).includes('attacker.example'));
});

test('SEC-06: with no PUBLIC_URL and no known origin, no token and no email, same answer', async () => {
    const sent = [];
    withSmtp(async (m) => { sent.push(m); return {}; });
    await createTestUser('known@example.com', PASSWORD); // never signed in
    const base = startApp();
    const warnings = [];
    const original = console.warn;
    console.warn = (...args) => warnings.push(args.map(String).join(' '));
    try {
        const res = await forgotWithHost(base, 'known@example.com', 'attacker.example');
        assert.equal(res.status, 200);
        assert.deepEqual(JSON.parse(res.body), { ok: true });
    } finally {
        console.warn = original;
    }
    assert.equal(sent.length, 0);
    assert.equal((await tokenRows()).length, 0);
    assert.ok(warnings.some(w => w.includes('PUBLIC_URL')), 'the operator is told how to fix it');
});

test('SEC-06: PUBLIC_URL wins over the remembered origin', async () => {
    const sent = [];
    withSmtp(async (m) => { sent.push(m); return {}; });
    await createTestUser('known@example.com', PASSWORD);
    const base = startApp();
    await signIn(base, 'known@example.com');
    process.env.PUBLIC_URL = 'https://Finances.Example.com/';
    try {
        await forgotWithHost(base, 'known@example.com', 'attacker.example');
    } finally {
        delete process.env.PUBLIC_URL;
    }
    assert.equal(linkIn(sent[0]), 'https://finances.example.com');
});

test('SEC-06: sign-in remembers the origin, with the scheme the proxy reports', async () => {
    const user = await createTestUser('known@example.com', PASSWORD);
    const base = startApp();
    const { port } = new URL(base);
    assert.equal(await lastOrigin(user.id), null);

    const body = JSON.stringify({ email: 'known@example.com', password: PASSWORD });
    const res = await rawRequest(base, {
        method: 'POST',
        path: '/auth/login',
        headers: {
            Host: `finances.example.com:${port}`, 'X-Forwarded-Proto': 'https',
            'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body)
        },
        body
    });
    assert.equal(res.status, 200);
    assert.equal(await lastOrigin(user.id), `https://finances.example.com:${port}`);
});

test('SEC-06: a failed sign-in remembers nothing', async () => {
    const user = await createTestUser('known@example.com', PASSWORD);
    const base = startApp();
    const body = JSON.stringify({ email: 'known@example.com', password: 'wrong password entirely' });
    const res = await rawRequest(base, {
        method: 'POST',
        path: '/auth/login',
        headers: { Host: 'attacker.example', 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        body
    });
    assert.equal(res.status, 401);
    assert.equal(await lastOrigin(user.id), null);
});

test('SEC-06: a signed-in request refreshes the origin on the last-active throttle', async () => {
    const user = await createTestUser('known@example.com', PASSWORD);
    const base = startApp();
    const cookie = await signIn(base, 'known@example.com');
    assert.equal(await lastOrigin(user.id), base);

    // Inside the throttle window nothing is written...
    await rawRequest(base, { path: '/health/session-check', headers: { Host: 'lan-box:32900', Cookie: cookie } });
    assert.equal(await lastOrigin(user.id), base);
    // ...and once it has passed, the session's current origin is recorded.
    await pool.query(`UPDATE sessions SET last_seen_at = now() - interval '1 hour'`);
    const res = await rawRequest(base, { path: '/health/session-check', headers: { Host: 'lan-box:32900', Cookie: cookie } });
    assert.equal(res.status, 200);
    assert.equal(await lastOrigin(user.id), 'http://lan-box:32900');
});

test('SEC-06: a request without a session never records an origin', async () => {
    const user = await createTestUser('known@example.com', PASSWORD);
    const base = startApp();
    const res = await rawRequest(base, { path: '/health/session-check', headers: { Host: 'attacker.example', Cookie: 'session=forged' } });
    assert.equal(res.status, 401);
    assert.equal(await lastOrigin(user.id), null);
});
