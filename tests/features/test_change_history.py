"""Settings > Change history (#580): the audit rows the server writes for every
create/update/delete, listed newest first, filtered, paged, and erased by
Clear All Data. Positive and negative cases."""
import json

import pytest

from tests.conftest import open_settings_page, seed_state

pytestmark = pytest.mark.feature

API_JS = """async ([method, path, body]) => {
    const csrf = (document.cookie.match(/csrf=([^;]+)/) || [])[1];
    const res = await fetch(path, {
        method, credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
        body: body === null ? undefined : JSON.stringify(body)
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
}"""


def api(page, method, path, body=None):
    return page.evaluate(API_JS, [method, path, body])


def clear_log(page):
    assert api(page, 'DELETE', '/api/audit-log')['status'] == 204


def open_history(page):
    open_settings_page(page, 'history')
    # Done loading means either the list is showing or the status says why it is empty; the
    # status is blank for a moment before the first fetch starts.
    page.wait_for_function(
        "() => { const s = document.getElementById('changeHistoryStatus');"
        " const l = document.getElementById('changeHistoryList');"
        " return s && l && !/Loading/.test(s.textContent)"
        " && (s.textContent.trim() !== '' || !l.classList.contains('hidden')); }", timeout=10000)


def items(page):
    return page.locator('#changeHistoryList > li.change-history-item')


def test_lists_create_change_delete_newest_first(app_page):
    page = app_page
    clear_log(page)
    acct = api(page, 'POST', '/api/accounts', {'name': 'Audit Checking', 'type': 'Checking', 'startingBalance': 100})
    assert acct['status'] == 201
    acct_id = acct['body']['id']
    assert api(page, 'PATCH', f'/api/accounts/{acct_id}', {'startingBalance': 250})['status'] == 200
    assert api(page, 'DELETE', f'/api/accounts/{acct_id}')['status'] == 204

    open_history(page)
    rows = items(page)
    assert rows.count() == 3
    ops = [rows.nth(i).locator('.change-history-op').inner_text() for i in range(3)]
    assert ops == ['Deleted', 'Changed', 'Created']
    for i in range(3):
        assert rows.nth(i).locator('.change-history-type').inner_text() == 'Account'
        assert rows.nth(i).locator('.change-history-name').inner_text() == 'Audit Checking'
        assert rows.nth(i).locator('time').get_attribute('datetime')
    changed = rows.nth(1).locator('.change-history-field')
    assert changed.count() == 1
    assert changed.first.inner_text().replace('\n', '') == 'Starting balance: 100 → 250'
    # Creates and deletes carry no field list.
    assert rows.nth(0).locator('.change-history-fields').count() == 0
    assert rows.nth(2).locator('.change-history-fields').count() == 0
    assert page.locator('#changeHistoryMoreBtn').is_hidden()


def test_empty_history_shows_message(app_page):
    page = app_page
    clear_log(page)
    open_history(page)
    assert items(page).count() == 0
    assert page.locator('#changeHistoryList').is_hidden()
    assert page.inner_text('#changeHistoryStatus') == 'No changes recorded yet.'


def test_filter_by_record_type(app_page):
    page = app_page
    clear_log(page)
    api(page, 'POST', '/api/persons', {'name': 'Audit Person'})
    api(page, 'POST', '/api/accounts', {'name': 'Audit Savings', 'type': 'Savings'})
    open_history(page)
    assert items(page).count() == 2
    page.select_option('#changeHistoryFilter', 'persons')
    page.wait_for_function("() => document.querySelectorAll('#changeHistoryList > li').length === 1")
    assert items(page).first.locator('.change-history-name').inner_text() == 'Audit Person'
    # A type with no entries shows the filtered empty message.
    page.select_option('#changeHistoryFilter', 'transfers')
    page.wait_for_function(
        "() => document.getElementById('changeHistoryStatus').textContent"
        " === 'No changes recorded for this record type.'")
    assert items(page).count() == 0


def test_load_more_pages_older_entries(app_page):
    page = app_page
    clear_log(page)
    page.evaluate("""async () => {
        const csrf = document.cookie.match(/csrf=([^;]+)/)[1];
        for (let i = 0; i < 53; i++) {
            await fetch('/api/persons', { method: 'POST', credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
                body: JSON.stringify({ name: 'P' + i }) });
        }
    }""")
    open_history(page)
    assert items(page).count() == 50
    more = page.locator('#changeHistoryMoreBtn')
    assert more.is_visible()
    more.click()
    page.wait_for_function("() => document.querySelectorAll('#changeHistoryList > li').length === 53")
    assert more.is_hidden()
    names = [items(page).nth(i).locator('.change-history-name').inner_text() for i in (0, 52)]
    assert names == ['P52', 'P0']


