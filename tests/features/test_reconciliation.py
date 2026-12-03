#!/usr/bin/env python3
"""
Account Reconciliation Tests
Tests applyReconciliation, reconciliation history entries, the
expected-transactions lookup, and storage sanitization/round-trip for
app.reconciliations.
"""

import re
from datetime import date

import pytest

from tests.conftest import accept_creates_for_local_parents, seed_state, wait_for_api


@pytest.fixture(autouse=True)
def _accept_local_parent_creates(request):
    """These tests inject accounts that exist only in memory; see
    accept_creates_for_local_parents (tests/conftest.py, #460)."""
    if 'app_page' in request.fixturenames:
        accept_creates_for_local_parents(request.getfixturevalue('app_page'), '**/api/reconciliations')


def _seed_reconciliation_account(page, adjusts_balance=True):
    """Create a single checking account with no other collections.

    Defaults to adjust-balance mode so existing balance-mutation assertions
    keep testing that behavior explicitly; pass adjusts_balance=False to
    exercise the (now default-for-everyone) visible-only mode.
    """
    page.evaluate("""(adjustsBalance) => {
        const app = window.app;
        app.accounts = [{ id: 7001, name: 'Recon Checking', type: 'Checking', startingBalance: 1000 }];
        app.incomes = []; app.bonuses = []; app.bills = []; app.expenses = []; app.debts = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.reconciliations = [];
        app.settings = [{ key: 'reconciliationAdjustsBalance', value: adjustsBalance }];
        app._reconciliationAccountFilter = 'all';
    }""", adjusts_balance)


@pytest.mark.feature
def test_today_iso_format(app_page):
    """todayISO() returns today's date as YYYY-MM-DD."""
    page = app_page

    result = page.evaluate("""async () => {
        const mod = await import('/src/utils.js');
        return mod.todayISO();
    }""")

    assert re.match(r'^\d{4}-\d{2}-\d{2}$', result), f"Expected YYYY-MM-DD format, got {result}"
    assert result == date.today().isoformat()


@pytest.mark.feature
def test_apply_reconciliation_updates_balance_and_history(app_page):
    """applyReconciliation updates account.startingBalance and records a history entry."""
    page = app_page
    _seed_reconciliation_account(page)

    result = page.evaluate("""async () => {
        const app = window.app;
        const res = await app.applyReconciliation(7001, 1250.50, 'Found extra deposit', '2026-06-10');
        return {
            success: res.success,
            balance: app.accounts[0].startingBalance,
            historyCount: app.reconciliations.length,
            entry: app.reconciliations[0]
        };
    }""")

    assert result['success'] is True
    assert result['balance'] == 1250.50
    assert result['historyCount'] == 1
    entry = result['entry']
    assert entry['accountId'] == 7001
    assert entry['previousBalance'] == 1000
    assert entry['statementBalance'] == 1250.50
    assert entry['difference'] == 250.50
    assert entry['date'] == '2026-06-10'
    assert entry['note'] == 'Found extra deposit'


@pytest.mark.feature
def test_reconciliation_records_balance_history_even_when_it_does_not_adjust(app_page):
    """In the default visible-only mode the account balance is left alone, but the
    statement balance is still a real balance on the statement end date, so it joins
    the account's balance history (dated the statement end, not today)."""
    page = app_page
    seed_state(page, {'accounts': [{'id': 1, 'name': 'Hist Checking', 'type': 'Checking', 'startingBalance': 1000}]})
    page.reload(wait_until='networkidle')
    page.wait_for_function("() => window.app && window.app.accounts.some(a => a.name === 'Hist Checking')", timeout=15000)

    result = page.evaluate("""async () => {
        const app = window.app;
        const acct = app.accounts.find(a => a.name === 'Hist Checking');
        const res = await app.applyReconciliation(acct.id, 1250.5, '',
            { statementStartDate: '2026-05-11', statementEndDate: '2026-06-10' });
        return {
            success: res.success, id: acct.id, balance: acct.startingBalance,
            history: app.balanceHistory.filter(h => h.accountId === acct.id).map(h => [h.date, h.balance]),
        };
    }""")
    assert result['success'] is True
    assert result['balance'] == 1000, "visible-only mode must not change the account balance"
    assert ['2026-06-10', 1250.5] in result['history'], result['history']
    wait_for_api(page, '/api/balance-history',
                 lambda rows: any(r['accountId'] == result['id'] and str(r['date'])[:10] == '2026-06-10'
                                  and r['balance'] == 1250.5 for r in rows))


