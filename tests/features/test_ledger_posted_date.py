#!/usr/bin/env python3
"""
Ledger posted date and late-item slip.
Covers the Settings > Advanced switch for ledgerSlipLateItems, the "posted on"
prompt opened by ticking Cleared, the posted/overdue notes on Ledger rows, the
edit-date button on a Cleared row, and bulk clear (no prompt).
"""

import re

import pytest
from playwright.sync_api import expect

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
    # The Ledger is rendered underneath Settings, so a missed live re-render
    # would leave its table on the old date.
    _open_ledger(page)
    rendered = page.locator('#ledgerTableContainer tbody tr', has_text='Slip Late Bill').locator('td[data-col="date"]')
    expect(rendered).to_contain_text(_fmt(page, DUE))

    open_settings_page(page, 'advanced')
    switch = page.locator('#settingLedgerSlipLateItems')
    assert switch.get_attribute('role') == 'switch'
    assert not switch.is_checked()
    switch.check()
    wait_for_api(page, '/api/settings',
                 lambda rows: any(r['key'] == 'ledgerSlipLateItems' and r['value'] is True for r in rows))
    assert _ledger_date_of(page, 'Slip Late Bill') == TODAY
    expect(rendered).to_contain_text(_fmt(page, TODAY))
    assert _fmt(page, DUE) in rendered.text_content(), "the overdue badge still names the due date"

    switch.uncheck()
    wait_for_api(page, '/api/settings',
                 lambda rows: any(r['key'] == 'ledgerSlipLateItems' and r['value'] is False for r in rows))
    assert _ledger_date_of(page, 'Slip Late Bill') == DUE
    expect(rendered).not_to_contain_text(_fmt(page, TODAY))


# --- Posted-date prompt, badges and editing ----------------------------------

PD_ACCOUNT = 'PD Checking'
PD_PAYCHECK = 'PD Paycheck'
PD_BILL = 'PD Bill'


def _pd_state(pay_first='2026-12-05', bill_date='2026-12-04', slip=False):
    state = {
        'version': '3.0',
        'accounts': [{'id': 9601, 'name': PD_ACCOUNT, 'type': 'Checking', 'startingBalance': 1000}],
        'incomes': [{'id': 9602, 'name': PD_PAYCHECK, 'amount': 2000, 'accountId': 9601,
                     'frequency': 'monthly', 'firstDate': pay_first}],
        'expenses': [{'id': 9603, 'name': PD_BILL, 'category': 'Housing', 'budgetAmount': 100,
                      'date': bill_date, 'accountId': 9601}],
    }
    if slip:
        state['settings'] = [{'key': 'ledgerSlipLateItems', 'value': True}]
    return state


def _open_ledger(page):
    """Ledger over every date, oldest first, one page."""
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


def _rows(page):
    """The rendered Ledger rows in screen order (read from the DOM)."""
    return page.evaluate("""() => Array.from(document.querySelectorAll('#ledgerTableContainer tbody tr')).map(tr => {
        const cb = tr.querySelector('[data-ledger-cleared]');
        const cell = col => (tr.querySelector(`td[data-col="${col}"]`)?.textContent || '').replace(/\\s+/g, ' ').trim();
        return { key: cb ? cb.getAttribute('data-ledger-cleared') : null, checked: cb ? cb.checked : null,
                 name: cell('name'), date: cell('date'), balance: cell('balance') };
    })""")


def _money(text):
    return float(re.sub(r'[^0-9.\-]', '', text))


def _row(page, name, due):
    """(index, row) for `name` whose Cleared key is on its scheduled date `due`."""
    rows = _rows(page)
    for i, r in enumerate(rows):
        if r['key'] and name in r['name'] and r['key'].endswith('|' + due):
            return i, r
    raise AssertionError(f'no Ledger row for {name} due {due}: {rows!r}')


def _fmt(page, iso):
    return page.evaluate("async (iso) => (await import('/src/utils.js')).formatShortDate(iso)", iso)


def _t(page, key, params):
    return page.evaluate("async ([k, p]) => (await import('/src/i18n.js')).t(k, p)", [key, params])


def _cleared_rows(page):
    return page.evaluate("async () => { const r = await fetch('/api/ledger-cleared'); return r.ok ? r.json() : null; }")


def _posted(row):
    return str(row.get('postedDate'))[:10] if row.get('postedDate') else None


