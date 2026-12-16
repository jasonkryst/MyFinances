#!/usr/bin/env python3
"""
Offline app-shell test (GitHub issue #75).

sw.js precaches the app shell on first visit so the app can load with zero
network connectivity afterward -- this is the core "offline" promise of a
PWA. Playwright's BrowserContext.set_offline() simulates a fully disconnected
network at the browser level (distinct from just a slow/flaky connection).

Since v7.0.0 the data lives only on the server, so offline the cached shell
shows the "Can't reach your server" gate rather than any data.
"""

import time

import pytest

from tests.conftest import (
    BASE_URL, ensure_session, open_debt_form, seed_state, submit_debt_form, wait_for_api, wait_for_app_ready,
)


def _wait_for_active_service_worker(page, timeout_ms=15000):
    """Polls via page.evaluate (which correctly awaits async functions) rather than
    page.wait_for_function -- in this Playwright version, wait_for_function resolves as soon as
    a predicate returns a (truthy) Promise object, without awaiting what it resolves to, which
    would make an "is it active yet" check here pass immediately regardless of real SW state."""
    deadline = time.monotonic() + timeout_ms / 1000
    while time.monotonic() < deadline:
        active = page.evaluate("""
            async () => {
                const reg = await navigator.serviceWorker.getRegistration();
                return !!(reg && reg.active);
            }
        """)
        if active:
            return True
    return False


@pytest.mark.integration
@pytest.mark.slow
def test_app_shell_loads_offline_after_first_visit(browser):
    context = browser.new_context()
    ensure_session(context)
    page = context.new_page()

    # First visit online: lets sw.js install and precache the app shell.
    page.goto(BASE_URL, wait_until="networkidle", timeout=60000)
    wait_for_app_ready(page)
    assert _wait_for_active_service_worker(page), "Expected an active service worker after the first online visit"

    context.set_offline(True)
    page.reload(wait_until="load", timeout=15000)

    assert page.is_visible('h1'), "Expected the app shell to render from cache while offline"
    assert page.title() != "", "Expected a real page title, not a browser offline-error page"

    context.set_offline(False)
    context.close()


@pytest.mark.integration
@pytest.mark.slow
def test_offline_reload_shows_unreachable_gate_then_recovers(browser):
    """v7.0.0: data lives only on the server. Offline, the SW still serves the
    shell, so the app boots far enough to show the "Can't reach your server"
    gate instead of stale or empty data. Back online, Retry loads the data.
    (Replaces the old "page navigation works offline" test: there is no
    offline data to navigate any more.)"""
    context = browser.new_context()
    ensure_session(context)
    page = context.new_page()

    page.goto(BASE_URL, wait_until="networkidle", timeout=60000)
    wait_for_app_ready(page)
    assert _wait_for_active_service_worker(page), "Expected active service worker"
    page.evaluate("""async () => {
        const { replaceForPostgres } = await import('/src/postgresImport.js');
        const { sanitizeParsedState } = await import('/src/sanitizers.js');
        await replaceForPostgres(window.app, sanitizeParsedState({
            accounts: [{ id: 1, name: 'Offline Gate Checking', type: 'Checking', balance: 500 }],
            settings: [{ key: 'reconciliationAdjustsBalance', value: false }],
        }), {});
    }""")

    context.set_offline(True)
    page.reload(wait_until="load", timeout=15000)
    wait_for_app_ready(page)

    page.wait_for_selector('#serverUnreachableGate', state='visible', timeout=10000)
    assert page.is_hidden('#loginGate'), "Offline must not be mistaken for a missing session"
    assert page.locator('#accountList .acct-card').count() == 0, "No data may render behind the gate"
    # Network-only: /api must never be answered from the SW cache.
    cached_api = page.evaluate("""async () => {
        const keys = await caches.keys();
        for (const k of keys) {
            const reqs = await (await caches.open(k)).keys();
            if (reqs.some(r => new URL(r.url).pathname.startsWith('/api/'))) return true;
        }
        return false;
    }""")
    assert not cached_api, "API responses must not be stored in Cache Storage"

    context.set_offline(False)
    page.click('#serverUnreachableRetryBtn')
    page.wait_for_selector('#serverUnreachableGate', state='hidden', timeout=15000)
    page.click('button[data-page="accounts"]')
    page.wait_for_selector('#accountList >> text=Offline Gate Checking', timeout=10000)

    context.close()


