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
} else {
    die(`unknown DRILL_CMD '${cmd}'`);
}
