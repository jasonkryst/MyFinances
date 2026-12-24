#!/usr/bin/env python3
"""
Tags in reports, on posted rows and in Settings (issue #932, part 2).

Spending groups by tag (a row counts toward each of its tags) and opens the
Ledger filtered by the tag it shows; the Year in review totals one tag over the
year; a posted Ledger row takes its own tags in the override dialog without
writing an amount override; Settings > Advanced renames or merges a tag
everywhere in one request.
"""

from tests.conftest import pin_clock, seed_state, wait_for_api, assert_no_errors

TODAY = "2027-01-15"
ACCOUNT = {"id": 9611, "name": "TR Checking", "type": "Checking", "startingBalance": 5000}
FLIGHT = {"id": 9612, "accountId": ACCOUNT["id"], "date": "2027-01-12", "amount": -420, "name": "TR Flight",
          "category": "Travel", "tags": ["Denver trip", "work"]}
HOTEL = {"id": 9613, "accountId": ACCOUNT["id"], "date": "2027-01-13", "amount": -300, "name": "TR Hotel",
         "category": "Lodging", "tags": ["denver TRIP"]}
GROCERY = {"id": 9614, "accountId": ACCOUNT["id"], "date": "2027-01-14", "amount": -80, "name": "TR Grocery",
           "category": "Food"}
REFUND = {"id": 9615, "accountId": ACCOUNT["id"], "date": "2027-01-14", "amount": 50, "name": "TR Refund",
          "category": "Travel", "tags": ["Denver trip"]}
STREAM = {"id": 9616, "name": "TR Stream", "type": "subscription", "category": "Subscriptions", "amount": 15,
          "frequency": "monthly", "dayOfMonth": 10, "startDate": "2026-06-10", "accountId": ACCOUNT["id"],
          "tags": ["Fun"]}
POSTED = {"accountId": ACCOUNT["id"], "sourceType": "recurring", "sourceId": STREAM["id"],
          "occurrenceDate": "2027-01-10", "postedDate": "2027-01-10", "amount": -15, "name": "TR Stream",
          "category": "Subscriptions", "clearedAt": "2027-01-10T09:00:00.000Z"}


def _seed(page, posted=False):
    pin_clock(page, TODAY)
    state = {"accounts": [ACCOUNT], "manualTransactions": [FLIGHT, HOTEL, GROCERY, REFUND],
             "recurringTemplates": [STREAM]}
    if posted:
        state["postedTransactions"] = [POSTED]
    seed_state(page, state)


def _open_report(page, tab):
    page.evaluate("""async (tab) => {
        window.app.switchPage('reports');
        document.getElementById('rptTab-' + tab).click();
        await window.app.renderReportsPage();
    }""", tab)


def _group_by_tag(page):
    _open_report(page, "spending")
    page.wait_for_selector("#spendingGroupBy", timeout=10000)
    page.select_option("#spendingGroupBy", "tag")
    page.wait_for_selector("#spendingRankedList [data-spending-tag]", timeout=10000)


def _tag_row(page, tag):
    return page.locator(f'#spendingRankedList [data-spending-tag="{tag}"]')


def test_spending_by_tag_counts_a_row_toward_each_tag(app_page):
    page = app_page
    _seed(page)
    _group_by_tag(page)
    tags = page.locator("#spendingRankedList [data-spending-tag]")
    # Largest first; the two spellings of the trip are one tag; the refund is income.
    assert [tags.nth(i).get_attribute("data-spending-tag") for i in range(tags.count())] == ["Denver trip", "work", "Fun"]
    trip = _tag_row(page, "Denver trip")
    assert "$720.00" in trip.inner_text() and "2 transactions" in trip.inner_text()
    assert "$420.00" in _tag_row(page, "work").inner_text()
    assert trip.get_attribute("aria-label") == "Denver trip: show in the Ledger"
    assert page.locator(".spending-tag-note").is_visible()
    assert "$80.00" in page.locator("#spendingUntagged").inner_text()  # the grocery run
    assert_no_errors(page)


