#!/usr/bin/env python3
"""
Strategy Payment Calendar Tests
Verifies the Strategy > Schedule > Calendar View mini-calendar surfaces debt
payments, paydays, bill due-dates, and (added 2026-09-03, closing a11y/features
audit finding "unclear if intentional") expense and bonus days as well.
"""

import pytest

from tests.conftest import create_debt, current_month_iso, assert_no_errors, pin_clock, seed_state


def _calculate_plan_and_open_calendar(page, debt_data):
    create_debt(page, debt_data)
    page.click('button[data-page="strategy"]')
    page.wait_for_selector('#strategySection.active', timeout=5000)
    page.fill('#monthlyPayment', '200')
    page.select_option('#paymentStrategy', 'avalanche')
    page.click('#calculateBtn')
    page.wait_for_selector('#resultsSection.visible', timeout=10000)

    page.click('[data-rtab="schedule"]')
    page.wait_for_selector('#rPanel-schedule', timeout=5000)
    page.click('button[data-tab="calendar"]')
    page.wait_for_selector(f'button[data-tab="calendar"].active', timeout=5000)


@pytest.mark.ui
def test_calendar_shows_bill_due_date(app_page, debt_data):
    """A bill with a dueDay produces a .cal-bill-event chip on the calendar."""
    page = app_page
    _calculate_plan_and_open_calendar(page, debt_data)

    page.evaluate("""async () => {
        window.app.bills = [{ id: 1, name: 'Internet', amount: 60, dueDay: 10, category: 'Internet / Phone', accountId: null }];
        await window.app.renderCalendarView(0);
    }""")

    chip = page.query_selector('.cal-bill-event')
    assert chip is not None, "Expected a .cal-bill-event chip for the seeded bill"
    assert 'Internet' in chip.inner_text()
    assert_no_errors(page)


@pytest.mark.ui
def test_calendar_shows_expense_day(app_page, debt_data):
    """An expense with a date produces a .cal-expense-event chip on the calendar."""
    page = app_page
    _calculate_plan_and_open_calendar(page, debt_data)

    page.evaluate("""async (dateIso) => {
        window.app.expenses = [{ id: 1, name: 'Groceries', budgetAmount: 300, date: new Date(dateIso + 'T00:00:00'), category: 'Food', accountId: null }];
        await window.app.renderCalendarView(0);
    }""", current_month_iso(12))

    chip = page.query_selector('.cal-expense-event')
    assert chip is not None, "Expected a .cal-expense-event chip for the seeded expense"
    assert 'Groceries' in chip.inner_text()

    legend_item = page.query_selector('.cal-legend-swatch--expense')
    assert legend_item is not None, "Expected the calendar legend to include an Expense entry"
    assert_no_errors(page)


@pytest.mark.ui
def test_calendar_shows_bonus_day(app_page, debt_data):
    """A bonus with a date produces a .cal-bonus-event chip on the calendar."""
    page = app_page
    _calculate_plan_and_open_calendar(page, debt_data)

    page.evaluate("""async (dateIso) => {
        window.app.bonuses = [{ id: 1, name: 'Tax Refund', amount: 1500, date: dateIso, category: 'Other', accountId: null, purpose: null }];
        await window.app.renderCalendarView(0);
    }""", current_month_iso(20))

    chip = page.query_selector('.cal-bonus-event')
    assert chip is not None, "Expected a .cal-bonus-event chip for the seeded bonus"
    assert 'Tax Refund' in chip.inner_text()

    legend_item = page.query_selector('.cal-legend-swatch--bonus')
    assert legend_item is not None, "Expected the calendar legend to include a Bonus entry"
    assert_no_errors(page)


@pytest.mark.ui
def test_calendar_hides_expense_bonus_legend_when_none_exist(app_page, debt_data):
    """The Expense/Bonus legend entries only appear when there's matching data (mirrors existing income/bill behavior)."""
    page = app_page
    _calculate_plan_and_open_calendar(page, debt_data)

    page.evaluate("""async () => {
        window.app.expenses = [];
        window.app.bonuses = [];
        await window.app.renderCalendarView(0);
    }""")

    assert page.query_selector('.cal-legend-swatch--expense') is None
    assert page.query_selector('.cal-legend-swatch--bonus') is None
    assert_no_errors(page)


# --- 401(k) loans: the calendar shows the real per-payday deductions (#769 leftovers) ---
LOAN = 'Work Loan'
CARD = 'Store Card'
# 2026-01-02 is a Friday: biweekly paydays are Jan 2, 16, 30 and Feb 13, 27.
LOAN_PINNED = '2026-01-14'


def _loan_state(loan_extra=None, income_extra=None):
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
        'debts': [
            {'id': 1, 'name': CARD, 'debtType': 'creditCard', 'accountBalance': 3000, 'originalBalance': 3000,
             'minimumPayment': 100, 'interestRate': 10, 'dueDate': 20, 'category': 'Credit Card'},
            loan,
        ],
    }