def _tick_and_confirm(page, key, iso=None):
    page.click(f'[data-ledger-cleared="{key}"]')
    expect(page.locator('#ledgerPostedDateModal')).to_be_visible(timeout=5000)
    page.wait_for_selector('#ledgerPostedDateInput:focus', timeout=5000)
    if iso:
        page.fill('#ledgerPostedDateInput', iso)
    page.click('#ledgerPostedDateConfirmBtn')
    expect(page.locator('#ledgerPostedDateModal')).to_have_count(0, timeout=5000)


@pytest.mark.feature
def test_tick_opens_posted_prompt_and_moves_row(app_page):
    """(a) Ticking Cleared on a 12/5 paycheck asks when it posted (defaulting to
    12/5); posting it on 12/4 moves it above the 12/4 bill, whose balance then
    includes it, saves postedDate and labels the row 'posted 12/4 (due 12/5)'."""
    page = app_page
    seed_state(page, _pd_state())
    pin_clock(page, '2026-12-01')
    _open_ledger(page)

    bill_i, bill = _row(page, PD_BILL, '2026-12-04')
    pay_i, pay = _row(page, PD_PAYCHECK, '2026-12-05')
    assert bill_i < pay_i
    assert _money(bill['balance']) == pytest.approx(900)

    page.click(f'[data-ledger-cleared="{pay["key"]}"]')
    modal = page.locator('#ledgerPostedDateModal')
    expect(modal).to_be_visible(timeout=5000)
    assert modal.get_attribute('role') == 'dialog'
    assert modal.get_attribute('aria-modal') == 'true'
    expect(page.locator('#ledgerPostedDateInput')).to_have_value('2026-12-05')
    page.wait_for_selector('#ledgerPostedDateInput:focus', timeout=5000)
    # The tick waits for the answer: the box is not checked yet.
    assert not page.locator(f'[data-ledger-cleared="{pay["key"]}"]').is_checked()
    # The prompt names the item.
    assert PD_PAYCHECK in modal.inner_text()

    page.fill('#ledgerPostedDateInput', '2026-12-04')
    page.click('#ledgerPostedDateConfirmBtn')
    expect(modal).to_have_count(0, timeout=5000)

    rows = wait_for_api(page, '/api/ledger-cleared',
                        lambda rs: any(r['clearedKey'] == pay['key'] and _posted(r) == '2026-12-04' for r in rs))
    assert len(rows) == 1

    pay_i, pay_row = _row(page, PD_PAYCHECK, '2026-12-05')
    bill_i, bill_row = _row(page, PD_BILL, '2026-12-04')
    assert pay_i < bill_i, 'the paycheck posted on 12/4 sits above the 12/4 bill'
    assert _money(bill_row['balance']) == pytest.approx(2900), 'the 12/4 balance includes the early paycheck'
    assert pay_row['checked'] is True
    note = _t(page, 'ledger.postedNote', {'posted': _fmt(page, '2026-12-04'), 'due': _fmt(page, '2026-12-05')})
    assert note in pay_row['date']


@pytest.mark.feature
def test_escape_leaves_row_uncleared(app_page):
    """(b) Escape closes the prompt without clearing: the box stays unchecked,
    no Cleared entry is written and focus returns to the checkbox."""
    page = app_page
    seed_state(page, _pd_state())
    pin_clock(page, '2026-12-01')
    _open_ledger(page)
    _, pay = _row(page, PD_PAYCHECK, '2026-12-05')
    box = page.locator(f'[data-ledger-cleared="{pay["key"]}"]')

    box.click()
    expect(page.locator('#ledgerPostedDateModal')).to_be_visible(timeout=5000)
    page.wait_for_selector('#ledgerPostedDateInput:focus', timeout=5000)
    page.keyboard.press('Escape')
    expect(page.locator('#ledgerPostedDateModal')).to_have_count(0, timeout=5000)

    assert not box.is_checked()
    expect(box).to_be_focused()
    assert page.evaluate("() => Object.keys(window.app.ledgerClearedTransactions || {}).length") == 0
    assert _cleared_rows(page) == []


