import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Validator } from '@seriousme/openapi-schema-validator';

// #906: the OpenAPI document for /api, generated from the mounted routers.
// No database connection: db.js only needs DATABASE_URL to be set at import.
process.env.DATABASE_URL ??= 'postgres://x:x@localhost:1/x';
const { createApiMounts } = await import('../src/apiRoutes.js');
const { toOpenApiPath, schemaNameFor, buildOpenApiDocument } = await import('../src/openapi.js');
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
