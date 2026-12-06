#!/usr/bin/env python3
"""
Surplus Analysis continues from the Ledger: its "Current balance" is the Ledger's
balance at the start of today, and its upcoming items use the Ledger's real amounts
(overrides, reconciliation snaps), so the chart and the lowest-balance line agree with
the Ledger instead of drifting by everything that has already happened this month.
"""

import pytest

from tests.conftest import pin_clock, seed_state

TODAY = '2026-12-10'


def _state(starting=1000):
    return {
        'version': '3.0',
        'accounts': [{'id': 1, 'name': 'SL Checking', 'type': 'Checking', 'startingBalance': starting}],
        'expenses': [
            {'id': 1, 'name': 'Past Expense', 'category': 'Other', 'budgetAmount': 200, 'date': '2026-12-05', 'accountId': 1},
            {'id': 2, 'name': 'Future Bill', 'category': 'Other', 'budgetAmount': 100, 'date': '2026-12-20', 'accountId': 1},
        ],
        'incomes': [{'id': 1, 'name': 'Past Pay', 'amount': 500, 'frequency': 'monthly', 'firstPayDate': '2026-12-07', 'accountId': 1}],
    }


def _open_surplus(page):
    page.evaluate("() => window.app.switchPage('health')")
    page.wait_for_selector('#healthSurplusResult', timeout=5000)
    page.evaluate("""() => {
        const s = document.getElementById('healthSurplusAcct');
        s.value = String(window.app.accounts[0].id); s.dispatchEvent(new Event('change'));
    }""")
    page.wait_for_selector('#healthSurplusLow', timeout=5000)


def _ledger_balance_on_or_before(page, iso):
    return page.evaluate("""async (iso) => {
        const { getLedgerTransactions } = await import('/src/ledgerTransactions.js');
        const f = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const id = String(window.app.accounts[0].id);
        // getLedgerTransactions returns newest first; _seq is the order the balances were computed in.
        const rows = getLedgerTransactions(window.app).filter(t => String(t.accountId) === id && f(new Date(t.date)) <= iso)
            .sort((a, b) => (new Date(a.date) - new Date(b.date)) || (a._seq - b._seq));
        return rows.length ? rows[rows.length - 1].balance : null;
    }""", iso)


def _breakdown(page):
    text = page.locator('.health-surplus-breakdown').inner_text().replace('−', '-')
    return text


@pytest.mark.feature
def test_current_balance_is_the_ledger_balance_at_the_start_of_today(app_page):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, TODAY)
    _open_surplus(page)
    # Stored balance 1000, but -200 (Dec 5) and +500 (Dec 7) have already happened.
    assert _ledger_balance_on_or_before(page, '2026-12-09') == 1300
    assert 'Current balance $1,300.00' in _breakdown(page).replace('\n', ' ').replace('\t', ' ')
    low = page.locator('#healthSurplusLow').inner_text()
    # The only upcoming item is the -100 bill on Dec 20: the Ledger shows 1,200 there.
    assert _ledger_balance_on_or_before(page, '2026-12-20') == 1200
    assert 'Lowest projected balance: $1,200.00' in low, low


@pytest.mark.feature
def test_a_ledger_amount_override_flows_into_surplus(app_page):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, TODAY)
    # The real bill was -150, not the planned -100: the Ledger shows it, so Surplus must too.
    page.evaluate("""async () => {
        const { getLedgerTransactions } = await import('/src/ledgerTransactions.js');
        const tx = getLedgerTransactions(window.app).find(t => t.name === 'Future Bill');
        window.app.ledgerAmountOverrides = { ...(window.app.ledgerAmountOverrides || {}), [tx.transactionId]: { amount: -150 } };
    }""")
    _open_surplus(page)
    assert _ledger_balance_on_or_before(page, '2026-12-20') == 1150
    low = page.locator('#healthSurplusLow').inner_text()
    assert 'Lowest projected balance: $1,150.00' in low, low
    assert 'Est. expenses (90d) -$150.00' in _breakdown(page).replace('\n', ' ').replace('\t', ' ')


@pytest.mark.feature
def test_surplus_and_ledger_agree_for_any_stored_balance(app_page):
    """The point of the change: however stale the stored balance is, the chart's
    lowest balance is a balance the Ledger shows."""
    page = app_page
    for starting in (0, 250.5, 5136.9):
        seed_state(page, _state(starting))
        pin_clock(page, TODAY)
        _open_surplus(page)
        expected = round(starting + 300 - 100, 2)  # +500 -200 already happened; -100 to come
        assert _ledger_balance_on_or_before(page, '2026-12-20') == pytest.approx(expected)
        low = page.locator('#healthSurplusLow').inner_text().replace(',', '')
        assert f'${expected:.2f}' in low, (starting, low)
