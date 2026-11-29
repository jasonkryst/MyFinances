// A generous per-user limiter on the authenticated /api (#759). It is a safety
// net, not a quota: a runaway script or a leaked read-only token should not be
// able to saturate the connection pool (10 connections) and starve the owner.
// Ordinary use is far below it (the app loads about 30 resources at boot).
//
// One budget per user, shared by every session and API token of that user.
// Counted in memory per process (a restart resets it, which is harmless for a
// limit this loose); the sign-in brute-force limits are the ones that persist
// (auth/loginThrottle.js). Unauthenticated requests never reach it: they are
// answered 401 first and never use anyone's budget.

import rateLimit from 'express-rate-limit';

export const API_RATE_LIMIT_DEFAULT = 600; // requests per minute per user
export const API_RATE_LIMIT_MAX = 1000000;
export const API_RATE_WINDOW_MS = 60 * 1000;

// API_RATE_LIMIT_PER_MINUTE: a whole number of requests per minute. Unset or
// invalid falls back to the default with a warning. Test stacks set it high
// because a whole Playwright suite shares one user and one minute.
export function apiRateLimitPerMinute(env = process.env, log = console) {
    const raw = env.API_RATE_LIMIT_PER_MINUTE;
    if (raw === undefined || raw === null || String(raw).trim() === '') return API_RATE_LIMIT_DEFAULT;
    const s = String(raw).trim();
    if (/^\d+$/.test(s) && Number(s) >= 1 && Number(s) <= API_RATE_LIMIT_MAX) return Number(s);
    log.warn(`[server] API_RATE_LIMIT_PER_MINUTE=${JSON.stringify(s)} is not a whole number from 1 to ${API_RATE_LIMIT_MAX}; using ${API_RATE_LIMIT_DEFAULT}`);
    return API_RATE_LIMIT_DEFAULT;
}

// A factory, like the auth limiters: every createApp() gets its own counter.
// Mount it after authentication so req.userId is set.
export function createApiRateLimiter({ max = apiRateLimitPerMinute(), windowMs = API_RATE_WINDOW_MS } = {}) {
    return rateLimit({
        windowMs,
        limit: max,
        keyGenerator: req => `user:${req.userId}`,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, try again shortly' } }
    });
}
