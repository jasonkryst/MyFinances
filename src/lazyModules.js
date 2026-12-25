// Lazy ES-module loader (issue #278).
//
// app.js previously imported every feature module statically, so the whole
// module graph — including pages most sessions never visit (Retirement,
// Reconciliation, several Reports sub-tabs, the Strategy page's Calendar
// sub-tab) — was fetched and evaluated before DOMContentLoaded fired. This
// module provides one small, DOM-free cache keyed by a stable module name,
// wrapping native ES module dynamic import() (the no-build-step
// architecture's only available code-splitting mechanism — no bundler, no
// "magic comment" syntax needed or used).
//
// Caching contract:
//   - A module is fetched at most once. Concurrent or repeated calls for the
//     same key reuse the same in-flight/resolved promise.
//   - A failed import() (e.g. a network error) is NOT cached — the cache
//     entry is removed on rejection, so a later retry (user navigates away
//     and back) issues a fresh import() instead of being stuck forever on a
//     rejected promise.
//
// See docs/superpowers/specs/2026-10-25-dynamic-import-code-splitting-design.md
// for the full design, including which modules were deliberately kept
// static (reportsNetWorth.js, forecast.js, spending.js, and the ui.js /
// postgresSync.js / people.js circular-import cycle).

import { ensurePageStrings } from './i18n.js';

const _cache = new Map();    // key -> in-flight/resolved Promise<module namespace>
const _resolved = new Map(); // key -> resolved module namespace, once settled

/**
 * Generic cache-once-per-key wrapper around a caller-supplied importFn().
 * Exported (rather than kept private) so the caching/retry contract can be
 * unit-tested with a fake importFn — exercising a real import() of an
 * ES-module-syntax source file from Jest's CommonJS test environment isn't
 * viable (Node's native dynamic import() bypasses babel-jest's transform),
 * so tests/unit/lazyModules.test.js verifies this function directly rather
 * than loadRetirementModule()/etc.
 */
export function loadOnce(key, importFn) {
    if (!_cache.has(key)) {
        const promise = importFn()
            .then((mod) => {
                _resolved.set(key, mod);
                return mod;
            })
            .catch((err) => {
                _cache.delete(key);
                throw err;
            });
        _cache.set(key, promise);
    }
    return _cache.get(key);
}

// A lazily loaded app module, ready only once its English strings are too
// (#962: they are in locales/enPages.js, off the first page).
function loadModule(key, importFn) {
    return loadOnce(key, () => Promise.all([importFn(), ensurePageStrings()]).then(([mod]) => mod));
}

/**
 * Synchronously read an already-resolved lazy module's namespace, or null if
 * it hasn't finished loading yet. Used by "secondary" wrapper methods that
 * are only ever reachable from DOM the module's own entry-point render
 * already produced (so by the time they can run, the module is guaranteed
 * loaded) — avoiding the correctness hazard of making every wrapper async.
 */
export function getResolvedModule(key) {
    return _resolved.get(key) || null;
}

// First-paint split (#713). Health, the landing page, needs about 40 modules;
// everything else app.js and ui.js call (page renderers, forms, modals, the
// notifications bell, live refresh) lives behind appFeatures.js, one dynamic
// import that boot starts right after the landing page paints. Until it
// resolves, getAppFeatures() returns a stand-in whose functions wait for the
// load and then run (their results arrive as a promise), so a click in that
// short window still works instead of throwing.
export function loadAppFeatures() {
    return loadModule('appFeatures', () => import('./appFeatures.js'));
}

const _pendingFeatures = new Proxy({}, {
    get: (_target, name) => (...args) => loadAppFeatures().then((mod) => mod[name](...args))
});

/** The appFeatures.js namespace once loaded, else the waiting stand-in. */
export function getAppFeatures() {
    return getResolvedModule('appFeatures') || _pendingFeatures;
}

/** A function export of appFeatures.js, callable before and after it loads. */
export function lazyFeature(name) {
    return (...args) => getAppFeatures()[name](...args);
}

export function loadRetirementModule() {
    return loadModule('retirement', () => import('./retirement.js'));
}

export function loadReconciliationModule() {
    return loadModule('reconciliation', () => import('./reconciliation.js'));
}

// What's New (#881): the release highlights, loaded when the window opens.
export function loadWhatsNewModule() {
    return loadModule('whatsNew', () => import('./whatsNew.js'));
}

export function loadTransfersModule() {
    return loadModule('transfers', () => import('./transfers.js'));
}

// Manual one-off transactions (#584): the Add/Edit modal, loaded on first use.
export function loadManualTransactionsModule() {
    return loadModule('manualTransactions', () => import('./manualTransactions.js'));
}

// Bank CSV import (#269): the import window, loaded on first use.
export function loadBankImportModule() {
    return loadModule('bankImport', () => import('./bankImport.js'));
}

// Health's budget thresholds dialog (#965): loaded on first use.
export function loadHealthThresholdsModule() {
    return loadModule('healthThresholds', () => import('./healthThresholds.js'));
}

// Confirm and choice dialogs (#965): ui.js loads them on first use.
export function loadDialogsModule() {
    return loadModule('dialogs', () => import('./dialogs.js'));
}

// The command palette (#965): the toolbar button and Ctrl/Cmd+K load it on
// first use, and boot warms it alongside the feature modules.
export function loadCommandPaletteModule() {
    return loadModule('commandPalette', () => import('./commandPalette.js'));
}

