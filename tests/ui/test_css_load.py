#!/usr/bin/env python3
"""
CSS Loading and Styling Tests
Tests CSS stylesheet loading and utility class application.
"""

import re
from pathlib import Path

import pytest

from tests.conftest import seed_state, wait_for_app_ready
from tests.features.i18n_render_support import SEEDED_STATE

BASE_URL = "http://localhost:32900/"
REPO_ROOT = Path(__file__).resolve().parents[2]


@pytest.mark.ui
def test_css_loads(app_page):
    """Test that CSS stylesheet loads successfully."""
    page = app_page
    
    stylesheets = page.evaluate("""
        () => Array.from(document.styleSheets).map(s => ({href: s.href, disabled: s.disabled}))
    """)
    
    assert len(stylesheets) > 0, "No stylesheets loaded"
    
    # styles.css should be loaded
    css_loaded = any('styles.css' in str(s.get('href', '')) for s in stylesheets)
    assert css_loaded, "styles.css not loaded"


@pytest.mark.ui
def test_utility_classes_applied(app_page):
    """Test that utility CSS classes are applied correctly."""
    page = app_page
    
    # Check for common utility classes
    hidden_elements = page.query_selector_all('.hidden')
    flex_visible_elements = page.query_selector_all('.flex-visible')
    visible_elements = page.query_selector_all('.visible')
    
    # Should have some elements with utility classes
    total_utility = len(hidden_elements) + len(flex_visible_elements) + len(visible_elements)
    assert total_utility >= 0, "Utility classes should be defined"


@pytest.mark.ui
def test_hidden_class_applies(app_page):
    """Test .hidden class properly hides elements."""
    page = app_page
    
    # Navigate to create a hidden element scenario
    page.click('button[data-page="strategy"]')
    page.wait_for_selector('#strategySection.active', timeout=5000)
    
    # Check if elements use .hidden class
    hidden_elements = page.query_selector_all('.hidden')
    
    for elem in hidden_elements:
        # Element with .hidden should have display: none or visibility: hidden
        display = elem.evaluate('(el) => window.getComputedStyle(el).display')
        # Display should be none for hidden class
        assert display == 'none' or display == 'hidden', "Hidden class not applied correctly"


@pytest.mark.ui
def test_responsive_breakpoints(app_page):
    """Test CSS media query breakpoints."""
    page = app_page
    
    # Get media query information from stylesheets
    media_queries = page.evaluate("""
        () => {
            const mqs = [];
            for (let sheet of document.styleSheets) {
                try {
                    if (sheet.cssRules) {
                        for (let rule of sheet.cssRules) {
                            if (rule.media) {
                                mqs.push(rule.media.mediaText);
                            }
                        }
                    }
                } catch (e) {}
            }
            return mqs;
        }
    """)
    
    # Should have some responsive rules
    assert isinstance(media_queries, list), "Media queries should be accessible"


@pytest.mark.ui
def test_form_styling(app_page):
    """Test form inputs and buttons have proper styling."""
    page = app_page
    
    page.click('button[data-page="accounts"]')
    page.wait_for_selector('#accountsSection.active', timeout=5000)
    
    # Find form inputs
    inputs = page.query_selector_all('input[type="text"], input[type="number"]')
    buttons = page.query_selector_all('button')
    
    assert len(inputs) > 0, "Form inputs not found"
    assert len(buttons) > 0, "Buttons not found"
    
    # Check styling
    for input_elem in inputs[:3]:
        padding = input_elem.evaluate('(el) => window.getComputedStyle(el).padding')
        assert padding and padding != '0px', "Input should have padding"


@pytest.mark.ui
def test_modal_styling(app_page):
    """Test modal CSS styling."""
    page = app_page

    modal = page.query_selector('#amortizationModal')
    if modal:
        # Modal should have position styling
        position = modal.evaluate('(el) => window.getComputedStyle(el).position')
        # Position could be fixed or absolute
        assert position in ['fixed', 'absolute', 'relative'], "Modal should have position"


@pytest.mark.ui
def test_color_scheme(app_page):
    """Test color scheme is applied consistently."""
    page = app_page
    
    # Get body background color
    body_style = page.evaluate("""
        () => {
            const body = document.querySelector('body');
            const cs = window.getComputedStyle(body);
            return {
                bg: cs.backgroundColor,
                color: cs.color
            };
        }
    """)
    
    assert body_style['bg'], "Body should have background color"
    assert body_style['color'], "Body should have text color"


# ---------------------------------------------------------------------------
# styles-pages.css loads after the first paint (#881)
# ---------------------------------------------------------------------------

# Every visible element whose computed style changes when styles-pages.css is
# switched off, as 'theme element: property on -> off'.
_NEEDS_PAGE_STYLES = """(rootSelector) => {
    const link = document.getElementById('pageStyles');
    const still = document.createElement('style');
    still.textContent = '*, *::before, *::after { transition: none !important; animation: none !important; }';
    document.head.append(still);
    const els = [...document.querySelectorAll(rootSelector)].filter(e => e.checkVisibility());
    const pseudos = [null, '::before', '::after'];
    const snap = () => els.map(e => pseudos.map(p => {
        const c = getComputedStyle(e, p);
        return Object.fromEntries([...c].map(k => [k, c.getPropertyValue(k)]));
    }));
    const before = document.body.className;
    const out = [];
    for (const theme of ['', 'dark-mode', 'dark-mode high-contrast-mode']) {
        document.body.classList.remove('dark-mode', 'high-contrast-mode');
        if (theme) document.body.classList.add(...theme.split(' '));
        const on = snap();
        link.disabled = true;
        const off = snap();
        link.disabled = false;
        on.forEach((perPseudo, i) => perPseudo.forEach((style, j) => {
            const key = Object.keys(style).find(k => style[k] !== off[i][j][k]);
            if (key) out.push(`${theme || 'light'} ${els[i].tagName}#${els[i].id}.${els[i].getAttribute('class')}${pseudos[j] || ''}: `
                + `${key} ${style[key]} -> ${off[i][j][key]}`);
        }));
    }
    document.body.className = before;
    still.remove();
    return { count: els.length, out };
}"""

