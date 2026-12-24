#!/usr/bin/env python3
"""
Shared pytest fixtures and configuration for MyFinances test suite.
Provides common browser setup, test data, and utility functions.
"""

import asyncio
import json
import os
import urllib.error
import urllib.request
from urllib.parse import urlsplit
from datetime import date

import pytest
from playwright.sync_api import sync_playwright, Browser, Page
from playwright.async_api import async_playwright

from tests import harness_support

# Configuration — override with TEST_BASE_URL env var when Docker occupies port 32900.
BASE_URL = os.environ.get("TEST_BASE_URL", "http://localhost:32900/")
HEADLESS = True


def current_month_iso(day=1):
    """ISO date string for `day` in the real current calendar month.

    Report rendering (e.g. renderReportsSpending) derives "this month" from
    the browser's live `new Date()`, not from seeded fixture data. Tests that
    hardcode a fixed year-month (e.g. '2026-06-01') for data meant to land in
    "this month" silently start failing once the wall clock passes that month.
    Use this helper instead for any seed data that must fall in the current
    report month.
    """
    today = date.today()
    return f"{today.year:04d}-{today.month:02d}-{day:02d}"


# Sync fixtures
class _SharedSyncBrowser:
    """One Chromium shared by consecutive sync tests (#550).

    Launching Chromium per test cost about 0.7 s each; a new context costs about
    0.07 s and is just as isolated (cookies, storage, service workers, cache).
    The sync Playwright driver keeps an event loop running in this thread, which
    pytest-asyncio cannot run beside, so it is stopped before any async test
    (pytest_runtest_setup below) and relaunched by the next sync test.
    """

    def __init__(self):
        self._playwright = None
        self._browser = None

    def get(self) -> Browser:
        if self._browser is None or not self._browser.is_connected():
            self.stop()
            self._playwright = sync_playwright().start()
            self._browser = self._playwright.chromium.launch(headless=HEADLESS)
        return self._browser

    def stop(self):
        try:
            if self._browser is not None and self._browser.is_connected():
                self._browser.close()
        finally:
            self._browser = None
            if self._playwright is not None:
                self._playwright.stop()
                self._playwright = None


_SYNC_BROWSER = _SharedSyncBrowser()


def _is_async_test(item) -> bool:
    import inspect
    fn = getattr(item, "obj", None)
    return inspect.iscoroutinefunction(fn) or item.get_closest_marker("asyncio") is not None


def pytest_runtest_setup(item):
    if _is_async_test(item):
        _SYNC_BROWSER.stop()


def pytest_sessionfinish(session, exitstatus):
    _SYNC_BROWSER.stop()


@pytest.fixture
def browser() -> Browser:
    """The shared Chromium (see _SharedSyncBrowser). Tests that take `browser`
    directly must create and close their own context and never close the browser."""
    return _SYNC_BROWSER.get()


def _attach_error_hooks(page):
    """Track console errors and page errors and auto-accept dialogs."""
    page.console_errors = []
    page.page_errors = []

    def on_console(msg):
        if msg.type == "error":
            text = msg.text or ""
            if "favicon" not in text.lower():
                page.console_errors.append(text)

    page.api_failures = []

    def on_response(response):
        # Failed /api and /auth calls, for the failure report (describe_page_state).
        try:
            path = urlsplit(response.url).path
            if response.status >= 400 and (path.startswith("/api/") or path.startswith("/auth/")):
                page.api_failures.append(f"{response.request.method} {path} -> {response.status}")
        except Exception:  # never let bookkeeping break a test
            pass

    page.on("console", on_console)
    page.on("pageerror", lambda e: page.page_errors.append(str(e)))
    page.on("response", on_response)
    page.on("dialog", lambda d: d.accept())


_PAGE_STATE_JS = """() => {
    const shown = el => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    const dialogs = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], .modal-overlay')]
        .filter(shown).map(el => el.id || el.className || el.tagName.toLowerCase());
    const errors = [...document.querySelectorAll('.field-error')]
        .filter(el => shown(el) && el.textContent.trim())
        .map(el => `${el.id || '(no id)'}: ${el.textContent.trim().slice(0, 160)}`);
    const active = document.activeElement;
    return { dialogs: [...new Set(dialogs)], errors: [...new Set(errors)],
             focus: active && active !== document.body ? (active.id || active.tagName.toLowerCase()) : 'body' };
}"""


