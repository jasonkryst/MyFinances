import { test } from 'node:test';
import assert from 'node:assert/strict';

// #906: the /api routers come from one table, so the OpenAPI document and its
// drift test can walk exactly what createApp() mounts.
process.env.DATABASE_URL ??= 'postgres://x:x@localhost:1/x';
const { createApiMounts } = await import('../src/apiRoutes.js');

test('createApiMounts lists the /api mounts in order', () => {
    assert.deepEqual(createApiMounts().map(m => m.path), [
        '/accounts', '/bills', '/expenses', '/incomes', '/bonuses', '/debts',
        '/recurring-templates', '/emergency-funds', '/sinking-funds', '/reconciliations',
        '/plan-history', '/assets', '/scenarios', '/retirement-incomes', '/tags', '/retirement-snapshots', '/transfers', '/manual-transactions',
        '/posted-transactions', '/balance-history', '/net-worth-snapshots', '/settings',
        '/ledger-overrides', '/ledger-cleared', '/persons', '/plan-settings', '/backups',
        '/import', '/bank-import', '/attachments', '/export', '/notifications', '/audit-log', '/sessions',
        '/api-tokens', '/calendar', '/summary'
    ]);
});

test('each call builds its own notifications router', () => {
    // Its rate limiters are per app; sharing one router would share them.
    const pick = mounts => mounts.find(m => m.path === '/notifications').router;
    assert.notEqual(pick(createApiMounts()), pick(createApiMounts()));
});

test('every mount is a router', () => {
    for (const { path, router } of createApiMounts()) {
        assert.equal(typeof router, 'function', path);
        assert.ok(Array.isArray(router.stack), path);
    }
});