@pytest.mark.feature
def test_apply_reconciliation_records_zero_difference(app_page):
    """Reconciling to the same balance still records a history entry with difference 0."""
    page = app_page
    _seed_reconciliation_account(page)

    result = page.evaluate("""async () => {
        const app = window.app;
        const res = await app.applyReconciliation(7001, 1000, '', '2026-06-10');
        return {
            success: res.success,
            historyCount: app.reconciliations.length,
            difference: app.reconciliations[0].difference
        };
    }""")

    assert result['success'] is True
    assert result['historyCount'] == 1
    assert result['difference'] == 0


@pytest.mark.feature
def test_apply_reconciliation_visible_mode_does_not_change_balance(app_page):
    """With reconciliationAdjustsBalance=false, the account balance is left
    untouched but the history entry is still recorded."""
    page = app_page
    _seed_reconciliation_account(page, adjusts_balance=False)

    result = page.evaluate("""async () => {
        const app = window.app;
        const res = await app.applyReconciliation(7001, 1250.50, 'Visible only', '2026-06-10');
        return {
            success: res.success,
            balance: app.accounts[0].startingBalance,
            historyCount: app.reconciliations.length,
            entry: app.reconciliations[0]
        };
    }""")

    assert result['success'] is True
    assert result['balance'] == 1000, "Visible mode must not mutate startingBalance"
    assert result['historyCount'] == 1
    entry = result['entry']
    assert entry['previousBalance'] == 1000
    assert entry['statementBalance'] == 1250.50
    assert entry['difference'] == 250.50


@pytest.mark.feature
def test_apply_reconciliation_defaults_to_visible_mode_when_no_setting_present(app_page):
    """If app.settings has no reconciliationAdjustsBalance entry at all
    (e.g. an existing user who predates this feature), the default is
    visible-only: no balance mutation."""
    page = app_page
    page.evaluate("""() => {
        const app = window.app;
        app.accounts = [{ id: 7001, name: 'Recon Checking', type: 'Checking', startingBalance: 1000 }];
        app.incomes = []; app.bonuses = []; app.bills = []; app.expenses = []; app.debts = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.reconciliations = [];
        app.settings = [];
        app._reconciliationAccountFilter = 'all';
    }""")

    result = page.evaluate("""async () => {
        const app = window.app;
        await app.applyReconciliation(7001, 1500, '', '2026-06-10');
        return { balance: app.accounts[0].startingBalance };
    }""")

    assert result['balance'] == 1000


@pytest.mark.feature
def test_apply_reconciliation_invalid_date_falls_back_to_today(app_page):
    """An invalid statement date falls back to today's date on the recorded entry."""
    page = app_page
    _seed_reconciliation_account(page)

    result = page.evaluate("""async () => {
        const app = window.app;
        const mod = await import('/src/utils.js');
        await app.applyReconciliation(7001, 1100, '', 'not-a-date');
        return { entryDate: app.reconciliations[0].date, today: mod.todayISO() };
    }""")

    assert result['entryDate'] == result['today']


@pytest.mark.feature
def test_apply_reconciliation_rejects_invalid_balance(app_page):
    """A non-numeric statement balance is rejected; balance and history are unchanged."""
    page = app_page
    _seed_reconciliation_account(page)

    # applyReconciliation calls showAlertModal (HTML modal) for invalid balance,
    # so we must not await it inside evaluate -- store the Promise, dismiss the
    # modal via Playwright, then collect the result.
    page.evaluate("""() => {
        window._reconTestPromise = app.applyReconciliation(7001, 'not-a-number', '', '2026-06-10');
    }""")
    page.locator('#alertModalOkBtn').click()
    result = page.evaluate("""async () => {
        const res = await window._reconTestPromise;
        return {
            success: res.success,
            balance: app.accounts[0].startingBalance,
            historyCount: app.reconciliations.length
        };
    }""")

    assert result['success'] is False
    assert result['balance'] == 1000
    assert result['historyCount'] == 0


@pytest.mark.feature
def test_delete_reconciliation_entry_does_not_alter_balance(app_page):
    """Deleting a history entry removes it without reverting startingBalance."""
    page = app_page
    _seed_reconciliation_account(page)

    result = page.evaluate("""async () => {
        const app = window.app;
        await app.applyReconciliation(7001, 1200, '', '2026-06-10');
        const entryId = app.reconciliations[0].id;
        await app.deleteReconciliationEntry(entryId);
        return { balance: app.accounts[0].startingBalance, historyCount: app.reconciliations.length };
    }""")

    assert result['balance'] == 1200
    assert result['historyCount'] == 0