def describe_page_state(page) -> str:
    """What a page looked like, for a failing test's report (CI keeps no screenshot)."""
    def listed(items):
        return "; ".join(items[-10:]) if items else "none"
    if page.is_closed():
        return "page closed"
    lines = [f"URL: {page.url}"]
    try:
        state = page.evaluate(_PAGE_STATE_JS)
        lines += [f"Open dialogs: {listed(state['dialogs'])}",
                  f"Field errors: {listed(state['errors'])}",
                  f"Focus: {state['focus']}"]
    except Exception as e:  # mid-navigation, crashed page
        lines.append(f"DOM unavailable: {e}")
    lines += [f"Console errors: {listed(getattr(page, 'console_errors', []))}",
              f"Page errors: {listed(getattr(page, 'page_errors', []))}",
              f"Failed requests: {listed(getattr(page, 'api_failures', []))}"]
    return "\n".join(lines)


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    """A failing browser test reports the page's state beside its traceback."""
    outcome = yield
    report = outcome.get_result()
    if report.when != "call" or not report.failed:
        return
    funcargs = getattr(item, "funcargs", {}) or {}
    page = next((funcargs[n] for n in ("app_page", "app_page_no_sw", "page") if isinstance(funcargs.get(n), Page)), None)
    if page is None:
        return
    try:
        report.sections.append(("page state", describe_page_state(page)))
    except Exception as e:
        report.sections.append(("page state", f"unavailable: {e}"))


@pytest.fixture
def page(browser) -> Page:
    """A fresh page in its own browser context for each test."""
    page = browser.new_page()
    
    _attach_error_hooks(page)

    yield page
    page.close()


# ---------------------------------------------------------------------------
# Real-stack harness (v7.0.0): the app has no local storage mode, so every
# browser test runs against the real nginx + Node + Postgres stack, signed in as
# the single test user. `app_page` wipes server data, so NEVER point tests at a
# deployment holding real data.
# ---------------------------------------------------------------------------
TEST_EMAIL = os.environ.get("TEST_EMAIL") or os.environ.get("POSTGRES_TEST_EMAIL", "testuser@example.com")
TEST_PASSWORD = os.environ.get("TEST_PASSWORD") or os.environ.get(
    "POSTGRES_TEST_PASSWORD", "ci-Test-Passphrase-2026!"
)

_API_ROOT = BASE_URL.rstrip("/")
_SESSION_COOKIES: dict = {}  # name -> value; module-level so every fixture shares one login


def _http_json(method, path, body=None, cookies=None):
    """Tiny urllib client. Returns (status, parsed_json_or_None, response_headers)."""
    headers = {"Content-Type": "application/json"}
    if cookies:
        headers["Cookie"] = "; ".join(f"{k}={v}" for k, v in cookies.items())
        if method not in ("GET", "HEAD") and cookies.get("csrf"):
            headers["X-CSRF-Token"] = cookies["csrf"]
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(_API_ROOT + path, data=data, method=method, headers=headers)
    try:
        resp = urllib.request.urlopen(req, timeout=30)
        status = resp.status
    except urllib.error.HTTPError as e:
        resp = e
        status = e.code
    raw = resp.read()
    try:
        parsed = json.loads(raw) if raw else None
    except ValueError:
        parsed = None
    return status, parsed, resp.headers


def _cookies_from(headers):
    out = {}
    for line in headers.get_all("Set-Cookie") or []:
        name, _, rest = line.partition("=")
        if name in ("session", "csrf"):
            out[name] = rest.split(";", 1)[0]
    return out


def _session_cache_path():
    import hashlib
    import tempfile
    key = hashlib.sha256(f"{_API_ROOT}|{TEST_EMAIL}".encode()).hexdigest()[:16]
    return os.path.join(tempfile.gettempdir(), f"myfinances-test-session-{key}.json")


def _read_session_cache():
    """Cookies saved by an earlier pytest process, if the server still accepts them.

    The server's login limiter allows 5 sign-ins per 15 minutes, and every pytest process used
    to log in once, so a few quick invocations locked the harness out. Sharing the session
    across processes (it is the same single test user) avoids that.
    """
    try:
        with open(_session_cache_path(), encoding="utf-8") as f:
            cookies = json.load(f)
    except (OSError, ValueError):
        return None
    if not isinstance(cookies, dict) or "session" not in cookies:
        return None
    status, _, _ = _http_json("GET", "/api/plan-settings", cookies=cookies)
    return cookies if status == 200 else None


def _write_session_cache(cookies):
    """Atomic (temp file + os.replace) and 0600, since it holds a live session (#475)."""
    try:
        harness_support.write_json_atomic(_session_cache_path(), cookies)
    except OSError:
        pass


def _acquire_stack_lock():
    """One pytest process per stack (#558). Taken lazily, the first time a test needs the
    stack's session, so pure tests (static scans, unit tests) never lock. Held until exit."""
    try:
        harness_support.acquire_stack_lock(_API_ROOT)
    except harness_support.StackLockedError as e:
        pytest.exit(f"Test harness: {e}", returncode=3)


