'use strict';

// Kept in sync with APP_VERSION (src/utils.js) by hand -- every version bump
// must touch this string too, or old cached assets never get evicted.
// Checked by tests/features/test_pwa.py::test_sw_cache_name_matches_app_version.
const CACHE_NAME = 'myfinances-v8.51.0'; // x-release-please-version

const CDN_URL = 'https://cdn.jsdelivr.net/npm/chart.js';

// The whole app shell -- enumerated explicitly since there's no build step
// to glob these. tests/features/test_pwa.py::test_sw_precache_list_includes_every_src_js_file
// fails CI if a new src/*.js file is added here without updating this list.
const PRECACHE_URLS = [
    '/', '/index.html', '/styles.css', '/styles-pages.css', '/styles-csp-classes.css',
    '/guide.html', '/guide.css', '/manifest.json',
    '/icons/icon-192.png', '/icons/icon-512.png', '/icons/icon-maskable-512.png', '/icons/favicon-32.png',
    '/src/accounts.js', '/src/analytics.js', '/src/app.js', '/src/bills.js', '/src/bonusAdvisor.js',
    '/src/breakEven.js', '/src/budgetRollover.js', '/src/categoryBudgets.js', '/src/charts.js', '/src/commandPalette.js', '/src/dataExport.js',
    '/src/dataTransferModal.js', '/src/debtBreakEven.js', '/src/debtCalculator.js', '/src/debtOwnership.js', '/src/ownershipSplit.js', '/src/birthMonth.js', '/src/dialogs.js', '/src/healthThresholds.js', '/src/debts.js',
    '/src/forecast.js', '/src/guideNav.js', '/src/guideTheme.js', '/src/health.js',
    '/src/homePurchase.js',
    '/src/i18n.js', '/src/income.js', '/src/ledger.js', '/src/ledgerOverrides.js',
    '/src/ledgerCleared.js', '/src/ledgerPostedDateModal.js', '/src/keyboardShortcuts.js',
    '/src/ledgerTransactions.js', '/src/lazyModules.js', '/src/reconciliation.js', '/src/recurring.js', '/src/recurringPaid.js', '/src/reports.js',
    '/src/reportsCalendar.js', '/src/reportsCashFlow.js', '/src/reportsMoneyFlowSankey.js', '/src/reportsNetWorth.js', '/src/reportsSummary.js',
    '/src/reportsVariance.js', '/src/retirement.js', '/src/retirementCalculator.js',
    '/src/sanitizers.js', '/src/savings.js', '/src/tags.js', '/src/tagManager.js', '/src/scenarioCore.js', '/src/inflation.js', '/src/retirementIncomeCore.js', '/src/retirementIncome.js', '/src/dollarsView.js', '/src/scenarios.js', '/src/attachments.js', '/src/serviceWorker.js',
    '/src/settings.js', '/src/settingsBackup.js', '/src/settingsNav.js', '/src/settingsSchema.js', '/src/settingsRemap.js', '/src/setupWizard.js', '/src/backupStatusSection.js', '/src/spending.js', '/src/storage.js',
    '/src/calendarFeed.js', '/src/calendarCore.js', '/src/calendarDetails.js',
    '/src/loginGate.js', '/src/people.js', '/src/pgMigrationModal.js', '/src/concurrency.js', '/src/ledgerKeyRemap.js', '/src/mergeDedupe.js', '/src/recordVersions.js', '/src/refreshPolicy.js', '/src/resourceDeletion.js', '/src/liveRefresh.js', '/src/planSettingsPatch.js', '/src/postgresSync.js', '/src/postgresImport.js', '/src/importCore.js', '/src/planSettingsDefaults.js',
    '/src/serverUnreachableGate.js', '/src/strategy.js', '/src/strategyCalendar.js', '/src/strategyComparison.js',
    '/src/strategyPlanCalculation.js', '/src/strategyScheduleTable.js', '/src/strategySummaryTable.js', '/src/ui.js',
    '/src/utils.js', '/src/balanceHistoryCore.js', '/src/balanceSeries.js', '/src/reconciliationExport.js', '/src/netWorthEstimate.js', '/src/notificationsCore.js', '/src/notificationsCenter.js', '/src/notificationsFilter.js', '/src/notificationsPage.js', '/src/changeHistory.js', '/src/changeHistoryCore.js', '/src/notificationSettings.js', '/src/undo.js', '/src/undoCore.js', '/src/overlayFocus.js', '/src/balanceHistory.js', '/src/balanceHistoryModal.js', '/src/statementHistory.js', '/src/historyTable.js', '/src/whatsNew.js',
    '/src/transfers.js', '/src/manualTransactions.js', '/src/manualSplits.js', '/src/spendingRuleCore.js', '/src/spendingRule.js', '/src/spendingCore.js', '/src/monthlyReviewCore.js', '/src/monthlyReviewState.js', '/src/reportsMonthReview.js', '/src/projectionCache.js', '/src/projectionCore.js', '/src/netWorthCore.js', '/src/recurringOccurrences.js', '/src/recurringCashFlow.js', '/src/appFeatures.js', '/src/ledgerStateCore.js', '/src/postedTransactions.js', '/src/postedBackfill.js', '/src/postedAutoPost.js', '/src/bankCsvCore.js', '/src/bankMatchCore.js', '/src/bankImportPlan.js', '/src/bankImport.js', '/src/qrCode.js', '/src/qrSvg.js', '/src/twoFactorSettings.js', '/src/loginGateTotp.js', '/src/postedSync.js','/src/ledgerEffectiveDate.js', '/src/recordNavigation.js','/src/ledgerSearch.js', '/src/saveStatus.js', '/src/saveStatusChip.js', '/src/weekendRule.js', '/src/amountSchedule.js', '/src/incomeArchive.js', '/src/payHistory.js', '/src/payHistoryChart.js', '/src/sinkingFundSchedule.js', '/src/amountChangeUi.js', '/src/yearReviewCore.js', '/src/subscriptionReviewCore.js', '/src/subscriptionReview.js', '/src/assets.js', '/src/reportsYearReview.js', '/src/weekendRuleUi.js', '/src/promoApr.js', '/src/retirementLoan.js', '/src/debtPayoffSchedule.js', '/src/committedPlan.js', '/src/debtFreeDate.js', '/src/summaryCore.js', '/src/committedPlanCard.js', '/src/loanEngineInput.js', '/src/retirementLoanForm.js', '/src/debtPromo.js', '/src/debtPaymentMethod.js', '/src/debtStatementDay.js', '/src/planHistoryCompare.js', '/src/passwordPolicy.js', '/src/passwordUi.js', '/src/securitySettings.js', '/src/activeSessions.js', '/src/apiTokens.js', '/src/pagination.js', '/src/paginationUi.js', '/src/paletteSearch.js', '/src/router.js',
    '/src/locales/en.js', '/src/locales/enPages.js', '/src/locales/es.js', '/src/locales/pl.js',
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            // cache: 'reload' bypasses the HTTP cache so a release never
            // precaches a stale copy of an unchanged filename (the entries are
            // now served cache-first, #524).
            .then((cache) => cache.addAll(PRECACHE_URLS.map((url) => new Request(url, { cache: 'reload' }))))
            .catch((err) => console.error('[sw] precache failed', err))
    );
});