@pytest.mark.feature
def test_expected_transactions_across_month_boundary(app_page):
    """getExpectedTransactionsInRange returns transactions spanning a month boundary, sorted by date."""
    page = app_page

    result = page.evaluate("""async () => {
        const app = window.app;
        app.accounts = [{ id: 7002, name: 'Recon Bills', type: 'Checking', startingBalance: 2000 }];
        app.bills = [
            { id: 70, name: 'Rent', dueDay: 28, amount: 1000, category: 'Housing', accountId: 7002 },
            { id: 71, name: 'Phone', dueDay: 2, amount: 50, category: 'Utilities', accountId: 7002 }
        ];
        app.incomes = []; app.bonuses = []; app.expenses = []; app.debts = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.reconciliations = [];

        const results = await app.getExpectedTransactionsInRange(7002, '2026-01-28', '2026-02-02');
        return results.map(tx => ({ name: tx.name, date: tx.date.slice(0, 10) }));
    }""")

    assert len(result) == 2, f"Expected 2 transactions spanning the month boundary, got {result}"
    assert result[0]['name'] == 'Rent' and result[0]['date'] == '2026-01-28'
    assert result[1]['name'] == 'Phone' and result[1]['date'] == '2026-02-02'


@pytest.mark.feature
def test_sanitize_reconciliation_rejects_invalid_entries(app_page):
    """sanitizeReconciliation (via import/seed) drops entries with missing
    accountId or non-finite statementBalance, keeping valid entries."""
    page = app_page

    seed_state(page, {
        'accounts': [{'id': 7201, 'name': 'Recon Sanitize', 'type': 'Checking', 'startingBalance': 100}],
        'reconciliations': [
            {'id': 1, 'accountId': None, 'date': '2026-06-01', 'previousBalance': 0, 'statementBalance': 100, 'difference': 100, 'note': ''},
            {'id': 2, 'accountId': 7201, 'date': '2026-06-01', 'previousBalance': 0, 'statementBalance': 'not-a-number', 'difference': 0, 'note': ''},
            {'id': 3, 'accountId': 7201, 'date': '2026-06-01', 'previousBalance': 50, 'statementBalance': 150, 'difference': 100, 'note': 'Valid'},
        ],
    })
    result = page.evaluate("""() => ({
        reconciliations: window.app.reconciliations,
        accountId: window.app.accounts.find(a => a.name === 'Recon Sanitize').id,
    })""")

    recs = result['reconciliations']
    assert len(recs) == 1, f"Expected only the valid entry to survive sanitization, got {recs}"
    assert recs[0]['note'] == 'Valid'
    assert recs[0]['accountId'] == result['accountId']
    assert recs[0]['statementBalance'] == 150


@pytest.mark.feature
def test_export_import_round_trip_preserves_reconciliations(app_page):
    """importAllJSON preserves reconciliations and re-ids them to avoid collisions."""
    page = app_page

    result = page.evaluate("""async () => {
        const app = window.app;
        const mod = await import('/src/dataExport.js');

        const payload = {
            accounts: [{ id: 7101, name: 'Recon Import', type: 'Checking', startingBalance: 500 }],
            debts: [{ id: 1, name: 'Dummy Debt', debtType: 'creditCard', accountBalance: 100, interestRate: 5, minimumPayment: 10, dueDate: 1 }],
            incomes: [], bonuses: [], bills: [], expenses: [],
            recurringTemplates: [], emergencyFunds: [], sinkingFunds: [],
            reconciliations: [{
                id: 999, accountId: 7101, date: '2026-06-01',
                previousBalance: 400, statementBalance: 500, difference: 100,
                note: 'Imported entry', createdAt: '2026-06-01T12:00:00.000Z'
            }]
        };
        const file = new File([JSON.stringify(payload)], 'backup.json', { type: 'application/json' });

        mod.importAllJSON(app, file, { requestImportMode: async () => true });
        for (let i = 0; i < 100 && !app.reconciliations.length; i++) {
            await new Promise(r => setTimeout(r, 100));
        }
        return {
            reconciliations: app.reconciliations,
            accountId: app.accounts.find(a => a.name === 'Recon Import')?.id,
        };
    }""")

    recs = result['reconciliations']
    assert len(recs) == 1
    assert recs[0]['accountId'] == result['accountId'] and result['accountId'] != 7101
    assert recs[0]['statementBalance'] == 500
    assert recs[0]['note'] == 'Imported entry'
    assert recs[0]['id'] != 999, "Imported entries should be re-id'd to avoid collisions"


