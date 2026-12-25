// HTTP client for tools/backup-drill.sh, run inside the `server` container:
//
//   docker compose exec -T -e DRILL_CMD=seed -e DRILL_SEED="$(cat seed.json)" \
//       -e TEST_EMAIL -e TEST_PASSWORD server node --input-type=module - < client.mjs
//
// It talks to the server directly (http://127.0.0.1:4000), so the drill needs
// no published port (tools/ci-local stacks publish none).
//   seed          sign in, then POST /api/import {mode:'replace', data: DRILL_SEED}
//   signin-check  sign in, then GET /api/accounts: exit 0 only if the seeded
//                 account 'Drill Checking' is there
//   attach        attach a small PNG to 'Drill Checking' (#934); prints
//                 "<attachment id> <sha256 of what the server stored>"
//   fetch-attachment  download attachment DRILL_ATTACHMENT; prints its sha256,
//                 or "status <code>" when the server answers with an error
const BASE = 'http://127.0.0.1:4000';
const email = process.env.TEST_EMAIL || 'testuser@example.com';
const password = process.env.TEST_PASSWORD || 'ci-Test-Passphrase-2026!';
const cmd = process.env.DRILL_CMD;

function die(message) {
    console.error(`backup drill client: ${message}`);
    process.exit(1);
}

async function signIn() {
    const res = await fetch(`${BASE}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
    });
    const body = await res.text();
    if (res.status !== 200) die(`sign-in returned ${res.status}: ${body.slice(0, 200)}`);
    const jar = {};
    for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const at = pair.indexOf('=');
        jar[pair.slice(0, at).trim()] = pair.slice(at + 1).trim();
    }
    if (!jar.session || !jar.csrf) die('sign-in set no session/csrf cookie');
    return {
        cookie: `session=${jar.session}; csrf=${jar.csrf}`,
        csrf: decodeURIComponent(jar.csrf),
    };
}

if (cmd === 'seed') {
    const data = JSON.parse(process.env.DRILL_SEED || 'null');
    if (!data) die('DRILL_SEED is empty');
    const { cookie, csrf } = await signIn();
    const res = await fetch(`${BASE}/api/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie, 'X-CSRF-Token': csrf },
        body: JSON.stringify({ mode: 'replace', data }),
    });
    const body = await res.text();
    if (res.status !== 200) die(`import returned ${res.status}: ${body.slice(0, 300)}`);
    const { warnings = [] } = JSON.parse(body);
    if (warnings.length) die(`import warnings: ${JSON.stringify(warnings).slice(0, 300)}`);
    console.log('seeded');
} else if (cmd === 'signin-check') {
    const { cookie } = await signIn();
    const res = await fetch(`${BASE}/api/accounts`, { headers: { Cookie: cookie } });
    const body = await res.text();
    if (res.status !== 200) die(`GET /api/accounts returned ${res.status}`);
    if (!JSON.parse(body).some(a => a.name === 'Drill Checking')) die('seeded account not found');
    console.log('signed in; seeded data present');
} else if (cmd === 'attach' || cmd === 'fetch-attachment') {
    const { createHash } = await import('node:crypto');
    const { crc32 } = await import('node:zlib');
    const sha = buf => createHash('sha256').update(buf).digest('hex');
    const { cookie, csrf } = await signIn();
    if (cmd === 'attach') {
        const accounts = await (await fetch(`${BASE}/api/accounts`, { headers: { Cookie: cookie } })).json();
        const account = accounts.find(a => a.name === 'Drill Checking');
        if (!account) die('seeded account not found');
        // A real (tiny) PNG: signature, IHDR, IEND, each with its CRC.
        const chunk = (type, data) => {
            const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
            const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
            const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
            return Buffer.concat([len, td, crc]);
        };
        const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 0, 0, 0, 0]);
        const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', ihdr), chunk('IEND', Buffer.alloc(0))]);
        const form = new FormData();
        form.append('file', new Blob([png], { type: 'image/png' }), 'drill receipt.png');
        const res = await fetch(`${BASE}/api/attachments?ownerType=account&ownerId=${account.id}`, {
            method: 'POST', headers: { Cookie: cookie, 'X-CSRF-Token': csrf }, body: form,
        });
        const body = await res.text();
        if (res.status !== 201) die(`attach returned ${res.status}: ${body.slice(0, 200)}`);
        console.log(`${JSON.parse(body).id} ${sha(png)}`);
    } else {
        const id = process.env.DRILL_ATTACHMENT;
        if (!/^\d+$/.test(id || '')) die('DRILL_ATTACHMENT is not an id');
        const res = await fetch(`${BASE}/api/attachments/${id}`, { headers: { Cookie: cookie } });
        const buf = Buffer.from(await res.arrayBuffer());
        console.log(res.status === 200 ? sha(buf) : `status ${res.status}`);
    }
} else {
    die(`unknown DRILL_CMD '${cmd}'`);
}