def _login_or_register(use_cache=True):
    """Sign in once and cache the cookies.

    Registers only with the explicit opt-in TEST_ALLOW_REGISTER=1 and only when the
    server reports `needsSetup: true` (an empty users table); without the opt-in a fresh
    stack aborts with instructions, so a real new deployment is never claimed by a test
    run. Any other state logs in with TEST_EMAIL/TEST_PASSWORD; if that fails the whole
    session aborts and nothing is wiped, so a real deployment with different credentials
    can never be reset by this harness. `use_cache=False` (the 401 re-login path) skips
    the cross-process cache, whose session is the stale one, and logs in fresh.
    """
    _acquire_stack_lock()
    cached = _read_session_cache() if use_cache else None
    if cached:
        _SESSION_COOKIES.clear()
        _SESSION_COOKIES.update(cached)
        return _SESSION_COOKIES
    status, body, _ = _http_json("GET", "/auth/setup-status")
    creds = {"email": TEST_EMAIL, "password": TEST_PASSWORD}
    if status == 200 and isinstance(body, dict) and body.get("needsSetup") is True:
        if not harness_support.registration_allowed():
            pytest.exit(harness_support.needs_setup_message(_API_ROOT, TEST_EMAIL), returncode=2)
        status, body, headers = _http_json("POST", "/auth/register", creds)
        if status >= 300:
            pytest.exit(f"Test harness: POST /auth/register failed ({status}): {body}", returncode=2)
    else:
        status, body, headers = _http_json("POST", "/auth/login", creds)
        if status >= 300:
            pytest.exit(
                f"Test harness: login as {TEST_EMAIL} failed ({status}): {body}. "
                "Set POSTGRES_TEST_EMAIL/POSTGRES_TEST_PASSWORD for this stack. Nothing was modified.",
                returncode=2,
            )
    cookies = _cookies_from(headers)
    if "session" not in cookies:
        pytest.exit("Test harness: auth response carried no session cookie", returncode=2)
    _SESSION_COOKIES.clear()
    _SESSION_COOKIES.update(cookies)
    _write_session_cache(cookies)
    return _SESSION_COOKIES


@pytest.fixture(scope="session")
def stack_user():
    """Cookies (`session`, `csrf`) for the test user, logged in once per pytest session."""
    return _login_or_register()


def _valid_session_cookies():
    """Cached cookies, after re-logging in if the server answers 401 (blocking I/O)."""
    if not _SESSION_COOKIES:
        _login_or_register()
    status, _, _ = _http_json("GET", "/api/plan-settings", cookies=_SESSION_COOKIES)
    if status == 401:
        _login_or_register(use_cache=False)
    return [{"name": n, "value": v, "url": BASE_URL} for n, v in _SESSION_COOKIES.items()]


def ensure_session(context) -> None:
    """Install the cached auth cookies into a browser context.

    If the server no longer accepts the cached session (401 on a cheap
    authenticated GET) it logs in again and refreshes the cache first.
    """
    context.add_cookies(_valid_session_cookies())


async def ensure_session_async(context) -> None:
    """Async twin of ensure_session (the blocking HTTP runs in a worker thread)."""
    cookies = await asyncio.to_thread(_valid_session_cookies)
    await context.add_cookies(cookies)


_RESET_JS = """
    async () => {
        const { pgDeleteAll } = await import('/src/postgresSync.js');
        await pgDeleteAll(window.app);
        const csrf = (document.cookie.split('; ').find(c => c.startsWith('csrf=')) || '').slice(5);
        const r = await fetch('/api/settings/reconciliationAdjustsBalance', {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
            body: JSON.stringify({ value: false }),
        });
        if (!r.ok) throw new Error('settings PUT failed: ' + r.status);
    }
"""

_SEED_JS = """
    async ({ state, seedAdjusts }) => {
        const { sanitizeParsedState } = await import('/src/sanitizers.js');
        const { replaceForPostgres } = await import('/src/postgresImport.js');
        const input = { ...state };
        if (seedAdjusts) {
            input.settings = [...(state.settings || []), { key: 'reconciliationAdjustsBalance', value: false }];
        }
        const clean = sanitizeParsedState(input);
        await replaceForPostgres(window.app, clean, {
            paymentStrategy: state.strategy,
            monthlyPayment: state.monthlyPayment,
        });
    }
"""


# Mirror of pgDeleteAll() (src/postgresSync.js) over plain HTTP, so app_page
# can wipe the server before its single page load instead of booting the app,
# wiping and reloading (#550). The collection order is read from the same
# src/resourceDeletion.js the browser uses; the extra calls and the plan
# settings defaults below must match pgDeleteAll and src/planSettingsDefaults.js,
# which tests/features/test_harness_reset.py checks.
_PLAN_SETTINGS_DEFAULTS = {
    "strategy": None,
    "monthlyPayment": None,
    "perMonthStimulus": [],
    "ledgerSettings": {"accountFilter": "all", "dateRange": "around7", "sortKey": "date", "sortDir": "desc", "clearedFilter": "all", "categoryFilter": "all", "pageSize": 25},
    "forecastSettings": {"rangeMonths": 1, "accountId": "total", "notableThresholdPct": 130},
    "retirementTargetDate": None,
    "homePurchasePlan": None,
    "budgetCategories": {},
    "committedPlan": None,
    "reconDrafts": {},
}
_RESET_EXTRA_CALLS = (
    ("DELETE", "/api/plan-settings/milestones", None),
    ("DELETE", "/api/notifications", None),
    ("PATCH", "/api/plan-settings", _PLAN_SETTINGS_DEFAULTS),
)