def test_a_tag_row_opens_the_ledger_filtered_by_that_tag(app_page):
    page = app_page
    _seed(page)
    _group_by_tag(page)
    _tag_row(page, "Denver trip").click()
    page.wait_for_selector("#ledgerTableContainer .ledger-table", timeout=10000)
    assert page.locator("#ledgerTagFilter").input_value().lower() == "denver trip"
    rows = page.locator("#ledgerTableContainer .ledger-table tbody tr")
    names = " ".join(rows.all_inner_texts())
    assert "TR Flight" in names and "TR Hotel" in names and "TR Refund" in names
    assert "TR Grocery" not in names and "TR Stream" not in names


def test_the_keyboard_opens_a_tag_row_and_category_mode_is_the_default(app_page):
    page = app_page
    _seed(page)
    _open_report(page, "spending")
    page.wait_for_selector("#spendingGroupBy", timeout=10000)
    assert page.input_value("#spendingGroupBy") == "category"
    assert page.locator("[data-spending-tag]").count() == 0
    page.select_option("#spendingGroupBy", "tag")
    _tag_row(page, "work").focus()
    page.keyboard.press("Enter")
    page.wait_for_selector("#ledgerTableContainer .ledger-table", timeout=10000)
    assert page.locator("#ledgerTagFilter").input_value() == "work"


def test_no_tags_hides_the_group_by_control(app_page):
    page = app_page
    pin_clock(page, TODAY)
    seed_state(page, {"accounts": [ACCOUNT], "manualTransactions": [GROCERY]})
    _open_report(page, "spending")
    page.wait_for_selector("#spendingRankedList", timeout=10000)
    assert page.locator("#spendingGroupBy").count() == 0


def test_year_in_review_totals_one_tag(app_page):
    page = app_page
    _seed(page)
    _open_report(page, "yearreview")
    page.wait_for_selector("#yrTag", timeout=10000)
    options = page.locator("#yrTag option").all_inner_texts()
    assert options[0] == "Choose a tag" and "Denver trip" in options and "Fun" in options
    page.select_option("#yrTag", "Denver trip")
    result = page.locator("#yrTagResult")
    result.wait_for(timeout=10000)
    assert "Denver trip: $720.00 spent" in result.inner_text()
    assert page.evaluate("() => document.activeElement.id") == "yrTag"
    page.click("#yrTagLedger")
    page.wait_for_selector("#ledgerTableContainer .ledger-table", timeout=10000)
    assert page.locator("#ledgerTagFilter").input_value().lower() == "denver trip"


def _open_ledger_all(page):
    page.evaluate("() => window.app.switchPage('ledger')")
    page.wait_for_selector("#ledgerTableContainer .ledger-table", timeout=10000)
    _stream_row(page).wait_for(timeout=10000)


def _stream_row(page):
    """The 10 January occurrence (the one POSTED clears)."""
    return page.locator("#ledgerTableContainer .ledger-table tbody tr", has_text="TR Stream").filter(has_text="Jan 10, 2027")


def test_a_posted_row_takes_its_own_tags_without_an_override(app_page):
    page = app_page
    _seed(page, posted=True)
    _open_ledger_all(page)
    row = _stream_row(page)
    row.locator("[data-ledger-override]").click()
    page.wait_for_selector("#ledgerOverrideModal:not(.hidden)")
    assert page.locator("#ledgerOverrideTags").is_visible()
    assert page.locator("#ledgerOverrideTagsInherited").inner_text() == "Also tagged from its recurring item or debt: Fun"
    tag_input = page.locator("#ledgerOverrideTagsInput")
    tag_input.fill("Movies")
    tag_input.press("Enter")
    assert page.locator("#ledgerOverrideModal:not(.hidden)").count() == 1  # Enter adds the tag, it does not save
    page.click("#ledgerOverrideConfirmBtn")
    rows = wait_for_api(page, "/api/posted-transactions", lambda rs: len(rs) == 1 and rs[0]["tags"] == ["Movies"])
    assert rows[0]["amount"] == -15
    page.wait_for_selector("#ledgerOverrideModal.hidden", state="attached")
    assert row.locator(".tag-chip").all_inner_texts() == ["Fun", "Movies"]
    page.reload()
    page.wait_for_function("() => window.app?.postedTransactions?.length === 1")
    assert page.evaluate("() => Object.keys(window.app.ledgerAmountOverrides || {}).length") == 0


