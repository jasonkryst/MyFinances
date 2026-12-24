#!/usr/bin/env python3
"""
Tags (issue #932).

Manual transactions, recurring templates and debts carry optional tags,
edited as chips on their forms. A Ledger row shows its record's tags, the
Ledger filters by tag (saved with the other Ledger filters), and the CSV
export has a Tags column.
"""

from tests.conftest import pin_clock, seed_state, wait_for_api

TODAY = "2027-01-15"
ACCOUNT = {"id": 9601, "name": "TG Checking", "type": "Checking", "startingBalance": 5000}
FLIGHT = {"id": 9602, "accountId": ACCOUNT["id"], "date": "2027-01-12", "amount": -420, "name": "TG Flight",
          "category": "Travel", "tags": ["Denver trip", "work"]}
HOTEL = {"id": 9603, "accountId": ACCOUNT["id"], "date": "2027-01-13", "amount": -300, "name": "TG Hotel",
         "category": "Lodging", "tags": ["denver TRIP"]}
GROCERY = {"id": 9604, "accountId": ACCOUNT["id"], "date": "2027-01-14", "amount": -80, "name": "TG Grocery",
           "category": "Food"}
VET = {"id": 9605, "name": "TG Vet plan", "type": "subscription", "category": "Pets", "amount": 30,
       "frequency": "monthly", "dayOfMonth": 16, "startDate": "2026-06-16", "accountId": ACCOUNT["id"], "tags": ["Dog"]}
CARD = {"id": 9606, "name": "TG Card", "debtType": "creditCard", "accountBalance": 900, "minimumPayment": 40,
        "interestRate": 20, "dueDate": 18, "accountId": ACCOUNT["id"]}


def _seed(page):
    pin_clock(page, TODAY)
    seed_state(page, {"accounts": [ACCOUNT], "manualTransactions": [FLIGHT, HOTEL, GROCERY],
                      "recurringTemplates": [VET], "debts": [CARD]})


def _open_ledger(page):
    page.evaluate("() => window.app.switchPage('ledger')")
    page.wait_for_selector("#ledgerTableContainer .ledger-table", timeout=10000)


def _row(page, name):
    return page.locator("#ledgerTableContainer .ledger-table tbody tr", has_text=name)


def _chips(locator):
    return locator.locator(".tag-chip").all_inner_texts()


def test_rows_show_their_records_tags(app_page):
    page = app_page
    _seed(page)
    rows = wait_for_api(page, "/api/manual-transactions", lambda r: len(r) == 3)
    assert sorted(tuple(r["tags"]) for r in rows) == [(), ("Denver trip", "work"), ("denver TRIP",)]
    _open_ledger(page)
    assert _chips(_row(page, "TG Flight")) == ["Denver trip", "work"]
    assert _chips(_row(page, "TG Hotel")) == ["denver TRIP"]
    assert _chips(_row(page, "TG Grocery")) == []
    assert _chips(_row(page, "TG Vet plan").first) == ["Dog"]  # a recurring occurrence has its template's tags
    group = _row(page, "TG Flight").locator(".tag-chips")
    assert group.get_attribute("role") == "list" and group.get_attribute("aria-label") == "Tags"


def test_the_tag_filter_narrows_the_ledger_and_is_saved(app_page):
    page = app_page
    _seed(page)
    _open_ledger(page)
    options = page.locator("#ledgerTagFilter option").all_inner_texts()
    assert options == ["All tags", "Denver trip", "Dog", "work"], options  # one entry per tag, case aside
    page.select_option("#ledgerTagFilter", "Denver trip")
    page.wait_for_function("() => !document.querySelector('#ledgerTableContainer')?.textContent.includes('TG Grocery')",
                           timeout=5000)
    assert _row(page, "TG Flight").count() == 1 and _row(page, "TG Hotel").count() == 1
    assert _row(page, "TG Vet plan").count() == 0
    wait_for_api(page, "/api/plan-settings", lambda s: s["ledgerSettings"].get("tagFilter") == "Denver trip")

    page.reload()
    _open_ledger(page)
    assert page.locator("#ledgerTagFilter").input_value() == "Denver trip"
    assert _row(page, "TG Grocery").count() == 0 and _row(page, "TG Hotel").count() == 1

    page.click("#ledgerClearFiltersBtn")
    page.wait_for_function("() => document.querySelector('#ledgerTableContainer')?.textContent.includes('TG Grocery')",
                           timeout=5000)
    wait_for_api(page, "/api/plan-settings", lambda s: s["ledgerSettings"].get("tagFilter") == "all")