self.addEventListener('activate', (event) => {
    // Deliberately no skipWaiting()/clients.claim() here -- a new version
    // installs and waits; src/serviceWorker.js prompts the user to reload
    // instead of silently swapping assets under an open session.
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(
                keys
                    .filter((key) => key.startsWith('myfinances-v') && key !== CACHE_NAME)
                    .map((key) => caches.delete(key))
            )
        )
    );
});

self.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
        self.skipWaiting();
    }
});

async function networkFirst(request) {
    let response;
    try {
        response = await fetch(request);
    } catch (err) {
        try {
            const cache = await caches.open(CACHE_NAME);
            const cached = await cache.match(request);
            if (cached) return cached;
            // A deep link (/liabilities/expenses, #730) is not a cache entry
            // of its own: offline, answer the navigation with the cached shell.
            if (request.mode === 'navigate') {
                const shell = await cache.match('/index.html');
                if (shell) return shell;
            }
        } catch (cacheErr) {
            // Storage can be unavailable in private browsing; preserve the
            // original network error rather than making cache access required.
        }
        throw err;
    }

    try {
        // Honour Cache-Control: no-store from the server — don't persist
        // sensitive responses (e.g. /calendar.ics) in the SW cache. Never
        // store a URL with a query string either (#916): a password-reset link
        // (/?reset_token=...) would otherwise sit in Cache Storage as a key.
        // No app asset uses one, and offline navigations fall back to the
        // cached /index.html above.
        if (!new URL(request.url).search && !response.headers.get('cache-control')?.includes('no-store')) {
            const cache = await caches.open(CACHE_NAME);
            await cache.put(request, response.clone());
        }
    } catch (err) {
        // A failed cache write must not prevent an online response from loading.
    }
    return response;
}

// Precached static assets are served cache-first (#524): CACHE_NAME changes
// every release, so the versioned cache is always the right copy for the
// running release and a warm load makes no request for them. A miss (precache
// failed, or an asset not in the list) falls through to networkFirst, which
// also stores it. The document stays network-first so a new release is seen.
async function cacheFirst(request) {
    try {
        const cache = await caches.open(CACHE_NAME);
        const cached = await cache.match(request);
        if (cached) return cached;
    } catch (err) {
        // Storage unavailable: fall through to the network.
    }
    return networkFirst(request);
}

const CACHE_FIRST_PATHS = new Set(
    PRECACHE_URLS.filter((url) => url !== '/' && url !== '/index.html')
);

function isCacheFirstRequest(request, pathname) {
    // Documents (navigations, including /guide.html) and the entry points
    // always revalidate; only subresources in the precache list qualify.
    return request.mode !== 'navigate' && CACHE_FIRST_PATHS.has(pathname);
}

async function staleWhileRevalidate(request) {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(request);
    const fetchPromise = fetch(request).then((response) => {
        cache.put(request, response.clone()).catch(() => {});
        return response;
    }).catch(() => cached);
    return cached || fetchPromise;
}

function isNetworkOnlyPath(pathname) {
    return pathname.startsWith('/api/') || pathname.startsWith('/auth/') || pathname === '/calendar.ics';
}

self.addEventListener('fetch', (event) => {
    const { request } = event;
    if (request.method !== 'GET') return;

    if (request.url.startsWith(CDN_URL)) {
        event.respondWith(staleWhileRevalidate(request));
    } else if (new URL(request.url).origin === self.location.origin) {
        // Server data and auth are network-only (v7.0.0): never answer them
        // from the cache. A cached /api response offline would hide the
        // "Can't reach your server" gate behind stale data, and financial
        // data must not sit in Cache Storage.
        const { pathname } = new URL(request.url);
        if (isNetworkOnlyPath(pathname)) return;
        if (isCacheFirstRequest(request, pathname)) {
            event.respondWith(cacheFirst(request));
            return;
        }
        // The document and anything not precached: prefer the network while
        // online so an active older worker cannot keep serving a stale
        // release; fall back to the cache only when offline.
        event.respondWith(networkFirst(request));
    }
});

