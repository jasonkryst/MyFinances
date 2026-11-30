#!/usr/bin/env python3
"""
401(k) loan deductions in the Ledger, Reports and Forecast.

The repayment is a post-tax payroll deduction on EACH payday of the income it is
taken from, so a biweekly month with three paydays shows three debt rows, each
from the income's deposit account. Reports, the Forecast balance and the Ledger
all read the same projection, so they agree on the month's total.
"""
import re

import pytest

from tests.conftest import pin_clock, seed_state, wait_for_api

LOAN = 'Work Loan'
# 2026-01-02 is a Friday: biweekly paydays are Jan 2, 16, 30 and Feb 13, 27.
PINNED = '2026-01-14'

_PRELUDE = "const app = window.app; const y = 2026, m = 0;"


def _state(loan_extra=None, income_extra=None):
    loan = {'id': 2, 'name': LOAN, 'debtType': 'retirementLoan', 'accountBalance': 2600,
            'originalBalance': 2600, 'interestRate': 0, 'debtStartDate': '2026-01-01', 'category': 'Loan',
            'retirementAccountId': 2, 'incomeId': 1, 'loanPayments': 26, 'paycheckPayment': 100}
    loan.update(loan_extra or {})
    income = {'id': 1, 'name': 'Job', 'amount': 2000, 'frequency': 'biweekly',
              'firstPayDate': '2026-01-02', 'accountId': 1}
    income.update(income_extra or {})
    return {
        'accounts': [
            {'id': 1, 'name': 'Checking', 'type': 'Checking', 'startingBalance': 5000},
            {'id': 2, 'name': 'Work 401k', 'type': 'Retirement', 'retirementSubtype': '401k', 'startingBalance': 50000},
        ],
        'incomes': [income],
        'debts': [loan],
    }


def _open_ledger_all(page):
    page.evaluate("() => window.app.switchPage('ledger')")
    page.wait_for_selector('#ledgerSection.active', timeout=5000)
    page.select_option('#ledgerDateRange', 'all')
    page.select_option('#ledgerPageSize', '100')
    page.wait_for_selector('#ledgerTableContainer tbody tr', timeout=10000)


def _loan_rows(page, month=None):
    """Loan rows; `month` ('Jan', 'Feb') keeps the rows dated in that month (the Ledger
    shows the whole window, so a test picks the month it is about)."""
    rows = page.locator('#ledgerTableContainer tbody tr').filter(has=page.locator('td[data-col="name"]', has_text=LOAN))
    if month:
        rows = rows.filter(has=page.locator('td[data-col="date"]', has_text=month))
    return rows


def _ids(page):
    """The ids the server assigned on import: (loan id, checking id)."""
    return page.evaluate("() => [window.app.debts[0].id, window.app.accounts.find(a => a.name === 'Checking').id]")


@pytest.mark.feature
def test_ledger_shows_one_row_per_payday_with_amount_and_account(app_page):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, PINNED)
    _open_ledger_all(page)

    rows = _loan_rows(page, 'Jan')
    assert rows.count() == 3
    for i in range(3):
        row = rows.nth(i)
        assert '100.00' in row.locator('td[data-col="amount"]').inner_text()
        assert row.locator('td[data-col="account"]').inner_text().strip() == 'Checking'
    days = sorted(int(re.search(r'(\d{1,2})', rows.nth(i).locator('td[data-col="date"]').inner_text().replace('Jan', '')).group(1))
                  for i in range(3))
    assert days == [2, 16, 30]


@pytest.mark.feature
def test_ledger_row_count_follows_the_paydays_of_the_month(app_page):
    """A month with two paydays has two rows, not three."""
    page = app_page
    seed_state(page, _state())
    pin_clock(page, '2026-02-10')
    _open_ledger_all(page)
    assert _loan_rows(page, 'Feb').count() == 2


@pytest.mark.feature
def test_ledger_has_no_loan_rows_for_an_archived_loan_or_a_missing_income(app_page):
    page = app_page
    seed_state(page, _state({'archived': True}))
    pin_clock(page, PINNED)
    _open_ledger_all(page)
    assert _loan_rows(page).count() == 0

    seed_state(page, _state({'incomeId': None}))
    pin_clock(page, PINNED)
    _open_ledger_all(page)
    assert _loan_rows(page).count() == 0


