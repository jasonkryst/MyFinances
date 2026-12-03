#!/usr/bin/env python3
"""
Surplus Analysis: the line under the projected-balance chart naming the lowest
balance and its date, and whether that low is fine, below the minimum reserve
or below zero (text and colour, not colour alone).
"""

import pytest

from tests.conftest import pin_clock

TODAY = '2026-12-10'
DUE = '2026-12-20'


def _open_surplus(page, balance, expense=None):
    page.evaluate("""([balance, expense]) => {
        const app = window.app;
        app.accounts = [{ id: 7001, name: 'Low Checking', type: 'Checking', startingBalance: balance }];
        app.incomes = []; app.bills = []; app.debts = []; app.recurringTemplates = [];
        app.emergencyFunds = []; app.sinkingFunds = [];
        app.expenses = expense ? [{ id: 7002, name: 'Big Purchase', category: 'Other', budgetAmount: expense, date: '2026-12-20', accountId: 7001 }] : [];
        app.switchPage('health');
    }""", [balance, expense])
    page.wait_for_selector('#healthSurplusResult', timeout=5000)
    page.evaluate("""() => {
        const sel = document.getElementById('healthSurplusAcct');
        sel.value = '7001'; sel.dispatchEvent(new Event('change'));
    }""")
    page.wait_for_selector('#healthSurplusLow', timeout=5000)


def _date(page, iso):
    return page.evaluate("async (iso) => (await import('/src/utils.js')).formatShortDate(iso)", iso)


def _low_marker(page):
    """(index, colour) of the enlarged low-point marker on the projected-balance chart."""
    return page.evaluate("""() => {
        const c = window.app._healthSurplusSparkline;
        const ds = c.data.datasets[0];
        const radii = ds.pointRadius;
        const i = radii.findIndex(r => r === 5);
        return { index: i, count: radii.filter(r => r === 5).length, colour: ds.pointBackgroundColor[i], balance: ds.data[i] };
    }""")


@pytest.mark.feature
def test_low_stays_above_the_reserve(app_page):
    page = app_page
    pin_clock(page, TODAY)
    _open_surplus(page, 50000, expense=2000)
    low = page.locator('#healthSurplusLow')
    text = low.inner_text()
    assert 'Lowest projected balance: $48,000.00' in text and _date(page, DUE) in text, text
    assert 'Stays above your minimum reserve' in text, text
    assert 'health-surplus-low--ok' in low.get_attribute('class')
    marker = _low_marker(page)
    assert marker['count'] == 1 and marker['balance'] == 48000, marker


@pytest.mark.feature
def test_low_dips_below_the_reserve_but_stays_positive(app_page):
    page = app_page
    pin_clock(page, TODAY)
    # Reserve = 2000 net outflow + the default 20% cushion (400) = 2400; the balance
    # falls to 1000: positive, but under the reserve (and the surplus is still +600).
    _open_surplus(page, 3000, expense=2000)
    low = page.locator('#healthSurplusLow')
    text = low.inner_text()
    assert 'Lowest projected balance: $1,000.00' in text and _date(page, DUE) in text, text
    assert 'Below your minimum reserve of $2,400.00' in text, text
    assert 'health-surplus-low--low' in low.get_attribute('class')
    assert page.locator('.health-surplus-dip-warning').count() == 0, "superseded by the line under the chart"


@pytest.mark.feature
def test_low_below_zero_is_overdrawn(app_page):
    page = app_page
    pin_clock(page, TODAY)
    _open_surplus(page, 100, expense=2000)
    low = page.locator('#healthSurplusLow')
    text = low.inner_text()
    assert 'Lowest projected balance: -$1,900.00' in text and _date(page, DUE) in text, text
    assert 'Overdrawn' in text, text
    assert 'health-surplus-low--negative' in low.get_attribute('class')


@pytest.mark.feature
def test_three_states_look_different_and_the_marker_follows(app_page):
    page = app_page
    pin_clock(page, TODAY)
    seen = {}
    for name, balance in (('ok', 50000), ('low', 3000), ('negative', 100)):
        _open_surplus(page, balance, expense=2000)
        seen[name] = (
            page.evaluate("() => getComputedStyle(document.getElementById('healthSurplusLow')).color"),
            _low_marker(page)['colour'],
        )
    assert len({v[0] for v in seen.values()}) == 3, f"text colours must differ: {seen}"
    assert len({v[1] for v in seen.values()}) == 3, f"marker colours must differ: {seen}"


@pytest.mark.feature
@pytest.mark.parametrize('dark', [False, True])
def test_low_line_text_has_enough_contrast(app_page, dark):
    from tests.ui.contrast_utils import set_theme, text_contrast
    page = app_page
    pin_clock(page, TODAY)
    for balance in (3000, 100):  # below the reserve (orange), below zero (red)
        _open_surplus(page, balance, expense=2000)
        set_theme(page, dark=dark)
        res = text_contrast(page.locator('#healthSurplusLow'))
        assert res['ratio'] >= 4.5, f"balance {balance}, dark={dark}: {res}"


@pytest.mark.feature
def test_no_projected_transactions_reads_today(app_page):
    page = app_page
    pin_clock(page, TODAY)
    _open_surplus(page, 5000)
    text = page.locator('#healthSurplusLow').inner_text()
    assert 'Lowest projected balance: $5,000.00 (today)' in text, text
