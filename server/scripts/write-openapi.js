// Prints the OpenAPI document for /api (#906); CI saves it as an artifact.
// db.js needs DATABASE_URL at import, though nothing here connects.
process.env.DATABASE_URL ??= 'postgres://unused@localhost/unused';
const { createApiMounts } = await import('../src/apiRoutes.js');
const { buildOpenApiDocument } = await import('../src/openapi.js');

process.stdout.write(`${JSON.stringify(buildOpenApiDocument(createApiMounts()), null, 2)}\n`);