def _resource_deletion_layers():
    """deletionLayers() from src/resourceDeletion.js, computed from its literals."""
    import re
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    with open(os.path.join(root, "src", "resourceDeletion.js"), encoding="utf-8") as f:
        src = f.read()

    def block(name):
        m = re.search(r"export const " + name + r" = \{(.*?)\n\};", src, re.S)
        if not m:
            raise RuntimeError(f"tests/conftest.py: could not find {name} in src/resourceDeletion.js")
        return m.group(1)

    paths = re.findall(r"'(/api/[\w-]+)':", block("RESOURCE_TABLES"))
    parents = {child: re.findall(r"'(/api/[\w-]+)'", refs)
               for child, refs in re.findall(r"'(/api/[\w-]+)':\s*\[([^\]]*)\]", block("RESOURCE_PARENTS"))}
    if not paths:
        raise RuntimeError("tests/conftest.py: RESOURCE_TABLES parsed empty")
    remaining = list(paths)
    layers = []
    while remaining:
        referenced = {p for child, refs in parents.items() if child in remaining for p in refs}
        layer = [p for p in remaining if p not in referenced]
        if not layer:
            raise RuntimeError(f"reference cycle among {remaining}")
        layers.append(layer)
        remaining = [p for p in remaining if p not in layer]
    return layers


_DELETION_LAYERS = None


def reset_server_state_http() -> None:
    """Wipe every collection, milestones, notifications and plan settings, and
    store reconciliationAdjustsBalance=false (keeps the setup wizard away), all
    over HTTP with the cached test-user session. No page is needed."""
    global _DELETION_LAYERS
    if _DELETION_LAYERS is None:
        _DELETION_LAYERS = _resource_deletion_layers()
    cookies = {c["name"]: c["value"] for c in _valid_session_cookies()}

    def call(method, path, body=None):
        status, parsed, _ = _http_json(method, path, body, cookies=cookies)
        if status >= 300:
            raise RuntimeError(f"reset: {method} {path} -> {status} {parsed}")

    for i, layer in enumerate(_DELETION_LAYERS):
        for path in layer:
            call("DELETE", path)
        if i == 0:
            for method, path, body in _RESET_EXTRA_CALLS:
                call(method, path, body)
    call("PUT", "/api/settings/reconciliationAdjustsBalance", {"value": False})
    # #580: Clear All Data's pgDeleteAuditLog, last, so each test starts with
    # an empty change history (the wipe above logged its own deletes).
    call("DELETE", "/api/audit-log")


def reset_server_state(page) -> None:
    """Wipe all server data (awaited, not fire-and-forget), keep the wizard from
    blocking, then reload so the app re-reads the now-empty server."""
    page.evaluate(_RESET_JS)
    page.reload()
    # Idempotent: a wrapped reload already waited, an unwrapped one has not.
    wait_for_app_ready(page)


def seed_state(page, state: dict, *, reload=True) -> None:
    """Replace all server data with `state` (same shape as a JSON export) through
    the real import path, then reload so the app loads it back from the server."""
    has_adjust = any(
        isinstance(s, dict) and s.get("key") == "reconciliationAdjustsBalance"
        for s in (state.get("settings") or [])
    )
    page.evaluate(_SEED_JS, {"state": state, "seedAdjusts": not has_adjust})
    if reload:
        page.reload()


async def reset_server_state_async(page) -> None:
    """Async twin of reset_server_state (wipe the server, then reload)."""
    await page.evaluate(_RESET_JS)
    await page.reload()
    await page.wait_for_selector('html[data-app-ready="true"]', state="attached", timeout=30000)
    await page.wait_for_function('() => !!window.app', timeout=30000)


async def seed_state_async(page, state: dict, *, reload=True) -> None:
    """Async twin of seed_state for async_app_page tests."""
    has_adjust = any(
        isinstance(s, dict) and s.get("key") == "reconciliationAdjustsBalance"
        for s in (state.get("settings") or [])
    )
    await page.evaluate(_SEED_JS, {"state": state, "seedAdjusts": not has_adjust})
    if reload:
        await page.reload()
        await page.wait_for_selector('html[data-app-ready="true"]', state="attached", timeout=30000)
        await page.wait_for_function('() => !!window.app', timeout=30000)


_APP_STATE_KEYS = (
    "accounts", "persons", "debts", "incomes", "bonuses", "bills", "expenses",
    "ledgerAmountOverrides", "ledgerClearedTransactions", "recurringTemplates",
    "emergencyFunds", "sinkingFunds", "reconciliations", "planHistory",
    "retirementSnapshots", "transfers", "manualTransactions", "postedTransactions", "balanceHistory", "retirementTargetDate",
    "homePurchasePlan", "budgetCategories", "monthlySnapshots",
    "netWorthMilestonesAwarded", "perMonthStimulus", "committedPlan", "assets", "retirementIncomes", "scenarios",
)


