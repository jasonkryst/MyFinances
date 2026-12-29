// The OpenAPI 3.1 document for /api (#906), built from the routers createApp()
// mounts (apiRoutes.js). Resources made by createCrudResource and
// createKeyedResource describe themselves through router.openapi; every other
// route needs an entry in CUSTOM_OPERATIONS. test/openapi.test.js fails when a
// mounted route, a `columns` field or an error code is missing from it.
import { TOKEN_DENIED_PATHS } from './auth/apiTokens.js';
import { APP_VERSION } from '../../src/utils.js';
import { BANK_IMPORT_MAX_ROWS } from '../../src/bankCsvCore.js';
import { FILTER_CATEGORIES } from '../../src/notificationsFilter.js';
import { MAX_LIST_LIMIT as NOTIFICATIONS_MAX } from './routes/notifications.js';
import { AUDIT_MAX_LIST_LIMIT, AUDITED_TABLES } from './routes/auditLog.js';
import { IMPORT_BODY_LIMIT } from './routes/import.js';
import { SUMMARY_FIELDS, LOW_BALANCE_DAYS } from '../../src/summaryCore.js';

const obj = (properties, required) => (required ? { type: 'object', required, properties } : { type: 'object', properties });
const ok = (schema, description = 'OK') => ({ status: 200, description, schema });
const NO_CONTENT = { status: 204, description: 'Done' };
const ID_LIST = obj({ ids: { type: 'array', items: { type: 'integer', minimum: 1 }, description: `1 to ${NOTIFICATIONS_MAX} unique notification ids` } }, ['ids']);
// Query parameters: { name, schema, description?, required? }. Path parameters: { name: { schema, description? } }.
const q = (name, schema, description, required = false) => ({ name, schema, description, required });
const TYPE_FILTER = q('type', { type: 'string', enum: [...FILTER_CATEGORIES, 'all'] }, 'Only this notification category; all (or none) for every category.');
const ACCOUNT_FILTER = q('account', { type: 'string', pattern: '^([1-9][0-9]*|all)$' }, 'Only notifications about this account id; all (or none) for every account.');
const STATUS_FILTER = q('status', { type: 'string', enum: ['unread', 'read', 'active', 'resolved', 'all'] }, 'active means not yet resolved. None means all.');
const ID_PARAM = { id: { schema: { type: 'integer', minimum: 1 } } };
const OWNER_TYPE_Q = q('ownerType', { enum: ['manualTransaction', 'postedTransaction', 'debt', 'account', 'reconciliation'] }, 'The kind of record', true);
const OWNER_ID_Q = q('ownerId', { type: 'integer', minimum: 1 }, "The record's id", true);
const ATTACHMENT = { type: 'object', properties: { id: { type: 'integer' }, ownerType: { type: 'string' }, ownerId: { type: 'integer' }, fileName: { type: 'string' }, mime: { type: 'string' }, size: { type: 'integer' }, createdAt: { type: 'string', format: 'date-time' }, hasThumbnail: { type: 'boolean' } } };
const UUID_PARAM = { id: { schema: { type: 'string', format: 'uuid' } } };
const API_TOKEN = obj({
    id: { type: 'string' }, name: { type: 'string' }, prefix: { type: 'string', description: 'The first characters of the token, to recognise it' },
    scope: { type: 'string' }, createdAt: { type: 'string', format: 'date-time' }, lastUsedAt: { type: ['string', 'null'], format: 'date-time' }
});
const NOTIFICATION = { type: 'object', description: 'One notification (type, title, message, dates, read state).' };

