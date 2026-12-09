"""Bank CSV import (#269, #814): the Ledger's Import bank CSV window. Parsing and
matching are covered by Jest; these tests drive the real window against the real
server (the CI stack runs with BANK_IMPORT_KEY set). Positive and negative cases."""
import datetime
import json

import pytest

from tests.conftest import seed_state, wait_for_api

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


def last_month(day):
    """A date in last month (always closed and in the past): YYYY-MM-DD."""
    first = datetime.date.today().replace(day=1)
    prev = first - datetime.timedelta(days=1)
    return prev.replace(day=day).isoformat()


ACCOUNT = {'id': 1, 'name': 'Checking', 'type': 'Checking', 'startingBalance': 5000}
RENT = {'id': 1, 'name': 'Rent', 'amount': 1200, 'dueDay': 15, 'accountId': 1, 'category': 'Housing'}


def seed(page):
    seed_state(page, {'accounts': [ACCOUNT], 'bills': [RENT]})
    page.evaluate("() => { const a = window.app; a._ledgerDateRange = 'all'; a._ledgerAccountFilter = 'all'; a.switchPage('ledger'); }")
    page.wait_for_selector('#ledgerBankImportBtn', timeout=10000)


def statement(rows, header='Date,Description,Amount'):
    return (header + '\n' + '\n'.join(rows) + '\n').encode('utf-8')


def standard_csv():
    return statement([
        f'{last_month(16)},ACME LANDLORD,-1200.00',
        f'{last_month(10)},COFFEE SHOP,-4.50',
    ])


def open_import(page, account_name='Checking'):
    page.click('#ledgerBankImportBtn')
    page.wait_for_selector('#bankImportModal.flex-visible', timeout=10000)
    account = next(a for a in api(page, 'GET', '/api/accounts')['body'] if a['name'] == account_name)
    page.select_option('#bankImportAccount', value=str(account['id']))


def upload(page, data, name='statement.csv'):
    page.set_input_files('#bankImportFile', {'name': name, 'mimeType': 'text/csv', 'buffer': data})


def to_preview(page):
    page.wait_for_selector('#bankImportStepMap:not(.hidden)', timeout=10000)
    page.wait_for_function("() => !document.getElementById('bankImportNextBtn').disabled", timeout=5000)
    page.click('#bankImportNextBtn')
    page.wait_for_selector('#bankImportStepPreview:not(.hidden)', timeout=15000)


def run_import(page, data, *, mapping_hook=None):
    open_import(page)
    upload(page, data)
    page.wait_for_selector('#bankImportStepMap:not(.hidden)', timeout=10000)
    if mapping_hook:
        mapping_hook(page)
    to_preview(page)


def finish(page):
    page.click('#bankImportImportBtn')
    page.wait_for_selector('#bankImportStepDone:not(.hidden)', timeout=15000)


def summary(page):
    return [li.inner_text() for li in page.locator('#bankImportSummary li').all()]


def test_import_posts_the_matching_bill_and_adds_the_rest(app_page):
    page = app_page
    seed(page)
    run_import(page, standard_csv())
    assert summary(page) == [
        'Match a scheduled item: 1', 'Added as new transactions: 1', 'Need your decision: 0', 'Already imported, skipped: 0']
    rows = page.locator('#bankImportRows tbody tr')
    assert rows.count() == 2
    assert 'Posts Rent' in rows.nth(0).inner_text()
    assert 'New transaction' in rows.nth(1).inner_text()
    # Preview wrote nothing.
    assert api(page, 'GET', '/api/posted-transactions')['body'] == []
    assert api(page, 'GET', '/api/manual-transactions')['body'] == []

    finish(page)
    assert 'Scheduled items posted: 1' in page.inner_text('#bankImportDoneText')
    assert 'New transactions added: 1' in page.inner_text('#bankImportDoneText')

    posted = api(page, 'GET', '/api/posted-transactions')['body']
    assert len(posted) == 1
    assert posted[0]['name'] == 'Rent' and posted[0]['amount'] == -1200
    assert posted[0]['postedDate'] == last_month(16) and posted[0]['occurrenceDate'] == last_month(15)
    assert len(posted[0]['bankRef']) == 64
    manual = api(page, 'GET', '/api/manual-transactions')['body']
    assert [(m['name'], m['amount'], m['date']) for m in manual] == [('Checking bank import', -4.5, last_month(10))]
    # The Ledger now shows the new transaction (the app adopted the server's rows).
    assert page.evaluate("() => window.app.postedTransactions.length") == 1
    assert page.evaluate("() => window.app.manualTransactions.length") == 1
    page.click('#bankImportDoneBtn')
    page.wait_for_selector('#bankImportModal', state='hidden')