def seed_state_from_app(page) -> None:
    """Persist whatever a test just built in `window.app.*` (in-memory) to the server.

    For tests whose seed is a JS snippet that assigns `app.accounts = [...]` etc.: snapshot
    those collections (same keys as a JSON export), push them through `seed_state`, and
    reload so the app re-reads the server's copy. Dates are serialized by JSON.stringify.
    """
    import json as _json
    raw = page.evaluate(
        "(keys) => JSON.stringify(Object.fromEntries(keys.map(k => [k, window.app[k]])))",
        list(_APP_STATE_KEYS))
    seed_state(page, _json.loads(raw))


_LOCAL_PARENT_IDS = iter(range(1_900_000_000, 2_000_000_000))


def accept_creates_for_local_parents(page, *patterns):
    """For tests that inject in-memory-only parent records (e.g. an account the server
    never saw) and then create a child of it. Each POST to `patterns` goes to the real
    server first; only when the server rejects it with 400 (the parent id isn't one it
    owns) is it answered as a successful create, echoing the body with a fresh id.

    Since #460 a create the server rejects is never added to app.*, so without this the
    child would vanish. A POST with real parents still persists for real. Prefer
    seed_state for new tests; this keeps the older in-memory tests testing client logic.
    """
    def handler(route):
        request = route.request
        if request.method != 'POST':
            route.continue_()
            return
        response = route.fetch()
        if response.status != 400:
            route.fulfill(response=response)
            return
        body = dict(request.post_data_json or {})
        body['id'] = next(_LOCAL_PARENT_IDS)
        body['rowVersion'] = 1
        route.fulfill(status=201, content_type='application/json', body=json.dumps(body))

    for pattern in patterns:
        page.route(pattern, handler)


def wait_for_api(page, path, check, timeout=10.0):
    """Poll an authenticated GET `path` from the page until `check(json)` is truthy.

    Mutations are fire-and-forget PUT/PATCH calls; a test that reloads right after
    one can race it. Call this first to be sure the server holds the change (the
    predicate runs in Python because the app's CSP forbids eval in the page).
    Returns the matching payload.
    """
    return _poll_until(
        lambda: page.evaluate(
            "async (p) => { const r = await fetch(p); return r.ok ? await r.json() : null; }", path),
        check, page, timeout, f"{path} never satisfied the expected condition; last response: {{data!r}}")


def _poll_until(fetch, check, page, timeout, message):
    """The one fixed-interval poll behind wait_for_api and wait_for_cleared."""
    import time
    deadline = time.monotonic() + timeout
    data = None
    while time.monotonic() < deadline:
        data = fetch()
        if data is not None and check(data):
            return data
        page.wait_for_timeout(100)
    raise AssertionError(message.format(data=data))


_CLEARED_ROWS_JS = """async () => {
    const get = async p => { const r = await fetch(p); return r.ok ? r.json() : null; };
    const legacy = await get('/api/ledger-cleared');
    const posted = await get('/api/posted-transactions');
    if (legacy === null || posted === null) return null;
    const byKey = new Map(legacy.map(r => [r.clearedKey, r]));
    for (const p of posted) {
        const key = `${p.sourceType}|${p.sourceId}|${p.accountId}|${p.occurrenceDate}`;
        if (!byKey.has(key)) {
            byKey.set(key, { clearedKey: key, clearedAt: p.clearedAt,
                postedDate: p.postedDate !== p.occurrenceDate ? p.postedDate : null });
        }
    }
    return [...byKey.values()];
}"""


def cleared_rows(page):
    """Every Cleared mark the server holds (#812): legacy `/api/ledger-cleared`
    keys plus posted rows, as `{clearedKey, clearedAt, postedDate}` (postedDate is
    None when the row posted on its scheduled date). None if either call failed."""
    return page.evaluate(_CLEARED_ROWS_JS)


async def cleared_rows_async(page):
    """`cleared_rows` for async Playwright tests (the Postgres suites)."""
    return await page.evaluate(_CLEARED_ROWS_JS)


def wait_for_cleared(page, check, timeout=10.0):
    """`wait_for_api` for Cleared marks: polls `cleared_rows` until `check(rows)`."""
    return _poll_until(lambda: cleared_rows(page), check, page, timeout,
                       "Cleared marks never satisfied the expected condition; last: {data!r}")


def confirm_posted_date(page, iso=None, timeout=5000) -> None:
    """Answer the Ledger's "posted on" prompt that ticking Cleared on one row
    opens: keep its default date (or type `iso`), confirm, and wait for it to close."""
    page.wait_for_selector('#ledgerPostedDateInput:focus', timeout=timeout)
    if iso:
        page.fill('#ledgerPostedDateInput', iso)
    page.click('#ledgerPostedDateConfirmBtn')
    page.wait_for_selector('#ledgerPostedDateModal', state='detached', timeout=timeout)


def open_settings_page(page, name: str) -> None:
    """Open Settings on page `name` (appearance, language, notifications, backup, history,
    advanced, security, about). Works at any viewport: wide shows two panes, narrow
    opens drilled in."""
    page.evaluate("n => window.app.openSettings({ page: n })", name)
    page.wait_for_selector(f"#settingsPage-{name}", state="visible", timeout=5000)


