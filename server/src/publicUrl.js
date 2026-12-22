import { query } from './db.js';

// The address emailed and feed links point to (SEC-06). A link is never built
// from the Host header of the request that triggers it: through the stack's
// nginx (`server_name _`) any client could choose that host, and a reset link
// on someone else's host hands them the token. In order:
//
// 1. PUBLIC_URL, when the operator set it (e.g. https://finances.example.com).
// 2. Otherwise the address the owner last used the app on: the origin of their
//    last sign-in or signed-in browser request (users.last_origin), which only
//    the owner's own browser can set.
// 3. Otherwise nothing: the caller sends no link rather than a guessed one.

export const MAX_ORIGIN_LENGTH = 300;
// A hostname, IPv4 address or bracketed IPv6 address, with an optional port.
const HOST_RE = /^(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)*|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?$/;

// `proto://host` when both parts are well formed, else null.
export function originFrom(protocol, host) {
    if (protocol !== 'http' && protocol !== 'https') return null;
    if (typeof host !== 'string' || !HOST_RE.test(host)) return null;
    const origin = `${protocol}://${host.toLowerCase()}`;
    return origin.length <= MAX_ORIGIN_LENGTH ? origin : null;
}

// The origin a request was made to, as the browser saw it (Express reads the
// forwarded protocol through `trust proxy`). Trust it only where the request is
// already authenticated as the owner's browser.
export function requestOrigin(req) {
    return originFrom(req?.protocol, req?.get?.('host'));
}

// Each distinct warning is logged once per process: the calendar feed reads
// PUBLIC_URL on every poll.
const warned = new Set();
function warnOnce(log, message) {
    if (warned.has(message)) return;
    warned.add(message);
    log.warn(message);
}

// PUBLIC_URL as an origin, or null when unset. An unusable value is ignored with
// a warning (a typo must not send links somewhere else).
export function configuredPublicOrigin(env = process.env, log = console) {
    const raw = env.PUBLIC_URL;
    if (raw === undefined || raw === null || String(raw).trim() === '') return null;
    try {
        const url = new URL(String(raw).trim());
        const origin = originFrom(url.protocol.replace(/:$/, ''), url.host);
        if (origin && !url.username && !url.password) {
            if (url.pathname !== '/' || url.search || url.hash) {
                warnOnce(log, `[server] PUBLIC_URL=${JSON.stringify(String(raw))} has a path; links use ${origin} (the app is served from the root)`);
            }
            return origin;
        }
    } catch {
        // falls through to the warning
    }
    warnOnce(log, `[server] PUBLIC_URL=${JSON.stringify(String(raw))} is not an http(s) address such as https://finances.example.com; ignoring it`);
    return null;
}

// Records the origin a signed-in browser used (writes only when it changed).
export async function rememberOrigin(userId, origin, db = { query }) {
    if (!origin) return;
    await db.query(
        'UPDATE users SET last_origin = $2 WHERE id = $1 AND last_origin IS DISTINCT FROM $2',
        [userId, origin]
    );
}

// Where links for `userId` point: PUBLIC_URL, else the owner's last origin, else null.
export async function linkOriginFor(userId, { env = process.env, log = console, db = { query } } = {}) {
    const configured = configuredPublicOrigin(env, log);
    if (configured) return configured;
    const { rows } = await db.query('SELECT last_origin FROM users WHERE id = $1', [userId]);
    return rows[0]?.last_origin || null;
}