def test_no_description_text_is_kept_anywhere(app_page):
    page = app_page
    seed(page)
    run_import(page, standard_csv())
    finish(page)
    stored = json.dumps([api(page, 'GET', p)['body'] for p in
                         ('/api/manual-transactions', '/api/posted-transactions', '/api/audit-log')])
    assert 'COFFEE' not in stored.upper() and 'LANDLORD' not in stored.upper()
    local = page.evaluate("() => JSON.stringify(Object.entries(localStorage))")
    assert 'COFFEE' not in local.upper()


def test_importing_the_same_statement_again_skips_every_row(app_page):
    page = app_page
    seed(page)
    run_import(page, standard_csv())
    finish(page)
    page.click('#bankImportDoneBtn')
    run_import(page, standard_csv())
    assert summary(page) == [
        'Match a scheduled item: 0', 'Added as new transactions: 0', 'Need your decision: 0', 'Already imported, skipped: 2']
    assert page.locator('#bankImportRows input[type="checkbox"]').count() == 0
    finish(page)
    assert 'Nothing was imported.' in page.inner_text('#bankImportDoneText')
    assert len(api(page, 'GET', '/api/manual-transactions')['body']) == 1
    assert len(api(page, 'GET', '/api/posted-transactions')['body']) == 1


def test_an_unticked_row_is_left_out(app_page):
    page = app_page
    seed(page)
    run_import(page, standard_csv())
    page.uncheck('#bankImportRows tbody tr:nth-child(2) input[type="checkbox"]')
    finish(page)
    assert len(api(page, 'GET', '/api/posted-transactions')['body']) == 1
    assert api(page, 'GET', '/api/manual-transactions')['body'] == []


def test_a_row_that_fits_two_items_is_held_and_added_only_when_chosen(app_page):
    page = app_page
    seed_state(page, {'accounts': [ACCOUNT], 'bills': [
        RENT, {'id': 2, 'name': 'Parking', 'amount': 1200, 'dueDay': 16, 'accountId': 1, 'category': 'Housing'}]})
    page.evaluate("() => { const a = window.app; a._ledgerDateRange = 'all'; a.switchPage('ledger'); }")
    page.wait_for_selector('#ledgerBankImportBtn')
    data = statement([f'{last_month(15)},BIG PAYMENT,-1200.00'])
    run_import(page, data)
    assert 'More than one item fits' in page.inner_text('#bankImportRows')
    decision = page.locator('#bankImportRows select')
    assert decision.input_value() == 'skip'
    finish(page)
    assert api(page, 'GET', '/api/posted-transactions')['body'] == []
    assert api(page, 'GET', '/api/manual-transactions')['body'] == []

    page.click('#bankImportDoneBtn')
    run_import(page, data)
    page.select_option('#bankImportRows select', 'new')
    finish(page)
    assert len(api(page, 'GET', '/api/manual-transactions')['body']) == 1
    assert api(page, 'GET', '/api/posted-transactions')['body'] == []


def test_ambiguous_dates_make_the_owner_choose_the_format(app_page):
    page = app_page
    seed(page)
    data = statement(['01/02/2026,Thing,-5.00', '03/04/2026,Other,-6.00'])
    open_import(page)
    upload(page, data)
    page.wait_for_selector('#bankImportStepMap:not(.hidden)')
    assert page.input_value('#bankImportDateFormat') == ''
    assert page.is_visible('#bankImportFormatHint')
    assert page.is_disabled('#bankImportNextBtn')
    assert 'Choose the date format' in page.inner_text('#bankImportError')
    page.select_option('#bankImportDateFormat', 'dmy')
    page.wait_for_function("() => !document.getElementById('bankImportNextBtn').disabled")
    assert '1 Feb' in page.inner_text('#bankImportSample') or 'Feb' in page.inner_text('#bankImportSample')
    page.select_option('#bankImportDateFormat', 'mdy')
    assert 'Jan' in page.inner_text('#bankImportSample')


