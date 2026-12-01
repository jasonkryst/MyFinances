#!/usr/bin/env python3
"""
Ledger posted date and late-item slip: Settings toggle.
Covers the Settings > Advanced switch for ledgerSlipLateItems and its effect on
where an overdue scheduled item sits in the Ledger projection.
"""

import pytest

from tests.conftest import open_settings_page, pin_clock, seed_state, wait_for_api

TODAY = '2026-12-10'
DUE = '2026-12-08'


def _ledger_date_of(page, name):
    """The date the Ledger projection gives the named row (looked up by name)."""
    return page.evaluate("""async (name) => {
        const app = window.app;
        const txs = await import('/src/ledgerTransactions.js').then(m => m.getLedgerTransactions(app));
        const tx = txs.find(r => r.name === name);
        return tx ? String(tx.date).slice(0, 10) : null;
    }""", name)


@pytest.mark.feature
def test_slip_setting_saves_and_moves_late_row(app_page):
    """Switching 'count overdue items from today' on saves ledgerSlipLateItems
    and moves an unpaid, past-due expense to today in the Ledger; off puts it
    back on its scheduled day."""
    page = app_page
    seed_state(page, {
        'version': '3.0',
        'accounts': [{'id': 9501, 'name': 'Slip Checking', 'type': 'Checking', 'startingBalance': 1000}],
        'expenses': [{'id': 9502, 'name': 'Slip Late Bill', 'category': 'Housing', 'budgetAmount': 100,
                      'date': DUE, 'accountId': 9501}],
    })
    pin_clock(page, TODAY)

    # Off by default: the row stays on its scheduled day.
    assert _ledger_date_of(page, 'Slip Late Bill') == DUE

    open_settings_page(page, 'advanced')
    switch = page.locator('#settingLedgerSlipLateItems')
    assert switch.get_attribute('role') == 'switch'
    assert not switch.is_checked()
    switch.check()
    wait_for_api(page, '/api/settings',
                 lambda rows: any(r['key'] == 'ledgerSlipLateItems' and r['value'] is True for r in rows))
    assert _ledger_date_of(page, 'Slip Late Bill') == TODAY

    switch.uncheck()
    wait_for_api(page, '/api/settings',
                 lambda rows: any(r['key'] == 'ledgerSlipLateItems' and r['value'] is False for r in rows))
    assert _ledger_date_of(page, 'Slip Late Bill') == DUE
