#!/usr/bin/env python3
"""
Archiving an income (a job change, a contract that ends): the Archive button asks for
the last paycheck, ends the income on that date (past paychecks stay in the history,
future ones stop), hides it under "Show ended", and Restore / Undo bring it back.
"""

import pytest

from tests.conftest import pin_clock, seed_state, wait_for_api

TODAY = '2026-12-10'
LAST_PAYDAY = '2026-12-03'   # biweekly from 2026-11-19: Nov 19, Dec 3, Dec 17, ...


def _state():
    return {
        'version': '3.0',
        'accounts': [{'id': 1, 'name': 'AR Checking', 'type': 'Checking', 'startingBalance': 100}],
        'incomes': [
            {'id': 1, 'name': 'AR Job', 'amount': 2000, 'frequency': 'biweekly', 'firstPayDate': '2026-11-19', 'accountId': 1},
            {'id': 2, 'name': 'AR Side', 'amount': 300, 'frequency': 'monthly', 'firstPayDate': '2026-11-05', 'accountId': 1},
        ],
    }


def _open(page):
    seed_state(page, _state())
    pin_clock(page, TODAY)
    page.evaluate("() => window.app.switchPage('income')")
    page.wait_for_selector('#incomeList .income-card', timeout=10000)


def _card(page, name):
    return page.locator('#incomeList .income-card', has_text=name)


def _job(page):
    return page.evaluate("() => { const i = window.app.incomes.find(x => x.name === 'AR Job'); return { id: i.id, endDate: i.endDate || null }; }")


def _ledger_dates(page, name):
    return page.evaluate("""async (name) => {
        const { getLedgerTransactions } = await import('/src/ledgerTransactions.js');
        const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        return getLedgerTransactions(window.app).filter(t => t.name === name).map(t => iso(new Date(t.date)));
    }""", name)


def _confirm_archive(page, iso=None):
    card = _card(page, 'AR Job')
    card.locator('[data-income-action="archive"]').click()
    date = page.locator('#incomeList input[id^="ia-date-"]')
    date.wait_for(state='visible', timeout=5000)
    if iso:
        date.fill(iso)
    page.locator('#incomeList [data-income-action="archive-confirm"]').click()


@pytest.mark.feature
def test_archive_asks_for_the_last_paycheck_defaulting_to_the_latest_payday(app_page):
    page = app_page
    _open(page)
    card = _card(page, 'AR Job')
    button = card.locator('[data-income-action="archive"]')
    assert button.inner_text().strip() == 'Archive'
    assert 'AR Job' in button.get_attribute('aria-label')
    button.click()
    date = page.locator('#incomeList input[id^="ia-date-"]')
    date.wait_for(state='visible', timeout=5000)
    assert date.input_value() == LAST_PAYDAY
    # A live refresh must not wipe the open form.
    assert page.evaluate("() => window.app.editingIncomeArchiveId") == _job(page)['id']


@pytest.mark.feature
def test_archiving_ends_the_income_keeps_history_and_hides_it(app_page):
    page = app_page
    _open(page)
    _confirm_archive(page)
    job_id = _job(page)['id']
    assert _job(page)['endDate'] == LAST_PAYDAY
    wait_for_api(page, '/api/incomes', lambda rows: any(r['id'] == job_id and str(r.get('endDate'))[:10] == LAST_PAYDAY for r in rows))

    # Hidden from the active list, behind the "show ended" toggle; the other income is untouched.
    assert _card(page, 'AR Job').count() == 0
    assert _card(page, 'AR Side').count() == 1
    assert page.locator('#incomeToggleEnded').inner_text().strip() == 'Show 1 ended'
    # History stays, the future stops.
    dates = _ledger_dates(page, 'AR Job')
    assert '2026-12-03' in dates and '2026-11-19' in dates, dates
    assert not [d for d in dates if d > LAST_PAYDAY], dates
    # An undo is offered.
    assert 'archived' in page.locator('#undoToastMessage').inner_text()


@pytest.mark.feature
def test_ended_income_can_be_restored_in_one_click(app_page):
    page = app_page
    _open(page)
    _confirm_archive(page)
    page.locator('#incomeToggleEnded').click()
    card = _card(page, 'AR Job')
    card.wait_for(state='visible', timeout=5000)
    assert card.locator('[data-income-action="archive"]').count() == 0
    card.locator('[data-income-action="restore"]').click()
    job_id = _job(page)['id']
    assert _job(page)['endDate'] is None
    wait_for_api(page, '/api/incomes', lambda rows: any(r['id'] == job_id and not r.get('endDate') for r in rows))
    assert [d for d in _ledger_dates(page, 'AR Job') if d > LAST_PAYDAY], "future paydays are back"
    assert 'moved out of the archive' in page.locator('#undoToastMessage').inner_text()


@pytest.mark.feature
def test_undo_brings_an_archived_income_back(app_page):
    page = app_page
    _open(page)
    _confirm_archive(page)
    page.locator('#undoToastBtn').click()
    page.wait_for_function("() => { const i = window.app.incomes.find(x => x.name === 'AR Job'); return i && !i.endDate; }", timeout=5000)
    page.wait_for_selector('#incomeList .income-card:has-text("AR Job")', timeout=5000)


@pytest.mark.feature
def test_a_last_paycheck_before_the_first_pay_date_is_refused(app_page):
    page = app_page
    _open(page)
    _confirm_archive(page, '2026-11-01')
    page.wait_for_selector('#alertModal:not(.hidden)', timeout=5000)
    assert 'on or after the first pay date' in page.locator('#alertModal').inner_text()
    assert _job(page)['endDate'] is None


@pytest.mark.feature
def test_cancel_leaves_the_income_alone(app_page):
    page = app_page
    _open(page)
    _card(page, 'AR Job').locator('[data-income-action="archive"]').click()
    page.locator('#incomeList [data-income-action="archive-cancel"]').click()
    assert page.locator('#incomeList input[id^="ia-date-"]').count() == 0
    assert page.evaluate("() => window.app.editingIncomeArchiveId ?? null") is None
    assert _job(page)['endDate'] is None
