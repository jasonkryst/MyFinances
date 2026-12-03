#!/usr/bin/env python3
"""
Ledger hidden columns: a column the user hides is hidden in the header AND in every
body row, including after the table re-renders (the Amount, Balance and Cleared cells
used to carry two `class` attributes, so the browser kept only the first and the cells
stayed visible under a hidden header).
"""

import pytest

from tests.conftest import pin_clock, seed_state

STATE = {
    'version': '3.0',
    'accounts': [{'id': 1, 'name': 'HC Checking', 'type': 'Checking', 'startingBalance': 1000}],
    'expenses': [{'id': 1, 'name': 'HC Bill', 'category': 'Housing', 'budgetAmount': 100,
                  'date': '2026-12-20', 'accountId': 1}],
}


def _hide(page, columns):
    page.evaluate("""async (columns) => {
        const settings = await import('/src/settings.js');
        settings.setSetting(window.app, settings.LEDGER_HIDDEN_COLUMNS, columns);
        window.app._ledgerDateRange = 'all';
        window.app.switchPage('ledger');
        window.app.refreshCurrentPageData();
    }""", columns)
    # Attached, not visible: the Cleared column may be one of the hidden ones.
    page.wait_for_selector('#ledgerTableContainer tbody tr [data-ledger-cleared]', state='attached', timeout=10000)


def _display(page, col, scope):
    return page.evaluate("""([col, scope]) => [...document.querySelectorAll(`#ledgerTableContainer ${scope} [data-col="${col}"]`)]
        .map(el => getComputedStyle(el).display)""", [col, scope])


@pytest.mark.feature
def test_hidden_columns_are_hidden_in_every_row_not_just_the_header(app_page):
    page = app_page
    seed_state(page, STATE)
    pin_clock(page, '2026-12-10')
    _hide(page, 'amount,balance,cleared')

    for col in ('amount', 'balance', 'cleared'):
        head = _display(page, col, 'thead')
        body = _display(page, col, 'tbody')
        assert head and set(head) == {'none'}, f'{col} header: {head}'
        assert body and set(body) == {'none'}, f'{col} body cells must be hidden too: {body}'
    # The columns that were not hidden stay.
    for col in ('date', 'account', 'name'):
        assert 'none' not in _display(page, col, 'tbody'), col


@pytest.mark.feature
def test_hiding_a_column_keeps_its_other_classes(app_page):
    """Hidden cells still carry their own styling classes (alignment, colour), and
    the cell's hidden class is one of them rather than a replacement."""
    page = app_page
    seed_state(page, STATE)
    pin_clock(page, '2026-12-10')
    _hide(page, 'amount,balance')
    classes = page.evaluate("""() => Object.fromEntries(['amount', 'balance'].map(c =>
        [c, document.querySelector(`#ledgerTableContainer tbody td[data-col="${c}"]`).className]))""")
    for col, cls in classes.items():
        assert 'ledger-col-hidden' in cls and 'text-right' in cls, (col, cls)