def test_separate_debit_and_credit_columns(app_page):
    page = app_page
    seed(page)
    data = statement([f'{last_month(10)},Coffee,4.50,', f'{last_month(11)},Refund,,12.00'],
                     header='Date,Description,Debit,Credit')
    open_import(page)
    upload(page, data)
    page.wait_for_selector('#bankImportStepMap:not(.hidden)')
    assert page.is_checked('#bankImportModeSplit')
    to_preview(page)
    amounts = [td.inner_text() for td in page.locator('#bankImportRows td.bank-import-amount').all()]
    assert amounts == ['-$4.50', '$12.00']


def test_unreadable_rows_are_listed_and_not_imported(app_page):
    page = app_page
    seed(page)
    data = statement([f'{last_month(10)},Good,-1.00', 'not a date,Bad,-2.00', f'{last_month(11)},Bad amount,oops'])
    open_import(page)
    upload(page, data)
    page.wait_for_selector('#bankImportStepMap:not(.hidden)')
    page.wait_for_function("() => !document.getElementById('bankImportNextBtn').disabled")
    assert 'Rows that could not be read: 2' in page.inner_text('#bankImportUnreadable')
    page.click('#bankImportUnreadable summary')
    text = page.inner_text('#bankImportUnreadable')
    assert 'Line 3: unreadable date' in text and 'Line 4: unreadable amount' in text
    to_preview(page)
    assert page.locator('#bankImportRows tbody tr').count() == 1


def test_the_column_mapping_is_remembered_on_the_account(app_page):
    page = app_page
    seed(page)
    # Description first, an unusual header, charges positive: the guess alone would not get this right.
    data = statement([f'Rent payment,{last_month(16)},1200.00', f'Coffee,{last_month(10)},4.50'],
                     header='Details,Posted On,Debit Amount')
    open_import(page)
    upload(page, data)
    page.wait_for_selector('#bankImportStepMap:not(.hidden)')
    page.select_option('#bankImportDateCol', label='2: Posted On')
    page.select_option('#bankImportDescCol', label='1: Details')
    page.check('#bankImportModeSingle')
    page.select_option('#bankImportAmountCol', label='3: Debit Amount')
    page.select_option('#bankImportDateFormat', 'iso')
    page.check('#bankImportInvert')
    to_preview(page)
    finish(page)
    wait_for_api(page, '/api/accounts', lambda rows: rows[0].get('bankImportProfile'))
    profile = api(page, 'GET', '/api/accounts')['body'][0]['bankImportProfile']
    assert profile['dateHeader'] == 'Posted On' and profile['invertSign'] is True and profile['dateFormat'] == 'iso'

    page.click('#bankImportDoneBtn')
    page.reload()
    page.evaluate("() => { const a = window.app; a._ledgerDateRange = 'all'; a.switchPage('ledger'); }")
    page.wait_for_selector('#ledgerBankImportBtn')
    open_import(page)
    upload(page, data)
    page.wait_for_selector('#bankImportStepMap:not(.hidden)')
    assert page.input_value('#bankImportDateCol') == '1'
    assert page.input_value('#bankImportDescCol') == '0'
    assert page.input_value('#bankImportAmountCol') == '2'
    assert page.input_value('#bankImportDateFormat') == 'iso'
    assert page.is_checked('#bankImportInvert')


def test_unticking_remember_saves_nothing(app_page):
    page = app_page
    seed(page)
    run_import(page, standard_csv(), mapping_hook=lambda p: p.uncheck('#bankImportRemember'))
    finish(page)
    assert api(page, 'GET', '/api/accounts')['body'][0]['bankImportProfile'] is None


