import { trustProxyHops } from './trustProxy.js';
import express from 'express';
import cookieParser from 'cookie-parser';
import { requireSession, requireCsrf } from './auth/middleware.js';
import { createAuthRouter } from './routes/auth.js';
import { createTotpRouter } from './routes/totp.js';
import { requireSessionOrApiToken } from './auth/apiTokens.js';
import { createApiRateLimiter } from './apiRateLimit.js';
import { createApiMounts } from './apiRoutes.js';
import { buildOpenApiDocument } from './openapi.js';
import { handlePublicCalendar, createCalendarRateLimiter } from './routes/calendar.js';

export function createApp() {
    const app = express();
    // #916: don't advertise the framework (X-Powered-By: Express) on every response.
    app.disable('x-powered-by');
    // Trust the reverse proxies in front of this service: the bundled nginx
    // (1, the default), plus any proxy in front of it (TRUST_PROXY_HOPS, see
    // trustProxy.js). Without this, express-rate-limit keys off a proxy's IP
    // for every client (docs/audit/database/DATABASE_AUDIT_2026-09-02.md M1),
    // and req.secure/req.protocol ignore the X-Forwarded-Proto header, which
    // auth.js relies on to set the session cookie's Secure flag per request.
    app.set('trust proxy', trustProxyHops());
    // The API-wide body limit. POST /api/import carries a whole backup and parses
    // its own body (routes/import.js, 25 MB), after the session and CSRF checks.
    const defaultJson = express.json({ limit: '1mb' });
    // #934: so does POST /api/export/zip (the backup it zips); a zip import is not JSON.
    // /api/import/zip reads its own raw body: a JSON parser here would eat it and leave the request hanging.
    const ownJsonLimit = new Set(['/api/import', '/api/import/zip', '/api/export/zip']);
    app.use((req, res, next) => (req.method === 'POST' && ownJsonLimit.has(req.path) ? next() : defaultJson(req, res, next)));
    app.use(cookieParser());

    // Financial data and session responses must never be stored by a cache.
    // The v6.x service worker runtime-caches same-origin GETs, so during the
    // upgrade window it would otherwise keep API bodies. Set here rather than
    // in nginx: a location-level add_header drops the inherited server-level
    // security headers (CSP etc.). /calendar.ics sets its own no-store.
    app.use(['/api', '/auth'], (req, res, next) => {
        res.setHeader('Cache-Control', 'no-store');
        next();
    });

    app.get('/health', (req, res) => res.json({ status: 'ok' }));

    app.use('/auth', createAuthRouter());
    app.use('/auth/totp', createTotpRouter());

    app.get('/health/session-check', requireSession, (req, res) => res.json({ userId: req.userId }));
    app.post('/health/session-check', requireSession, requireCsrf, (req, res) => res.json({ ok: true }));

    const api = express.Router();
    // #581: /api also accepts a read-only Bearer API token.
    api.use(requireSessionOrApiToken, requireCsrf);
    // #759: one generous request budget per user (after authentication, so it is keyed by user).
    api.use(createApiRateLimiter());
    const mounts = createApiMounts();
    for (const { path, router } of mounts) api.use(path, router);
    // #906: the OpenAPI document of the routers just mounted. Not in
    // createApiMounts(): openapi.js reads that list, and this route describes it.
    let openApiDocument = null;
    api.get('/openapi.json', (req, res) => {
        openApiDocument ??= buildOpenApiDocument(mounts);
        res.json(openApiDocument);
    });
    app.use('/api', api);

    app.get('/calendar.ics', createCalendarRateLimiter(), handlePublicCalendar);

    app.use((req, res) => {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Route not found' } });
    });

    app.use(errorHandler);

    return app;
}

// Client errors raised by middleware (malformed JSON, oversize body, ...) carry
// a 4xx status; answer with it instead of a 500 and skip the stack trace.
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
    const status = err && (Number.isInteger(err.status) ? err.status : err.statusCode);
    if (Number.isInteger(status) && status >= 400 && status <= 499) {
        if (status === 413) {
            return res.status(413).json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large' } });
        }
        return res.status(status).json({ error: { code: 'BAD_REQUEST', message: 'Bad request' } });
    }
    console.error(err);
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Something went wrong' } });
}