// Two-factor sign-in, second step of the sign-in gate (#682): loaded only for an
// account that has it on.
export function loadLoginGateTotpModule() {
    return loadModule('loginGateTotp', () => import('./loginGateTotp.js'));
}

// Two-factor sign-in panel (#682): loaded the first time the Security page opens.
export function loadTwoFactorSettingsModule() {
    return loadModule('twoFactorSettings', () => import('./twoFactorSettings.js'));
}

// Notifications page (#643): reached only from the bell's "View all" and the
// command palette, so it loads on first visit.
export function loadNotificationsPageModule() {
    return loadModule('notificationsPage', () => import('./notificationsPage.js'));
}

// Settings > Change history (#580): loaded the first time the page opens.
// #932: the tag manager on Settings > Advanced.
export function loadTagManagerModule() {
    return loadModule('tagManager', () => import('./tagManager.js'));
}

// #929: retirement income stream arithmetic. Health loads it only when there
// are streams, then redraws (the first page is at its module cap).
export function loadRetirementIncomeCore() {
    return loadModule('retirementIncomeCore', () => import('./retirementIncomeCore.js'));
}

export function loadChangeHistoryModule() {
    return loadModule('changeHistory', () => import('./changeHistory.js'));
}

export function loadStrategyCalendarModule() {
    return loadModule('strategyCalendar', () => import('./strategyCalendar.js'));
}

/**
 * The five Reports sub-tab modules (calendar, money-flow sankey, cash flow,
 * variance, summary) are loaded together as one unit — they're all reached
 * exclusively through reports.js's single renderReportsPage() dispatcher,
 * and reportsSummary.js/reportsMoneyFlowSankey.js already statically
 * cross-import reportsNetWorth.js/reportsCashFlow.js respectively, so
 * splitting them into separate cache entries would add bookkeeping with no
 * benefit (native ESM module-map memoization means no duplicate fetch
 * either way).
 */
export function loadReportsSubModules() {
    return loadModule('reportsSubModules', () => Promise.all([
        import('./reportsCalendar.js'),
        import('./reportsMoneyFlowSankey.js'),
        import('./reportsCashFlow.js'),
        import('./reportsVariance.js'),
        import('./reportsSummary.js'),
        import('./reportsYearReview.js'),
        import('./reportsMonthReview.js')
    ]).then(([calendar, sankey, cashFlow, variance, summary, yearReview, monthReview]) => ({
        calendar, sankey, cashFlow, variance, summary, yearReview, monthReview
    })));
}

// Chart.js (#881), from the CDN the first time a chart is drawn.
export function loadChartLibrary() {
    return loadOnce('chart', () => new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = 'https://cdn.jsdelivr.net/npm/chart.js@4.4.3/dist/chart.umd.min.js';
        script.integrity = 'sha384-JUh163oCRItcbPme8pYnROHQMC6fNKTBWtRG3I3I0erJkzNgL7uxKlNwcrcFKeqF';
        script.crossOrigin = 'anonymous';
        script.onload = resolve;
        script.onerror = () => { script.remove(); reject(new Error('Chart.js could not be loaded')); };
        document.head.appendChild(script);
    }));
}

/**
 * Puts a stand-in at window.Chart, so drawing code can say `new Chart(...)` as
 * usual. The first one loads the library, which replaces the stand-in; charts made
 * before that are drawn when it arrives, unless they were destroyed or their
 * canvas has left the page. `win` and `load` are parameters for the unit tests.
 */
export function installLazyChart(win = window, load = loadChartLibrary) {
    win.Chart = class LazyChart {
        constructor(item, config) {
            this.data = config.data;
            this.options = config.options;
            loadOnce('chartReady', () => load().then(() => {
                // Chart.js animates on canvas, which the reduced-motion CSS cannot reach.
                if (!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
                win.Chart.defaults.animation = false;
                win.Chart.defaults.transitions.active.animation.duration = 0;
            }).catch((err) => { console.error(err); throw err; })).then(() => {
                if (!this._destroyed && (item.canvas || item).isConnected) this._chart = new win.Chart(item, config);
            }, () => {}); // logged above; the chart's data table is still there
        }
        // Before the library arrives there is nothing to redraw: it will read the same config.
        update(mode) { this._chart?.update(mode); }
        destroy() {
            this._destroyed = true;
            this._chart?.destroy();
            this._chart = null;
        }
    };
}

/** Test-only: clears both caches so Jest can exercise the caching/retry contract in isolation. */
export function _resetLazyModuleCacheForTests() {
    _cache.clear();
    _resolved.clear();
}

/**
 * Turn on styles-pages.css: every page but Health, and the dialogs (#881). The link
 * in index.html is `disabled`, so the browser downloads it only now, and its place
 * there keeps the cascade order. Gives up waiting after 10 s: an unstyled page is
 * better than none. A failed download is retried by the next call.
 */
export function loadPageStyles() {
    return loadOnce('pageStyles', () => new Promise((resolve, reject) => {
        const link = document.getElementById('pageStyles');
        if (!link || link.sheet) { resolve(); return; }
        const timer = setTimeout(resolve, 10000);
        link.onload = () => { clearTimeout(timer); resolve(); };
        link.onerror = () => {
            clearTimeout(timer);
            link.disabled = true;
            reject(new Error('styles-pages.css did not load'));
        };
        link.disabled = false;
    }));
}
