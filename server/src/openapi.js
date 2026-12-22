// The OpenAPI 3.1 document for /api (#906), built from the routers createApp()
// mounts (apiRoutes.js). Resources made by createCrudResource and
// createKeyedResource describe themselves through router.openapi; every other
// route needs an entry in CUSTOM_OPERATIONS. test/openapi.test.js fails when a
// mounted route, a `columns` field or an error code is missing from it.
import { TOKEN_DENIED_PATHS } from './auth/apiTokens.js';
import { APP_VERSION } from '../../src/utils.js';

// Routes not built by a factory, keyed 'METHOD /api/path' with {param} segments.
// Each: { summary, description?, requestBody?: <JSON schema>, response?: { status, description, schema? } }.
export const CUSTOM_OPERATIONS = {};

// Every `code` an error body can carry; the drift test compares it to the source.
export const KNOWN_ERROR_CODES = [];

const ERROR_REF = { $ref: '#/components/schemas/Error' };
const HTTP_METHODS = ['get', 'put', 'post', 'delete', 'patch'];

// '/accounts' + '/:id' → '/api/accounts/{id}'; Express's '/' adds nothing.
export function toOpenApiPath(mountPath, routePath) {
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

function pathParameters(path) {
    return [...path.matchAll(/\{(\w+)\}/g)].map(([, name]) => ({
        name, in: 'path', required: true, schema: { type: 'string' }
    }));
}

function json(schema) {
    return { 'application/json': { schema } };
}

function operation(method, path, { summary, description, requestBody, response }) {
    const op = { summary };
    if (description) op.description = description;
    op.security = security(method, path);
    const params = pathParameters(path);
    if (params.length) op.parameters = params;
    if (requestBody) op.requestBody = { required: true, content: json(requestBody) };
    const { status = 200, description: okText = 'OK', schema } = response || {};
    op.responses = {
        [status]: schema ? { description: okText, content: json(schema) } : { description: okText },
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
    if (meta.kind === 'crud') {
        switch (key) {
            case 'GET /': return { summary: `List your ${all}`, response: { schema: { type: 'array', items: ref } } };
            case 'POST /': return { summary: `Create ${article(one)}`, requestBody: ref, response: { status: 201, description: 'Created', schema: ref } };
            case 'PATCH /:id': return { summary: `Update ${article(one)}`, description: 'Send only the fields to change, with rowVersion.', requestBody: ref, response: { schema: ref } };
            case 'DELETE /:id': return { summary: `Delete ${article(one)}`, response: { status: 204, description: 'Deleted' } };
            case 'DELETE /': return { summary: `Delete all your ${all}`, response: { status: 204, description: 'Deleted' } };
        }
    } else {
        switch (key) {
            case 'GET /': return { summary: `List your ${all}`, response: { schema: { type: 'array', items: ref } } };
            case 'PUT /:key': return { summary: `Set ${article(one)}`, description: `The path key is the entry's ${meta.keyField}.`, requestBody: ref, response: { schema: ref } };
            case 'DELETE /:key': return { summary: `Delete ${article(one)}`, response: { status: 204, description: 'Deleted' } };
            case 'DELETE /': return { summary: `Delete all your ${all}`, response: { status: 204, description: 'Deleted' } };
        }
    }
    return { summary: `${method} ${path}` };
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
                        message: { type: 'string', description: 'Human-readable English text; may be shown to a person and may change.' }
                    }
                }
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
        add(path, method, operation(method, path, factoryOperation(meta, name, method, routePath, path)));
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
