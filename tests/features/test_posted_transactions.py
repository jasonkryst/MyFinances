#!/usr/bin/env python3
"""
Posted transactions (#690, #811).
Marking a Ledger row Cleared stores a posted row for that occurrence; the row
keeps the Ledger as it was when the bill is edited or deleted later; un-clearing
removes it and the projected occurrence returns.
"""

import pytest
from playwright.sync_api import expect

from tests.conftest import pin_clock, seed_state, wait_for_api, wait_for_app_ready

TODAY = '2026-12-20'
DUE = '2026-12-15'
POSTED_ON = '2026-12-17'
NAME = 'PT Rent'
RENAMED = 'PT Rent Renamed'


def _state():
    return {
        'version': '3.0',
        'accounts': [{'id': 9701, 'name': 'PT Checking', 'type': 'Checking', 'startingBalance': 5000}],
        'bills': [{'id': 9702, 'name': NAME, 'amount': 1200, 'dueDay': 15, 'category': 'Housing', 'accountId': 9701}],
    }


def _key(page, date=DUE):
    """The Ledger key of the bill's occurrence on `date` (server ids are reassigned on seed)."""
    return page.evaluate(
        "(date) => `bill|${window.app.bills[0].id}|${window.app.accounts[0].id}|${date}`", date)


def _ledger_rows(page, name):
    """Ledger rows with this name: the projection's own output, not the DOM."""
    return page.evaluate("""async (name) => {
        const m = await import('/src/ledgerTransactions.js');
        return m.getLedgerTransactions(window.app).filter(r => r.name === name)
            .map(r => ({ date: String(r.date).slice(0, 10), dueDate: r.dueDate, amount: r.amount, cleared: r.cleared }));
    }""", name)


def _month_balance(page, year, month):
    return page.evaluate("""async ([y, m]) => {
        const { computeAccountBalance } = await import('/src/accounts.js');
        return computeAccountBalance(window.app, window.app.accounts[0].id, y, m);
    }""", [year, month])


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


def _post_the_bill(page):
    """Tick the December occurrence and confirm the prompt with a posted date."""
    key = _key(page)
    page.click(f'[data-ledger-cleared="{key}"]')
    expect(page.locator('#ledgerPostedDateModal')).to_be_visible(timeout=5000)
    page.wait_for_selector('#ledgerPostedDateInput:focus', timeout=5000)
    page.fill('#ledgerPostedDateInput', POSTED_ON)
    page.click('#ledgerPostedDateConfirmBtn')
    expect(page.locator('#ledgerPostedDateModal')).to_have_count(0, timeout=5000)
    return key


def _setup(page):
    seed_state(page, _state())
    pin_clock(page, TODAY)
    _open_ledger(page)
    return _post_the_bill(page)


@pytest.mark.feature
def test_clearing_stores_a_posted_row_with_the_snapshot(app_page):
    """Ticking Cleared stores one posted row: the occurrence date, the posted
    date from the prompt, the amount, name and category as they were."""
    page = app_page
    _setup(page)
    rows = wait_for_api(page, '/api/posted-transactions', lambda rs: len(rs) == 1)
    row = rows[0]
    assert row['sourceType'] == 'bill'
    assert row['occurrenceDate'] == DUE
    assert row['postedDate'] == POSTED_ON
    assert row['amount'] == -1200
    assert row['name'] == NAME
    assert row['category'] == 'Housing'
    assert row['transferGroupId'] is None


@pytest.mark.feature
def test_template_edits_do_not_change_the_posted_occurrence(app_page):
    """Changing the bill's day, amount and name afterwards leaves December as it
    was (one row, on its posted date, with the old amount and name) and moves
    only the future; the same holds after a reload, from the server's copy."""
    page = app_page
    _setup(page)
    wait_for_api(page, '/api/posted-transactions', lambda rs: len(rs) == 1)
    balance_before = _month_balance(page, 2026, 11)

    page.evaluate(f"""() => {{
        const bill = window.app.bills[0];
        bill.dueDay = 25;
        bill.amount = 1500;
        bill.name = '{RENAMED}';
    }}""")

    def check():
        old = _ledger_rows(page, NAME)
        new = _ledger_rows(page, RENAMED)
        assert old == [{'date': POSTED_ON, 'dueDate': DUE, 'amount': -1200, 'cleared': True}], old
        assert not [r for r in new if r['date'].startswith('2026-12')], 'no duplicate December row under the new name'
        assert any(r['date'] == '2027-01-25' and r['amount'] == -1500 for r in new), new
        assert _month_balance(page, 2026, 11) == balance_before

    check()

    # The edit above lived only in memory; reload and the server's rows alone
    # must give the same answer for the posted occurrence.
    page.reload()
    wait_for_app_ready(page)
    # (the in-memory edit is gone, so the bill generates under its original name again)
    december = [r for r in _ledger_rows(page, NAME) if r['date'].startswith('2026-12')]
    assert december == [{'date': POSTED_ON, 'dueDate': DUE, 'amount': -1200, 'cleared': True}], december


