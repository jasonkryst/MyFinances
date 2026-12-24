#!/usr/bin/env python3
"""
A failing browser test reports the page's state (harness).

CI keeps no screenshot or trace, so a flaky failure used to leave only a
timeout. `describe_page_state` (conftest) adds what the page looked like: its
address, console and page errors, failed /api and /auth responses, the open
dialogs and any field error on show. Nothing here needs the stack.
"""

from tests.conftest import _attach_error_hooks, describe_page_state

DIALOG = """
<style>.hidden { display: none; }</style>
<div id="assetFormModal" class="modal-overlay" role="dialog" aria-modal="true">
  <h3>Add a property</h3>
  <p class="field-error" id="assetValueError">Enter a value of 0 or more.</p>
  <p class="field-error hidden" id="assetNameError">Enter a name.</p>
</div>
<div id="closedModal" class="modal-overlay hidden" role="dialog"><p>closed</p></div>
"""


def test_names_open_dialogs_and_visible_field_errors(page):
    page.set_content(DIALOG)
    text = describe_page_state(page)
    assert "Open dialogs: assetFormModal" in text
    assert "closedModal" not in text
    assert "Field errors: assetValueError: Enter a value of 0 or more." in text
    assert "Enter a name." not in text


def test_lists_console_errors_page_errors_and_failed_api_calls(page):
    page.set_content("<p>hi</p>")
    page.console_errors.append("boom")
    page.page_errors.append("TypeError: x is undefined")
    page.api_failures.append("POST /api/assets -> 409")
    text = describe_page_state(page)
    assert "Console errors: boom" in text
    assert "Page errors: TypeError: x is undefined" in text
    assert "Failed requests: POST /api/assets -> 409" in text


def test_a_quiet_page_says_so(page):
    page.set_content("<p>nothing open</p>")
    text = describe_page_state(page)
    assert "Open dialogs: none" in text
    assert "Failed requests: none" in text
    assert "Field errors: none" in text


def test_records_only_failed_api_and_auth_responses(browser):
    page = browser.new_page()
    try:
        _attach_error_hooks(page)
        statuses = {"/api/assets": 409, "/auth/me": 401, "/api/ok": 200, "/other": 500}
        def answer(status):  # one-parameter handler: Playwright passes the request to a second
            return lambda route: route.fulfill(status=status, body="{}")
        for path, status in statuses.items():
            page.route(f"**{path}", answer(status))
        page.route("http://harness.test/", lambda route: route.fulfill(status=200, content_type="text/html", body="<p>x</p>"))
        page.goto("http://harness.test/")
        page.evaluate("""async () => {
            for (const [m, p] of [['POST', '/api/assets'], ['GET', '/auth/me'], ['GET', '/api/ok'], ['GET', '/other']]) {
                await fetch(p, { method: m });
            }
        }""")
        assert page.api_failures == ["POST /api/assets -> 409", "GET /auth/me -> 401"]
    finally:
        page.close()


def test_a_closed_page_does_not_break_the_report(browser):
    page = browser.new_page()
    _attach_error_hooks(page)
    page.close()
    assert "page closed" in describe_page_state(page)
