// Calendar feed routes:
//   GET  /api/calendar/token   — whether a feed link exists (session-auth)
//   POST /api/calendar/token   — generate / regenerate it; the only response
//                                that ever carries the raw token (session-auth, CSRF)
// The public endpoint GET /calendar.ics?token=xxx is registered separately on
// the top-level Express app (outside the session-auth api sub-router) in app.js.

import express from 'express';
import { randomBytes } from 'crypto';
import rateLimit from 'express-rate-limit';
import { query } from '../db.js';
import { generateIcsFromDbRows } from '../calendarGenerator.js';
import { hashToken } from '../auth/middleware.js';
import { configuredPublicOrigin, requestOrigin } from '../publicUrl.js';

const router = express.Router();

const DEFAULT_LEDGER = { accountFilter: 'all', dateRange: 'all', sortKey: 'date', sortDir: 'desc' };
const DEFAULT_FORECAST = { rangeMonths: 1, accountId: 'total', notableThresholdPct: 130 };

// #913: only the token's SHA-256 is stored (calendar_token_hash), like sessions
// and API tokens, so the raw link is returned once, by POST, and never again.
// GET says whether a link exists; `token` stays in the body, always null, for
// clients that read it.
router.get('/token', async (req, res, next) => {
    try {
        const { rows } = await query(
            'SELECT calendar_token_hash IS NOT NULL AS active FROM plan_settings WHERE user_id = $1',
            [req.userId]
        );
        res.json({ active: Boolean(rows[0]?.active), token: null });
    } catch (err) {
        next(err);
    }
});

router.post('/token', async (req, res, next) => {
    try {
        const token = randomBytes(16).toString('hex');
        await query(
            `INSERT INTO plan_settings (user_id, ledger_settings, forecast_settings, calendar_token_hash)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (user_id) DO UPDATE SET calendar_token_hash = $4, calendar_token = NULL`,
            [req.userId, JSON.stringify(DEFAULT_LEDGER), JSON.stringify(DEFAULT_FORECAST), hashToken(token)]
        );
        res.json({ active: true, token });
    } catch (err) {
        next(err);
    }
});

export default router;

// Factory — returns a fresh MemoryStore per createApp() call so integration
// tests creating multiple app instances don't share rate-limit counters.
export function createCalendarRateLimiter() {
    return rateLimit({
        windowMs: 15 * 60 * 1000,
        max: 60,
        standardHeaders: true,
        legacyHeaders: false,
        message: { error: { code: 'RATE_LIMITED', message: 'Too many requests, try again later' } }
    });
}

// Public calendar handler — attached at GET /calendar.ics on the top-level
// app (no session required; authenticated solely via the calendar token).
export async function handlePublicCalendar(req, res, next) {
    try {
        const { token } = req.query;
        // Validate token format before hitting the DB (32 hex chars = 128-bit entropy).
        if (!token || !/^[0-9a-f]{32}$/.test(token)) {
            return res.status(401).end();
        }
        const { rows } = await query(
            'SELECT user_id FROM plan_settings WHERE calendar_token_hash = $1',
            [hashToken(token)]
        );
        if (rows.length === 0) return res.status(401).end();
        // SEC-06: PUBLIC_URL when set. Otherwise the feed's own address: only the
        // token holder gets this response, so the request's host is theirs to choose.
        const baseUrl = configuredPublicOrigin() ?? requestOrigin(req);
        const ics = await generateIcsFromDbRows(rows[0].user_id, baseUrl);
        // Prevent proxy/CDN caching of financial data, and keep search engines
        // from indexing the token URL if it ever appears in a shared link.
        res.setHeader('Cache-Control', 'no-store, private');
        res.setHeader('X-Robots-Tag', 'noindex');
        res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="myfinances.ics"');
        res.send(ics);
    } catch (err) {
        next(err);
    }
}