@pytest.mark.feature
def test_a_deleted_bill_keeps_its_posted_occurrence(app_page):
    """Deleting the bill removes its future rows but the posted occurrence stays,
    with its name and amount, and the month balance is unchanged."""
    page = app_page
    _setup(page)
    wait_for_api(page, '/api/posted-transactions', lambda rs: len(rs) == 1)
    balance_before = _month_balance(page, 2026, 11)
    page.evaluate("() => { window.app.bills = []; }")
    rows = _ledger_rows(page, NAME)
    assert rows == [{'date': POSTED_ON, 'dueDate': DUE, 'amount': -1200, 'cleared': True}], rows
    assert _month_balance(page, 2026, 11) == balance_before


@pytest.mark.feature
def test_unclearing_removes_the_row_and_restores_the_projection(app_page):
    """Un-ticking Cleared deletes the posted row (server and app) and the Ledger
    shows the projected occurrence again, on its scheduled date."""
    page = app_page
    key = _setup(page)
    wait_for_api(page, '/api/posted-transactions', lambda rs: len(rs) == 1)

    page.uncheck(f'[data-ledger-cleared="{key}"]')
    wait_for_api(page, '/api/posted-transactions', lambda rs: len(rs) == 0)
    wait_for_api(page, '/api/ledger-cleared', lambda rs: len(rs) == 0)
    assert page.evaluate("() => window.app.postedTransactions.length") == 0
    december = [r for r in _ledger_rows(page, NAME) if r['date'].startswith('2026-12')]
    assert december == [{'date': DUE, 'dueDate': DUE, 'amount': -1200, 'cleared': False}], december


@pytest.mark.feature
def test_quick_clear_then_unclear_leaves_nothing_behind(app_page):
    """Ticking and un-ticking in quick succession (before the first save can
    return) ends with no posted row and no Cleared entry, on the server too."""
    page = app_page
    seed_state(page, _state())
    pin_clock(page, TODAY)
    _open_ledger(page)
    key = _post_the_bill(page)
    page.uncheck(f'[data-ledger-cleared="{key}"]')
    wait_for_api(page, '/api/ledger-cleared', lambda rs: len(rs) == 0)
    wait_for_api(page, '/api/posted-transactions', lambda rs: len(rs) == 0)
    page.reload()
    wait_for_app_ready(page)
    assert page.evaluate("() => window.app.postedTransactions.length") == 0
    assert [r['cleared'] for r in _ledger_rows(page, NAME) if r['date'].startswith('2026-12')] == [False]


@pytest.mark.feature
def test_editing_the_posted_date_updates_the_row(app_page):
    """Re-posting the occurrence on another day moves the row on the server."""
    page = app_page
    key = _setup(page)
    wait_for_api(page, '/api/posted-transactions', lambda rs: len(rs) == 1 and rs[0]['postedDate'] == POSTED_ON)
    page.click(f'[data-ledger-edit-posted="{key}"]')
    expect(page.locator('#ledgerPostedDateModal')).to_be_visible(timeout=5000)
    page.wait_for_selector('#ledgerPostedDateInput:focus', timeout=5000)
    page.fill('#ledgerPostedDateInput', '2026-12-18')
    page.click('#ledgerPostedDateConfirmBtn')
    expect(page.locator('#ledgerPostedDateModal')).to_have_count(0, timeout=5000)
    rows = wait_for_api(page, '/api/posted-transactions', lambda rs: len(rs) == 1 and rs[0]['postedDate'] == '2026-12-18')
    assert rows[0]['occurrenceDate'] == DUE