@pytest.mark.feature
def test_untick_posted_row_returns_it_to_due_date(app_page):
    """(c) Unticking a posted row removes the entry (and its posted date) and
    the row returns to 12/5, below the bill, with no posted note."""
    page = app_page
    seed_state(page, _pd_state())
    pin_clock(page, '2026-12-01')
    _open_ledger(page)
    _, pay = _row(page, PD_PAYCHECK, '2026-12-05')
    _tick_and_confirm(page, pay['key'], '2026-12-04')
    wait_for_api(page, '/api/ledger-cleared', lambda rs: any(r['clearedKey'] == pay['key'] for r in rs))

    page.click(f'[data-ledger-cleared="{pay["key"]}"]')
    # Unticking never asks.
    expect(page.locator('#ledgerPostedDateModal')).to_have_count(0)
    wait_for_api(page, '/api/ledger-cleared', lambda rs: rs == [])

    pay_i, pay_row = _row(page, PD_PAYCHECK, '2026-12-05')
    bill_i, bill_row = _row(page, PD_BILL, '2026-12-04')
    assert bill_i < pay_i
    assert pay_row['checked'] is False
    assert _fmt(page, '2026-12-05') in pay_row['date']
    assert page.locator('#ledgerTableContainer .ledger-posted-note').count() == 0
    assert _money(bill_row['balance']) == pytest.approx(900)


@pytest.mark.feature
def test_out_of_range_posted_date_is_refused(app_page):
    """(d) A date 20 days from the due date shows the error, marks the field
    invalid, keeps the prompt open and saves nothing."""
    page = app_page
    seed_state(page, _pd_state())
    pin_clock(page, '2026-12-01')
    _open_ledger(page)
    _, pay = _row(page, PD_PAYCHECK, '2026-12-05')

    page.click(f'[data-ledger-cleared="{pay["key"]}"]')
    expect(page.locator('#ledgerPostedDateModal')).to_be_visible(timeout=5000)
    page.wait_for_selector('#ledgerPostedDateInput:focus', timeout=5000)
    page.fill('#ledgerPostedDateInput', '2026-12-25')
    page.click('#ledgerPostedDateConfirmBtn')

    error = page.locator('#ledgerPostedDateError')
    expect(error).to_be_visible(timeout=5000)
    expected = _t(page, 'ledger.postedDateInvalid', {'days': 14, 'date': _fmt(page, '2026-12-05')})
    expect(error).to_have_text(expected)
    field = page.locator('#ledgerPostedDateInput')
    assert field.get_attribute('aria-invalid') == 'true'
    assert 'ledgerPostedDateError' in (field.get_attribute('aria-describedby') or '')
    expect(page.locator('#ledgerPostedDateModal')).to_be_visible()
    assert page.evaluate("() => Object.keys(window.app.ledgerClearedTransactions || {}).length") == 0
    assert _cleared_rows(page) == []

    page.keyboard.press('Escape')
    expect(page.locator('#ledgerPostedDateModal')).to_have_count(0, timeout=5000)
    assert not page.locator(f'[data-ledger-cleared="{pay["key"]}"]').is_checked()


@pytest.mark.feature
def test_bulk_clear_skips_prompt_and_keeps_slipped_row_on_today(app_page):
    """(e) Bulk Clear on two rows asks nothing; the slipped (overdue) row is
    saved with postedDate = today so it stays where it was shown, the other
    with no postedDate."""
    page = app_page
    seed_state(page, _pd_state(pay_first='2026-12-12', bill_date='2026-12-08', slip=True))
    pin_clock(page, '2026-12-10')
    _open_ledger(page)
    _, bill = _row(page, PD_BILL, '2026-12-08')
    _, pay = _row(page, PD_PAYCHECK, '2026-12-12')

    for key in (bill['key'], pay['key']):
        page.check(f'[data-ledger-select="{key}"]')
    page.click('#ledgerBulkClearBtn')
    rows = wait_for_api(page, '/api/ledger-cleared', lambda rs: len(rs) == 2)
    expect(page.locator('#ledgerPostedDateModal')).to_have_count(0)

    by_key = {r['clearedKey']: r for r in rows}
    assert _posted(by_key[bill['key']]) == '2026-12-10'
    assert _posted(by_key[pay['key']]) is None
    _, bill_row = _row(page, PD_BILL, '2026-12-08')
    assert bill_row['checked'] is True
    assert _fmt(page, '2026-12-10') in bill_row['date']


