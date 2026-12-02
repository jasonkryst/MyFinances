#!/usr/bin/env python3
"""
Ledger running-balance colours.
A balance below the account's low balance threshold is orange, below zero is red
(red wins); an account with no threshold is never orange. A visible word marks
each state so colour is not the only signal.
"""

import pytest

from tests.conftest import pin_clock, seed_state
from tests.ui.contrast_utils import set_theme, text_contrast

TODAY = '2026-12-01'


def _state():
    return {
        'version': '3.0',
        'accounts': [
            {'id': 9701, 'name': 'BC Threshold', 'type': 'Checking', 'startingBalance': 600,
             'lowBalanceThreshold': 500},
            {'id': 9702, 'name': 'BC Plain', 'type': 'Checking', 'startingBalance': 100},
        ],
        'expenses': [
            {'id': 9711, 'name': 'BC Low Bill', 'category': 'Housing', 'budgetAmount': 200,
             'date': '2026-12-04', 'accountId': 9701},
            {'id': 9712, 'name': 'BC Negative Bill', 'category': 'Housing', 'budgetAmount': 500,
             'date': '2026-12-05', 'accountId': 9701},
            {'id': 9713, 'name': 'BC Plain Small', 'category': 'Housing', 'budgetAmount': 10,
             'date': '2026-12-04', 'accountId': 9702},
            {'id': 9714, 'name': 'BC Plain Overdrawn', 'category': 'Housing', 'budgetAmount': 150,
             'date': '2026-12-06', 'accountId': 9702},
        ],
    }


def _open_ledger(page):
    page.evaluate("""() => {
        const app = window.app;
        app._ledgerDateRange = 'all';
        app._ledgerSortKey = 'date';
        app._ledgerSortDir = 'asc';
        app._ledgerPageSize = 100;
        app.switchPage('ledger');
    }""")
    page.wait_for_selector('#ledgerSection.active', timeout=5000)
    page.wait_for_selector('#ledgerTableContainer tbody tr [data-ledger-cleared]', timeout=10000)


def _balance_cell(page, name):
    return page.locator('#ledgerTableContainer tbody tr', has_text=name).locator('td[data-col="balance"]')


@pytest.mark.feature
def test_balance_colours_follow_threshold_and_zero(app_page):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, TODAY)
    _open_ledger(page)

    low = _balance_cell(page, 'BC Low Bill')
    assert 'ledger-balance--low' in low.get_attribute('class')
    assert 'ledger-balance--negative' not in low.get_attribute('class')
    assert 'Low' in low.text_content()
    assert '$400.00' in low.text_content()

    negative = _balance_cell(page, 'BC Negative Bill')
    assert 'ledger-balance--negative' in negative.get_attribute('class')
    assert 'ledger-balance--low' not in negative.get_attribute('class')
    assert 'Overdrawn' in negative.text_content()

    # No threshold: a healthy balance is plain, an overdrawn one is red, never orange.
    plain = _balance_cell(page, 'BC Plain Small')
    assert 'ledger-balance' not in plain.get_attribute('class')
    assert 'Low' not in plain.text_content()
    plain_neg = _balance_cell(page, 'BC Plain Overdrawn')
    assert 'ledger-balance--negative' in plain_neg.get_attribute('class')

    # Orange and red look different, and the flag has an accessible name.
    colours = page.evaluate("""() => [...document.querySelectorAll('#ledgerTableContainer td[data-col="balance"]')]
        .map(td => [td.className, getComputedStyle(td).color])""")
    by_class = {}
    for cls, colour in colours:
        if 'ledger-balance--low' in cls:
            by_class['low'] = colour
        elif 'ledger-balance--negative' in cls:
            by_class['negative'] = colour
        else:
            by_class['plain'] = colour
    assert len({by_class['low'], by_class['negative'], by_class['plain']}) == 3
    assert low.locator('.ledger-balance-flag').get_attribute('aria-label')
    assert negative.locator('.ledger-balance-flag').get_attribute('aria-label')


@pytest.mark.feature
@pytest.mark.parametrize('dark', [False, True])
def test_balance_colours_meet_contrast(app_page, dark):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, TODAY)
    _open_ledger(page)
    set_theme(page, dark=dark)
    for name in ('BC Low Bill', 'BC Negative Bill'):
        res = text_contrast(_balance_cell(page, name))
        assert res['ratio'] >= 4.5, f"{name} contrast {res['ratio']} (dark={dark})"