def _open_calendar_with(page, state, pinned=LOAN_PINNED):
    seed_state(page, state)
    pin_clock(page, pinned)
    page.click('button[data-page="strategy"]')
    page.wait_for_selector('#strategySection.active', timeout=5000)
    page.fill('#monthlyPayment', '1000')
    page.select_option('#paymentStrategy', 'avalanche')
    page.click('#calculateBtn')
    page.wait_for_selector('#resultsSection.visible', timeout=10000)
    page.click('[data-rtab="schedule"]')
    page.wait_for_selector('#rPanel-schedule', timeout=5000)
    page.click('button[data-tab="calendar"]')
    page.wait_for_selector('#calendarView .cal-grid', timeout=5000)


def _chip_days(page, name):
    """The calendar day numbers that carry a debt chip for `name` (page 0 is the pinned month, January)."""
    return page.evaluate(
        """(name) => [...document.querySelectorAll('#calendarView .cal-cell')]
            .filter(c => [...c.querySelectorAll('.cal-event-name')].some(e => e.textContent === name))
            .map(c => Number(c.querySelector('.cal-day-num').textContent))""",
        name)


@pytest.mark.ui
def test_calendar_places_a_loan_on_each_payday_not_on_day_one(app_page):
    page = app_page
    _open_calendar_with(page, _loan_state())
    assert _chip_days(page, LOAN) == [2, 16, 30]
    chips = page.locator('#calendarView .cal-event').filter(has_text=LOAN)
    assert chips.count() == 3
    first = chips.nth(0)
    assert '$100.00' in first.inner_text()
    assert '401(k) loan' in first.inner_text()
    assert '401(k) loan' in first.get_attribute('title')


@pytest.mark.ui
def test_calendar_keeps_other_debts_on_their_due_day(app_page):
    page = app_page
    _open_calendar_with(page, _loan_state())
    assert _chip_days(page, CARD) == [20]
    card_chip = page.locator('#calendarView .cal-event').filter(has_text=CARD)
    assert '401(k) loan' not in card_chip.inner_text()


@pytest.mark.ui
def test_calendar_loan_stops_when_the_income_ends(app_page):
    page = app_page
    _open_calendar_with(page, _loan_state(income_extra={'endDate': '2026-01-16'}))
    assert _chip_days(page, LOAN) == [2, 16]


@pytest.mark.ui
def test_calendar_has_no_events_for_a_paid_off_loan_and_still_shows_the_card(app_page):
    # Covers only "a paid-off loan has no calendar events". A balance-0 loan never reaches the
    # calendar loop (the plan skips it), and paidOffOn is only kept by the sanitizer while the
    # balance is 0, so a loan the plan still includes cannot have a mid-month payoff date: the
    # "deductions only through paidOffOn" cutoff is covered by the Ledger tests and Jest.
    page = app_page
    _open_calendar_with(page, _loan_state({'accountBalance': 0, 'paidOffOn': '2026-01-16'}))
    assert _chip_days(page, LOAN) == []
    assert _chip_days(page, CARD) == [20]



@pytest.mark.ui
def test_calendar_shows_three_events_in_a_later_three_payday_month(app_page):
    page = app_page
    # Biweekly from 2026-01-02: July 2026 paydays are Jul 3, 17 and 31.
    _open_calendar_with(page, _loan_state(), pinned='2026-07-10')
    assert _chip_days(page, LOAN) == [3, 17, 31]


@pytest.mark.ui
def test_calendar_keeps_the_due_day_chip_for_a_loan_whose_income_is_missing(app_page):
    page = app_page
    _open_calendar_with(page, _loan_state())
    page.evaluate("""async () => {
        window.app.incomes = [];
        window.app.debts.find(d => d.name === 'Work Loan').dueDate = 8;
        await window.app.renderCalendarView(0);
    }""")
    assert _chip_days(page, LOAN) == [8]
    chip = page.locator('#calendarView .cal-event').filter(has_text=LOAN)
    assert chip.count() == 1
    assert '401(k) loan' not in chip.inner_text()


@pytest.mark.ui
def test_calendar_loan_badge_wraps_without_clipping_at_320px_and_large_text(app_page):
    page = app_page
    _open_calendar_with(page, _loan_state())
    page.set_viewport_size({'width': 320, 'height': 700})
    page.evaluate("() => { document.documentElement.style.fontSize = '150%'; }")
    clipped = page.evaluate(
        """() => [...document.querySelectorAll('#calendarView .cal-event-badge')]
            .filter(b => b.scrollWidth > b.clientWidth + 1).length""")
    assert page.locator('#calendarView .cal-event-badge').count() == 3
    assert clipped == 0
    assert page.evaluate("() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1")