@pytest.mark.feature
def test_edit_posted_date_of_cleared_row_resorts(app_page):
    """(f) A Cleared row's edit-date button reopens the prompt on its current
    posted date; a new date re-sorts the grid and keeps clearedAt."""
    page = app_page
    seed_state(page, _pd_state())
    pin_clock(page, '2026-12-01')
    _open_ledger(page)
    _, pay = _row(page, PD_PAYCHECK, '2026-12-05')
    _tick_and_confirm(page, pay['key'])
    first = wait_for_api(page, '/api/ledger-cleared',
                         lambda rs: any(r['clearedKey'] == pay['key'] and _posted(r) == '2026-12-05' for r in rs))
    cleared_at = first[0]['clearedAt']
    bill_i, _ = _row(page, PD_BILL, '2026-12-04')
    pay_i, _ = _row(page, PD_PAYCHECK, '2026-12-05')
    assert bill_i < pay_i
    # Posted on its due date: no "posted ... (due ...)" note.
    assert page.locator('#ledgerTableContainer .ledger-posted-note').count() == 0

    edit = page.locator(f'[data-ledger-edit-posted="{pay["key"]}"]')
    visible = edit.inner_text().strip()
    label = edit.get_attribute('aria-label')
    assert visible and label.startswith(visible) and PD_PAYCHECK in label
    edit.click()
    expect(page.locator('#ledgerPostedDateModal')).to_be_visible(timeout=5000)
    expect(page.locator('#ledgerPostedDateInput')).to_have_value('2026-12-05')
    page.fill('#ledgerPostedDateInput', '2026-12-04')
    page.click('#ledgerPostedDateConfirmBtn')
    expect(page.locator('#ledgerPostedDateModal')).to_have_count(0, timeout=5000)

    rows = wait_for_api(page, '/api/ledger-cleared',
                        lambda rs: any(r['clearedKey'] == pay['key'] and _posted(r) == '2026-12-04' for r in rs))
    assert rows[0]['clearedAt'] == cleared_at
    pay_i, _ = _row(page, PD_PAYCHECK, '2026-12-05')
    bill_i, _ = _row(page, PD_BILL, '2026-12-04')
    assert pay_i < bill_i


@pytest.mark.feature
def test_overdue_badge_and_prompt_defaults_to_today(app_page):
    """(g) With slip on, an uncleared late row shows a visible 'overdue, due
    <date>' badge, and ticking it opens the prompt on today."""
    page = app_page
    seed_state(page, _pd_state(pay_first='2026-12-12', bill_date='2026-12-08', slip=True))
    pin_clock(page, '2026-12-10')
    _open_ledger(page)
    _, bill = _row(page, PD_BILL, '2026-12-08')

    badge_text = _t(page, 'ledger.overdueBadge', {'date': _fmt(page, '2026-12-08')})
    assert badge_text in bill['date']
    assert _fmt(page, '2026-12-10') in bill['date']
    badge = page.locator('#ledgerTableContainer .ledger-overdue-badge')
    expect(badge).to_have_count(1)
    expect(badge).to_have_text(badge_text)

    page.click(f'[data-ledger-cleared="{bill["key"]}"]')
    expect(page.locator('#ledgerPostedDateModal')).to_be_visible(timeout=5000)
    expect(page.locator('#ledgerPostedDateInput')).to_have_value('2026-12-10')
    page.click('#ledgerPostedDateCancelBtn')
    expect(page.locator('#ledgerPostedDateModal')).to_have_count(0, timeout=5000)
    assert not page.locator(f'[data-ledger-cleared="{bill["key"]}"]').is_checked()


@pytest.mark.feature
def test_edit_posted_button_is_tappable_on_phone(app_page):
    """The edit-date button is at least 44px in both directions on a phone."""
    page = app_page
    seed_state(page, _pd_state())
    pin_clock(page, '2026-12-01')
    page.set_viewport_size({'width': 390, 'height': 844})
    _open_ledger(page)
    _, pay = _row(page, PD_PAYCHECK, '2026-12-05')
    _tick_and_confirm(page, pay['key'])
    edit = page.locator(f'[data-ledger-edit-posted="{pay["key"]}"]')
    edit.scroll_into_view_if_needed()
    box = edit.bounding_box()
    assert box and box['width'] >= 44 and box['height'] >= 44, box


