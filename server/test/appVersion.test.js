import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { pool } from '../src/db.js';
import { recordAppVersion } from '../src/appVersion.js';
import { APP_VERSION } from '../../src/utils.js';

// #897: the pre-update backup and every backup's name rely on this.
const versions = async () => (await pool.query('SELECT version FROM app_versions ORDER BY id')).rows.map(r => r.version);

beforeEach(() => pool.query('TRUNCATE app_versions'));
after(async () => { await pool.query('TRUNCATE app_versions'); await pool.end(); });

test('records the running version once, however often the server restarts', async () => {
    await recordAppVersion(pool);
    await recordAppVersion(pool);
    assert.deepEqual(await versions(), [APP_VERSION]);
});

test('keeps the history, a return to an older version included', async () => {
    for (const v of ['8.33.0', '8.34.0', '8.34.0', '8.33.0']) await recordAppVersion(pool, v);
    assert.deepEqual(await versions(), ['8.33.0', '8.34.0', '8.33.0']);
});

// Recorded earlier, a failed migration would count as done and the next try would
// skip its backup.
test('the server records it after its migrations and before it listens', () => {
    const src = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
    const at = [src.indexOf('await migrate('), src.indexOf('await recordAppVersion(pool)'), src.indexOf('app.listen(')];
    assert.ok(at.every(i => i > 0));
    assert.deepEqual([...at].sort((a, b) => a - b), at);
});
