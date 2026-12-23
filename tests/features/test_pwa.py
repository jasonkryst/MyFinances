#!/usr/bin/env python3
"""
PWA (installability + offline) tests for GitHub issue #75.

Covers manifest.json validity, the index.html tags that reference it, the
service worker's precache list staying in sync with the real src/ directory
and APP_VERSION, and that the service worker actually registers in a real
browser (with a negative case for browsers that don't support it at all).
Deploy-config checks (Dockerfile/nginx) live in tests/security/test_static_scan.py
alongside the other Docker/nginx-adjacent checks; offline behavior lives in
tests/integration/test_pwa_offline.py; the update banner lives in
tests/ui/test_pwa_update_banner.py.
"""

import json
import os
import re
import time

import pytest

from tests.conftest import assert_no_errors, wait_for_app_ready

PROJECT_ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))


@pytest.fixture
def manifest_json():
    path = os.path.join(PROJECT_ROOT, 'manifest.json')
    with open(path, 'r', encoding='utf-8') as f:
        return json.load(f)


@pytest.fixture
def index_html_content():
    path = os.path.join(PROJECT_ROOT, 'index.html')
    with open(path, 'r', encoding='utf-8') as f:
        return f.read()


# --- manifest.json + index.html wiring ---

REQUIRED_MANIFEST_FIELDS = [
    'name', 'short_name', 'start_url', 'scope', 'display',
    'background_color', 'theme_color', 'icons',
    'id', 'categories',
]

@pytest.mark.feature
def test_manifest_has_required_fields(manifest_json):
    for field in REQUIRED_MANIFEST_FIELDS:
        assert field in manifest_json, f"manifest.json is missing required field '{field}'"
    assert len(manifest_json['icons']) >= 2, "manifest.json should declare at least two icon sizes"


@pytest.mark.feature
def test_manifest_icons_resolve_to_committed_files(manifest_json):
    for icon in manifest_json['icons']:
        icon_path = os.path.join(PROJECT_ROOT, icon['src'])
        assert os.path.isfile(icon_path), f"manifest.json references '{icon['src']}' but that file doesn't exist"


@pytest.mark.feature
def test_index_html_links_manifest_and_icons(index_html_content):
    assert '<link rel="manifest" href="manifest.json">' in index_html_content
    assert 'rel="icon"' in index_html_content
    assert 'rel="apple-touch-icon"' in index_html_content
    assert 'name="theme-color"' in index_html_content


@pytest.mark.feature
def test_required_field_check_catches_incomplete_manifest():
    """The required-field check must flag manifests missing any required field."""
    broken_manifest = {
        'name': 'X', 'short_name': 'X', 'start_url': '/', 'scope': '/',
        'display': 'standalone', 'background_color': '#fff', 'theme_color': '#fff',
    }
    missing = [f for f in REQUIRED_MANIFEST_FIELDS if f not in broken_manifest]
    assert set(missing) == {'icons', 'id', 'categories'}


@pytest.mark.feature
def test_manifest_shortcuts_structure(manifest_json):
    """shortcuts must be present with at least one entry containing name and url."""
    shortcuts = manifest_json.get('shortcuts', [])
    assert len(shortcuts) >= 1, "manifest.json should declare at least one shortcut"
    for s in shortcuts:
        assert 'name' in s, f"shortcut missing 'name': {s}"
        assert 'url' in s, f"shortcut missing 'url': {s}"


def _router_addresses():
    """Every address `buildPath` in src/router.js can produce (no ?settings),
    read from its route tables: '/', '/plan/strategy', '/ledger', '/reports/calendar' ..."""
    with open(os.path.join(PROJECT_ROOT, 'src', 'router.js'), 'r', encoding='utf-8') as f:
        src = f.read()
    pages_src = re.search(r"ROUTE_PAGES = \[(.*?)\]", src, re.S).group(1)
    pages = re.findall(r"'([a-z]+)'", pages_src)
    tabs_src = re.search(r"ROUTE_SUB_TABS = \{(.*?)\};", src, re.S).group(1)
    sub_tabs = {m.group(1): re.findall(r"'([a-z]+)'", m.group(2))
                for m in re.finditer(r"(\w+): \[(.*?)\]", tabs_src, re.S)}
    segment = {p: p for p in pages}
    # Overrides come from the route table's own SEGMENT_BY_PAGE.<page> = '<segment>' lines.
    segment.update(re.findall(r"SEGMENT_BY_PAGE\.(\w+) = '([^']*)'", src))
    addresses = set()
    for page in pages:
        addresses.add('/' + segment[page])
        for tab in sub_tabs.get(page, []):
            addresses.add(f'/{segment[page]}/{tab}')
    return addresses


