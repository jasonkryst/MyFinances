#!/usr/bin/env python3
"""
Desktop width (#363): the app card uses about 80% of a large window.

`.container` is `max-width: clamp(1200px, 80vw, 2200px)`: laptops keep the old
1200px card, 1920/2560px monitors get 80% of the window, ultra-wide monitors
stop at 2200px, and phones are unchanged. Dialogs that hold lists, split rows
or long prose widen with it; confirms and short forms keep the 460px column.
"""

import pytest

PHONE = {"width": 390, "height": 844}


def _container_width(page, viewport):
    page.set_viewport_size(viewport)
    return page.evaluate("() => document.querySelector('.container').getBoundingClientRect().width")


def _modal_width(page, modal_id):
    """Show a dialog's overlay directly (no open flow needed) and measure its panel."""
    return page.evaluate(
        """(id) => {
            const overlay = document.getElementById(id);
            overlay.classList.remove('hidden');
            const w = overlay.querySelector('.modal-content').getBoundingClientRect().width;
            overlay.classList.add('hidden');
            return w;
        }""",
        modal_id,
    )


@pytest.mark.ui
@pytest.mark.parametrize("width,expected", [(1920, 1536), (2560, 2048)], ids=["1920", "2560"])
def test_container_is_80_percent_of_a_large_window(app_page, width, expected):
    got = _container_width(app_page, {"width": width, "height": 1080})
    assert abs(got - expected) <= 2, f"container at {width}px window is {got}px, expected ~{expected}px (80%)"


@pytest.mark.ui
def test_container_stops_at_2200px_on_ultra_wide(app_page):
    got = _container_width(app_page, {"width": 3440, "height": 1440})
    assert abs(got - 2200) <= 1, f"container at 3440px window is {got}px, expected the 2200px cap"


@pytest.mark.ui
@pytest.mark.parametrize("width", [1280, 1440], ids=["1280", "1440"])
def test_laptop_width_is_unchanged(app_page, width):
    # Never narrower than the old 1200px cap: 80% of a laptop would shrink it.
    got = _container_width(app_page, {"width": width, "height": 900})
    assert abs(got - min(1200, width - 40)) <= 1, f"container at {width}px window is {got}px, expected the old width"


@pytest.mark.ui
def test_phone_layout_is_unchanged(app_page):
    page = app_page
    got = _container_width(page, PHONE)
    assert got <= PHONE["width"], f"container {got}px overflows a {PHONE['width']}px phone"
    assert page.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), "phone has horizontal scroll"


@pytest.mark.ui
@pytest.mark.parametrize("page_name", ["health", "liabilities", "ledger", "accounts", "reports", "strategy", "savings"])
def test_wide_window_pages_have_no_horizontal_scroll(app_page, page_name):
    page = app_page
    page.set_viewport_size({"width": 2560, "height": 1440})
    page.evaluate("(p) => window.app.switchPage(p)", page_name)
    page.wait_for_selector(f'.top-nav [data-page="{page_name}"][aria-current="page"]', state="attached", timeout=10000)
    page.wait_for_load_state("networkidle")
    assert page.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), \
        f"{page_name} page scrolls horizontally at 2560px"


@pytest.mark.ui
@pytest.mark.parametrize("modal_id,expected", [
    ("manualTxModal", 680),
    ("spendingDrilldownModal", 680),
    ("acctBreakdownModal", 680),
    ("calendarDayModal", 680),
    ("keyboardShortcutsModal", 680),
    ("whatsNewModal", 680),
    ("balanceHistoryModal", 960),
    ("settingsModal", 1080),
])
def test_content_dialogs_widen_on_desktop(app_page, modal_id, expected):
    page = app_page
    page.set_viewport_size({"width": 1920, "height": 1080})
    got = _modal_width(page, modal_id)
    assert abs(got - expected) <= 1, f"#{modal_id} panel is {got}px at 1920px, expected {expected}px"


@pytest.mark.ui
@pytest.mark.parametrize("modal_id,cap", [
    ("deleteConfirmModal", 460),
    ("alertModal", 460),
    ("archiveConfirmModal", 460),
    ("updateBalanceModal", 460),
    ("ledgerOverrideModal", 440),
])
def test_confirms_and_short_forms_stay_narrow(app_page, modal_id, cap):
    # Negative case: a yes/no prompt stretched to 680px+ reads worse, so these keep their column.
    page = app_page
    page.set_viewport_size({"width": 2560, "height": 1440})
    got = _modal_width(page, modal_id)
    assert got <= cap + 1, f"#{modal_id} panel is {got}px at 2560px, expected at most {cap}px"


@pytest.mark.ui
@pytest.mark.parametrize("modal_id", ["manualTxModal", "balanceHistoryModal", "whatsNewModal"])
def test_wide_dialogs_still_fit_a_phone(app_page, modal_id):
    page = app_page
    page.set_viewport_size(PHONE)
    got = _modal_width(page, modal_id)
    assert got <= PHONE["width"] * 0.92 + 1, f"#{modal_id} panel is {got}px on a {PHONE['width']}px phone"


