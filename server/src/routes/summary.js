// GET /api/summary (#942): one small document for dashboards (Home Assistant,
// Homepage, Glance), readable with a read-only API token. The figures come from
// the pure src/summaryCore.js over loadUserState(), like the background jobs'.
import express from 'express';
import { buildSummary, parseSummaryFields, SUMMARY_FIELDS } from '../../../src/summaryCore.js';
import { dateToISO } from '../../../src/utils.js';
import { loadUserState } from '../jobs/loadUserState.js';
import { countUnread } from './notifications.js';

// A dashboard polls every few seconds; the projection is built once a minute.
export const SUMMARY_CACHE_MS = 60 * 1000;

async function loadSummary(userId, now) {
    const [state, unreadNotifications] = await Promise.all([loadUserState(userId), countUnread(userId)]);
    return buildSummary(state, now, { unreadNotifications });
}

// A factory: every createApp() gets its own cache. `now` and `load` are for tests.
export default function createSummaryRouter({ now = () => new Date(), load = loadSummary } = {}) {
    const router = express.Router();
    // userId -> { day, expires, summary: Promise }. The promise is kept, so
    // requests that arrive together share one build.
    const cache = new Map();

    function summaryFor(userId) {
        const at = now();
        const day = dateToISO(at);
        const hit = cache.get(userId);
        if (hit && hit.day === day && at.getTime() < hit.expires) return hit.summary;
        for (const [id, entry] of cache) if (entry.expires <= at.getTime()) cache.delete(id);
        const entry = { day, expires: at.getTime() + SUMMARY_CACHE_MS, summary: load(userId, at) };
        cache.set(userId, entry);
        entry.summary.catch(() => { if (cache.get(userId) === entry) cache.delete(userId); });
        return entry.summary;
    }

    router.get('/', async (req, res, next) => {
        const fields = parseSummaryFields(req.query.fields);
        if (!fields) {
            return res.status(400).json({ error: { code: 'VALIDATION_FAILED', message: `fields must be a comma-separated list of: ${SUMMARY_FIELDS.join(', ')}` } });
        }
        try {
            const summary = await summaryFor(req.userId);
            res.json(Object.fromEntries(fields.map(f => [f, summary[f]])));
        } catch (err) {
            next(err);
        }
    });

    return router;
}