@pytest.mark.integration
@pytest.mark.slow
def test_chartjs_renders_from_sw_cache_offline(browser):
    """Chart.js (loaded from CDN) is cached by the SW's staleWhileRevalidate handler
    on first fetch. Going offline after the first visit must still serve the script
    from that cache, so window.Chart is defined while the unreachable gate is up
    (and charts can render as soon as the server is back)."""
    context = browser.new_context()
    ensure_session(context)
    page = context.new_page()

    # Online first visit, so the Chart.js CDN script is fetched and cached by the
    # SW's staleWhileRevalidate handler.
    page.goto(BASE_URL, wait_until="networkidle", timeout=60000)
    wait_for_app_ready(page)
    assert _wait_for_active_service_worker(page), "Expected active service worker"
    # A second online load goes through the now-active SW, which caches the CDN
    # response when the first chart is drawn (#881).
    page.reload(wait_until="networkidle", timeout=30000)
    wait_for_app_ready(page)
    draw = "() => { new Chart(document.body.appendChild(document.createElement('canvas')), { type: 'bar', data: { datasets: [] } }); }"
    page.evaluate(draw)
    page.wait_for_function("() => !!window.Chart.defaults")
    page.wait_for_load_state("networkidle")

    context.set_offline(True)
    page.reload(wait_until="load", timeout=15000)
    wait_for_app_ready(page)
    page.wait_for_selector('#serverUnreachableGate', state='visible', timeout=10000)

    # The real library (the stand-in has no defaults) can only come from the SW cache.
    page.evaluate(draw)
    page.wait_for_function("() => !!window.Chart.defaults", timeout=10000)

    context.set_offline(False)
    context.close()


@pytest.mark.integration
@pytest.mark.slow
def test_first_ever_visit_offline_does_not_load(browser):
    """Documents a known/expected limitation: a browser context that has *never* visited the app
    online has nothing precached yet, so going offline before the very first successful load
    correctly fails to render the app -- this isn't a bug, it's the inherent boundary of
    cache-based offline support."""
    context = browser.new_context()
    page = context.new_page()
    context.set_offline(True)

    navigation_failed = False
    try:
        page.goto(BASE_URL, wait_until="load", timeout=10000)
    except Exception:
        navigation_failed = True

    if not navigation_failed:
        # Some browsers render a local offline-error page instead of raising; either signal is acceptable.
        assert 'MyFinances' not in (page.title() or '')

    context.close()


# --- In-session offline behaviour (issue #344) ---------------------------------
#
# The tests above reload while offline (the app boots into the unreachable gate).
# These cover a signed-in page that loses the network mid-session: pages already
# loaded keep working from memory and the precached modules, and a write fails
# visibly instead of leaving a record that exists only in the browser.

_NETWORK_NOISE = ('net::', 'ERR_INTERNET_DISCONNECTED', '[postgresSync]', 'Failed to load resource')


def _prime_service_worker(page):
    """Wait for the service worker, then reload online once so the page is controlled by it
    (a page loaded before the worker activated may not be), so offline requests hit its cache."""
    assert _wait_for_active_service_worker(page), "Expected an active service worker"
    page.reload(wait_until="networkidle", timeout=30000)
    assert page.evaluate("() => !!navigator.serviceWorker.controller"), \
        "Expected the page to be controlled by the service worker after the second online load"


def _go_offline(page):
    """Cut the network and prove it: a request to the API must now fail, so a test that passes
    offline is not passing only because the browser was still online."""
    page.context.set_offline(True)
    reachable = page.evaluate("""async () => {
        try { await fetch('/api/plan-settings', { cache: 'no-store' }); return true; }
        catch (_) { return false; }
    }""")
    assert not reachable, "Expected the network to be down after set_offline(True)"


def _unexpected_console_errors(page):
    """Console errors other than the network failures that going offline legitimately logs."""
    return [e for e in page.console_errors if not any(noise in e for noise in _NETWORK_NOISE)]