@pytest.mark.feature
def test_clear_all_data_resets_reconciliations(app_page):
    """clearAllData resets app.reconciliations and the account filter."""
    page = app_page
    _seed_reconciliation_account(page)

    result = page.evaluate("""async () => {
        const app = window.app;
        await app.applyReconciliation(7001, 1200, '', '2026-06-10');
        app._reconciliationAccountFilter = '7001';
        const mod = await import('/src/storage.js');
        mod.clearAllData(app, {});
        return { historyCount: app.reconciliations.length, filter: app._reconciliationAccountFilter, settings: app.settings };
    }""")

    assert result['historyCount'] == 0
    assert result['filter'] == 'all'
    assert result['settings'] == []


@pytest.mark.feature
def test_recon_in_progress_save_and_get_round_trip(app_page):
    """saveReconInProgress keeps the draft in app.reconDrafts, keyed by
    accountId, and saves it to the server (#343, #587)."""
    page = app_page

    result = page.evaluate("""async () => {
        const app = window.app;
        const mod = await import('/src/reconciliation.js');
        mod.saveReconInProgress(app, 9001, {
            statementBalance: 1234.56,
            statementStartDate: '2026-06-01',
            statementEndDate: '2026-06-30',
            note: 'Checked bank app',
            clearedTxIds: ['debt|1|9001|2026-06-05'],
            savedAt: '2026-06-15T00:00:00.000Z'
        });
        return { local: localStorage.getItem('debtTrackerReconInProgress'),
                 fetched: mod.getReconInProgress(app, 9001),
                 otherAccount: mod.getReconInProgress(app, 9999) };
    }""")

    assert result['local'] is None, 'Drafts are never written to browser storage (#587)'
    assert result['fetched']['statementBalance'] == '1234.56'
    assert result['fetched']['note'] == 'Checked bank app'
    assert result['fetched']['clearedTxIds'] == ['debt|1|9001|2026-06-05']
    assert result['otherAccount'] is None, "An account with no saved progress returns null"
    server = wait_for_api(page, '/api/plan-settings', lambda d: '9001' in (d.get('reconDrafts') or {}))
    assert server['reconDrafts']['9001']['clearedTxIds'] == ['debt|1|9001|2026-06-05']


@pytest.mark.feature
def test_recon_in_progress_clear_removes_only_that_account(app_page):
    """clearReconInProgress drops one account's entry without disturbing
    another account's saved progress, on the server too."""
    page = app_page

    result = page.evaluate("""async () => {
        const app = window.app;
        const mod = await import('/src/reconciliation.js');
        mod.saveReconInProgress(app, 9001, { statementBalance: 100, clearedTxIds: [] });
        mod.saveReconInProgress(app, 9002, { statementBalance: 200, clearedTxIds: [] });
        mod.clearReconInProgress(app, 9001);
        return { cleared: mod.getReconInProgress(app, 9001), remaining: mod.getReconInProgress(app, 9002) };
    }""")

    assert result['cleared'] is None
    assert result['remaining']['statementBalance'] == '200'
    server = wait_for_api(page, '/api/plan-settings',
                          lambda d: list((d.get('reconDrafts') or {}).keys()) == ['9002'])
    assert server['reconDrafts']['9002']['statementBalance'] == '200'


@pytest.mark.feature
def test_recon_in_progress_survives_corrupted_legacy_json(app_page):
    """Negative: a corrupted pre-#587 debtTrackerReconInProgress value is
    treated as empty rather than throwing, and the key is removed."""
    page = app_page

    result = page.evaluate("""async () => {
        const app = window.app;
        app._reconDraftsMigrated = false;
        localStorage.setItem('debtTrackerReconInProgress', '{not valid json');
        const mod = await import('/src/reconciliation.js');
        let threw = false;
        let before = null;
        try {
            before = mod.getReconInProgress(app, 9001);
        } catch (e) {
            threw = true;
        }
        mod.saveReconInProgress(app, 9001, { statementBalance: 50, clearedTxIds: [] });
        return { threw, before, after: mod.getReconInProgress(app, 9001),
                 key: localStorage.getItem('debtTrackerReconInProgress') };
    }""")

    assert result['threw'] is False
    assert result['before'] is None
    assert result['after']['statementBalance'] == '50'
    assert result['key'] is None


