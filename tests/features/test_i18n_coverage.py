#!/usr/bin/env python3
"""
i18n dictionary-parity guards (issue #317): es.js/pl.js carry exactly en.js's key
set, every translation keeps the same {placeholder} tokens as its English source,
and no value is an untranslated English stub.

The pseudo-locale render guard lives in test_i18n_render_guard.py and
test_i18n_render_guard_empty.py; TRANSLATED_PAGES and NON_TRANSLATABLE are in
i18n_render_support.py (issue #527).
"""

import pytest

from tests.conftest import BASE_URL

LOCALES_URL = BASE_URL.rstrip('/') + '/src/locales/'


def _load_dicts(page):
    return page.evaluate(f"""async () => {{
        const load = async (c) => (await import('{LOCALES_URL}' + c + '.js?parity')).default;
        // #962: English is en.js plus the page strings in enPages.js.
        return {{ en: {{ ...(await load('en')), ...(await load('enPages')) }}, es: await load('es'), pl: await load('pl') }};
    }}""")


# ---------------------------------------------------------------- parity

@pytest.mark.feature
@pytest.mark.parametrize('locale', ['es', 'pl'])
def test_locale_has_every_english_key(app_page, locale):
    dicts = _load_dicts(app_page)
    missing = sorted(set(dicts['en']) - set(dicts[locale]))
    assert not missing, f'{locale}.js is missing {len(missing)} key(s): {missing[:20]}'


@pytest.mark.feature
@pytest.mark.parametrize('locale', ['es', 'pl'])
def test_locale_has_no_orphan_keys(app_page, locale):
    dicts = _load_dicts(app_page)
    extra = sorted(set(dicts[locale]) - set(dicts['en']))
    assert not extra, f'{locale}.js has keys not in en.js: {extra[:20]}'


@pytest.mark.feature
@pytest.mark.parametrize('locale', ['es', 'pl'])
def test_locale_placeholders_match_english(app_page, locale):
    import re
    dicts = _load_dicts(app_page)
    tok = re.compile(r'\{(\w+)\}')
    bad = [k for k, v in dicts['en'].items()
           if k in dicts[locale] and set(tok.findall(v)) != set(tok.findall(dicts[locale][k]))]
    assert not bad, f'{locale}.js placeholder mismatch: {bad[:20]}'


@pytest.mark.feature
@pytest.mark.parametrize('locale', ['es', 'pl'])
def test_locale_values_are_nonempty_strings(app_page, locale):
    dicts = _load_dicts(app_page)
    bad = [k for k, v in dicts[locale].items() if not isinstance(v, str) or not v.strip()]
    assert not bad, f'{locale}.js has empty/non-string values: {bad[:20]}'


# Keys whose translation legitimately equals the English text (acronyms,
# proper nouns, words spelled the same). Anything else identical to en.js is
# an untranslated stub — #317 found 54 Retirement "stubs" hiding behind parity.
SAME_AS_ENGLISH = {
    'es': {'monthReview.upItem', 'spendingRule.lineNoIncome', 'backupStatus.sizeB', 'backupStatus.sizeKB', 'backupStatus.sizeMB', 'backupStatus.sizeGB', 'nav.strategy', 'health.personDti', 'retirement.coastTitle', 'accounts.sortApyAsc',
           'accounts.sortApyDesc', 'homePurchase.pmiBelowValue', 'income.estBadge', 'savings.autoTag',
           'debts.updateOriginal', 'recurring.total', 'ownership.totalLabel', 'reports.spendDrillTitle', 'reports.no', 'reports.spendTotal',
           'ledger.originalAmount', 'people.dtiBadge', 'settings.backup.skippedItem', 'import.mergeSkippedItem',
           'strategy.comparePlanA', 'strategy.comparePlanB', 'strategy.commitRowPlan'},  # #312: 'Plan A/B' is Spanish too
    'pl': {'monthReview.upItem', 'spendingRule.lineNoIncome', 'backupStatus.sizeB', 'backupStatus.sizeKB', 'backupStatus.sizeMB', 'backupStatus.sizeGB', 'backupStatus.state.ok', 'nav.strategy', 'health.personDti', 'retirement.coastTitle', 'accounts.apyBadge',
           'accounts.sortApyAsc', 'accounts.sortApyDesc', 'savings.autoTag',
           'modals.ok', 'breakEven.start', 'category.transport', 'reports.spendDrillTitle',
           'ledger.statusLabel', 'people.dtiBadge', 'settings.backup.skippedItem', 'import.mergeSkippedItem',
           'strategy.comparePlanA', 'strategy.comparePlanB', 'strategy.commitRowPlan'},  # #312: 'Plan A/B' is Polish too
}


