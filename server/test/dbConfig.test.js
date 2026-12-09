// How the server decides to use TLS for Postgres (#96). No database needed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sslFor, buildConnectionConfig, databaseHost, LOCAL_DB_HOSTS } from '../src/dbConfig.js';

const url = host => `postgres://myfinances:secret@${host}:5432/myfinances`;

test('the hosts this app deploys itself on skip TLS', () => {
    for (const host of ['postgres', 'localhost', '127.0.0.1', '[::1]']) {
        assert.equal(sslFor(url(host)), false, host);
    }
    assert.ok(LOCAL_DB_HOSTS.has('postgres') && LOCAL_DB_HOSTS.has('localhost'));
});

test('any other host, such as a managed provider, uses TLS (negative)', () => {
    for (const host of [
        'ep-cool-darkness-123456.us-east-2.aws.neon.tech',
        'db.abcdefghijklmnop.supabase.co',
        'mydb.abc123.us-east-1.rds.amazonaws.com',
        '192.168.1.20',
        'postgres.example.com',
        'postgres2',
        'LOCALHOST.evil.example',
    ]) {
        assert.equal(sslFor(url(host)), true, host);
    }
});

test('the host is read from the URL, not matched anywhere inside it', () => {
    // A look-alike must not pass for a local host.
    assert.equal(sslFor('postgres://u:p@evil.example.com:5432/localhost'), true);
    assert.equal(sslFor('postgres://localhost:p@evil.example.com:5432/db'), true);
    assert.equal(sslFor('postgres://u:p@localhost.evil.example.com/db'), true);
    assert.equal(databaseHost('postgres://u:p@db.example.com:5432/db'), 'db.example.com');
    // Host case is kept, so an upper-case name is not taken for a local one (TLS stays on).
    assert.equal(sslFor('postgres://u:p@LOCALHOST:5432/db'), true);
});

test('query parameters and a percent-encoded password do not change the host', () => {
    assert.equal(sslFor('postgres://u:p%40ss%3Aword@postgres:5432/db?sslmode=require'), false);
    assert.equal(sslFor('postgres://u:p%40ss@db.example.com:5432/db?host=postgres'), true);
});

test('the connection config carries the URL and the TLS decision, for the pool and the migrations alike', () => {
    assert.deepEqual(buildConnectionConfig(url('postgres')), { connectionString: url('postgres'), ssl: false });
    assert.deepEqual(buildConnectionConfig(url('db.example.com')), { connectionString: url('db.example.com'), ssl: true });
});

test('a value that is not a URL stops start-up instead of connecting somewhere unintended (negative)', () => {
    assert.throws(() => sslFor('not a url'), TypeError);
    assert.throws(() => buildConnectionConfig(''), TypeError);
});
