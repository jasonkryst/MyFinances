import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Validator } from '@seriousme/openapi-schema-validator';

// #906: the OpenAPI document for /api, generated from the mounted routers.
// No database connection: db.js only needs DATABASE_URL to be set at import.
process.env.DATABASE_URL ??= 'postgres://x:x@localhost:1/x';
const { createApiMounts } = await import('../src/apiRoutes.js');
const { toOpenApiPath, schemaNameFor, walkMounts, buildOpenApiDocument, KNOWN_ERROR_CODES } = await import('../src/openapi.js');
const { TOKEN_DENIED_PATHS } = await import('../src/auth/apiTokens.js');
const { APP_VERSION } = await import('../../src/utils.js');

const mounts = createApiMounts();
const doc = buildOpenApiDocument(mounts);
const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'patch'];
const mount = path => mounts.find(m => m.path === path);

function* operations() {
    for (const [path, item] of Object.entries(doc.paths)) {
        for (const method of HTTP_METHODS) {
            if (item[method]) yield { path, method, op: item[method] };
        }
    }
}

test('schema names are singular PascalCase of the mount path', () => {
    assert.equal(schemaNameFor('/recurring-templates'), 'RecurringTemplate');
    assert.equal(schemaNameFor('/bonuses'), 'Bonus');
    assert.equal(schemaNameFor('/expenses'), 'Expense');
    assert.equal(schemaNameFor('/emergency-funds'), 'EmergencyFund');
    assert.equal(schemaNameFor('/plan-history'), 'PlanHistory');
    assert.equal(schemaNameFor('/ledger-cleared'), 'LedgerCleared');
});

test('toOpenApiPath joins the mount and route paths without a trailing slash', () => {
    assert.equal(toOpenApiPath('/accounts', '/'), '/api/accounts');
    assert.equal(toOpenApiPath('/accounts', '/:id'), '/api/accounts/{id}');
    assert.equal(toOpenApiPath('/settings', '/:key'), '/api/settings/{key}');
    assert.equal(toOpenApiPath('/backups', '/status'), '/api/backups/status');
});

test('factory routers carry their metadata', () => {
    const accounts = mount('/accounts').router.openapi;
    assert.equal(accounts.kind, 'crud');
    assert.equal(accounts.foreignKeyArrays.personIds, 'persons');
    assert.equal(mount('/settings').router.openapi.kind, 'keyed');
});

test('a CRUD resource gets its five operations', () => {
    const list = doc.paths['/api/accounts'];
    const one = doc.paths['/api/accounts/{id}'];
    assert.ok(list.get && list.post && list.delete, 'GET, POST and DELETE on the collection');
    assert.ok(one.patch && one.delete, 'PATCH and DELETE on one record');
});

test('every {param} in a path is a required path parameter', () => {
    for (const { path, method, op } of operations()) {
        for (const [, name] of path.matchAll(/\{(\w+)\}/g)) {
            const params = [...(doc.paths[path].parameters || []), ...(op.parameters || [])];
            const param = params.find(p => p.in === 'path' && p.name === name);
            assert.ok(param && param.required === true, `${method.toUpperCase()} ${path}: {${name}}`);
        }
    }
});

test('resource schemas list every field of the route columns', () => {
    for (const { path, router } of mounts) {
        const meta = router.openapi;
        if (!meta) continue;
        const name = schemaNameFor(path);
        const props = doc.components.schemas[name]?.properties;
        assert.ok(props, `schema ${name} for ${path}`);
        for (const field of Object.keys(meta.columns)) assert.ok(field in props, `${name}.${field}`);
        if (meta.kind === 'crud') assert.ok('rowVersion' in props, `${name}.rowVersion`);
    }
});

test('field types come only from the route metadata', () => {
    const { schemas } = doc.components;
    assert.deepEqual(schemas.Account.properties.personIds, { type: 'array', items: { type: 'integer' } });
    assert.deepEqual(schemas.Bill.properties.accountId.type, ['integer', 'null']);
    // An id by name but text in the database, and not a foreign key.
    assert.equal(schemas.PostedTransaction.properties.transferGroupId.type, undefined);
});

test('token security follows TOKEN_DENIED_PATHS', () => {
    const denied = p => TOKEN_DENIED_PATHS.some(d => p === d || p.startsWith(`${d}/`));
    for (const { path, method, op } of operations()) {
        const expected = method === 'get' && !denied(path)
            ? [{ sessionCookie: [] }, { apiToken: [] }]
            : [{ sessionCookie: [] }];
        assert.deepEqual(op.security, expected, `${method.toUpperCase()} ${path}`);
    }
});