async def open_settings_page_async(page, name: str) -> None:
    await page.evaluate("n => window.app.openSettings({ page: n })", name)
    await page.wait_for_selector(f"#settingsPage-{name}", state="visible", timeout=5000)


def expect_alert_and_dismiss(page, message):
    """Wait for #alertModal, assert its text equals `message`, then dismiss it.

    Rejected-input tests use this so a removed validator fails the test: the
    form no longer shows the alert (issue #545).
    """
    page.wait_for_selector('#alertModalOkBtn', state='visible', timeout=5000)
    actual = page.text_content('#alertModalMessage')
    assert actual == message, f"Expected alert {message!r}, got {actual!r}"
    page.click('#alertModalOkBtn')
    page.wait_for_selector('#alertModal', state='hidden', timeout=5000)


def _wrap_reload(page):
    # ~100 tests reload after seeding; make every reload wait for init too,
    # rather than patching each call site.
    original = page.reload

    def _reload_and_wait(*args, **kwargs):
        response = original(*args, **kwargs)
        wait_for_app_ready(page)
        return response

    page.reload = _reload_and_wait


# importAllJSON reports through callbacks and returns nothing, so tests wait for
# whichever callback ends the import instead of a fixed time (#881):
#   await importAndWait(mod, app, file, { onImported: ... })
_IMPORT_AND_WAIT_JS = """
window.importAndWait = (mod, app, file, options = {}) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('The import did not finish within 30 s')), 30000);
    const wrapped = { ...options };
    for (const name of ['onImported', 'onMergeDuplicates', 'onImportError', 'onInvalidJSON',
                        'onNoData', 'onTooLarge', 'onReadError']) {
        wrapped[name] = (...args) => {
            options[name]?.(...args);
            clearTimeout(timer);
            resolve();
        };
    }
    mod.importAllJSON(app, file, wrapped);
});
"""


@pytest.fixture
def app_page(page, stack_user) -> Page:
    """Signed-in page on the real stack with an empty server.

    The server is wiped over HTTP first, so the app loads once, already empty
    (#550; it used to load, wipe through the app and reload)."""
    ensure_session(page.context)
    reset_server_state_http()
    page.add_init_script(_IMPORT_AND_WAIT_JS)
    page.goto(BASE_URL, wait_until="networkidle", timeout=60000)
    wait_for_app_ready(page)
    _wrap_reload(page)
    return page


def pin_clock(page, iso_date, hour=12):
    """Pin the browser clock to `iso_date` (YYYY-MM-DD) at `hour`:00 and reload (#552).

    Date-dependent tests used to skip on awkward calendar days. Pin the clock
    instead, then seed dates relative to the returned `date`. The clock is
    installed (so `new Date()` starts at the pinned instant) and then resumed,
    so setTimeout/debounces keep running in real time. The reload makes the
    app boot under the pinned clock. Only the browser is pinned: the server
    still uses its real clock (matters only for server-computed dates, e.g.
    jobs, session expiry, audit timestamps).
    """
    from datetime import datetime
    y, m, d = (int(x) for x in iso_date.split("-"))
    page.clock.install(time=datetime(y, m, d, hour, 0, 0))
    page.clock.resume()
    page.reload()
    return date(y, m, d)


def server_today(page):
    """The server's calendar date (#966), for tests that check a date the server computes.

    pin_clock pins only the browser. Server jobs and checks count days from the
    server's own clock, in its TZ (UTC unless the stack sets TZ; tell the tests with
    TEST_SERVER_TZ). The machine running pytest may already be on another day, so a
    date built from date.today() can be off by one in the evening.
    """
    from datetime import timezone
    from email.utils import parsedate_to_datetime
    header = page.evaluate("""async () => {
        const r = await fetch('/api/plan-settings');
        await r.text();
        return r.headers.get('date');
    }""")
    assert header, 'the API response had no Date header'
    tz_name = os.environ.get('TEST_SERVER_TZ', 'UTC')
    if tz_name.upper() == 'UTC':
        tz = timezone.utc
    else:
        from zoneinfo import ZoneInfo
        tz = ZoneInfo(tz_name)
    return parsedate_to_datetime(header).astimezone(tz).date()


@pytest.fixture
def app_page_no_sw(browser, stack_user) -> Page:
    """Like `app_page`, but in its own context with service workers blocked (#553).

    The app's service worker serves module and GET requests itself, which bypasses
    `page.route()`; tests that stub or abort requests need it blocked. Same wiring as
    `app_page` otherwise: console/page error tracking, empty server (wiped over HTTP
    before the first load) and a `page.reload` that waits for app readiness."""
    context = browser.new_context(service_workers='block')
    page = context.new_page()
    _attach_error_hooks(page)
    ensure_session(context)
    reset_server_state_http()
    page.goto(BASE_URL, wait_until="networkidle", timeout=60000)
    wait_for_app_ready(page)
    _wrap_reload(page)
    yield page
    context.close()