def test_the_editor_adds_merges_removes_and_saves_pending_text(app_page):
    page = app_page
    _seed(page)
    _open_ledger(page)
    page.click("#ledgerAddTransactionBtn")
    page.wait_for_selector("#manualTxModal:not(.hidden)")
    page.select_option("#manualTxAccount", label=f"{ACCOUNT['name']} (Checking)")
    page.fill("#manualTxAmount", "25")
    page.fill("#manualTxDate", "2027-01-15")
    page.fill("#manualTxName", "TG Taxi")
    tag_input = page.locator("#manualTxTagsInput")
    assert page.locator("label[for='manualTxTagsInput']").inner_text() == "Tags"
    tag_input.fill("Trip")
    tag_input.press("Enter")
    tag_input.fill("trip")
    tag_input.press("Enter")  # the same tag in another case is merged
    tag_input.type("Work,")   # a comma adds too
    chips = page.locator("#manualTxTags .tag-chip")
    assert [c.split("×")[0].strip() for c in chips.all_inner_texts()] == ["Trip", "Work"]
    remove = page.locator("#manualTxTags [data-tag-remove]").nth(1)
    assert remove.get_attribute("aria-label") == "Remove tag Work"
    remove.click()
    assert chips.count() == 1
    assert page.evaluate("() => document.activeElement.id") == "manualTxTagsInput"
    tag_input.fill("Taxi")  # left in the box: saved with the rest
    page.click("#manualTxConfirmBtn")
    rows = wait_for_api(page, "/api/manual-transactions", lambda r: any(x["name"] == "TG Taxi" for x in r))
    assert next(x for x in rows if x["name"] == "TG Taxi")["tags"] == ["Trip", "Taxi"]
    page.wait_for_selector("#manualTxModal.hidden", state="attached")
    assert _chips(_row(page, "TG Taxi")) == ["Trip", "Taxi"]

    # Reopening for an edit shows the saved tags; a new transaction starts empty.
    _row(page, "TG Taxi").locator("[data-ledger-manual-edit]").click()
    page.wait_for_selector("#manualTxModal:not(.hidden)")
    assert [c.split("×")[0].strip() for c in chips.all_inner_texts()] == ["Trip", "Taxi"]


def test_a_record_holds_at_most_ten_tags(app_page):
    page = app_page
    _seed(page)
    _open_ledger(page)
    page.click("#ledgerAddTransactionBtn")
    page.wait_for_selector("#manualTxModal:not(.hidden)")
    tag_input = page.locator("#manualTxTagsInput")
    tag_input.fill(",".join(f"t{i}" for i in range(12)))
    tag_input.press("Enter")
    assert page.locator("#manualTxTags .tag-chip").count() == 10
    error = page.locator("#manualTxTags .field-error")
    assert error.inner_text() == "A record can have up to 10 tags."
    assert tag_input.is_disabled()
    page.locator("#manualTxTags [data-tag-remove]").first.click()
    assert not tag_input.is_disabled() and error.is_hidden()


def test_recurring_and_debt_edits_save_tags(app_page):
    page = app_page
    _seed(page)
    page.evaluate("() => window.app.switchPage('recurring')")
    vet_id = page.evaluate("() => window.app.recurringTemplates.find(t => t.name === 'TG Vet plan').id")
    page.click(f'[data-recurring-action="edit"][data-recurring-id="{vet_id}"]')
    field = page.locator(f"#re-tags-{vet_id}")
    assert [c.split("×")[0].strip() for c in field.locator(".tag-chip").all_inner_texts()] == ["Dog"]
    field.locator("input").fill("Insurance")
    field.locator("input").press("Enter")
    page.click(f'[data-recurring-action="save"][data-recurring-id="{vet_id}"]')
    wait_for_api(page, "/api/recurring-templates", lambda r: r[0]["tags"] == ["Dog", "Insurance"])

    page.evaluate("() => window.app.switchPage('liabilities')")
    card_id = page.evaluate("() => window.app.debts.find(d => d.name === 'TG Card').id")
    page.click(f'[data-debt-action="edit"][data-debt-id="{card_id}"]')
    debt_field = page.locator(f"#inline-tags-{card_id}")
    debt_field.locator("input").fill("Rental")
    page.click(f'[data-debt-action="save-inline"][data-debt-id="{card_id}"]')
    wait_for_api(page, "/api/debts", lambda r: r[0]["tags"] == ["Rental"])
    # The add form's editor is there too, empty.
    assert page.locator("#debtTagsInput").count() == 1


def test_the_csv_export_has_a_tags_column(app_page):
    page = app_page
    _seed(page)
    _open_ledger(page)
    page.select_option("#ledgerDateRange", "all")
    page.click("#ledgerExportCsvBtn")
    page.wait_for_selector("#ledgerExportModal:not(.hidden)")
    assert page.locator("#ledgerExportCol-tags").is_checked()
    with page.expect_download() as dl:
        page.click("#ledgerExportConfirmBtn")
    text = open(dl.value.path(), encoding="utf-8").read()
    header, *lines = text.strip().splitlines()
    cols = [c.strip('"') for c in header.split(",")]
    assert "Tags" in cols
    flight = next(line for line in lines if "TG Flight" in line)
    assert "Denver trip; work" in flight


def test_picking_a_suggestion_adds_it_and_the_list_offers_every_tag(app_page):
    page = app_page
    _seed(page)
    _open_ledger(page)
    page.click("#ledgerAddTransactionBtn")
    page.wait_for_selector("#manualTxModal:not(.hidden)")
    options = page.evaluate("() => [...document.querySelectorAll('#tagOptions option')].map(o => o.value)")
    assert options == ["Denver trip", "Dog", "work"], options
    # The browser reports a pick from a datalist as a replacement of the text.
    page.evaluate("""() => {
        const input = document.getElementById('manualTxTagsInput');
        input.value = 'Dog';
        input.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertReplacementText' }));
    }""")
    assert [c.split("×")[0].strip() for c in page.locator("#manualTxTags .tag-chip").all_inner_texts()] == ["Dog"]
    assert page.locator("#manualTxTagsInput").input_value() == ""
    # Typing is not a pick: nothing is added until Enter, a comma or the save.
    page.locator("#manualTxTagsInput").type("Dogs")
    assert page.locator("#manualTxTags .tag-chip").count() == 1