test('errors use the shared Error schema', () => {
    const err = doc.components.schemas.Error;
    assert.deepEqual(err.required, ['error']);
    assert.deepEqual(err.properties.error.required, ['code', 'message']);
    for (const { path, method, op } of operations()) {
        const schema = op.responses?.default?.content?.['application/json']?.schema;
        assert.deepEqual(schema, { $ref: '#/components/schemas/Error' }, `${method.toUpperCase()} ${path}`);
    }
});

test('the document is OpenAPI 3.1 at the app version', () => {
    assert.equal(doc.openapi, '3.1.0');
    assert.equal(doc.info.version, APP_VERSION);
});

test('the document is valid OpenAPI 3.1', async () => {
    const result = await new Validator().validate(structuredClone(doc));
    assert.ok(result.valid, JSON.stringify(result.errors, null, 2));
});

// ── Drift guard ────────────────────────────────────────────────────────────

const SERVER_SRC = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

// Error codes the scan below cannot see, with where each comes from.
const ALLOWLIST = [];

// Every error code in the server source: `code: 'X'` in an error body, or
// 'X' as the third argument of a (res, status, code, ...) helper such as
// deny() in auth/apiTokens.js or error() in routes/totp.js.
function scanErrorCodes(dir) {
    const codes = new Set(ALLOWLIST);
    const walk = d => {
        for (const entry of readdirSync(d, { withFileTypes: true })) {
            const p = join(d, entry.name);
            if (entry.isDirectory()) walk(p);
            else if (entry.name.endsWith('.js')) {
                const src = readFileSync(p, 'utf8');
                for (const [, c] of src.matchAll(/\bcode:\s*'([A-Z][A-Z0-9_]+)'/g)) codes.add(c);
                for (const [, c] of src.matchAll(/\(\s*res\s*,\s*\d{3}\s*,\s*'([A-Z][A-Z0-9_]+)'/g)) codes.add(c);
            }
        }
    };
    walk(dir);
    return [...codes].sort();
}

const pairKey = ({ method, path }) => `${method} ${path}`;

test('every mounted route is documented, and nothing else', () => {
    const mounted = new Set(walkMounts(mounts).map(pairKey));
    mounted.add('GET /api/openapi.json'); // added by createApp() after the mounts
    const documented = new Set([...operations()].map(({ method, path }) => `${method.toUpperCase()} ${path}`));
    const missing = [...mounted].filter(k => !documented.has(k)).sort();
    const extra = [...documented].filter(k => !mounted.has(k)).sort();
    assert.deepEqual({ missing, extra }, { missing: [], extra: [] },
        `missing from document: ${JSON.stringify(missing)}\ndocumented but not mounted: ${JSON.stringify(extra)}`);
});

test('walkMounts rejects router.all', () => {
    const router = express.Router();
    router.all('/x', (req, res) => res.end());
    assert.throws(() => walkMounts([{ path: '/fake', router }]), /\/api\/fake\/x/);
});

test('walkMounts rejects a nested router', () => {
    const inner = express.Router();
    inner.get('/y', (req, res) => res.end());
    const router = express.Router();
    router.use(inner);
    assert.throws(() => walkMounts([{ path: '/fake', router }]), /nested router/);
});

test('the scan finds codes passed to a (res, status, code) helper', () => {
    const codes = scanErrorCodes(SERVER_SRC);
    assert.ok(codes.includes('INVALID_TOKEN'), 'deny() in auth/apiTokens.js');
    assert.ok(codes.includes('ALREADY_ENABLED'), 'error() in routes/totp.js');
    assert.ok(codes.includes('CSRF_MISMATCH'), 'code: literal in auth/middleware.js');
});

test('documented error codes match the source', () => {
    assert.deepEqual(KNOWN_ERROR_CODES, scanErrorCodes(SERVER_SRC));
});

// ── Review fixes ──────────────────────────────────────────────────────────

test('a route added to a factory router needs a CUSTOM_OPERATIONS entry', () => {
    const router = express.Router();
    router.openapi = { kind: 'crud', table: 'fake', columns: { id: 'id' } };
    router.get('/', (req, res) => res.end());
    router.post('/bulk', (req, res) => res.end());
    assert.throws(() => buildOpenApiDocument([{ path: '/fake', router }]), /POST \/api\/fake\/bulk/);
});

test('toOpenApiPath refuses Express wildcard and optional segments', () => {
    assert.throws(() => toOpenApiPath('/f', '/files/*rest'), /\/files\/\*rest/);
    assert.throws(() => toOpenApiPath('/f', '/opt{/:v}'), /\/opt\{\/:v\}/);
});

test('a 409 conflict documents the current record', () => {
    // crudRouter.js sends it beside `error`, not inside it.
    assert.ok(doc.components.schemas.Error.properties.current, 'current');
    assert.equal(doc.components.schemas.Error.properties.error.properties.current, undefined);
});

test('the sign-in instructions cover the two-factor step', () => {
    assert.match(doc.info.description, /\/auth\/login\/totp/);
});

// Follow-up to #906: path parameters carry the type each route checks, and the
// query parameters routes read are parameters a client generator can offer.
const { AUDITED_TABLES, AUDIT_MAX_LIST_LIMIT: AUDIT_MAX } = await import('../src/routes/auditLog.js');
const mountsModule = await import('../src/openapi.js');
const { MAX_LIST_LIMIT: NOTIFICATIONS_MAX } = await import('../src/routes/notifications.js');
const { FILTER_CATEGORIES } = await import('../../src/notificationsFilter.js');

function param(path, method, name, where) {
    return (doc.paths[path]?.[method]?.parameters || []).find(p => p.in === where && p.name === name);
}

test('path parameters are typed as their routes check them', () => {
    assert.deepEqual(param('/api/accounts/{id}', 'patch', 'id', 'path').schema, { type: 'integer', minimum: 1 });
    assert.deepEqual(param('/api/notifications/{id}/read', 'post', 'id', 'path').schema, { type: 'integer', minimum: 1 });
    assert.deepEqual(param('/api/sessions/{id}', 'delete', 'id', 'path').schema, { type: 'string', format: 'uuid' });
    assert.deepEqual(param('/api/api-tokens/{id}', 'delete', 'id', 'path').schema, { type: 'string', format: 'uuid' });
    const key = param('/api/net-worth-snapshots/{key}', 'put', 'key', 'path');
    assert.equal(key.schema.type, 'string');
    assert.match(key.description, /date/);
});

test('every path parameter says more than a bare string', () => {
    for (const { path, method, op } of operations()) {
        for (const p of (op.parameters || []).filter(x => x.in === 'path')) {
            const bare = p.schema?.type === 'string' && !p.schema.format && !p.description;
            assert.ok(p.schema && !bare, `${method.toUpperCase()} ${path}: {${p.name}} needs a type, format or description`);
        }
    }
});

test('a custom route with a path parameter but no type for it is refused', () => {
    const router = express.Router();
    router.get('/:thing', () => {});
    const { CUSTOM_OPERATIONS } = mountsModule;
    CUSTOM_OPERATIONS['GET /api/zz-probe/{thing}'] = { summary: 'probe' };
    try {
        assert.throws(() => buildOpenApiDocument([{ path: '/zz-probe', router }]), /\{thing\}/);
    } finally {
        delete CUSTOM_OPERATIONS['GET /api/zz-probe/{thing}'];
    }
});

test('notification list filters are query parameters', () => {
    const limit = param('/api/notifications', 'get', 'limit', 'query');
    assert.deepEqual(limit.schema, { type: 'integer', minimum: 1, maximum: NOTIFICATIONS_MAX });
    assert.deepEqual(param('/api/notifications', 'get', 'type', 'query').schema.enum, [...FILTER_CATEGORIES, 'all']);
    assert.deepEqual(param('/api/notifications', 'get', 'status', 'query').schema.enum, ['unread', 'read', 'active', 'resolved', 'all']);
    assert.ok(param('/api/notifications', 'get', 'account', 'query'));
    for (const p of doc.paths['/api/notifications'].get.parameters) assert.equal(p.required, false, p.name);
});

test('read-all takes the type and account filters but not status', () => {
    assert.ok(param('/api/notifications/read-all', 'post', 'type', 'query'));
    assert.ok(param('/api/notifications/read-all', 'post', 'account', 'query'));
    assert.equal(param('/api/notifications/read-all', 'post', 'status', 'query'), undefined);
});

test('deleting notifications is documented as deleting all of them', () => {
    const op = doc.paths['/api/notifications'].delete;
    assert.equal(op.parameters, undefined, 'the route reads no filter');
    assert.match(op.summary, /all/i);
});

test('the change history paging is query parameters', () => {
    assert.deepEqual(param('/api/audit-log', 'get', 'limit', 'query').schema, { type: 'integer', minimum: 1, maximum: AUDIT_MAX });
    assert.equal(param('/api/audit-log', 'get', 'before', 'query').schema.type, 'string');
    assert.deepEqual(param('/api/audit-log', 'get', 'table', 'query').schema.enum, [...AUDITED_TABLES, 'all']);
});

test('signing out other sessions requires ?others=1', () => {
    const others = param('/api/sessions', 'delete', 'others', 'query');
    assert.equal(others.required, true);
    assert.deepEqual(others.schema, { type: 'string', enum: ['1'] });
});
