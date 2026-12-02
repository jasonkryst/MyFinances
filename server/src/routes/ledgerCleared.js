import { createKeyedResource } from '../keyedRouter.js';
import { sanitizeTimestampISO } from '../sanitizers/index.js';
import { sanitizePostedDate } from '../../../src/ledgerEffectiveDate.js';

function sanitizeClearedEntry(body, key) {
    return {
        clearedKey: key,
        clearedAt: sanitizeTimestampISO(body?.clearedAt) || new Date().toISOString(),
        postedDate: sanitizePostedDate(body?.postedDate, key)
    };
}

export default createKeyedResource({
    table: 'ledger_cleared_transactions',
    keyColumn: 'cleared_key',
    keyField: 'clearedKey',
    columns: {
        clearedKey: 'cleared_key',
        clearedAt: 'cleared_at',
        postedDate: 'posted_date'
    },
    sanitize: sanitizeClearedEntry
});