# A 1920px window gives 4 cards across (1536px card area), so each card is narrow.
_OVERLAP_JS = """(sel) => {
    const rects = [...document.querySelectorAll(sel)].map(e => e.getBoundingClientRect());
    const bad = [];
    for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
        const a = rects[i], b = rects[j];
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 1 && h > 1) bad.push([i, j]);
    }
    return { count: rects.length, bad };
}"""


def _seed_wide_cards(page):
    from tests.conftest import seed_state
    seed_state(page, {
        "persons": [{"id": 801, "name": "Jay"}, {"id": 802, "name": "Taryn"}, {"id": 803, "name": "Ayda"}],
        "accounts": [
            {"id": 1, "name": "Chk", "type": "Checking", "startingBalance": 4613.18, "personIds": [801]},
            {"id": 4, "name": "Ret", "type": "Retirement", "startingBalance": 161348, "personIds": [801]},
            {"id": 5, "name": "Chk T", "type": "Checking", "startingBalance": 19.94, "personIds": [802]},
        ],
        "incomes": [
            {"id": 11, "name": "Taryn - OSF", "amount": 1900, "frequency": "biweekly", "firstPayDate": "2026-09-04", "accountId": 5, "personIds": [802]},
            {"id": 12, "name": "Jay - Ecolab", "amount": 3488.31, "frequency": "biweekly", "firstPayDate": "2026-09-11", "accountId": 1, "personIds": [801]},
            {"id": 13, "name": "Daycare FSA", "amount": 575, "frequency": "monthly", "firstPayDate": "2026-09-11", "accountId": 1, "personIds": [801]},
            {"id": 14, "name": "Jay - USF Adjunct", "amount": 0.01, "frequency": "semimonthly", "firstPayDate": "2027-01-15", "accountId": 1, "personIds": [801]},
        ],
    })


@pytest.mark.ui
def test_people_kpi_tiles_do_not_overprint_in_narrow_cards(app_page):
    """The People KPI strip wraps its tiles in a narrow card; no tile overlaps
    another and no label is clipped (it used to print one over the next)."""
    page = app_page
    page.set_viewport_size({"width": 1920, "height": 1080})
    _seed_wide_cards(page)
    page.evaluate("window.app.switchPage('people')")
    page.wait_for_selector('#peopleList .income-card .person-kpi-tile', timeout=5000)
    res = page.evaluate(_OVERLAP_JS, '#peopleList .person-kpi-tile')
    assert res['count'] >= 5 and res['bad'] == [], res
    # Text that is wider than its tile spills over the next tile, so every
    # label and value must sit inside its own tile.
    spilled = page.evaluate("""() => [...document.querySelectorAll('#peopleList .person-kpi-tile')].flatMap(tile => {
        const t = tile.getBoundingClientRect();
        return [...tile.querySelectorAll('.person-kpi-label, .person-kpi-value')]
            .filter(e => { const r = e.getBoundingClientRect(); return r.left < t.left - 1 || r.right > t.right + 1; })
            .map(e => e.textContent.trim());
    })""")
    assert spilled == [], f"KPI text spills out of its tile: {spilled}"


@pytest.mark.ui
def test_income_card_buttons_drop_below_the_details_when_narrow(app_page):
    """In a narrow card the Edit/Archive/Delete buttons wrap under the details
    instead of squeezing them into a sliver."""
    page = app_page
    page.set_viewport_size({"width": 1920, "height": 1080})
    _seed_wide_cards(page)
    page.evaluate("window.app.switchPage('income')")
    page.wait_for_selector('.income-list .income-card', timeout=5000)
    res = page.evaluate("""() => [...document.querySelectorAll('.income-list .income-card')].map(card => {
        const info = card.querySelector('.income-card-info').getBoundingClientRect();
        const act = card.querySelector('.debt-actions, .income-card-actions').getBoundingClientRect();
        const overlap = Math.min(info.right, act.right) - Math.max(info.left, act.left) > 1
            && Math.min(info.bottom, act.bottom) - Math.max(info.top, act.top) > 1;
        return { info: Math.round(info.width), overlap };
    })""")
    assert res and all(r['info'] >= 240 and not r['overlap'] for r in res), res


@pytest.mark.ui
def test_settings_rail_rows_do_not_break_words(app_page):
    """Settings rail labels stay whole words ("Appearance", not "Appeara/nce"),
    and the Language value wraps at its spaces rather than mid-word."""
    from tests.conftest import open_settings
    page = app_page
    page.set_viewport_size({"width": 1920, "height": 1080})
    open_settings(page)
    res = page.evaluate("""() => [...document.querySelectorAll('.settings-nav .settings-row')].map(row => {
        const label = row.querySelector('.settings-row-label');
        const value = row.querySelector('.settings-row-value');
        const lh = parseFloat(getComputedStyle(label).lineHeight) || 20;
        const words = label.textContent.trim().split(/\\s+/);
        // A word is intact when the label is no taller than one line per word.
        return { text: label.textContent.trim(), lines: Math.round(label.getBoundingClientRect().height / lh),
                 words: words.length, valueW: value ? value.scrollWidth - value.clientWidth : 0 };
    })""")
    assert res, 'no Settings rail rows'
    broken = [r for r in res if r['lines'] > r['words'] or r['valueW'] > 1]
    assert broken == [], broken