def test_values_render_as_text_not_html(app_page):
    """Negative: markup in a stored name or value is shown literally. The
    server's sanitizers strip angle brackets from names, so the response is
    stubbed to prove the page itself never parses entry text as HTML."""
    page = app_page
    evil = '<img src=x onerror="window.__auditXss=1">'
    page.evaluate("""evil => {
        const orig = window.fetch;
        const body = { hasMore: false, entries: [{
            id: 2, table: 'accounts', rowId: '7', op: 'update', at: new Date().toISOString(),
            before: { id: 7, name: evil, notes: 'a' }, after: { id: 7, name: evil, notes: evil }
        }] };
        window.fetch = (url, opts) => String(url).startsWith('/api/audit-log')
            ? Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }))
            : orig(url, opts);
    }""", evil)
    open_history(page)
    assert page.locator('#changeHistoryList img').count() == 0
    item = items(page).first
    assert item.locator('.change-history-name').inner_text() == evil
    assert evil in item.locator('.change-history-field').inner_text()
    assert page.evaluate('window.__auditXss') is None


def test_server_strips_markup_from_logged_names(app_page):
    """Negative: what reaches the log is the sanitized record, never raw input."""
    page = app_page
    clear_log(page)
    api(page, 'POST', '/api/accounts', {'name': '<b>Bold</b>', 'type': 'Checking'})
    entry = api(page, 'GET', '/api/audit-log')['body']['entries'][0]
    assert '<' not in entry['after']['name'] and '>' not in entry['after']['name']


def test_load_failure_shows_error(app_page):
    """Negative: a failed read shows the error text instead of an empty list."""
    page = app_page
    page.evaluate("""() => {
        const orig = window.fetch;
        window.fetch = (url, opts) => String(url).startsWith('/api/audit-log')
            ? Promise.resolve(new Response('{}', { status: 500 })) : orig(url, opts);
    }""")
    open_history(page)
    assert page.inner_text('#changeHistoryStatus') == 'Could not load the change history. Try again later.'
    assert items(page).count() == 0


def test_view_filter_changes_are_not_logged(app_page):
    """Negative: Ledger filter state in plan settings is view state, not history."""
    page = app_page
    clear_log(page)
    assert api(page, 'PATCH', '/api/plan-settings', {'ledgerSettings': {'accountFilter': 'all', 'pageSize': 50}})['status'] == 200
    assert api(page, 'GET', '/api/audit-log')['body']['entries'] == []
    assert api(page, 'PATCH', '/api/plan-settings', {'strategy': 'snowball'})['status'] == 200
    entries = api(page, 'GET', '/api/audit-log')['body']['entries']
    assert [(e['table'], e['op']) for e in entries] == [('plan_settings', 'update')]


def test_clear_all_data_erases_history(app_page):
    page = app_page
    api(page, 'POST', '/api/persons', {'name': 'Before Clear'})
    assert api(page, 'GET', '/api/audit-log')['body']['entries']
    page.evaluate('async () => { await window.app.clearAllData(); }')
    entries = api(page, 'GET', '/api/audit-log')['body']['entries']
    assert not any(e['table'] == 'persons' for e in entries), json.dumps(entries)[:500]
    assert not any(e['op'] == 'delete' for e in entries)


def test_replace_import_keeps_history(app_page):
    """A replace import wipes the data but not the history of it."""
    page = app_page
    clear_log(page)
    api(page, 'POST', '/api/persons', {'name': 'Kept Person'})
    seed_state(page, {'accounts': [{'id': 1, 'name': 'Imported', 'type': 'Checking', 'startingBalance': 0}]})
    entries = api(page, 'GET', '/api/audit-log?limit=200')['body']['entries']
    summary = {(e['table'], e['op'], (e['after'] or e['before'] or {}).get('name')) for e in entries}
    assert ('persons', 'create', 'Kept Person') in summary
    assert ('persons', 'delete', 'Kept Person') in summary
    assert ('accounts', 'create', 'Imported') in summary


