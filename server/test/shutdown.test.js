import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { installShutdownHandlers, SHUTDOWN_SIGNALS } from '../src/shutdown.js';

// Issue #752: SIGTERM/SIGINT drain the server, stop jobs, end the pool, exit 0.

const silent = { log() {}, error() {} };

function harness({ closeError = null, endError = null, closeNeverFinishes = false } = {}) {
    const calls = [];
    const proc = new EventEmitter();
    const server = {
        close(cb) {
            calls.push('server.close');
            if (!closeNeverFinishes) setImmediate(() => cb(closeError));
        },
        closeIdleConnections() { calls.push('closeIdle'); },
    };
    const scheduler = { stop() { calls.push('scheduler.stop'); } };
    const pool = {
        async end() {
            calls.push('pool.end');
            if (endError) throw endError;
        },
    };
    const exits = [];
    let exit;
    const exited = new Promise(resolve => {
        exit = code => { exits.push(code); resolve(code); };
    });
    const handlers = installShutdownHandlers({
        server, scheduler, pool, log: silent, proc, exit, timeoutMs: 50,
    });
    return { calls, proc, exits, exited, handlers };
}

test('registers SIGTERM and SIGINT handlers', () => {
    const { proc } = harness();
    for (const signal of SHUTDOWN_SIGNALS) assert.equal(proc.listenerCount(signal), 1);
    assert.deepEqual(SHUTDOWN_SIGNALS, ['SIGTERM', 'SIGINT']);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
    test(`${signal} stops jobs, drains the server, ends the pool, exits 0 (in that order)`, async () => {
        const { calls, proc, exited, exits } = harness();
        proc.emit(signal);
        assert.equal(await exited, 0);
        assert.deepEqual(calls, ['scheduler.stop', 'server.close', 'closeIdle', 'pool.end']);
        assert.deepEqual(exits, [0]);
    });
}

test('a second signal while shutting down does not run shutdown twice', async () => {
    const { calls, proc, exited } = harness();
    proc.emit('SIGTERM');
    proc.emit('SIGTERM');
    proc.emit('SIGINT');
    await exited;
    assert.equal(calls.filter(c => c === 'pool.end').length, 1);
    assert.equal(calls.filter(c => c === 'server.close').length, 1);
});

test('works without a scheduler (JOBS_ENABLED=false returns null)', async () => {
    const proc = new EventEmitter();
    const calls = [];
    const exited = new Promise(resolve => {
        installShutdownHandlers({
            server: { close: cb => cb() },
            scheduler: null,
            pool: { end: async () => { calls.push('pool.end'); } },
            log: silent, proc, exit: resolve,
        });
    });
    proc.emit('SIGTERM');
    assert.equal(await exited, 0);
    assert.deepEqual(calls, ['pool.end']);
});

test('a server.close error still exits, with code 1, and does not hang', async () => {
    const { proc, exited } = harness({ closeError: new Error('boom') });
    proc.emit('SIGTERM');
    assert.equal(await exited, 1);
});

test('a pool.end error exits with code 1', async () => {
    const { proc, exited } = harness({ endError: new Error('pool') });
    proc.emit('SIGTERM');
    assert.equal(await exited, 1);
});

test('the hard timer forces exit 1 when in-flight requests never finish', async () => {
    const { proc, exited, calls } = harness({ closeNeverFinishes: true });
    proc.emit('SIGTERM');
    assert.equal(await exited, 1);
    assert.ok(!calls.includes('pool.end'), 'pool is not ended while requests are still open');
});

test('uninstall removes the handlers', () => {
    const { proc, handlers } = harness();
    handlers.uninstall();
    for (const signal of SHUTDOWN_SIGNALS) assert.equal(proc.listenerCount(signal), 0);
});

test('a real server process exits 0 on SIGTERM and on SIGINT', { skip: process.platform === 'win32' }, async () => {
    for (const signal of ['SIGTERM', 'SIGINT']) {
        const child = spawn(process.execPath, [fileURLToPath(new URL('../src/index.js', import.meta.url))], {
            env: { ...process.env, PORT: '0', JOBS_ENABLED: 'false' },
            stdio: ['ignore', 'pipe', 'pipe'],
        });
        let out = '';
        child.stdout.on('data', d => { out += d; });
        child.stderr.on('data', d => { out += d; });
        const deadline = Date.now() + 30000;
        while (!out.includes('listening on') && Date.now() < deadline) {
            await new Promise(r => setTimeout(r, 100));
        }
        assert.ok(out.includes('listening on'), `server did not start:\n${out}`);
        const started = Date.now();
        child.kill(signal);
        const [code, sig] = await once(child, 'exit');
        assert.equal(code, 0, `${signal}: exit code ${code}, signal ${sig}\n${out}`);
        assert.ok(Date.now() - started < 5000, `${signal}: shutdown took too long`);
        assert.match(out, /\[shutdown\] .* received/);
    }
});
