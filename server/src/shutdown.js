// Graceful shutdown (#752). Node runs as PID 1 in the container, where a
// signal with no handler is ignored, so `docker stop` waited out its grace
// period and then SIGKILLed the server: in-flight requests (a long
// POST /api/import) were cut and the pool never closed.
//
// installShutdownHandlers() registers SIGTERM/SIGINT handlers that, once:
//   1. stop the job scheduler (no new tick starts),
//   2. stop accepting connections and let in-flight requests finish
//      (server.close(); idle keep-alive sockets are closed at once),
//   3. end the database pool,
//   4. exit 0.
// A hard timer exits 1 if that takes longer than `timeoutMs`; keep it below
// the container's stop_grace_period so we exit before Docker's SIGKILL.
// A second signal while shutting down is ignored.

export const SHUTDOWN_TIMEOUT_MS = 25 * 1000;
export const SHUTDOWN_SIGNALS = ['SIGTERM', 'SIGINT'];

export function installShutdownHandlers({
    server,
    scheduler = null,
    pool,
    log = console,
    exit = code => process.exit(code),
    proc = process,
    timeoutMs = SHUTDOWN_TIMEOUT_MS,
} = {}) {
    let shuttingDown = false;

    async function shutdown(signal) {
        if (shuttingDown) return;
        shuttingDown = true;
        log.log(`[shutdown] ${signal} received, closing`);
        const hardTimer = setTimeout(() => {
            log.error(`[shutdown] not finished after ${timeoutMs} ms, forcing exit`);
            exit(1);
        }, timeoutMs);
        hardTimer.unref?.();
        let code = 0;
        try {
            scheduler?.stop();
            await new Promise((resolve, reject) => {
                server.close(err => (err ? reject(err) : resolve()));
                server.closeIdleConnections?.();
            });
            await pool.end();
        } catch (err) {
            log.error('[shutdown] error while closing:', err);
            code = 1;
        }
        clearTimeout(hardTimer);
        exit(code);
    }

    const handlers = SHUTDOWN_SIGNALS.map(signal => {
        const handler = () => shutdown(signal);
        proc.on(signal, handler);
        return [signal, handler];
    });

    return {
        shutdown,
        uninstall() {
            for (const [signal, handler] of handlers) proc.off(signal, handler);
        },
    };
}