def test_keyed_rows_show_readable_text_not_keys(app_page):
    """#749: a Cleared mark, an override and a setting read as words; bookkeeping
    fields stay out of the list. Response stubbed so the keys are exact."""
    page = app_page
    page.evaluate("""() => {
        const orig = window.fetch;
        const at = new Date().toISOString();
        const body = { hasMore: false, entries: [
            { id: 4, table: 'settings', rowId: 'notifyFilterStatus', op: 'update', at,
              before: { value: 'read' }, after: { value: 'unread' } },
            { id: 3, table: 'ledger_amount_overrides', rowId: 'debt|15|7|2026-11-22', op: 'create', at,
              before: null, after: { transactionName: 'Maurices', amount: 45 } },
            { id: 2, table: 'ledger_cleared_transactions', rowId: 'debt|15|7|2026-11-22', op: 'create', at,
              before: null, after: null },
            { id: 1, table: 'debts', rowId: '15', op: 'update', at,
              before: { name: 'Maurices', updatedAt: '2026-11-17', paidMonths: ['2026-09'] },
              after: { name: 'Maurices', updatedAt: '2026-11-23', paidMonths: ['2026-09', '2026-10'] } }
        ] };
        window.fetch = (url, opts) => String(url).startsWith('/api/audit-log')
            ? Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } }))
            : orig(url, opts);
    }""")
    open_history(page)
    rows = items(page)
    assert rows.count() == 4
    assert rows.nth(0).locator('.change-history-name').inner_text() == 'Notification filter: read status'
    override_name = rows.nth(1).locator('.change-history-name').inner_text()
    assert override_name.startswith('Maurices') and '|' not in override_name
    # Unresolvable source and no stored name: falls back to the key rather than hiding the row.
    assert rows.nth(2).locator('.change-history-name, code').first.inner_text()
    # Only bookkeeping fields changed, so no field list is shown.
    assert rows.nth(3).locator('.change-history-fields').count() == 0


# --- Restore from an audit entry (#685) ---------------------------------------

ACCOUNT = {'id': 1, 'name': 'Checking', 'type': 'Checking', 'startingBalance': 5000}


def _debt(**fields):
    debt = {'id': 1, 'name': 'Store Card', 'debtType': 'creditCard', 'accountBalance': 1200, 'originalBalance': 1200,
            'minimumPayment': 40, 'interestRate': 20, 'dueDate': 15, 'category': 'Credit Card'}
    debt.update(fields)
    return debt


def _debt_id(page):
    return api(page, 'GET', '/api/debts')['body'][0]['id']


def _rate(page, debt_id):
    return next(d for d in api(page, 'GET', '/api/debts')['body'] if d['id'] == debt_id)['interestRate']


def _row(page, op, name):
    return items(page).filter(has=page.locator('.change-history-op', has_text=op)).filter(
        has=page.locator('.change-history-name', has_text=name))


def _restore_btn(row):
    return row.locator('button.change-history-restore')


def _reload_to_history(page):
    page.reload()
    open_history(page)


def test_restore_update_puts_old_values_back_and_is_audited(app_page):
    page = app_page
    seed_state(page, {'accounts': [ACCOUNT], 'debts': [_debt()]})
    debt_id = _debt_id(page)
    clear_log(page)
    assert api(page, 'PATCH', f'/api/debts/{debt_id}', {'interestRate': 25})['status'] == 200
    _reload_to_history(page)

    row = _row(page, 'Changed', 'Store Card')
    btn = _restore_btn(row)
    assert btn.inner_text() == 'Restore previous values'
    assert btn.get_attribute('aria-label') == 'Restore previous values: Store Card'
    btn.click()
    page.wait_for_function(
        "() => /Restored the previous values/.test(document.getElementById('changeHistoryStatus').textContent)",
        timeout=10000)

    assert _rate(page, debt_id) == 20
    assert page.evaluate("() => window.app.debts[0].interestRate") == 20
    # The restore is itself a Changed row (25 → 20), newest first.
    assert items(page).count() == 2
    newest = items(page).first.locator('.change-history-field').first.inner_text().replace('\n', '')
    assert newest == 'Interest rate: 25 → 20'
    # The record already has the old values, so the older row no longer offers a restore.
    assert _restore_btn(items(page).nth(1)).count() == 0