def test_an_unposted_row_has_no_tag_field(app_page):
    page = app_page
    _seed(page)
    _open_ledger_all(page)
    row = _stream_row(page)
    row.locator("[data-ledger-override]").click()
    page.wait_for_selector("#ledgerOverrideModal:not(.hidden)")
    assert page.locator("#ledgerOverrideTags").is_hidden()
    assert page.locator("#ledgerOverrideTagsInherited").is_hidden()


def _open_tag_manager(page):
    page.evaluate("() => window.app.openSettings({ page: 'advanced' })")
    page.wait_for_selector("#tagManagerList .tag-manager-row", timeout=10000)


def test_settings_renames_a_tag_everywhere(app_page):
    page = app_page
    _seed(page, posted=True)
    _open_tag_manager(page)
    rows = page.locator("#tagManagerList .tag-manager-row")
    assert [rows.nth(i).get_attribute("data-tag") for i in range(rows.count())] == ["Denver trip", "Fun", "work"]
    assert "3 records" in page.locator('#tagManagerList [data-tag="Denver trip"]').inner_text()
    rename = page.locator('#tagManagerList [data-tag="Denver trip"] [data-tag-rename]')
    assert rename.get_attribute("aria-label") == "Rename tag Denver trip"
    rename.click()
    page.fill("#tagRenameInput", "Colorado")
    page.locator("#tagManagerList [data-tag-form] button[type=submit]").click()
    rows_api = wait_for_api(page, "/api/manual-transactions",
                            lambda rs: sum("Colorado" in r["tags"] for r in rs) == 3)
    assert not any("denver" in t.lower() for r in rows_api for t in r["tags"])
    page.wait_for_selector('#tagManagerList [data-tag="Colorado"]')
    assert page.locator("#tagManagerStatus").inner_text() == "Renamed Denver trip to Colorado."
    assert page.evaluate("() => document.activeElement?.closest('[data-tag]')?.getAttribute('data-tag')") == "Colorado"


def test_settings_merges_into_an_existing_tag(app_page):
    page = app_page
    _seed(page)
    _open_tag_manager(page)
    page.locator('#tagManagerList [data-tag="work"] [data-tag-rename]').click()
    page.fill("#tagRenameInput", "denver trip")
    page.locator("#tagManagerList [data-tag-form] button[type=submit]").click()
    rows = wait_for_api(page, "/api/manual-transactions",
                        lambda rs: next(r for r in rs if r["name"] == "TR Flight")["tags"] == ["denver trip"])
    assert page.locator('#tagManagerList [data-tag="work"]').count() == 0
    assert page.locator("#tagManagerStatus").inner_text() == "Merged work into denver trip."


def test_settings_refuses_an_empty_name_and_escape_cancels(app_page):
    page = app_page
    _seed(page)
    _open_tag_manager(page)
    page.locator('#tagManagerList [data-tag="Fun"] [data-tag-rename]').click()
    page.fill("#tagRenameInput", "  ")
    page.locator("#tagManagerList [data-tag-form] button[type=submit]").click()
    error = page.locator("#tagRenameError")
    assert error.is_visible() and error.inner_text() == "Enter a name."
    assert page.get_attribute("#tagRenameInput", "aria-invalid") == "true"
    page.locator("#tagRenameInput").press("Escape")
    assert page.locator("#tagRenameInput").count() == 0
    assert page.evaluate("() => document.activeElement?.getAttribute('aria-label')") == "Rename tag Fun"
    assert page.locator("#settingsModal").is_visible()  # Escape closed the form, not Settings
    rows = wait_for_api(page, "/api/recurring-templates", lambda rs: len(rs) == 1)
    assert rows[0]["tags"] == ["Fun"]


def test_typing_in_tags_right_after_opening_is_not_moved_to_the_amount(app_page):
    """The dialog's delayed first-field focus must not take focus back from the tag field (#978 CI flake)."""
    page = app_page
    _seed(page, posted=True)
    _open_ledger_all(page)
    row = _stream_row(page)
    row.locator("[data-ledger-override]").evaluate("""async (btn) => {
        btn.click();
        document.getElementById('ledgerOverrideTagsInput').focus();
        await new Promise(r => setTimeout(r, 120));
    }""")
    assert page.evaluate("() => document.activeElement?.id") == "ledgerOverrideTagsInput"