// Routes not built by a factory, keyed 'METHOD /api/path' with {param} segments.
// Each: { summary, description?, pathParams? (one per {param}, required), query?, requestBody?: <JSON schema>,
// response?: { status, description, schema? } }.
export const CUSTOM_OPERATIONS = {
    'GET /api/openapi.json': { summary: 'This document', response: ok({ type: 'object' }) },

    'GET /api/summary': {
        summary: 'The main figures in one small document, for dashboards',
        description: 'Balances are today\'s; netWorth uses month-end balances, like the Net Worth report. A figure with nothing to show is null. Up to a minute old.',
        query: [q('fields', { type: 'string' }, `A comma-separated list, to get only these: ${SUMMARY_FIELDS.join(', ')}.`)],
        response: ok(obj({
            asOf: { type: 'string', format: 'date', description: 'Today, in the server\'s time zone' },
            netWorth: { type: 'number' },
            liquid: { type: 'number', description: 'Accounts that are not a credit card, loan, retirement or investment' },
            totalDebt: { type: 'number', description: 'Without archived debts and 401(k) loans' },
            debtFreeDate: { type: ['string', 'null'], description: 'YYYY-MM; null with no debt, or when one never pays off' },
            nextBill: { ...obj({ name: { type: 'string' }, date: { type: 'string', format: 'date' }, amount: { type: 'number' } }), type: ['object', 'null'], description: 'The next bill that is not Cleared' },
            nextPayday: { ...obj({ date: { type: 'string', format: 'date' }, amount: { type: 'number' } }), type: ['object', 'null'], description: 'Take-home pay of every income paid that day' },
            projectedLowBalance: { ...obj({ account: { type: 'string' }, date: { type: 'string', format: 'date' }, amount: { type: 'number' } }), type: ['object', 'null'], description: `The lowest balance one liquid account reaches in the next ${LOW_BALANCE_DAYS} days` },
            unreadNotifications: { type: 'integer' },
            accounts: { type: 'array', items: obj({ id: { type: 'integer' }, name: { type: 'string' }, type: { type: 'string' }, balance: { type: 'number' } }) }
        }))
    },

    'GET /api/plan-settings': { summary: 'Get your plan settings', description: 'Strategy, monthly payment, Ledger and Forecast settings, the committed plan and the other per-user settings.', response: ok({ type: 'object' }) },
    'PATCH /api/plan-settings': { summary: 'Update some plan settings', description: 'Send only the fields to change.', requestBody: { type: 'object' }, response: ok({ type: 'object' }) },
    'POST /api/plan-settings/milestones': { summary: 'Record a net worth milestone as awarded', requestBody: obj({ milestone: { type: 'integer', minimum: 5000 } }, ['milestone']), response: { status: 201, description: 'Recorded', schema: obj({ milestone: { type: 'integer' } }) } },
    'DELETE /api/plan-settings/milestones': { summary: 'Forget the awarded net worth milestones', response: NO_CONTENT },

    'POST /api/tags/rename': {
        summary: 'Rename a tag, or merge it into another',
        description: 'Changes the tag on every tagged record (one-off transactions, recurring items, debts and posted rows) in one transaction, with an audit row per record. A record that fails its own checks, or that another write changed meanwhile, is left as it was and counted in skipped.',
        requestBody: obj({ from: { type: 'string', minLength: 1, maxLength: 30 }, to: { type: 'string', minLength: 1, maxLength: 30 } }, ['from', 'to']),
        response: ok(obj({ from: { type: 'string' }, to: { type: 'string' }, updated: { type: 'object' }, skipped: { type: 'integer' } }))
    },
    'POST /api/import': {
        summary: 'Import a backup',
        description: `Applies a whole backup in one transaction: a rejected record rolls everything back. Body limit ${IMPORT_BODY_LIMIT}.`,
        requestBody: obj({ mode: { enum: ['replace', 'merge'] }, data: { type: 'object', description: 'The backup\'s data, as exported' }, strategy: { type: ['object', 'null'] } }, ['mode', 'data']),
        response: ok(obj({ warnings: { type: 'array', items: {} }, skipped: {} }))
    },
    'POST /api/attachments': {
        summary: 'Attach a file to a record',
        description: 'Multipart, one part named file. JPEG, PNG, WebP, HEIC or PDF, typed by its bytes (the name and Content-Type are ignored); photos are stripped of location. Limited by ATTACHMENTS_MAX_MB per file and ATTACHMENTS_QUOTA_MB per user.',
        query: [OWNER_TYPE_Q, OWNER_ID_Q],
        requestBody: obj({ file: { type: 'string', format: 'binary' } }, ['file']),
        requestMedia: 'multipart/form-data',
        response: { status: 201, description: 'Attached', schema: ATTACHMENT }
    },
    'GET /api/attachments': { summary: "List a record's attachments", query: [OWNER_TYPE_Q, OWNER_ID_Q], response: ok({ type: 'array', items: ATTACHMENT }) },
    'GET /api/attachments/summary': { summary: 'Count attachments per record', description: '{ ownerType: { ownerId: count } }, for the paperclips.', response: ok({ type: 'object' }) },
    'GET /api/attachments/usage': { summary: 'Attachment storage used', response: ok(obj({ used: { type: 'integer' }, quota: { type: 'integer' }, maxFile: { type: 'integer' } })) },
    'GET /api/attachments/{id}': { summary: 'Download an attachment', description: 'Always Content-Disposition: attachment, nosniff and a sandbox CSP. 410 FILE_MISSING when the file is gone from the volume.', pathParams: ID_PARAM, response: { status: 200, description: 'The file', schema: { type: 'string', format: 'binary' }, media: 'application/octet-stream' } },
    'GET /api/attachments/{id}/thumbnail': { summary: 'An image attachment, inline', description: 'JPEG, PNG and WebP only (404 otherwise), under the same nosniff and sandbox headers.', pathParams: ID_PARAM, response: { status: 200, description: 'The image', schema: { type: 'string', format: 'binary' }, media: 'image/*' } },
    'DELETE /api/attachments/{id}': { summary: 'Delete an attachment and its file', pathParams: ID_PARAM, response: NO_CONTENT },
    'POST /api/attachments/reattach': {
        summary: "Move a deleted record's files to the record that replaced it",
        description: 'Deleting a record detaches its attachments and keeps them a day; Undo and Change history re-create the record under a new id and call this. Only detached files of fromId move. 404 when toId is not your record.',
        requestBody: obj({ ownerType: { enum: ['manualTransaction', 'postedTransaction', 'debt', 'account', 'reconciliation'] }, fromId: { type: 'integer', minimum: 1 }, toId: { type: 'integer', minimum: 1 } }, ['ownerType', 'fromId', 'toId']),
        response: ok(obj({ reattached: { type: 'integer' } }))
    },
    'POST /api/export/zip': {
        summary: 'Export a backup zip',
        description: 'Send the JSON backup; the answer is a zip of it (data.json), attachments.json and every attached file (attachments/<id>).',
        requestBody: obj({ data: { type: 'object', description: 'The JSON backup, as exported' } }, ['data']),
        response: { status: 200, description: 'The zip', schema: { type: 'string', format: 'binary' }, media: 'application/zip' }
    },
    'POST /api/import/zip': {
        summary: 'Import a backup zip',
        description: 'The body is a zip from POST /api/export/zip (at most ATTACHMENTS_IMPORT_MAX_MB). It is checked whole first (ZIP_INVALID, FILE_TOO_LARGE, QUOTA_EXCEEDED change nothing), then the data imports like POST /api/import and each file is attached to the record its owner became.',
        query: [q('mode', { enum: ['replace', 'merge'] }, 'Replace everything, or merge into what is there', true)],
        requestBody: { type: 'string', format: 'binary' },
        requestMedia: 'application/zip',
        response: ok(obj({ warnings: { type: 'array' }, skipped: { type: 'object' }, attachments: obj({ imported: { type: 'integer' }, skipped: { type: 'integer' } }) }))
    },
    'POST /api/bank-import': {
        summary: 'Import bank statement rows into an account',
        description: `The browser parses the CSV; only the date, signed cents and a digest of each description are sent. Up to ${BANK_IMPORT_MAX_ROWS} rows; dryRun previews the matches without saving.`,
        requestBody: obj({
            accountId: { type: 'integer', minimum: 1 },
            rows: { type: 'array', items: obj({ date: { type: 'string', format: 'date' }, cents: { type: 'integer' }, digest: { type: 'string', pattern: '^[0-9a-f]{32}$' }, n: { type: 'integer', minimum: 0 } }, ['date', 'cents', 'digest']) },
            excluded: { type: 'array', items: { type: 'integer', minimum: 0 }, description: 'Row numbers to leave out' },
            decisions: { type: 'object', description: "Per row number: 'new', 'skip', 'dismiss' or { link: <item key> }" },
            dryRun: { type: 'boolean' }
        }, ['accountId', 'rows']),
        response: ok(obj({ dryRun: { type: 'boolean' }, counts: { type: 'object' }, results: { type: 'array', items: {} }, created: {} }))
    },

    'GET /api/notifications': {
        summary: 'List your notifications', description: 'Newest first.',
        query: [q('limit', { type: 'integer', minimum: 1, maximum: NOTIFICATIONS_MAX }, 'How many to return.'), TYPE_FILTER, STATUS_FILTER, ACCOUNT_FILTER],
        response: ok(obj({ notifications: { type: 'array', items: NOTIFICATION }, unreadCount: { type: 'integer' }, total: { type: 'integer' }, emailConfigured: { type: 'boolean' } }))
    },
    'POST /api/notifications/read-all': { summary: 'Mark all matching notifications read', query: [TYPE_FILTER, ACCOUNT_FILTER], response: ok(obj({ ok: { type: 'boolean' }, updated: { type: 'integer' } })) },
    'POST /api/notifications/read': { summary: 'Mark notifications read', requestBody: ID_LIST, response: ok(obj({ ok: { type: 'boolean' }, updated: { type: 'integer' }, unreadCount: { type: 'integer' } })) },
    'POST /api/notifications/unread': { summary: 'Mark notifications unread', requestBody: ID_LIST, response: ok(obj({ ok: { type: 'boolean' }, updated: { type: 'integer' }, unreadCount: { type: 'integer' } })) },
    'POST /api/notifications/{id}/read': { summary: 'Mark one notification read', pathParams: ID_PARAM, response: ok(NOTIFICATION) },
    'DELETE /api/notifications': { summary: 'Delete all your notifications', response: ok(obj({ ok: { type: 'boolean' }, deleted: { type: 'integer' } })) },
    'POST /api/notifications/check': { summary: 'Check for new notifications now', response: ok({ type: 'object', description: 'ok: true plus what the check found' }) },
    'POST /api/notifications/test-email': { summary: 'Send yourself a test email', response: ok(obj({ ok: { type: 'boolean' } })) },

    'GET /api/audit-log': {
        summary: 'List your change history',
        description: 'Newest first.',
        query: [
            q('limit', { type: 'integer', minimum: 1, maximum: AUDIT_MAX_LIST_LIMIT }, 'How many to return; a larger number is capped.'),
            q('before', { type: 'string', pattern: '^[0-9]{1,18}$' }, 'An entry id: return older entries, for the next page.'),
            q('table', { type: 'string', enum: [...AUDITED_TABLES, 'all'] }, 'Only changes to this kind of record.')
        ],
        response: ok(obj({ entries: { type: 'array', items: obj({ id: { type: 'integer' }, table: { type: 'string' }, rowId: {}, op: { type: 'string' }, before: {}, after: {}, at: { type: 'string', format: 'date-time' } }) }, hasMore: { type: 'boolean' } }))
    },
    'DELETE /api/audit-log': { summary: 'Clear your change history', response: NO_CONTENT },

    'GET /api/backups/status': { summary: 'Server backup status', response: ok({ type: 'object', description: 'When the last server backup ran and whether it is current.' }) },

    'GET /api/sessions': { summary: 'List your signed-in sessions', response: ok({ type: 'array', items: obj({ id: { type: 'string' }, createdAt: { type: 'string', format: 'date-time' }, lastSeenAt: { type: 'string', format: 'date-time' }, browser: { type: 'string' }, os: { type: 'string' }, ip: { type: ['string', 'null'] }, current: { type: 'boolean' } }) }) },
    'DELETE /api/sessions': { summary: 'Sign out your other sessions', query: [q('others', { type: 'string', enum: ['1'] }, 'Must be 1: this session stays signed in.', true)], response: ok(obj({ revoked: { type: 'integer' } })) },
    'DELETE /api/sessions/{id}': { summary: 'Sign out one session', pathParams: UUID_PARAM, response: NO_CONTENT },

    'GET /api/api-tokens': { summary: 'List your API tokens', response: ok({ type: 'array', items: API_TOKEN }) },
    'POST /api/api-tokens': { summary: 'Create a read-only API token', description: 'The response is the only time the full token is shown.', requestBody: obj({ name: { type: 'string' } }, ['name']), response: { status: 201, description: 'Created', schema: { allOf: [API_TOKEN, obj({ token: { type: 'string' } })] } } },
    'DELETE /api/api-tokens/{id}': { summary: 'Revoke an API token', pathParams: UUID_PARAM, response: NO_CONTENT },

    'GET /api/calendar/token': { summary: 'Whether you have a calendar feed link', description: 'Only a hash of the token is stored, so the token itself is never returned here (always null); create a new one to see it.', response: ok(obj({ active: { type: 'boolean' }, token: { type: 'null' } })) },
    'POST /api/calendar/token': { summary: 'Create or replace your calendar feed token', description: 'The feed is served at /calendar.ics?token=<token>. This is the only response that carries the token; a new token stops the old link working.', response: ok(obj({ active: { type: 'boolean' }, token: { type: 'string' } })) }
};