@pytest.mark.feature
def test_legacy_recon_drafts_migrate_once_and_server_wins(app_page):
    """#587: a pre-#587 browser draft moves to the server on first use and the
    key is removed; a draft the server already has for that account is kept."""
    page = app_page
    page.evaluate("""() => {
        const app = window.app;
        app._reconDraftsMigrated = false;
        app.reconDrafts = { '9002': { statementBalance: 'server', clearedTxIds: [] } };
        localStorage.setItem('debtTrackerReconInProgress', JSON.stringify({
            '9001': { statementBalance: 77, note: 'from this browser', clearedTxIds: ['a|1|9001|2026-06-05'] },
            '9002': { statementBalance: 1, clearedTxIds: [] },
            'bogus': { statementBalance: 3 },
        }));
    }""")
    result = page.evaluate("""async () => {
        const app = window.app;
        const mod = await import('/src/reconciliation.js');
        const first = mod.getReconInProgress(app, 9001);
        const second = mod.migrateLegacyReconDrafts(app);
        return { first, second, drafts: app.reconDrafts, key: localStorage.getItem('debtTrackerReconInProgress') };
    }""")
    assert result['first']['note'] == 'from this browser'
    assert result['first']['statementBalance'] == '77'
    assert result['second'] is False, 'Migration runs once'
    assert result['drafts']['9002']['statementBalance'] == 'server'
    assert set(result['drafts']) == {'9001', '9002'}
    assert result['key'] is None
    wait_for_api(page, '/api/plan-settings', lambda d: '9001' in (d.get('reconDrafts') or {}))


@pytest.mark.feature
def test_apply_reconciliation_success_clears_in_progress_state(app_page):
    """Completing a reconciliation via applyReconciliation clears any saved
    in-progress state for that account (acceptance criterion of #343)."""
    page = app_page
    _seed_reconciliation_account(page)

    result = page.evaluate("""async () => {
        const app = window.app;
        const mod = await import('/src/reconciliation.js');
        mod.saveReconInProgress(app, 7001, { statementBalance: 999, clearedTxIds: ['x'] });
        await app.applyReconciliation(7001, 1250.50, 'Completed', '2026-06-10');
        return { remaining: mod.getReconInProgress(app, 7001) };
    }""")

    assert result['remaining'] is None, "A successful reconciliation must clear its account's in-progress state"
    wait_for_api(page, '/api/plan-settings', lambda d: d.get('reconDrafts') == {})


@pytest.mark.feature
def test_clear_all_data_removes_recon_drafts(app_page):
    """clearAllData empties the drafts on the server and in memory, and still
    removes a leftover pre-#587 key (acceptance criterion of #343)."""
    page = app_page
    _seed_reconciliation_account(page)

    result = page.evaluate("""async () => {
        const app = window.app;
        const mod = await import('/src/reconciliation.js');
        mod.saveReconInProgress(app, 7001, { statementBalance: 999, clearedTxIds: [] });
        localStorage.setItem('debtTrackerReconInProgress', '{}');
        const storageMod = await import('/src/storage.js');
        await storageMod.clearAllData(app, {});
        const r = await fetch('/api/plan-settings');
        return { raw: localStorage.getItem('debtTrackerReconInProgress'), server: (await r.json()).reconDrafts };
    }""")

    assert result['raw'] is None, "clearAllData must remove the legacy debtTrackerReconInProgress key"
    assert result['server'] == {}


@pytest.mark.feature
def test_orphaned_reconciliation_entry_renders_without_throwing(app_page):
    """A reconciliation entry whose account was deleted renders with an
    'Unknown account' label instead of throwing."""
    page = app_page

    result = page.evaluate("""async () => {
        const app = window.app;
        app.accounts = [
            { id: 7301, name: 'Recon Deleted', type: 'Checking', startingBalance: 1000 },
            { id: 7302, name: 'Recon Remaining', type: 'Savings', startingBalance: 500 }
        ];
        app.incomes = []; app.bonuses = []; app.bills = []; app.expenses = []; app.debts = [];
        app.recurringTemplates = []; app.emergencyFunds = []; app.sinkingFunds = [];
        app.reconciliations = [];
        app._reconciliationAccountFilter = 'all';
        await app.applyReconciliation(7301, 1100, 'Orphan test', '2026-06-10');

        // Delete the reconciled account, leaving its history entry orphaned
        app.accounts = app.accounts.filter(a => a.id !== 7301);

        let threw = false;
        try {
            await app.renderReconciliationPage();
        } catch (e) {
            threw = true;
        }
        return { threw, html: document.getElementById('reconcileSection').innerHTML };
    }""")

    assert result['threw'] is False, "Rendering with an orphaned reconciliation entry should not throw"
    assert 'Unknown account' in result['html']