def test_bad_files_are_refused_with_a_reason(app_page):
    page = app_page
    seed(page)
    open_import(page)
    upload(page, b'Date,Amount\n"2026-01-01,5\n')
    page.wait_for_selector('#bankImportError:not(.hidden)')
    assert 'could not be read as CSV' in page.inner_text('#bankImportError')
    assert page.is_visible('#bankImportStepFile')
    upload(page, b'')
    page.wait_for_function("() => /no rows/.test(document.getElementById('bankImportError').textContent)")
    upload(page, b'x' * (5 * 1024 * 1024 + 10))
    page.wait_for_function("() => /5 MB/.test(document.getElementById('bankImportError').textContent)")
    assert page.is_visible('#bankImportStepFile')


def test_an_account_must_be_chosen_first(app_page):
    page = app_page
    seed(page)
    page.click('#ledgerBankImportBtn')
    page.wait_for_selector('#bankImportModal.flex-visible')
    upload(page, standard_csv())
    page.wait_for_function("() => /Choose the account/.test(document.getElementById('bankImportError').textContent)")
    assert page.is_visible('#bankImportStepFile')


def test_back_returns_to_the_mapping_and_escape_closes(app_page):
    page = app_page
    seed(page)
    run_import(page, standard_csv())
    page.click('#bankImportBackBtn')
    assert page.is_visible('#bankImportStepMap')
    page.keyboard.press('Escape')
    page.wait_for_selector('#bankImportModal', state='hidden')
    assert page.evaluate("() => document.activeElement && document.activeElement.id") == 'ledgerBankImportBtn'
    assert page.evaluate("() => document.querySelectorAll('[inert]').length") == 0
    assert api(page, 'GET', '/api/manual-transactions')['body'] == []


def test_a_matched_row_asks_before_it_is_un_posted(app_page):
    page = app_page
    seed(page)
    run_import(page, standard_csv())
    finish(page)
    page.click('#bankImportDoneBtn')
    # Adopting the server's state resets the view filters to the saved ones.
    page.evaluate("() => { const a = window.app; a._ledgerDateRange = 'all'; a.refreshCurrentPageData(); }")
    box = page.locator(f'[data-ledger-cleared$="|{last_month(15)}"][data-ledger-cleared^="bill|"]')
    assert box.is_checked()
    box.click()  # not uncheck(): the box stays checked until the owner agrees
    page.wait_for_selector('#deleteConfirmModal.flex-visible', timeout=5000)
    assert 'matched to a bank transaction' in page.inner_text('#deleteConfirmMessage')
    assert page.inner_text('#deleteConfirmBtn') == 'Remove match'
    page.click('#deleteConfirmCancelBtn')
    page.wait_for_selector('#deleteConfirmModal', state='hidden')
    assert len(api(page, 'GET', '/api/posted-transactions')['body']) == 1
    assert box.is_checked()

    box.click()  # not uncheck(): the box stays checked until the owner agrees
    page.wait_for_selector('#deleteConfirmModal.flex-visible')
    page.click('#deleteConfirmBtn')
    wait_for_api(page, '/api/posted-transactions', lambda rows: rows == [])
    # The bank row stays known: importing the statement again does not bring it back.
    run_import(page, standard_csv())
    assert 'Already imported, skipped: 2' in summary(page)


def test_a_server_without_the_key_explains_how_to_turn_it_on(app_page_no_sw):
    page = app_page_no_sw
    seed(page)
    page.route('**/api/bank-import', lambda route: route.fulfill(
        status=503, content_type='application/json',
        body=json.dumps({'error': {'code': 'NOT_CONFIGURED', 'message': 'Bank import is not set up'}})))
    open_import(page)
    upload(page, standard_csv())
    page.wait_for_selector('#bankImportStepMap:not(.hidden)')
    page.wait_for_function("() => !document.getElementById('bankImportNextBtn').disabled")
    page.click('#bankImportNextBtn')
    page.wait_for_function("() => /BANK_IMPORT_KEY/.test(document.getElementById('bankImportError').textContent)")
    assert page.is_visible('#bankImportStepMap')
    page.unroute('**/api/bank-import')