@pytest.mark.feature
def test_income_end_date_stops_the_deductions(app_page):
    page = app_page
    seed_state(page, _state(income_extra={'endDate': '2026-01-16'}))
    pin_clock(page, PINNED)
    _open_ledger_all(page)
    assert _loan_rows(page, 'Jan').count() == 2
    assert _loan_rows(page, 'Feb').count() == 0


@pytest.mark.feature
def test_clearing_a_loan_row_persists_across_reload(app_page):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, PINNED)
    _open_ledger_all(page)

    loan_id, checking_id = _ids(page)
    key = f'debt|{loan_id}|{checking_id}|2026-01-16'
    box = page.locator(f'[data-ledger-cleared="{key}"]')
    box.wait_for(timeout=10000)
    assert not box.is_checked()
    box.click()
    # The Ledger's toggle calls app.syncRecurringPaidFromLedger([key]) like any row;
    # a debt key matches no recurring template, so nothing else is written.
    wait_for_api(page, '/api/ledger-cleared', lambda rows: any(r['clearedKey'] == key for r in rows))

    page.reload()
    _open_ledger_all(page)
    assert page.locator(f'[data-ledger-cleared="{key}"]').is_checked()
    # Only that payday is cleared.
    assert not page.locator(f'[data-ledger-cleared="debt|{loan_id}|{checking_id}|2026-01-02"]').is_checked()


@pytest.mark.feature
def test_reports_and_forecast_include_the_deductions_and_agree(app_page):
    page = app_page
    seed_state(page, _state())
    pin_clock(page, PINNED)
    _, checking_id = _ids(page)
    res = page.evaluate("async (checkingId) => {" + _PRELUDE + """
        const led = await import('/src/ledgerTransactions.js');
        const cf = (await import('/src/reportsCashFlow.js')).computeMonthCashFlowTotals(app, y, m);
        const sm = (await import('/src/reportsSummary.js')).computeReportsSummaryMetrics(app, 'month', new Date(y, m, 1)).cashFlow;
        const vr = (await import('/src/reportsVariance.js'))._classifyMonthTotals(led.getLedgerTransactionsForMonth(app, y, m));
        const feb = (await import('/src/reportsCashFlow.js')).computeMonthCashFlowTotals(app, y, 1);
        return { cf, sm, vr, janBalance: app.computeAccountBalance(checkingId, y, m), febDebt: feb.debtMin };
    }""", checking_id)
    for key in ('cf', 'sm', 'vr'):
        assert res[key]['debtMin'] == pytest.approx(300), key
    assert res['febDebt'] == pytest.approx(200)
    # Forecast balance: 5000 start + 3 paydays of 2000 - 3 deductions of 100.
    assert res['janBalance'] == pytest.approx(5000 + 6000 - 300)


@pytest.mark.feature
def test_a_loan_paid_off_early_keeps_its_past_rows_and_cleared_state(app_page):
    """Update Balance to 0 on 2026-02-10 stops only the deductions after that day: January's
    three rows (and their Cleared flag) stay, February's 13th and 27th paydays are gone."""
    page = app_page
    seed_state(page, _state({'accountBalance': 0, 'updatedAt': '2026-02-10'}))
    pin_clock(page, '2026-02-10')
    loan_id, checking_id = _ids(page)
    key = f'debt|{loan_id}|{checking_id}|2026-01-16'
    page.evaluate("""async (key) => {
        const app = window.app;
        const rec = { clearedKey: key, clearedAt: '2026-01-16T12:00:00.000Z' };
        app.ledgerClearedTransactions[key] = rec;
    }""", key)
    _open_ledger_all(page)
    assert _loan_rows(page, 'Jan').count() == 3
    assert _loan_rows(page, 'Feb').count() == 0
    assert page.locator(f'[data-ledger-cleared="{key}"]').is_checked()
    # The balance of a past month still includes the deductions (past reports do not change).
    jan = page.evaluate("(id) => window.app.computeAccountBalance(id, 2026, 0)", checking_id)
    assert jan == pytest.approx(5000 + 6000 - 300)