@pytest.mark.integration
@pytest.mark.slow
def test_navigating_between_pages_offline_renders_without_errors(app_page):
    """Signed in and loaded, then offline: switching pages works, including pages whose
    modules are lazy-loaded (Reports, Retirement), because the service worker precaches them."""
    page = app_page
    seed_state(page, {
        'accounts': [{'id': 1, 'name': 'Offline Nav Checking', 'type': 'Checking', 'balance': 500}],
    })
    _prime_service_worker(page)
    page.console_errors.clear()
    page.page_errors.clear()

    _go_offline(page)
    try:
        page.click('button[data-page="accounts"]')
        page.wait_for_selector('#accountList >> text=Offline Nav Checking', timeout=10000)

        page.click('button[data-page="health"]')
        page.wait_for_selector('#healthSection .health-metric-card', timeout=10000)

        # Lazy-loaded modules: imported on first visit, so this fetch must be answered by the cache.
        page.click('button[data-page="reports"]')
        page.wait_for_selector('#reportsSection .rpt-tab-btn', state='visible', timeout=10000)
        page.click('button[data-page="retirement"]')
        page.wait_for_function(
            "() => document.getElementById('retirementSection')?.children.length > 0", timeout=10000)

        page.click('button[data-page="accounts"]')
        page.wait_for_selector('#accountList >> text=Offline Nav Checking', timeout=10000)

        assert page.is_hidden('#serverUnreachableGate'), \
            "Navigating inside a loaded session must not raise the unreachable gate"
        assert page.page_errors == [], f"Uncaught errors while navigating offline: {page.page_errors}"
        assert _unexpected_console_errors(page) == [], \
            f"Console errors while navigating offline: {_unexpected_console_errors(page)}"
    finally:
        page.context.set_offline(False)


@pytest.mark.integration
@pytest.mark.slow
def test_offline_reload_throws_no_uncaught_errors(app_page):
    """The cached shell boots into the unreachable gate without a blank screen or an uncaught error."""
    page = app_page
    _prime_service_worker(page)
    page.page_errors.clear()

    _go_offline(page)
    try:
        page.reload(wait_until="load", timeout=15000)
        page.wait_for_selector('#serverUnreachableGate', state='visible', timeout=10000)
        assert page.is_visible('h1'), "Expected the app shell, not a blank page"
        assert page.page_errors == [], f"Uncaught errors on an offline reload: {page.page_errors}"
    finally:
        page.context.set_offline(False)


@pytest.mark.integration
@pytest.mark.slow
def test_adding_a_debt_offline_fails_visibly_and_leaves_no_ghost_record(app_page):
    """v7.0.0: the server is the only store, so an offline add cannot save. The user must be told,
    nothing may be kept in the browser (no record in memory or on screen), the form keeps what was
    typed, and the same submit works once the network is back."""
    page = app_page
    _prime_service_worker(page)

    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    open_debt_form(page)
    page.fill('#debtName', 'Offline Debt')
    page.select_option('#debtType', 'creditCard')
    page.fill('#accountBalance', '1200')
    page.fill('#interestRate', '19.9')
    page.fill('#minimumPayment', '35')
    page.fill('#dueDate', '15')

    _go_offline(page)
    try:
        page.click('#debtFormSubmit')
        page.wait_for_function(
            "() => !document.getElementById('syncErrorBanner').classList.contains('hidden')", timeout=10000)
    finally:
        page.context.set_offline(False)

    assert page.evaluate("() => window.app.debts.length") == 0, "A failed save must not leave the debt in memory"
    assert page.locator('#debtsList .debt-card').count() == 0, "A failed save must not show a debt card"
    assert page.input_value('#debtName') == 'Offline Debt', "The form must keep what the user typed"
    assert page.evaluate(
        "() => Object.keys(localStorage).some(k => /debt/i.test(k) && /Offline Debt/.test(localStorage.getItem(k) || ''))"
    ) is False, "Financial data must never be kept in browser storage"

    # Back online, the same submit now saves.
    submit_debt_form(page)
    page.wait_for_selector('#debtsList >> text=Offline Debt', timeout=10000)
    wait_for_api(page, '/api/debts', lambda debts: any(d['name'] == 'Offline Debt' for d in debts))