def test_the_window_works_in_a_phone_viewport(app_page):
    page = app_page
    seed(page)
    page.set_viewport_size({'width': 390, 'height': 760})
    run_import(page, standard_csv())
    assert page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1")
    box = page.locator('#bankImportImportBtn').bounding_box()
    assert box['height'] >= 40


# --- Review of held rows (#269 stage 4) ---------------------------------------

PARKING = {'id': 2, 'name': 'Parking', 'amount': 1200, 'dueDay': 16, 'accountId': 1, 'category': 'Housing'}


def seed_two_fit(page):
    seed_state(page, {'accounts': [ACCOUNT], 'bills': [RENT, PARKING]})
    page.evaluate("() => { const a = window.app; a._ledgerDateRange = 'all'; a.switchPage('ledger'); }")
    page.wait_for_selector('#ledgerBankImportBtn', timeout=10000)


def held_csv():
    return statement([f'{last_month(15)},BIG PAYMENT,-1200.00'])


def test_a_held_row_can_be_linked_to_the_item_the_owner_picks(app_page):
    page = app_page
    seed_two_fit(page)
    run_import(page, held_csv())
    options = [o.inner_text() for o in page.locator('#bankImportRows select option').all()]
    assert options[:3] == ['Skip', 'Add as new', 'Dismiss for good']
    assert any(o.startswith('Match Rent (due') for o in options)
    assert any(o.startswith('Match Parking (due') for o in options)
    page.select_option('#bankImportRows select', label=next(o for o in options if o.startswith('Match Parking')))
    finish(page)
    assert 'Scheduled items posted: 1' in page.inner_text('#bankImportDoneText')
    posted = api(page, 'GET', '/api/posted-transactions')['body']
    assert [(p['name'], p['postedDate'], p['amount']) for p in posted] == [('Parking', last_month(15), -1200)]
    assert len(posted[0]['bankRef']) == 64
    assert api(page, 'GET', '/api/manual-transactions')['body'] == []


def test_a_dismissed_row_is_never_offered_again(app_page):
    page = app_page
    seed_two_fit(page)
    run_import(page, held_csv())
    page.select_option('#bankImportRows select', 'dismiss')
    finish(page)
    assert 'Rows dismissed for good: 1' in page.inner_text('#bankImportDoneText')
    assert api(page, 'GET', '/api/posted-transactions')['body'] == []
    assert api(page, 'GET', '/api/manual-transactions')['body'] == []
    page.click('#bankImportDoneBtn')

    run_import(page, held_csv())
    assert 'Dismissed earlier' in page.inner_text('#bankImportRows')
    assert page.locator('#bankImportRows select').count() == 0
    assert 'Already imported, skipped: 1' in summary(page)


def test_a_skipped_held_row_stays_for_next_time(app_page):
    page = app_page
    seed_two_fit(page)
    run_import(page, held_csv())
    assert page.input_value('#bankImportRows select') == 'skip'
    finish(page)
    assert 'Nothing was imported.' in page.inner_text('#bankImportDoneText')
    page.click('#bankImportDoneBtn')
    run_import(page, held_csv())
    assert page.locator('#bankImportRows select').count() == 1


def test_one_side_of_a_transfer_cannot_be_linked(app_page):
    page = app_page
    seed_state(page, {
        'accounts': [ACCOUNT, {'id': 2, 'name': 'Savings', 'type': 'Savings', 'startingBalance': 100}],
        'transfers': [{'id': 1, 'fromAccountId': 1, 'toAccountId': 2, 'amount': 250, 'date': last_month(10)}]})
    page.evaluate("() => { const a = window.app; a._ledgerDateRange = 'all'; a.switchPage('ledger'); }")
    page.wait_for_selector('#ledgerBankImportBtn')
    run_import(page, statement([f'{last_month(10)},TRANSFER OUT,-250.00']))
    assert 'Matches one side of a transfer' in page.inner_text('#bankImportRows')
    options = [o.get_attribute('value') for o in page.locator('#bankImportRows select option').all()]
    assert options == ['skip', 'new', 'dismiss']