@pytest.mark.feature
def test_edit_posted_button_does_not_cover_the_row_on_a_phone(app_page):
    """On a 360px card the Cleared checkbox and the edit-date button sit on a
    line of their own: they must not overlap the date, its "posted ... (due
    ...)" note, the amount or the balance, and the card must not overflow."""
    page = app_page
    seed_state(page, _pd_state())
    pin_clock(page, '2026-12-01')
    page.set_viewport_size({'width': 360, 'height': 800})
    _open_ledger(page)
    _, bill = _row(page, PD_BILL, '2026-12-04')
    _tick_and_confirm(page, bill['key'], '2026-12-03')   # posted a day early: the note shows
    edit = page.locator(f'[data-ledger-edit-posted="{bill["key"]}"]')
    edit.scroll_into_view_if_needed()
    geo = page.evaluate("""(key) => {
        const btn = document.querySelector(`[data-ledger-edit-posted="${key}"]`);
        const tr = btn.closest('tr');
        const box = el => { const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
        const date = tr.querySelector('td[data-col="date"]');
        return {
            btn: box(btn), tr: box(tr),
            checkbox: box(tr.querySelector('.ledger-cleared-checkbox')),
            others: ['date', 'name', 'amount', 'balance'].map(c => [c, box(tr.querySelector(`td[data-col="${c}"]`))]),
            dateClipped: date.scrollWidth > date.clientWidth + 1,
            pageOverflow: document.documentElement.scrollWidth > window.innerWidth,
        };
    }""", bill['key'])
    def overlap(a, b):
        return a['l'] < b['r'] - 0.5 and b['l'] < a['r'] - 0.5 and a['t'] < b['b'] - 0.5 and b['t'] < a['b'] - 0.5
    for name, rect in geo['others']:
        assert not overlap(geo['btn'], rect), f"edit-date button overlaps the {name} cell: {geo}"
    assert not overlap(geo['btn'], geo['checkbox']), geo
    assert geo['btn']['l'] >= geo['tr']['l'] and geo['btn']['r'] <= geo['tr']['r'], geo
    assert geo['btn']['b'] <= geo['tr']['b'] + 0.5, geo
    assert not geo['dateClipped'] and not geo['pageOverflow'], geo


# --- Wave 2: modal failure, bulk "Mark all cleared", focus, wording ----------

@pytest.mark.feature
def test_rejected_confirm_keeps_modal_open_with_an_error(app_page):
    """A failing save must not leave a silent modal and an unhandled rejection:
    the prompt stays open and says the date was not saved."""
    page = app_page
    seed_state(page, _pd_state())
    pin_clock(page, '2026-12-01')
    page.evaluate("""async () => {
        const { openPostedDateModal } = await import('/src/ledgerPostedDateModal.js');
        openPostedDateModal(window.app, { name: 'Boom', dueDate: '2026-12-05', slipped: false },
            { onConfirm: () => { throw new Error('render failed'); } });
    }""")
    page.wait_for_selector('#ledgerPostedDateInput:focus', timeout=5000)
    page.click('#ledgerPostedDateConfirmBtn')
    error = page.locator('#ledgerPostedDateError')
    expect(error).to_be_visible(timeout=5000)
    expect(error).to_have_text(_t(page, 'ledger.postedDateSaveFailed', {}))
    expect(page.locator('#ledgerPostedDateModal')).to_have_count(1)
    assert page.locator('#ledgerPostedDateModal').get_attribute('aria-busy') != 'true'
    assert not getattr(page, 'page_errors', [])
    page.click('#ledgerPostedDateCancelBtn')
    expect(page.locator('#ledgerPostedDateModal')).to_have_count(0, timeout=5000)


@pytest.mark.feature
def test_prompt_without_a_due_date_does_not_claim_one(app_page):
    page = app_page
    seed_state(page, _pd_state())
    pin_clock(page, '2026-12-01')
    page.evaluate("""async () => {
        const { openPostedDateModal } = await import('/src/ledgerPostedDateModal.js');
        openPostedDateModal(window.app, { name: 'Loose Row' }, {});
    }""")
    desc = page.locator('#ledgerPostedDateDesc')
    expect(desc).to_have_text(_t(page, 'ledger.postedDateDescNoDue', {'name': 'Loose Row'}))
    assert 'due' not in desc.text_content().lower()
    page.click('#ledgerPostedDateCancelBtn')