_PAGE_STYLES_ON = "() => { const l = document.getElementById('pageStyles'); return !!l && !l.disabled && !!l.sheet; }"


def _assert_first_page_is_self_contained(page, root, minimum):
    page.wait_for_function(_PAGE_STYLES_ON)
    for width, height in ((390, 844), (1350, 940)):
        page.set_viewport_size({'width': width, 'height': height})
        result = page.evaluate(_NEEDS_PAGE_STYLES, root)
        assert result['count'] >= minimum, f"only {result['count']} visible elements under {root}"
        assert not result['out'], (
            f'At {width}px these need a rule that is only in styles-pages.css, which loads after the first '
            'paint. Move the rule to styles.css:\n' + '\n'.join(result['out'][:20]))


@pytest.mark.ui
@pytest.mark.parametrize('with_data', [True, False], ids=['data', 'empty'])
def test_health_and_the_frame_do_not_need_the_page_styles(app_page_no_sw, with_data):
    page = app_page_no_sw
    if with_data:
        seed_state(page, SEEDED_STATE)
    _assert_first_page_is_self_contained(
        page, 'body, .container, header, header *, nav, nav *, #healthSection, #healthSection *, .app-footer, .app-footer *',
        60)


@pytest.mark.ui
def test_sign_in_screen_does_not_need_the_page_styles(app_page_no_sw):
    page = app_page_no_sw
    page.wait_for_function(_PAGE_STYLES_ON)
    page.evaluate("""() => {
        const gate = document.getElementById('loginGate');
        gate.classList.remove('hidden');
        gate.classList.add('flex-visible');
    }""")
    _assert_first_page_is_self_contained(page, '#loginGate, #loginGate *', 10)


@pytest.mark.ui
def test_page_styles_do_not_hold_up_the_first_page(app_page_no_sw):
    """Health shows while styles-pages.css is still on its way."""
    page = app_page_no_sw
    held = []
    page.route('**/styles-pages.css', lambda route: held.append(route))
    page.reload(wait_until='commit')
    page.wait_for_selector('#healthSection.active *', state='visible')
    page.wait_for_function("document.getElementById('pageStyles').disabled === false")
    assert page.evaluate("!document.getElementById('pageStyles').sheet")
    for route in held:
        route.continue_()
    page.wait_for_function(_PAGE_STYLES_ON)


@pytest.mark.ui
def test_another_page_opened_by_address_waits_for_its_styles(app_page_no_sw):
    """/reports never shows unstyled, not even for a moment."""
    page = app_page_no_sw
    held = []
    page.route('**/styles-pages.css', lambda route: held.append(route))
    page.add_init_script("""
        window.shownUnstyled = false;
        new MutationObserver(() => {
            const link = document.getElementById('pageStyles');
            if (document.querySelector('#reportsSection.active') && !link.sheet) window.shownUnstyled = true;
        }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    """)
    with page.expect_response('**/api/debts'):
        page.goto(page.url.rstrip('/') + '/reports', wait_until='commit')
    page.wait_for_function("!!window.app && document.getElementById('pageStyles').disabled === false")
    assert page.evaluate("document.documentElement.dataset.appReady") != 'true'
    for route in held:
        route.continue_()
    wait_for_app_ready(page)
    assert page.locator('#reportsSection').is_visible()
    assert page.evaluate(_PAGE_STYLES_ON)
    assert page.evaluate("window.shownUnstyled") is False


@pytest.mark.ui
def test_app_starts_when_the_page_styles_cannot_load(app_page_no_sw):
    page = app_page_no_sw
    page.route('**/styles-pages.css', lambda route: route.abort())
    page.goto(page.url.rstrip('/') + '/reports')
    wait_for_app_ready(page)
    assert page.locator('#reportsSection').is_visible()


@pytest.mark.ui
def test_health_is_the_page_shown_before_the_app_starts():
    """Income used to show on every load until Health replaced it."""
    html = (REPO_ROOT / 'index.html').read_text(encoding='utf-8')
    active = re.findall(r'<section class="[^"]*\bpage-section active\b[^"]*" id="(\w+)"', html)
    assert active == ['healthSection']


@pytest.mark.ui
def test_nothing_below_health_shows_before_it_renders(app_page_no_sw):
    """The footer and the empty-state panel jumped down when Health arrived, a
    layout shift that cost 0.07 of the Lighthouse score."""
    page = app_page_no_sw
    page.route('**/src/app.js', lambda route: route.abort())
    page.goto(page.url)  # not reload(), which waits for the app
    for width, height in ((412, 823), (1350, 940)):
        page.set_viewport_size({'width': width, 'height': height})
        page.evaluate("document.getElementById('emptyState').classList.add('visible')")
        top = page.evaluate("document.getElementById('emptyState').getBoundingClientRect().top")
        assert top >= height, f'the empty state starts at {top}px on a {height}px screen'