@pytest.mark.feature
def test_manifest_shortcut_urls_use_known_page_names(manifest_json):
    """Each shortcut is exactly an address the router's `buildPath` can produce
    (#730): Health is `/`, Plan is `/plan/strategy`, Reports is `/reports/calendar`..."""
    from urllib.parse import urlparse
    addresses = _router_addresses()
    assert {'/', '/plan/strategy', '/ledger', '/reports/calendar'} <= addresses, sorted(addresses)
    for shortcut in manifest_json.get('shortcuts', []):
        url = shortcut.get('url', '')
        parsed = urlparse(url)
        assert not parsed.query, f"shortcut '{shortcut.get('name')}' uses a query, not a path address: {url!r}"
        assert parsed.path in addresses, (
            f"shortcut '{shortcut.get('name')}' url {url!r} is not an address the router builds: "
            f"{sorted(addresses)}"
        )


# --- sw.js precache list + versioning ---

@pytest.fixture
def sw_js_content():
    path = os.path.join(PROJECT_ROOT, 'sw.js')
    with open(path, 'r', encoding='utf-8') as f:
        return f.read()


@pytest.fixture
def app_version():
    utils_path = os.path.join(PROJECT_ROOT, 'src', 'utils.js')
    with open(utils_path, 'r', encoding='utf-8') as f:
        content = f.read()
    match = re.search(r"""export const APP_VERSION = ['"](\d+\.\d+\.\d+)['"]""", content)
    return match.group(1) if match else None


def _list_src_js_files():
    src_dir = os.path.join(PROJECT_ROOT, 'src')
    files = []
    for root, _dirs, filenames in os.walk(src_dir):
        for name in filenames:
            if name.endswith('.js'):
                rel = os.path.relpath(os.path.join(root, name), PROJECT_ROOT).replace(os.sep, '/')
                files.append('/' + rel)
    return sorted(files)


@pytest.mark.feature
def test_sw_precache_list_includes_every_src_js_file(sw_js_content):
    """Every real src/*.js file (including src/locales/*.js) must be in sw.js's PRECACHE_URLS, or that
    module 404s when the app is loaded fully offline after a first visit."""
    missing = [f for f in _list_src_js_files() if f not in sw_js_content]
    assert missing == [], f"sw.js PRECACHE_URLS is missing: {missing}"


@pytest.mark.feature
def test_sw_cache_name_matches_app_version(sw_js_content, app_version):
    assert app_version is not None, "Could not read APP_VERSION from src/utils.js"
    assert f"myfinances-v{app_version}" in sw_js_content, (
        f"sw.js's CACHE_NAME does not contain the current APP_VERSION ('{app_version}'). "
        f"Bump CACHE_NAME in sw.js alongside every APP_VERSION change, or stale assets will never be evicted."
    )


@pytest.mark.feature
def test_precache_completeness_check_catches_missing_file():
    """The same completeness check must flag a real-looking gap, not just pass anything."""
    fake_sw_content = "const PRECACHE_URLS = ['/index.html', '/src/app.js'];"
    real_files = ['/src/app.js', '/src/utils.js']
    missing = [f for f in real_files if f not in fake_sw_content]
    assert missing == ['/src/utils.js']


def _uses_network_first_for_same_origin_app_shell(sw_content):
    """Return whether same-origin app-shell requests use network-first handling."""
    return (
        'async function networkFirst(request)' in sw_content
        and 'event.respondWith(networkFirst(request));' in sw_content
    )


@pytest.mark.feature
def test_service_worker_revalidates_same_origin_app_shell_online(sw_js_content):
    """Stable app-shell filenames must prefer the network, with cache fallback only offline."""
    assert _uses_network_first_for_same_origin_app_shell(sw_js_content)
    assert 'const cached = await cache.match(request);' in sw_js_content


@pytest.mark.feature
def test_network_first_check_rejects_cache_first_only_worker():
    """A cache-first-only worker must not pass the stale-release prevention check."""
    stale_worker = (
        'async function cacheFirst(request) { return caches.match(request); }\n'
        'event.respondWith(cacheFirst(request));\n'
    )
    assert not _uses_network_first_for_same_origin_app_shell(stale_worker)


# --- service worker registration ---

def _wait_for_service_worker_registration(page, timeout_ms=10000):
    """Polls via page.evaluate (which correctly awaits async functions) rather than
    page.wait_for_function -- in this Playwright version, wait_for_function resolves as soon as
    a predicate returns a (truthy) Promise object, without awaiting what it resolves to, which
    would make a registration check here a false-positive that passes even with no registration
    at all."""
    deadline = time.monotonic() + timeout_ms / 1000
    while time.monotonic() < deadline:
        registered = page.evaluate("""
            async () => {
                const reg = await navigator.serviceWorker.getRegistration();
                return !!reg;
            }
        """)
        if registered:
            return True
    return False