@pytest.mark.feature
@pytest.mark.parametrize('locale', ['es', 'pl'])
def test_locale_values_are_not_english_stubs(app_page, locale):
    dicts = _load_dicts(app_page)
    same = sorted(k for k, v in dicts['en'].items()
                  if dicts[locale].get(k) == v and k not in SAME_AS_ENGLISH[locale])
    assert not same, (f'{locale}.js has {len(same)} value(s) identical to English — translate them '
                      f'or add to SAME_AS_ENGLISH: {same[:20]}')


@pytest.mark.feature
@pytest.mark.parametrize('locale', ['es', 'pl'])
def test_same_as_english_allowlist_has_no_stale_entries(app_page, locale):
    dicts = _load_dicts(app_page)
    stale = sorted(k for k in SAME_AS_ENGLISH[locale] if dicts[locale].get(k) != dicts['en'].get(k))
    assert not stale, f'remove from SAME_AS_ENGLISH[{locale!r}]: {stale}'


@pytest.mark.feature
def test_set_locale_rerenders_current_non_health_page(app_page):
    """setLocale re-renders whichever page is open, not just Health."""
    page = app_page
    page.evaluate("""async () => {
        window.app.switchPage('retirement');
        await window.app.renderRetirementPage();
    }""")
    page.wait_for_selector('#retirementSection h2')
    before = page.inner_text('#retirementSection h2').strip()
    page.evaluate("() => window.app.setLocale('es')")
    page.wait_for_function(
        "(b) => document.querySelector('#retirementSection h2')?.textContent.trim() !== b", arg=before)
    assert 'Jubilación' in page.inner_text('#retirementSection h2')


# ------------------------------------------------- page strings (#962)

@pytest.mark.feature
def test_lazy_pages_wait_for_their_strings(app_page_no_sw):
    """The English strings only lazy pages use are in enPages.js, off the first
    page. Holding that file back: the landing page still paints (the ready
    marker waits for the second tier, so it waits too), and a lazy page waits
    for its strings instead of showing raw keys."""
    page = app_page_no_sw
    held = []
    page.route('**/src/locales/enPages.js*', lambda route: held.append(route))
    # Not page.reload(): the harness wraps it to wait for the ready marker.
    with page.expect_navigation(wait_until='domcontentloaded'):
        page.evaluate("() => location.reload()")
    page.wait_for_selector('#healthSection.active', state='attached', timeout=20000)
    assert page.evaluate("() => document.documentElement.dataset.appReady") != 'true'
    page.evaluate("() => { window.app.switchPage('strategy', { subTab: 'scenarios' }); }")
    # The second tier itself is loaded and evaluated: before #962's wait, the
    # page would render here with raw keys.
    page.evaluate("async () => { await import('/src/appFeatures.js'); await import('/src/scenarios.js'); }")
    assert held, 'enPages.js was never requested'
    assert page.locator('#scenariosRoot').inner_text() == ''
    for route in held:
        route.continue_()
    page.wait_for_selector('#scenariosRoot #scnResults', timeout=10000)
    page.wait_for_selector('html[data-app-ready="true"]', timeout=10000)
    text = page.locator('#scenariosRoot').inner_text()
    assert 'scenarios.' not in text, text[:300]
    assert 'Baseline and scenario' in text


@pytest.mark.feature
def test_first_page_needs_no_page_strings(app_page_no_sw):
    """#965: en.js keeps only the keys the first page may use; everything else
    is in enPages.js. Holding enPages.js back, the signed-in first page (Health
    with data, the header, the hidden pages' static markup) shows none of its
    keys raw, in text or in an accessible name."""
    import pathlib
    import re
    from tests.conftest import seed_state
    from tests.features.i18n_render_support import SEEDED_STATE
    page = app_page_no_sw
    seed_state(page, SEEDED_STATE)
    source = (pathlib.Path(__file__).resolve().parents[2] / 'src' / 'locales' / 'enPages.js').read_text(encoding='utf-8')
    page_keys = set(re.findall(r"^\s+['\"]([^'\"]+)['\"]\s*:", source, re.M))
    assert len(page_keys) > 1000
    held = []
    page.route('**/src/locales/enPages.js*', lambda route: held.append(route))
    with page.expect_navigation(wait_until='domcontentloaded'):
        page.evaluate("() => location.reload()")
    page.wait_for_selector('#healthSection.active .health-metric-card', timeout=20000)
    assert page.evaluate("() => document.documentElement.dataset.appReady") != 'true'
    shown = page.evaluate("""() => {
        const out = [];
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) out.push(walker.currentNode.nodeValue);
        for (const el of document.querySelectorAll('[title],[aria-label],[placeholder],[alt]')) {
            for (const a of ['title', 'aria-label', 'placeholder', 'alt']) if (el.hasAttribute(a)) out.push(el.getAttribute(a));
        }
        out.push(document.title);
        return out.join('\\n');
    }""")
    assert held, 'enPages.js was never requested'
    tokens = set(re.findall(r'[A-Za-z][\w-]*(?:\.[\w-]+)+', shown))
    raw = sorted(tokens & page_keys)
    assert raw == [], raw[:20]
    for route in held:
        route.continue_()