@pytest.mark.feature
def test_mark_all_cleared_saves_today_for_the_slipped_row_only(app_page):
    """The 'Mark all cleared' button (no prompt) saves postedDate = today for
    the slipped (overdue) row and none for the row that is not late."""
    page = app_page
    seed_state(page, _pd_state(pay_first='2026-12-12', bill_date='2026-12-08', slip=True))
    pin_clock(page, '2026-12-10')
    _open_ledger(page)
    _, bill = _row(page, PD_BILL, '2026-12-08')
    _, pay = _row(page, PD_PAYCHECK, '2026-12-12')

    page.click('#ledgerMarkAllClearedBtn')
    page.click('#ledgerMarkAllClearedConfirmBtn')
    rows = wait_for_api(page, '/api/ledger-cleared', lambda rs: len(rs) >= 2)
    by_key = {r['clearedKey']: r for r in rows}
    assert _posted(by_key[bill['key']]) == '2026-12-10'
    assert _posted(by_key[pay['key']]) is None
    expect(page.locator('#ledgerPostedDateModal')).to_have_count(0)


@pytest.mark.feature
def test_focus_lands_on_the_heading_when_the_row_moves_to_another_page(app_page):
    """Confirming a date that sends the row to the next pagination page removes
    its controls; focus must go to the Ledger heading, never <body>."""
    page = app_page
    state = _pd_state()
    state['expenses'] = [{'id': 9700 + d, 'name': f'Page Bill {d:02d}', 'category': 'Housing', 'budgetAmount': 10,
                          'date': f'2026-12-{d:02d}', 'accountId': 9601} for d in range(1, 13)]
    state['incomes'] = []
    seed_state(page, state)
    pin_clock(page, '2026-12-01')
    page.evaluate("""() => {
        const app = window.app;
        app._ledgerDateRange = 'all'; app._ledgerSortKey = 'date'; app._ledgerSortDir = 'asc';
        app._ledgerPageSize = 10; app._ledgerPage = 1;
        app.switchPage('ledger');
    }""")
    page.wait_for_selector('#ledgerTableContainer tbody tr [data-ledger-cleared]', timeout=10000)
    first = page.locator('#ledgerTableContainer tbody tr [data-ledger-cleared]').first
    key = first.get_attribute('data-ledger-cleared')
    assert key.endswith('|2026-12-01'), key
    _tick_and_confirm(page, key, iso='2026-12-14')
    # The row now sorts after the 12th: page 2, so no control for it on page 1.
    assert page.locator(f'[data-ledger-cleared="{key}"]').count() == 0
    page.wait_for_function(
        "() => document.activeElement && document.activeElement.tagName === 'H2' && !!document.activeElement.closest('#ledgerSection')",
        timeout=5000)


@pytest.mark.feature
def test_account_breakdown_lists_rows_on_their_due_date(app_page):
    """The breakdown is the due month's rows: a paycheck due Dec 1 but posted
    Nov 30 still reads Dec 1 (its due date), matching the month's totals."""
    page = app_page
    seed_state(page, {
        'version': '3.0',
        'accounts': [{'id': 9801, 'name': 'BD Checking', 'type': 'Checking', 'startingBalance': 1000}],
        'incomes': [{'id': 9802, 'name': 'BD Paycheck', 'amount': 2000, 'accountId': 9801,
                     'frequency': 'monthly', 'firstDate': '2026-12-01'}],
    })
    pin_clock(page, '2026-12-03')
    page.evaluate("""async () => {
        const { setLedgerCleared } = await import('/src/ledgerCleared.js');
        const app = window.app;
        const acct = app.accounts.find(a => a.name === 'BD Checking');
        const inc = app.incomes.find(i => i.name === 'BD Paycheck');
        setLedgerCleared(app, `income|${inc.id}|${acct.id}|2026-12-01`, true, '2026-11-30');
    }""")
    text = page.evaluate("""async () => {
        const app = window.app;
        const acct = app.accounts.find(a => a.name === 'BD Checking');
        (await import('/src/accounts.js')).renderAccountBalanceBreakdown(app, acct.id);
        const rows = Array.from(document.querySelectorAll('#acctBreakdownContent .acct-breakdown-row'));
        const row = rows.find(r => r.textContent.includes('BD Paycheck'));
        return row ? row.querySelector('.acct-breakdown-date').textContent.trim() : null;
    }""")
    expected = page.evaluate("() => new Date(2026, 11, 1).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })")
    assert text == expected, (text, expected)