def test_restore_over_a_later_edit_asks_first(app_page):
    page = app_page
    seed_state(page, {'accounts': [ACCOUNT], 'debts': [_debt()]})
    debt_id = _debt_id(page)
    clear_log(page)
    api(page, 'PATCH', f'/api/debts/{debt_id}', {'interestRate': 25})
    api(page, 'PATCH', f'/api/debts/{debt_id}', {'interestRate': 30})
    _reload_to_history(page)

    # Rows are newest first: 25 → 30, then 20 → 25. Restoring the older one overwrites the 30.
    older = items(page).nth(1)
    _restore_btn(older).click()
    page.wait_for_selector('#deleteConfirmModal.flex-visible', timeout=5000)
    assert 'has changed since this edit' in page.inner_text('#deleteConfirmMessage')
    assert page.inner_text('#deleteConfirmBtn') == 'Restore anyway'

    # Cancelling changes nothing.
    page.click('#deleteConfirmCancelBtn')
    page.wait_for_selector('#deleteConfirmModal', state='hidden', timeout=5000)
    assert _rate(page, debt_id) == 30
    assert items(page).count() == 2

    # Confirming restores the values from before that edit.
    _restore_btn(older).click()
    page.wait_for_selector('#deleteConfirmModal.flex-visible', timeout=5000)
    page.click('#deleteConfirmBtn')
    page.wait_for_function(
        "() => /Restored the previous values/.test(document.getElementById('changeHistoryStatus').textContent)",
        timeout=10000)
    assert _rate(page, debt_id) == 20


def test_restore_of_the_latest_edit_needs_no_confirmation(app_page):
    page = app_page
    seed_state(page, {'accounts': [ACCOUNT], 'debts': [_debt()]})
    debt_id = _debt_id(page)
    clear_log(page)
    api(page, 'PATCH', f'/api/debts/{debt_id}', {'interestRate': 25})
    _reload_to_history(page)
    _restore_btn(items(page).first).click()
    page.wait_for_function(
        "() => /Restored the previous values/.test(document.getElementById('changeHistoryStatus').textContent)",
        timeout=10000)
    assert page.is_hidden('#deleteConfirmModal')


def test_recreate_deleted_income_moves_ledger_keys_to_the_new_id(app_page):
    page = app_page
    income = {'id': 1, 'name': 'Audit Salary', 'amount': 3000, 'frequency': 'monthly', 'firstPayDate': '2026-01-01',
              'accountId': 1}
    seed_state(page, {'accounts': [ACCOUNT], 'incomes': [income]})
    old_id = api(page, 'GET', '/api/incomes')['body'][0]['id']
    acct_id = api(page, 'GET', '/api/accounts')['body'][0]['id']
    key = f'income|{old_id}|{acct_id}|2026-02-01'
    put = api(page, 'PUT', f'/api/ledger-overrides/{key}',
              {'overrideKey': key, 'amount': 3100, 'accountId': acct_id, 'date': '2026-02-01'})
    assert put['status'] == 200, put
    clear_log(page)
    assert api(page, 'DELETE', f'/api/incomes/{old_id}')['status'] == 204
    _reload_to_history(page)

    btn = _restore_btn(_row(page, 'Deleted', 'Audit Salary'))
    assert btn.inner_text() == 'Re-create'
    btn.click()
    page.wait_for_function(
        "() => /Re-created Audit Salary/.test(document.getElementById('changeHistoryStatus').textContent)",
        timeout=10000)

    incomes = api(page, 'GET', '/api/incomes')['body']
    assert [i['name'] for i in incomes] == ['Audit Salary']
    new_id = incomes[0]['id']
    assert new_id != old_id
    new_key = f'income|{new_id}|{acct_id}|2026-02-01'
    overrides = api(page, 'GET', '/api/ledger-overrides')['body']
    assert [o['overrideKey'] for o in overrides] == [new_key]
    assert overrides[0]['amount'] == 3100
    # The delete row stays in the log, but offers no second re-create.
    assert _restore_btn(_row(page, 'Deleted', 'Audit Salary')).count() == 0