// Every `code` an error body can carry, /auth included; the drift test compares it to the source.
export const KNOWN_ERROR_CODES = [
    'ALREADY_ENABLED', 'BAD_REQUEST', 'CONFLICT', 'CSRF_MISMATCH', 'EMAIL_NOT_CONFIGURED', 'EMAIL_SEND_FAILED',
    'FILE_MISSING', 'FILE_TOO_LARGE', 'INTERNAL_ERROR', 'INVALID_CODE', 'INVALID_CREDENTIALS', 'INVALID_CURRENT_PASSWORD', 'INVALID_TOKEN', 'IN_USE',
    'LINK_INVALID', 'NOT_CONFIGURED', 'NOT_ENABLED', 'NOT_FOUND', 'NO_ENROLMENT', 'PAYLOAD_TOO_LARGE',
    'PENDING_EXPIRED', 'QUOTA_EXCEEDED', 'RATE_LIMITED', 'SETUP_COMPLETE', 'TOKEN_FORBIDDEN', 'TOKEN_LIMIT', 'TOKEN_READ_ONLY',
    'TOTP_UNAVAILABLE', 'UNAUTHENTICATED', 'UNPARSABLE_IMAGE', 'UNSUPPORTED_FILE_TYPE', 'VALIDATION_FAILED', 'ZIP_INVALID'
];