@pytest.mark.feature
def test_service_worker_registers_successfully(app_page):
    page = app_page
    assert _wait_for_service_worker_registration(page), (
        "Expected navigator.serviceWorker to have a registration for this origin"
    )
    assert_no_errors(page)


@pytest.mark.feature
def test_app_loads_without_error_when_service_worker_unsupported(page):
    """Simulates an old/unsupported browser (no navigator.serviceWorker at all) and confirms the
    app still loads and functions -- PWA support must be a progressive enhancement, not a hard
    dependency."""
    from tests.conftest import BASE_URL, ensure_session
    ensure_session(page.context)
    page.add_init_script("""
        Object.defineProperty(window.navigator, 'serviceWorker', { value: undefined, configurable: true });
    """)
    page.goto(BASE_URL, wait_until="networkidle", timeout=60000)
    assert page.is_visible('h1')
    assert_no_errors(page)


# --- warm loads revalidate nothing precached (#524, #756) ---

def _wait_until_precached(page, timeout_ms=30000):
    """True once the versioned cache holds the app modules (install finished)."""
    deadline = time.monotonic() + timeout_ms / 1000
    while time.monotonic() < deadline:
        ready = page.evaluate("""
            async () => {
                const reg = await navigator.serviceWorker.getRegistration();
                if (!reg || !reg.active) return false;
                const keys = await caches.keys();
                for (const k of keys) {
                    const c = await caches.open(k);
                    if (await c.match('/src/app.js')) return true;
                }
                return false;
            }
        """)
        if ready:
            return True
        time.sleep(0.25)
    return False


@pytest.mark.feature
def test_service_worker_never_stores_a_url_with_a_query_string(app_page):
    """#916: a password-reset link (/?reset_token=...) must not end up as a Cache
    Storage key. The worker caches navigations network-first; a URL with a query
    string is answered but never stored."""
    from urllib.parse import urlparse
    page = app_page
    assert _wait_for_service_worker_registration(page)
    assert _wait_until_precached(page), "the shell was never precached"
    page.reload(wait_until="networkidle")  # the first reload lets the worker take control
    assert page.evaluate("!!navigator.serviceWorker.controller"), "page is not controlled by the worker"

    origin = '{0.scheme}://{0.netloc}'.format(urlparse(page.url))
    page.goto(f"{origin}/?reset_token={'a' * 64}", wait_until="networkidle")
    keys = page.evaluate("""
        async () => {
            const urls = [];
            for (const name of await caches.keys()) {
                const cache = await caches.open(name);
                for (const req of await cache.keys()) urls.push(req.url);
            }
            return urls;
        }
    """)
    assert keys, "the worker cached nothing at all"
    assert not [u for u in keys if '?' in u], f"query-string URLs in Cache Storage: {[u for u in keys if '?' in u]}"


@pytest.mark.feature
def test_warm_reload_serves_every_precached_module_from_the_service_worker(app_page):
    """A warm reload must not go to the network for precached subresources, so the
    ~127 modules, CSS and icons cost no conditional requests (#756). The /api
    calls stay network-only."""
    page = app_page
    assert _wait_for_service_worker_registration(page)
    assert _wait_until_precached(page), "the shell was never precached"
    page.reload(wait_until="networkidle")  # the first reload lets the worker take control
    assert page.evaluate("!!navigator.serviceWorker.controller"), "page is not controlled by the worker"

    # context.route also sees the requests the worker itself sends to the
    # network, so a module that still revalidated would be counted here.
    network = []

    def _count(route):
        network.append(route.request.url)
        route.continue_()

    page.context.route("**/*", _count)
    seen = []
    page.on("response", lambda r: seen.append((r.url, r.from_service_worker)))
    page.reload(wait_until="networkidle")
    wait_for_app_ready(page)
    page.context.unroute("**/*", _count)

    from urllib.parse import urlparse
    paths = [(urlparse(u).path, sw) for u, sw in seen]
    modules = [p for p, _ in paths if p.startswith("/src/") and p.endswith(".js")]
    assert len(modules) > 20, f"expected the app modules to load, saw {len(modules)}"
    precached = [u for u in network if urlparse(u).path.startswith("/src/")
                 or urlparse(u).path.endswith((".css", ".png"))]
    assert not precached, f"precached assets went to the network on a warm reload: {precached[:5]}"
    # Negative: server data is never answered by the worker (financial data stays out of Cache Storage).
    api = [(p, sw) for p, sw in paths if p.startswith("/api/")]
    assert api, "expected API calls on reload"
    assert not any(sw for _, sw in api), "an /api response came from the service worker"
    assert any(urlparse(u).path.startswith("/api/") for u in network), "API calls must reach the network"
