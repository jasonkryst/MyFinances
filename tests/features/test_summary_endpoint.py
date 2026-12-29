#!/usr/bin/env python3
"""
GET /api/summary (issue #942): the figures match what the pages show.

The server computes them with the app's shared modules from what the database
holds; this checks the whole path against the rendered pages for the same data.
"""

import calendar
from datetime import date, timedelta

from tests.conftest import pin_clock, seed_state, server_today


def _money(text):
    return float(text.replace("$", "").replace(",", "").replace("−", "-"))


def _summary(page, query=""):
    return page.evaluate("async q => { const r = await fetch('/api/summary' + q); return { status: r.status, body: await r.json() }; }", query)


def _seed(page):
    """Data around the server's own day: it computes with its clock, not the page's."""
    today = server_today(page)
    pin_clock(page, today.isoformat())
    bill_day, pay_day = today + timedelta(days=5), today + timedelta(days=9)
    seed_state(page, {
        "accounts": [
            {"id": 1, "name": "Sum Checking", "type": "Checking", "startingBalance": 3000},
            {"id": 2, "name": "Sum Savings", "type": "Savings", "startingBalance": 8000},
            {"id": 3, "name": "Sum 401k", "type": "Retirement", "startingBalance": 20000},
        ],
        "incomes": [{"id": 4, "name": "Sum Pay", "amount": 4000, "withholdingPercent": 25, "frequency": "biweekly",
                     "firstPayDate": pay_day.isoformat(), "accountId": 1}],
        "recurringTemplates": [{"id": 5, "name": "Sum Electric", "type": "subscription", "category": "Utilities",
                                "amount": 112.4, "frequency": "yearly", "dayOfMonth": bill_day.day,
                                "startDate": bill_day.isoformat(), "accountId": 1}],
        "debts": [{"id": 6, "name": "Sum Card", "debtType": "creditCard", "accountBalance": 5000, "minimumPayment": 150,
                   "interestRate": 24, "dueDate": (today + timedelta(days=20)).day, "balanceAsOf": today.isoformat(), "accountId": 1}],
    })
    return today, bill_day, pay_day


def test_summary_matches_the_pages(app_page):
    page = app_page
    today, bill_day, pay_day = _seed(page)
    result = _summary(page)
    assert result["status"] == 200
    s = result["body"]

    assert s["asOf"] == today.isoformat()
    assert s["nextBill"] == {"name": "Sum Electric", "date": bill_day.isoformat(), "amount": 112.4}
    assert s["nextPayday"] == {"date": pay_day.isoformat(), "amount": 3000}
    assert s["totalDebt"] == 5000
    assert [a["name"] for a in s["accounts"]] == ["Sum Checking", "Sum Savings", "Sum 401k"]

    # Net worth: Reports > Net Worth.
    page.evaluate("() => window.app.switchPage('reports', { subTab: 'networth' })")
    stat = page.locator(".nw-report-summary .nw-report-stat strong").first
    stat.wait_for(timeout=10000)
    assert _money(stat.inner_text()) == s["netWorth"]

    # Debt-free month: Plan > Scenarios, baseline column.
    page.evaluate("() => window.app.switchPage('strategy', { subTab: 'scenarios' })")
    row = page.locator("#scnResults tbody tr", has=page.locator("th", has_text="Debt-free"))
    row.wait_for(timeout=10000)
    y, m = map(int, s["debtFreeDate"].split("-"))
    shown = row.locator("td").first.inner_text()
    assert str(y) in shown and calendar.month_name[m][:3] in shown, f"{shown!r} is not {s['debtFreeDate']}"


def test_summary_fields_and_a_bad_field(app_page):
    page = app_page
    _seed(page)
    ok = _summary(page, "?fields=totalDebt,unreadNotifications")
    assert ok["status"] == 200
    assert set(ok["body"]) == {"totalDebt", "unreadNotifications"}
    bad = _summary(page, "?fields=salary")
    assert bad["status"] == 400
    assert bad["body"]["error"]["code"] == "VALIDATION_FAILED"