const ERROR_REF = { $ref: '#/components/schemas/Error' };
const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'patch'];

// '/accounts' + '/:id' → '/api/accounts/{id}'; Express's '/' adds nothing.
export function toOpenApiPath(mountPath, routePath) {
    if (/[*{}?()]/.test(routePath)) {
        throw new Error(`openapi: route path ${routePath} under /api${mountPath} uses wildcard or optional syntax the document cannot express`);
    }
    const joined = `/api${mountPath}${routePath === '/' ? '' : routePath}`;
    return joined.replace(/:(\w+)/g, '{$1}');
}

// '/recurring-templates' → 'RecurringTemplate', '/bonuses' → 'Bonus'.
export function schemaNameFor(mountPath) {
    const words = mountPath.replace(/^\//, '').split('-');
    const last = words.length - 1;
    words[last] = singular(words[last]);
    return words.map(w => w[0].toUpperCase() + w.slice(1)).join('');
}

function singular(word) {
    if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
    if (/(s|x|z|ch|sh)es$/.test(word) && !word.endsWith('nses')) return word.slice(0, -2);
    if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
    return word;
}

function words(schemaName) {
    return schemaName.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
}

function article(phrase) {
    return /^[aeiou]/.test(phrase) ? `an ${phrase}` : `a ${phrase}`;
}

// Every route on every mounted router, as { method: 'GET', path, routePath, mount }.
// A nested router or router.all() would hide routes from the document: refuse them.
export function walkMounts(mounts) {
    const out = [];
    for (const mount of mounts) {
        for (const layer of mount.router.stack) {
            if (!layer.route) {
                if (Array.isArray(layer.handle?.stack)) {
                    throw new Error(`openapi: nested router under /api${mount.path} is not supported`);
                }
                continue; // plain middleware (a rate limiter, a body parser)
            }
            const { path: routePath, methods } = layer.route;
            if (typeof routePath !== 'string') throw new Error(`openapi: non-string route path under /api${mount.path}`);
            const path = toOpenApiPath(mount.path, routePath);
            if (methods._all) throw new Error(`openapi: router.all() on ${path} is not supported`);
            for (const [method, on] of Object.entries(methods)) {
                if (on) out.push({ method: method.toUpperCase(), path, routePath, mount });
            }
        }
    }
    return out;
}

function isTokenDenied(path) {
    return TOKEN_DENIED_PATHS.some(d => path === d || path.startsWith(`${d}/`));
}

function security(method, path) {
    return method === 'GET' && !isTokenDenied(path)
        ? [{ sessionCookie: [] }, { apiToken: [] }]
        : [{ sessionCookie: [] }];
}

// One required parameter per {param}; its type comes from the spec, so a new
// route cannot leave a client guessing what an id looks like.
function pathParameters(method, path, pathParams = {}) {
    return [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => {
        const spec = pathParams[name];
        if (!spec?.schema) throw new Error(`openapi: ${method} ${path} needs pathParams.${name} ({${name}} has no type)`);
        return { name, in: 'path', required: true, ...(spec.description && { description: spec.description }), schema: spec.schema };
    });
}

function queryParameters(query = []) {
    return query.map(({ name, schema, description, required }) => ({
        name, in: 'query', required: Boolean(required), ...(description && { description }), schema
    }));
}

function json(schema, mediaType = 'application/json') {
    return { [mediaType]: { schema } };
}

// requestMedia / response.media: a body that is not JSON (an upload, a file).
function operation(method, path, { summary, description, pathParams, query, requestBody, requestMedia, response }) {
    const op = { summary };
    if (description) op.description = description;
    op.security = security(method, path);
    const params = [...pathParameters(method, path, pathParams), ...queryParameters(query)];
    if (params.length) op.parameters = params;
    if (requestBody) op.requestBody = { required: true, content: json(requestBody, requestMedia) };
    const { status = 200, description: okText = 'OK', schema, media } = response || {};
    op.responses = {
        [status]: schema ? { description: okText, content: json(schema, media) } : { description: okText },
        default: { description: 'Error', content: json(ERROR_REF) }
    };
    return op;
}

// A resource record's schema. Types only where the route metadata states them.
function resourceSchema(meta) {
    const properties = {};
    const fk = meta.foreignKeys || {};
    const fkArrays = meta.foreignKeyArrays || {};
    const jsonCols = new Set(meta.jsonColumns || []);
    for (const field of Object.keys(meta.columns)) {
        if (field === 'id') properties.id = { type: 'integer' };
        else if (field === 'createdAt') properties.createdAt = { type: 'string', format: 'date-time' };
        else if (fk[field]) properties[field] = { type: ['integer', 'null'], description: `Id of a record in /api/${resourcePath(fk[field])}` };
        else if (fkArrays[field]) properties[field] = { type: 'array', items: { type: 'integer' } };
        else if (jsonCols.has(field)) properties[field] = { type: ['object', 'array', 'null'] };
        else properties[field] = {};
    }
    const schema = { type: 'object', properties };
    if (meta.kind === 'crud') {
        properties.rowVersion = {
            type: 'integer',
            description: 'Send the value you read with a PATCH; a stale one answers 409.'
        };
        if (meta.requiredFields?.length) schema.description = `Required on create: ${meta.requiredFields.join(', ')}.`;
    }
    return schema;
}

// Database table names that differ from their /api path.
function resourcePath(table) {
    return table.replace(/_/g, '-');
}

// Summary wording where the schema name doesn't read as a noun: [one, many].
const LABELS = {
    LedgerCleared: ['Cleared mark', 'Cleared marks'],
    PlanHistory: ['plan history entry', 'plan history'],
    BalanceHistory: ['balance history entry', 'balance history']
};

function factoryOperation(meta, name, method, routePath, path) {
    const ref = { $ref: `#/components/schemas/${name}` };
    const [one, all] = LABELS[name] || [words(name), words(schemaNameForPlural(path))];
    const key = `${method} ${routePath}`;
    const spec = meta.kind === 'crud' ? crudOperation(key, ref, one, all) : keyedOperation(key, ref, one, all, meta.keyField);
    if (!spec) return null; // not a route the factory makes: CUSTOM_OPERATIONS must describe it
    spec.pathParams = meta.kind === 'crud'
        ? ID_PARAM
        : { key: { description: `The entry's ${meta.keyField}.`, schema: { type: 'string' } } };
    return spec;
}

function crudOperation(key, ref, one, all) {
    switch (key) {
        case 'GET /': return { summary: `List your ${all}`, response: { schema: { type: 'array', items: ref } } };
        case 'POST /': return { summary: `Create ${article(one)}`, requestBody: ref, response: { status: 201, description: 'Created', schema: ref } };
        case 'PATCH /:id': return { summary: `Update ${article(one)}`, description: 'Send only the fields to change, with rowVersion.', requestBody: ref, response: { schema: ref } };
        case 'DELETE /:id': return { summary: `Delete ${article(one)}`, response: { status: 204, description: 'Deleted' } };
        case 'DELETE /': return { summary: `Delete all your ${all}`, response: { status: 204, description: 'Deleted' } };
    }
    return null;
}

function keyedOperation(key, ref, one, all, keyField) {
    switch (key) {
        case 'GET /': return { summary: `List your ${all}`, response: { schema: { type: 'array', items: ref } } };
        case 'PUT /:key': return { summary: `Set ${article(one)}`, description: `The path key is the entry's ${keyField}.`, requestBody: ref, response: { schema: ref } };
        case 'DELETE /:key': return { summary: `Delete ${article(one)}`, response: { status: 204, description: 'Deleted' } };
        case 'DELETE /': return { summary: `Delete all your ${all}`, response: { status: 204, description: 'Deleted' } };
    }
    return null;
}

// '/api/recurring-templates/{id}' → 'RecurringTemplates' (for "List your recurring templates").
function schemaNameForPlural(path) {
    const seg = path.split('/')[2];
    return seg.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join('');
}

const DESCRIPTION = [
    'The MyFinances REST API. Every path needs a signed-in session or a read-only API token.',
    '',
    '**Session.** `POST /auth/login` with `{ "email", "password" }` sets two cookies: `session` (HttpOnly) and `csrf`.',
    'Send both back; every request other than GET also sends the `csrf` cookie\'s value in the `X-CSRF-Token` header.',
    'With two-factor sign-in on, login answers `{ "totpRequired": true }` instead; then `POST /auth/login/totp` with `{ "code" }`',
    '(or `{ "recoveryCode" }`) sets the two cookies. A read-only token avoids both steps.',
    '`POST /auth/logout` ends the session.',
    '',
    '**Read-only API token.** Create one in Settings and send it as `Authorization: Bearer mft_...`.',
    `A token may only GET, and never under ${TOKEN_DENIED_PATHS.map(p => `\`${p}\``).join(', ')}.`,
    '',
    '**Errors** are always `{ "error": { "code", "message" } }`. Branch on `code`, which is stable;',
    '`message` is plain English that may be shown to a person and may change.'
].join('\n');

export function buildOpenApiDocument(mounts) {
    const schemas = {
        Error: {
            type: 'object',
            required: ['error'],
            properties: {
                error: {
                    type: 'object',
                    required: ['code', 'message'],
                    properties: {
                        code: { type: 'string', description: `Stable machine-readable code. Known codes: ${KNOWN_ERROR_CODES.join(', ')}.` },
                        message: { type: 'string', description: 'Human-readable English text; may be shown to a person and may change.' },
                        reason: { type: 'string', description: 'A rejected new password: why (PASSWORD_TOO_SHORT, PASSWORD_BREACHED, ...).' },
                        collection: { type: 'string', description: 'POST /api/import: the collection holding the rejected record.' },
                        index: { type: 'integer', description: 'POST /api/import: the rejected record\'s position in that collection.' }
                    }
                },
                current: { type: 'object', description: 'Only on a 409 CONFLICT from PATCH: the record as stored now, with its rowVersion, to retry against.' }
            }
        }
    };
    const paths = {};
    const add = (path, method, op) => {
        paths[path] ??= {};
        paths[path][method.toLowerCase()] = op;
    };

    for (const { method, path, routePath, mount } of walkMounts(mounts)) {
        const meta = mount.router.openapi;
        if (!meta) continue; // described in CUSTOM_OPERATIONS
        const name = schemaNameFor(mount.path);
        schemas[name] ??= resourceSchema(meta);
        const spec = factoryOperation(meta, name, method, routePath, path);
        if (spec) add(path, method, operation(method, path, spec));
        else if (!CUSTOM_OPERATIONS[`${method} ${path}`]) {
            throw new Error(`openapi: ${method} ${path} was added to a ${meta.kind} router; describe it in CUSTOM_OPERATIONS`);
        }
    }
    for (const [key, spec] of Object.entries(CUSTOM_OPERATIONS)) {
        const [method, path] = key.split(' ');
        add(path, method, operation(method, path, spec));
    }

    const sortedPaths = Object.fromEntries(Object.keys(paths).sort().map(p => [p, sortMethods(paths[p])]));
    return {
        openapi: '3.1.0',
        info: { title: 'MyFinances API', version: APP_VERSION, description: DESCRIPTION },
        servers: [{ url: '/' }],
        security: [{ sessionCookie: [] }],
        paths: sortedPaths,
        components: {
            schemas,
            securitySchemes: {
                sessionCookie: {
                    type: 'apiKey', in: 'cookie', name: 'session',
                    description: 'Set by POST /auth/login. Requests other than GET also send the csrf cookie\'s value in the X-CSRF-Token header.'
                },
                apiToken: { type: 'http', scheme: 'bearer', description: 'A read-only API token (mft_...). GET only.' }
            }
        }
    };
}

function sortMethods(item) {
    return Object.fromEntries(HTTP_METHODS.filter(m => item[m]).map(m => [m, item[m]]));
}