def wait_for_app_ready(page, timeout=30000):
    """Wait until src/app.js has finished `await window.app.init()` (issue #422).

    window.app is assigned *before* init() resolves, and networkidle can fire before
    the DOMContentLoaded handler even runs under load — so waiting on either alone
    races. Call this after any page.reload()/goto() too.
    """
    page.wait_for_selector('html[data-app-ready="true"]', state='attached', timeout=timeout)
    page.wait_for_function('() => !!window.app', timeout=timeout)


# Async fixtures
@pytest.fixture
async def async_browser():
    """Create a browser instance for async tests."""
    playwright = await async_playwright().start()
    browser = await playwright.chromium.launch(headless=HEADLESS)
    yield browser
    await browser.close()
    await playwright.stop()


@pytest.fixture
async def async_page(async_browser):
    """Create a new page instance for async tests."""
    page = await async_browser.new_page()
    
    # Track console and page errors
    page.console_errors = []
    page.page_errors = []
    
    def on_console(msg):
        if msg.type == "error":
            text = msg.text or ""
            if "favicon" not in text.lower():
                page.console_errors.append(text)
    
    page.on("console", on_console)
    page.on("pageerror", lambda e: page.page_errors.append(str(e)))
    page.on("dialog", lambda d: d.accept())
    
    yield page
    await page.close()


@pytest.fixture
async def async_app_page(async_page, stack_user):
    """Signed-in async page on the real stack with an empty server."""
    ready = 'html[data-app-ready="true"]'
    await ensure_session_async(async_page.context)
    await asyncio.to_thread(reset_server_state_http)
    await async_page.goto(BASE_URL, wait_until="networkidle", timeout=60000)
    await async_page.wait_for_selector(ready, state="attached", timeout=30000)
    return async_page


# Test data fixtures
@pytest.fixture
def account_data():
    """Standard account test data."""
    return {
        "name": "Test Checking",
        "type": "Checking",
        "balance": "5000"
    }


@pytest.fixture
def debt_data():
    """Standard debt test data."""
    return {
        "name": "Test Credit Card",
        "type": "creditCard",
        "balance": "2500",
        "interest_rate": "18.5",
        "min_payment": "100",
        "category": "Credit Card"
    }


@pytest.fixture
def income_data():
    """Standard income test data."""
    return {
        "name": "Salary",
        "amount": "5000",
        "first_date": "2026-05-01",
        "frequency": "monthly"
    }


@pytest.fixture
def expense_data():
    """Standard expense test data — date uses the current month so it appears in the default month view."""
    today = date.today()
    return {
        "name": "Groceries",
        "amount": "300",
        "date": today.strftime("%Y-%m-15"),
        "category": "Food"
    }


@pytest.fixture
def recurring_data():
    """Standard recurring transaction test data."""
    return {
        "name": "Netflix",
        "amount": "15.99",
        "type": "Subscription",
        "frequency": "monthly",
        "start_date": "2026-05-01"
    }


@pytest.fixture
def health_data():
    """App state for exercising all six health dashboard metric cards.

    Inject via page.evaluate before calling app.switchPage('health').
    Produces: ~4% DTI (Healthy), Surplus cash flow, no emergency fund.
    """
    return {
        "income": {"id": 1, "name": "Salary", "amount": 5000,
                   "firstPayDate": "2026-06-01", "frequency": "monthly"},
        "debt": {"id": 2, "name": "Credit Card", "accountBalance": 2500,
                 "originalBalance": 2500, "minimumPayment": 200,
                 "interestRate": 18, "dueDate": 15, "debtType": "creditCard"},
        "bill": {"id": 3, "name": "Rent", "amount": 1200,
                 "dueDay": 1, "category": "Housing"},
    }


# Utility functions
def open_settings(page):
    """Open the Settings modal (#71: theme, storage backend, and language
    all live here now) and wait for it to be visible before interacting
    with any control inside it."""
    page.evaluate("() => document.getElementById('settingsBtn').click()")
    page.wait_for_selector('#settingsModal.flex-visible', timeout=5000)


def close_settings(page):
    """Close the Settings modal via its x button (settings save on change; no Done)."""
    page.click('#settingsModalCloseBtn')
    page.wait_for_selector('#settingsModal', state='hidden', timeout=5000)


def switch_settings_tab(page, tab):
    """Open a Settings page by its old tab name ('data' is now 'backup'); prefer open_settings_page."""
    open_settings_page(page, {'data': 'backup'}.get(tab, tab))


def open_data_transfer(page):
    """Open Settings on the Backup & Restore page (#exportJsonBtn/#importJsonBtn
    live there) and wait for it to be visible."""
    open_settings_page(page, 'backup')


def close_data_transfer(page):
    """Close Settings via its x close button."""
    page.click('#settingsModalCloseBtn')
    page.wait_for_selector('#settingsModal', state='hidden', timeout=5000)


def assert_no_errors(page):
    """Assert that page has no console or page errors."""
    assert len(page.console_errors) == 0, f"Console errors: {page.console_errors}"
    assert len(page.page_errors) == 0, f"Page errors: {page.page_errors}"


