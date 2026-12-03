#!/usr/bin/env python3
"""
Income pay history chart: an income that has had amount changes (raises) shows a
stepped line of its pay over time inside the card's "changes" disclosure, drawn
when the disclosure is opened.
"""

import pytest

from tests.conftest import seed_state


def _state():
    return {
        'version': '3.0',
        'accounts': [{'id': 1, 'name': 'PH Checking', 'type': 'Checking', 'startingBalance': 100}],
        'incomes': [
            {'id': 1, 'name': 'PH Salary', 'amount': 2000, 'frequency': 'biweekly', 'firstPayDate': '2025-01-02',
             'accountId': 1, 'amountChanges': [{'from': '2025-07-01', 'amount': 2200}, {'from': '2026-07-01', 'amount': 2400}]},
            {'id': 2, 'name': 'PH Flat', 'amount': 500, 'frequency': 'monthly', 'firstPayDate': '2025-01-15', 'accountId': 1},
        ],
        'recurringTemplates': [
            {'id': 1, 'name': 'PH Subscription', 'type': 'subscription', 'amount': 10, 'frequency': 'monthly', 'dayOfMonth': 3,
             'startDate': '2025-01-03', 'category': 'Other', 'accountId': 1,
             'amountChanges': [{'from': '2025-06-01', 'amount': 12}]},
        ],
    }


def _open_income(page):
    seed_state(page, _state())
    page.evaluate("() => window.app.switchPage('income')")
    page.wait_for_selector('#incomeList .income-card', timeout=10000)
    # Chart.js is a deferred CDN script; on a slow runner it can arrive after the
    # app is ready, and a chart can only be drawn once it exists.
    page.wait_for_function("() => typeof window.Chart !== 'undefined'", timeout=30000)


def _card(page, name):
    return page.locator('#incomeList .income-card', has_text=name)


# Other charts live on the page too, so only count the pay-history ones.
_PAY_CHARTS_JS = """() => Object.values(window.Chart ? window.Chart.instances : {})
    .filter(c => c.canvas && c.canvas.id.startsWith('payHistoryChart-'))"""


def _draw_chart(page, card):
    """Open the card's Pay history disclosure and wait for its chart. A background
    refresh that lands late (live refresh, boot work) re-renders the Income list,
    which closes the disclosure and destroys the chart, so reopen until one exists."""
    for _ in range(6):
        details = card.locator('details.pay-history')
        if not details.evaluate('el => el.open'):
            details.locator('summary').click()
        try:
            page.wait_for_function(f"() => ({_PAY_CHARTS_JS})().length === 1", timeout=2500)
            return
        except Exception:  # the list was re-rendered under us: try again
            continue
    diag = page.evaluate(f"""() => ({{
        chart: typeof window.Chart, lastRefresh: document.documentElement.dataset.lastRefresh,
        open: [...document.querySelectorAll('details.pay-history')].map(d => d.open),
        payCharts: ({_PAY_CHARTS_JS})().length, canvases: document.querySelectorAll('canvas[id^="payHistoryChart-"]').length }})""")
    raise AssertionError(f'no pay history chart was drawn: {diag}')


@pytest.mark.feature
def test_pay_history_chart_draws_when_the_changes_disclosure_opens(app_page):
    page = app_page
    _open_income(page)
    card = _card(page, 'PH Salary')
    details = card.locator('details.pay-history')
    assert details.count() == 1
    assert details.locator('summary').inner_text().strip() == 'Pay history'
    # Not drawn until the disclosure is opened.
    assert page.evaluate(f"() => ({_PAY_CHARTS_JS})().length") == 0
    _draw_chart(page, card)

    canvas = card.locator('canvas[id^="payHistoryChart-"]')
    canvas.wait_for(state='visible', timeout=10000)
    chart = page.evaluate(f"""() => {{
        const c = ({_PAY_CHARTS_JS})()[0];
        return {{ n: c.data.datasets.length, points: c.data.datasets[0].data.map(p => p.y), stepped: c.data.datasets[0].stepped }};
    }}""")
    assert chart['n'] == 1
    assert chart['points'][:3] == [2000, 2200, 2400] and chart['points'][-1] == 2400, chart
    assert chart['stepped'] == 'after'

    summary = card.locator('.pay-history-summary').inner_text()
    assert '$2,000.00' in summary and '$2,400.00' in summary and '+20%' in summary, summary
    # Accessible alternative: the standard chart data table, one row per point.
    table = card.locator('table.chart-sr-table')
    assert table.count() == 1
    assert table.locator('tbody tr').count() == len(chart['points'])


@pytest.mark.feature
def test_only_incomes_with_changes_get_a_chart(app_page):
    page = app_page
    _open_income(page)
    assert _card(page, 'PH Flat').locator('.pay-history, details.amount-changes').count() == 0
    # Recurring templates share the change list but not the chart.
    page.evaluate("() => window.app.switchPage('recurring')")
    page.wait_for_selector('#recurringSection .recurring-freq-badge', timeout=10000)
    sub = page.locator('#recurringSection .recurring-card, #recurringSection [id^="recurring-card-"]', has_text='PH Subscription')
    sub.first.locator('details.amount-changes summary').click()
    # Scoped: the (hidden) Income page keeps its own canvases in the document.
    assert page.locator('#recurringSection canvas[id^="payHistoryChart-"], #recurringSection .pay-history').count() == 0


@pytest.mark.feature
def test_chart_data_table_escapes_the_canvas_id(app_page):
    """The data table's id is built from the canvas id: a hostile id must stay
    inside the attribute (CodeQL js/xss-through-dom)."""
    page = app_page
    result = page.evaluate("""async () => {
        const { renderChartDataTable } = await import('/src/utils.js');
        const host = document.createElement('div');
        const canvas = document.createElement('canvas');
        canvas.id = 'x" onmouseover="window.__pwned=1" data-y="';
        host.appendChild(canvas);
        document.body.appendChild(host);
        renderChartDataTable(canvas.id, { caption: 'c', columns: ['a'], rows: [['b']] });
        const table = host.querySelector('table');
        return { onmouseover: table.getAttribute('onmouseover'), id: table.id, tables: host.querySelectorAll('table').length };
    }""")
    assert result['tables'] == 1
    assert result['onmouseover'] is None, result
    assert result['id'].startswith('x" onmouseover='), result


@pytest.mark.feature
def test_charts_are_destroyed_when_the_list_re_renders(app_page):
    page = app_page
    _open_income(page)
    _draw_chart(page, _card(page, 'PH Salary'))
    assert page.evaluate(f"() => ({_PAY_CHARTS_JS})().length") == 1
    page.evaluate("() => { window.app.renderIncomeList(); window.app.renderIncomeList(); }")
    assert page.evaluate(f"() => ({_PAY_CHARTS_JS})().length") == 0
