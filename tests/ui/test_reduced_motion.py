#!/usr/bin/env python3
"""
prefers-reduced-motion Tests
Verifies the app respects the OS-level reduced-motion preference: CSS
transitions/animations collapse to near-zero duration, and Chart.js disables
its render/update animations.
"""

import pytest

from tests.conftest import BASE_URL, create_debt, ensure_session, reset_server_state, wait_for_app_ready


def _make_tracked_page(browser, reduced_motion=None):
    ctx = browser.new_context(reduced_motion=reduced_motion)
    ensure_session(ctx)
    page = ctx.new_page()
    page.console_errors = []
    page.page_errors = []
    page.on('console', lambda msg: page.console_errors.append(msg.text)
            if msg.type == 'error' and 'favicon' not in (msg.text or '').lower() else None)
    page.on('pageerror', lambda exc: page.page_errors.append(str(exc)))
    page.on('dialog', lambda d: d.accept())
    return ctx, page


def _assert_no_errors(page):
    assert len(page.console_errors) == 0, f"Console errors: {page.console_errors}"
    assert len(page.page_errors) == 0, f"Page errors: {page.page_errors}"


@pytest.mark.ui
def test_css_transition_duration_collapses_under_reduced_motion(browser):
    """A reduced-motion context shrinks transition-duration on an animated element."""
    ctx, page = _make_tracked_page(browser, reduced_motion='reduce')
    page.goto(BASE_URL, wait_until='networkidle', timeout=60000)
    wait_for_app_ready(page)

    duration = page.evaluate("""
        () => {
            const btn = document.querySelector('.header-icon-btn');
            return window.getComputedStyle(btn).transitionDuration;
        }
    """)
    ctx.close()

    # Browsers report sub-millisecond durations in different notations
    # ("1e-05s", "0.01ms", "0s") depending on rounding — parse numerically
    # and assert it's effectively instant rather than matching exact strings.
    seconds = float(duration.replace('ms', 'e-3').rstrip('s')) if 'ms' in duration else float(duration.rstrip('s') or 0)
    assert seconds < 0.001, f"Expected ~instant transition under reduced motion, got {duration!r}"


@pytest.mark.ui
def test_chart_animation_disabled_under_reduced_motion(browser, debt_data):
    """Chart.defaults.animation is false when the OS prefers reduced motion."""
    ctx, page = _make_tracked_page(browser, reduced_motion='reduce')
    page.goto(BASE_URL, wait_until='networkidle', timeout=60000)
    wait_for_app_ready(page)

    reset_server_state(page)
    create_debt(page, debt_data)
    page.click('button[data-page="strategy"]')
    page.wait_for_selector('#strategySection.active', timeout=5000)
    page.fill('#monthlyPayment', '200')
    page.select_option('#paymentStrategy', 'avalanche')
    page.click('#calculateBtn')
    page.wait_for_selector('#resultsSection.visible', timeout=10000)

    # The library loads with the first chart (#881).
    page.evaluate("() => { new Chart(document.body.appendChild(document.createElement('canvas')), { type: 'bar', data: { datasets: [] } }); }")
    page.wait_for_function("() => Chart.defaults?.animation === false")

    _assert_no_errors(page)
    ctx.close()


@pytest.mark.ui
def test_chart_animation_enabled_without_reduced_motion(app_page):
    """Without the reduced-motion preference, Chart.js animation defaults are left alone."""
    page = app_page
    page.evaluate("() => { new Chart(document.body.appendChild(document.createElement('canvas')), { type: 'bar', data: { datasets: [] } }); }")
    page.wait_for_function("() => !!Chart.defaults")
    animation_disabled = page.evaluate("() => Chart.defaults.animation === false")
    assert not animation_disabled, "Chart.defaults.animation should not be forced off by default"