# ── Async add-form submits (issue #592) ──────────────────────────────────────
# Since v7, addAccount/addDebt push the record with a temporary Date.now() id,
# then await the server POST before swapping in the real id, re-rendering and
# resetting the form. A test that acts straight after clicking Submit can pick
# the temporary id in a dropdown (the server then 400s the linked record) or
# toggle the still-open debt form shut. These helpers click Submit and wait for
# the end of the add, signalled by state that changes only after the awaits:
#   - accounts: addAccount resets #accountForm, so #accountName is empty again;
#   - debts: addDebt and saveEdit both end in cancelEdit(), which resets the
#     form and hides #debtFormBody.
# tests/features/test_async_submit_guard.py fails CI when a raw Submit click on
# either form is not followed by a wait.
ACCOUNT_SUBMIT_SETTLED_JS = "() => document.getElementById('accountName')?.value === ''"
DEBT_SUBMIT_SETTLED_JS = (
    "() => document.getElementById('debtFormBody')?.hidden === true"
    " && document.getElementById('debtName')?.value === ''"
)


def submit_account_form(page, timeout=10000):
    """Click Add Account and wait until the account is saved and has its server id."""
    page.click('#accountFormSubmit')
    page.wait_for_function(ACCOUNT_SUBMIT_SETTLED_JS, timeout=timeout)


async def submit_account_form_async(page, timeout=10000):
    """Async twin of submit_account_form."""
    await page.click('#accountFormSubmit')
    await page.wait_for_function(ACCOUNT_SUBMIT_SETTLED_JS, timeout=timeout)


def submit_debt_form(page, timeout=10000):
    """Click the debt form's Submit (add or edit) and wait until the save finishes and the form closes."""
    page.click('#debtFormSubmit')
    page.wait_for_function(DEBT_SUBMIT_SETTLED_JS, timeout=timeout)


async def submit_debt_form_async(page, timeout=10000):
    """Async twin of submit_debt_form."""
    await page.click('#debtFormSubmit')
    await page.wait_for_function(DEBT_SUBMIT_SETTLED_JS, timeout=timeout)


def open_debt_form(page, timeout=5000):
    """Open the Add Debt form if it is closed. Never clicks the toggle when it is already open,
    since a click on an open form closes it."""
    if page.locator('#debtFormBody[hidden]').count():
        page.click('#debtFormToggle')
    page.wait_for_selector('#debtFormBody:not([hidden])', timeout=timeout)


async def open_debt_form_async(page, timeout=5000):
    """Async twin of open_debt_form."""
    if await page.locator('#debtFormBody[hidden]').count():
        await page.click('#debtFormToggle')
    await page.wait_for_selector('#debtFormBody:not([hidden])', timeout=timeout)


def create_account(page, account_data):
    """Helper to create an account via UI."""
    page.click('button[data-page="accounts"]')
    page.fill('#accountName', account_data["name"])
    page.select_option('#accountType', label=account_data["type"])
    page.fill('#accountStartingBalance', account_data["balance"])
    submit_account_form(page)
    page.wait_for_selector(f'#accountList >> text={account_data["name"]}', timeout=10000)


def create_debt(page, debt_data):
    """Helper to create a debt via UI."""
    page.click('button[data-page="liabilities"]')
    page.click('[data-liabilities-subtab="debts"]')
    open_debt_form(page)
    page.fill('#debtName', debt_data["name"])
    page.select_option('#debtType', debt_data["type"])
    page.fill('#accountBalance', debt_data["balance"])
    page.fill('#interestRate', debt_data["interest_rate"])
    page.fill('#minimumPayment', debt_data["min_payment"])
    if debt_data["type"] == "creditCard":
        page.fill('#dueDate', '15')
    submit_debt_form(page)
    page.wait_for_selector(f'#debtsList >> text={debt_data["name"]}', timeout=10000)


def create_income(page, income_data):
    """Helper to create income source via UI."""
    page.click('button[data-page="income"]')
    page.fill('#incomeName', income_data["name"])
    page.fill('#incomeAmount', income_data["amount"])
    page.fill('#incomeFirstDate', income_data["first_date"])
    page.select_option('#incomeFrequency', income_data["frequency"])
    page.click('#incomeFormSubmit')
    page.wait_for_selector(f'#incomeList >> text={income_data["name"]}', timeout=10000)


# Pytest configuration hooks
def pytest_configure(config):
    """Configure pytest."""
    config.addinivalue_line(
        "markers", 
        "security: security tests (XSS, CSP, validation)"
    )
    config.addinivalue_line(
        "markers",
        "feature: feature-specific tests"
    )
    config.addinivalue_line(
        "markers",
        "ui: UI/UX tests (mobile, modals, dark mode)"
    )
    config.addinivalue_line(
        "markers",
        "integration: end-to-end workflow tests"
    )
    config.addinivalue_line(
        "markers",
        "slow: slow running tests"
    )
    config.addinivalue_line(
        "markers",
        "a11y: standalone accessibility audit checks (run_a11y_audit.py findings)"
    )