def test_recreate_property_leaves_out_a_loan_deleted_since(app_page):
    """#949: the deleted property linked a loan that was deleted afterwards. The
    re-create leaves that link out (the server would refuse it) and says so."""
    page = app_page
    home = {'id': 1, 'name': 'Audit Home', 'subtype': 'home', 'value': 300000, 'valueAsOf': '2026-01-01',
            'valueModel': 'manual', 'linkedDebtIds': [1]}
    seed_state(page, {'accounts': [ACCOUNT], 'debts': [_debt(name='Audit Mortgage')], 'assets': [home]})
    debt_id = _debt_id(page)
    asset_id = api(page, 'GET', '/api/assets')['body'][0]['id']
    clear_log(page)
    assert api(page, 'DELETE', f'/api/assets/{asset_id}')['status'] == 204
    assert api(page, 'DELETE', f'/api/debts/{debt_id}')['status'] == 204
    _reload_to_history(page)

    _restore_btn(_row(page, 'Deleted', 'Audit Home')).click()
    page.wait_for_function(
        "() => /Re-created Audit Home\\. Links to loans deleted since were left out\\./.test("
        "document.getElementById('changeHistoryStatus').textContent)", timeout=10000)
    assets = api(page, 'GET', '/api/assets')['body']
    assert [(a['name'], a['linkedDebtIds']) for a in assets] == [('Audit Home', [])]


def test_recreate_asks_when_a_record_with_that_name_exists(app_page):
    page = app_page
    seed_state(page, {'accounts': [ACCOUNT], 'debts': [_debt()]})
    debt_id = _debt_id(page)
    clear_log(page)
    assert api(page, 'DELETE', f'/api/debts/{debt_id}')['status'] == 204
    fresh = _debt()
    del fresh['id']
    assert api(page, 'POST', '/api/debts', fresh)['status'] == 201
    _reload_to_history(page)

    _restore_btn(_row(page, 'Deleted', 'Store Card')).click()
    page.wait_for_selector('#deleteConfirmModal.flex-visible', timeout=5000)
    assert 'already exists' in page.inner_text('#deleteConfirmMessage')
    page.click('#deleteConfirmCancelBtn')
    page.wait_for_selector('#deleteConfirmModal', state='hidden', timeout=5000)
    assert len(api(page, 'GET', '/api/debts')['body']) == 1


def test_no_restore_for_creates_account_deletes_or_vanished_records(app_page):
    page = app_page
    seed_state(page, {'accounts': [ACCOUNT], 'debts': [_debt()]})
    debt_id = _debt_id(page)
    clear_log(page)
    acct = api(page, 'POST', '/api/accounts', {'name': 'Scratch Savings', 'type': 'Savings', 'startingBalance': 10})
    assert acct['status'] == 201
    api(page, 'DELETE', f"/api/accounts/{acct['body']['id']}")
    api(page, 'PATCH', f'/api/debts/{debt_id}', {'interestRate': 25})
    api(page, 'DELETE', f'/api/debts/{debt_id}')
    _reload_to_history(page)

    # Account create + delete, debt update and the debt's delete: only the delete offers a Re-create.
    assert items(page).count() == 4
    buttons = page.locator('#changeHistoryList button.change-history-restore')
    assert buttons.count() == 1
    assert buttons.first.inner_text() == 'Re-create'
    # The debt's update row has none: its record is gone.
    assert _restore_btn(_row(page, 'Changed', 'Store Card')).count() == 0
    assert _restore_btn(_row(page, 'Deleted', 'Scratch Savings')).count() == 0
    assert _restore_btn(_row(page, 'Created', 'Scratch Savings')).count() == 0


def test_failed_restore_says_so_and_leaves_the_record_alone(app_page_no_sw):
    page = app_page_no_sw
    seed_state(page, {'accounts': [ACCOUNT], 'debts': [_debt()]})
    debt_id = _debt_id(page)
    clear_log(page)
    api(page, 'PATCH', f'/api/debts/{debt_id}', {'interestRate': 25})
    _reload_to_history(page)

    page.route('**/api/debts/*', lambda route: route.fulfill(status=500, body='{"error":{"message":"boom"}}',
                                                             content_type='application/json')
               if route.request.method == 'PATCH' else route.continue_())
    _restore_btn(items(page).first).click()
    page.wait_for_function(
        "() => /Could not restore/.test(document.getElementById('changeHistoryStatus').textContent)", timeout=15000)
    page.unroute('**/api/debts/*')
    assert _rate(page, debt_id) == 25
    assert page.evaluate("() => window.app.debts[0].interestRate") == 25
    assert _restore_btn(items(page).first).count() == 1
