#!/usr/bin/env python3
"""
Reconcile page on a phone: the reconciliation history is a stack of readable cards
(label, value), not a crushed table (it used to inherit the Ledger's phone layout,
which stacked a word one letter per line).
"""

import pytest

LABELS = ['Date', 'Account', 'Event', 'Previous → Statement']


def _open_history(page):
    page.evaluate("""async () => {
        const app = window.app;
        app.accounts = [{ id: 9901, name: 'Jay - BCU', type: 'Checking', startingBalance: 5136.9 }];
        app.incomes = []; app.bills = []; app.expenses = []; app.recurringTemplates = []; app.debts = [];
        app.reconciliations = [
            { id: 9911, accountId: 9901, date: '2026-11-30', statementStartDate: '2026-11-01', statementEndDate: '2026-11-30',
              previousBalance: 5136.9, statementBalance: 2737.03, difference: -2399.87, note: 'November statement' },
            { id: 9912, accountId: 9901, date: '2026-10-31', previousBalance: 4000, statementBalance: 4000, difference: 0, note: '' },
        ];
        app._reconciliationAccountFilter = 'all';
        app.switchPage('reconcile');
    }""")
    page.wait_for_selector('.recon-history-table tbody tr td', timeout=10000)


@pytest.mark.ui
@pytest.mark.parametrize('width', [360, 390])
def test_reconciliation_history_is_readable_cards_on_a_phone(app_page, width):
    page = app_page
    page.set_viewport_size({'width': width, 'height': 800})
    _open_history(page)
    geo = page.evaluate("""() => {
        const rows = [...document.querySelectorAll('.recon-history-table tbody tr')];
        return {
            overflow: document.documentElement.scrollWidth > window.innerWidth,
            rows: rows.map(tr => {
                const r = tr.getBoundingClientRect();
                return {
                    w: Math.round(r.width), h: Math.round(r.height),
                    cells: [...tr.querySelectorAll('td')].map(td => {
                        const c = td.getBoundingClientRect();
                        return { w: Math.round(c.width), h: Math.round(c.height),
                                 label: getComputedStyle(td, '::before').content.replace(/^"|"$/g, ''),
                                 text: td.innerText.trim().slice(0, 30) };
                    }),
                };
            }),
            headVisible: getComputedStyle(document.querySelector('.recon-history-table thead')).display !== 'none',
        };
    }""")
    assert not geo['overflow'], geo
    assert not geo['headVisible'], "labels are on each card, so the header row is hidden on phones"
    assert geo['rows'], geo
    for row in geo['rows']:
        assert row['w'] >= width - 80, f"each card spans the page: {row}"
        assert row['h'] < 420, f"a card must not be a tall one-letter-per-line column: {row}"
        for cell in row['cells'][:4]:
            assert cell['w'] >= 150, f"cell too narrow to read: {cell} in {row}"
            # A few wrapped lines are fine (wider CI fonts wrap the balances more than a dev
            # machine); a one-letter-per-line column would be several hundred px tall.
            assert cell['h'] < 160, f"cell text must not wrap per letter: {cell}"
        assert [c['label'] for c in row['cells'][:4]] == LABELS, row['cells']


@pytest.mark.ui
def test_reconciliation_history_actions_are_tappable_on_a_phone(app_page):
    page = app_page
    page.set_viewport_size({'width': 390, 'height': 800})
    _open_history(page)
    boxes = page.evaluate("""() => [...document.querySelectorAll('.recon-history-table tbody tr:first-child .recon-history-actions button')]
        .map(b => { const r = b.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), inView: r.right <= window.innerWidth && r.left >= 0 }; })""")
    assert len(boxes) == 4, boxes  # Files (#934), then the other actions
    assert all(b['inView'] and b['h'] >= 44 and b['w'] >= 44 for b in boxes), boxes
