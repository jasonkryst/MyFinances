#!/usr/bin/env python3
"""
Attachments (issue #934).

A receipt, statement or photo can be attached to a debt, an account, a manual
transaction, a posted transaction or a reconciliation. The file lives on the
server's attachments volume; the page shows a "Files" button with a count, and
a dialog to add, preview, download and delete. A full backup can be exported
as a zip that carries the files, and imported back.
"""

import io
import struct
import zipfile
import zlib
from urllib.parse import urljoin

from tests.conftest import seed_state, wait_for_api

DEBT = {"id": 9341, "name": "AT Car Loan", "accountBalance": 5000, "interestRate": 5, "minimumPayment": 200, "dueDate": 15}
ACCOUNT = {"id": 9342, "name": "AT Checking", "type": "Checking", "startingBalance": 1000}
MANUAL = {"id": 9343, "accountId": 9342, "name": "AT Hardware store", "amount": -42.5, "date": "2026-12-10", "category": "Home"}
RECON = {"id": 9344, "accountId": 9342, "date": "2026-11-30", "previousBalance": 900, "statementBalance": 1000}


def _png():
    """A real 1x1 PNG (the server checks what the bytes are, not the name)."""
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data) & 0xFFFFFFFF)
    raw = b"\x00\xff\x00\x00"
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


PNG = _png()
PDF = b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n"


def _seed(page):
    seed_state(page, {"accounts": [ACCOUNT], "debts": [DEBT], "manualTransactions": [MANUAL], "reconciliations": [RECON]})
    page.wait_for_function("() => window.app.debts.length === 1 && window.app.accounts.length === 1")


def _id(page, collection, name_field, name):
    return page.evaluate("([c, f, n]) => window.app[c].find(r => r[f] === n)?.id ?? null", [collection, name_field, name])


def _open_debts(page):
    page.evaluate("() => window.app.switchPage('liabilities')")
    page.wait_for_selector("#debtsList .debt-card", timeout=10000)


def _files_button(page, owner_type, owner_id):
    return page.locator(f'[data-attach-owner-type="{owner_type}"][data-attach-owner-id="{owner_id}"]')


def _open_dialog(page, owner_type, owner_id):
    _files_button(page, owner_type, owner_id).first.click()
    modal = page.locator("#attachmentsModal")
    modal.wait_for(timeout=5000)
    page.wait_for_selector("#attachmentsModal[aria-busy='false']", timeout=10000)
    return modal


def _open_backup(page):
    page.evaluate("() => window.app.openSettings({ page: 'backup' })")
    page.wait_for_selector("#settingsPage-backup #exportJsonBtn", state="visible", timeout=10000)


def _upload(page, name, mime, data):
    page.set_input_files("#attachFileInput", {"name": name, "mimeType": mime, "buffer": data})


def test_attach_a_photo_to_a_debt_shows_it_with_a_preview_and_a_count(app_page):
    page = app_page
    _seed(page)
    debt_id = _id(page, "debts", "name", DEBT["name"])
    _open_debts(page)
    button = _files_button(page, "debt", debt_id)
    assert button.inner_text().strip() == "Files"
    label = button.get_attribute("aria-label")
    assert label.startswith("Files") and DEBT["name"] in label

    modal = _open_dialog(page, "debt", debt_id)
    assert DEBT["name"] in modal.locator("#attachmentsModalTitle").inner_text()
    assert "1 GB" in modal.locator("#attachUsage").inner_text()
    _upload(page, "receipt.png", "image/png", PNG)
    item = modal.locator("#attachList li[data-attach-id]")
    item.wait_for(timeout=10000)
    assert "receipt.png" in item.locator(".attach-name").inner_text()
    # The preview is a blob: image (the CSP allows img-src blob:) that really decoded.
    page.wait_for_function("() => { const i = document.querySelector('#attachList img.attach-thumb'); return i && i.src.startsWith('blob:') && i.naturalWidth === 1; }", timeout=10000)
    download = item.locator("a.attach-download")
    assert download.get_attribute("href") == f"/api/attachments/{item.get_attribute('data-attach-id')}"
    assert download.get_attribute("aria-label").startswith(download.inner_text().strip())

    page.keyboard.press("Escape")
    page.wait_for_selector("#attachmentsModal", state="detached", timeout=5000)
    assert _files_button(page, "debt", debt_id).inner_text().strip() == "Files (1)"
    # Focus goes back to the button that opened the dialog.
    page.wait_for_function(f"() => document.activeElement?.matches('[data-attach-owner-type=\"debt\"][data-attach-owner-id=\"{debt_id}\"]')", timeout=5000)

    # The count comes from the server: it survives a reload.
    page.reload()
    page.wait_for_function("() => window.app && window.app.debts.length === 1")
    _open_debts(page)
    assert _files_button(page, "debt", debt_id).inner_text().strip() == "Files (1)"


def test_download_sends_the_file_as_an_attachment(app_page):
    page = app_page
    _seed(page)
    debt_id = _id(page, "debts", "name", DEBT["name"])
    _open_debts(page)
    modal = _open_dialog(page, "debt", debt_id)
    _upload(page, "statement.pdf", "application/pdf", PDF)
    item = modal.locator("#attachList li[data-attach-id]")
    item.wait_for(timeout=10000)
    assert item.locator("img.attach-thumb").count() == 0  # no preview for a PDF
    res = page.request.get(urljoin(page.url, item.locator("a.attach-download").get_attribute("href")))
    assert res.status == 200
    assert res.headers["content-type"].startswith("application/pdf")
    assert res.headers["content-disposition"].startswith("attachment;")
    assert res.body() == PDF


def test_a_file_that_is_not_an_allowed_type_is_refused_with_a_message(app_page):
    page = app_page
    _seed(page)
    debt_id = _id(page, "debts", "name", DEBT["name"])
    _open_debts(page)
    modal = _open_dialog(page, "debt", debt_id)
    # Named .png, but the bytes are text: the server sniffs the content.
    _upload(page, "notes.png", "image/png", b"just some text, not an image")
    error = modal.locator("#attachError")
    page.wait_for_function("() => document.querySelector('#attachError')?.textContent.trim().length > 0", timeout=10000)
    assert error.get_attribute("role") == "alert"
    assert "PDF" in error.inner_text()
    assert modal.locator("#attachList li[data-attach-id]").count() == 0


def test_a_file_over_the_size_limit_is_refused_before_it_is_sent(app_page):
    page = app_page
    _seed(page)
    debt_id = _id(page, "debts", "name", DEBT["name"])
    _open_debts(page)
    modal = _open_dialog(page, "debt", debt_id)
    posts = []
    page.on("request", lambda r: posts.append(r.url) if r.method == "POST" and "/api/attachments" in r.url else None)
    _upload(page, "huge.pdf", "application/pdf", PDF + b"0" * (10 * 1024 * 1024 + 1))
    page.wait_for_function("() => document.querySelector('#attachError')?.textContent.includes('10 MB')", timeout=5000)
    assert posts == []
    assert modal.locator("#attachList li[data-attach-id]").count() == 0


def test_delete_asks_first_and_then_removes_the_file(app_page):
    page = app_page
    _seed(page)
    debt_id = _id(page, "debts", "name", DEBT["name"])
    _open_debts(page)
    modal = _open_dialog(page, "debt", debt_id)
    _upload(page, "old.pdf", "application/pdf", PDF)
    item = modal.locator("#attachList li[data-attach-id]")
    item.wait_for(timeout=10000)
    item.locator("[data-attach-delete]").click()
    # Cancel keeps it.
    item.locator("[data-attach-cancel-delete]").click()
    assert modal.locator("#attachList li[data-attach-id]").count() == 1
    item.locator("[data-attach-delete]").click()
    item.locator("[data-attach-confirm-delete]").click()
    page.wait_for_function("() => document.querySelectorAll('#attachList li[data-attach-id]').length === 0", timeout=10000)
    wait_for_api(page, "/api/attachments/summary", lambda body: body == {})
    modal.locator("[data-modal-close]").click()
    page.wait_for_selector("#attachmentsModal", state="detached", timeout=5000)
    assert _files_button(page, "debt", debt_id).inner_text().strip() == "Files"


def test_accounts_ledger_rows_and_reconciliations_have_files_too(app_page):
    page = app_page
    _seed(page)
    account_id = _id(page, "accounts", "name", ACCOUNT["name"])
    manual_id = _id(page, "manualTransactions", "name", MANUAL["name"])
    recon_id = page.evaluate("() => window.app.reconciliations[0]?.id ?? null")

    page.evaluate("() => window.app.switchPage('accounts')")
    page.wait_for_selector(f'[data-attach-owner-type="account"][data-attach-owner-id="{account_id}"]', timeout=10000)
    _open_dialog(page, "account", account_id)
    _upload(page, "contract.pdf", "application/pdf", PDF)
    page.wait_for_selector("#attachList li[data-attach-id]", timeout=10000)
    page.keyboard.press("Escape")
    page.wait_for_selector("#attachmentsModal", state="detached", timeout=5000)

    page.evaluate("() => { const a = window.app; a._ledgerDateRange = 'all'; a._ledgerAccountFilter = 'all'; a.switchPage('ledger'); }")
    page.wait_for_selector(f'[data-attach-owner-type="manualTransaction"][data-attach-owner-id="{manual_id}"]', timeout=10000)
    _open_dialog(page, "manualTransaction", manual_id)
    _upload(page, "receipt.png", "image/png", PNG)
    page.wait_for_selector("#attachList li[data-attach-id]", timeout=10000)
    page.keyboard.press("Escape")
    page.wait_for_selector("#attachmentsModal", state="detached", timeout=5000)
    label = _files_button(page, "manualTransaction", manual_id).first
    assert label.inner_text().strip() == "Files (1)"

    page.evaluate("async () => { window.app.switchPage('reconcile'); await window.app.renderReconciliationPage(); }")
    page.wait_for_selector(f'[data-attach-owner-type="reconciliation"][data-attach-owner-id="{recon_id}"]', timeout=10000)

    wait_for_api(page, "/api/attachments/summary", lambda body: body.get("account", {}).get(str(account_id)) == 1
                 and body.get("manualTransaction", {}).get(str(manual_id)) == 1)


def test_settings_backup_page_shows_the_space_used(app_page):
    page = app_page
    _seed(page)
    _open_backup(page)
    line = page.locator("#attachmentUsageLine")
    page.wait_for_function("() => /of 1 GB/.test(document.querySelector('#attachmentUsageLine')?.textContent || '')", timeout=10000)
    assert "0 B" in line.inner_text()


def test_export_with_files_downloads_a_zip_that_imports_back(app_page):
    page = app_page
    _seed(page)
    debt_id = _id(page, "debts", "name", DEBT["name"])
    _open_debts(page)
    _open_dialog(page, "debt", debt_id)
    _upload(page, "receipt.png", "image/png", PNG)
    page.wait_for_selector("#attachList li[data-attach-id]", timeout=10000)
    page.keyboard.press("Escape")
    page.wait_for_selector("#attachmentsModal", state="detached", timeout=5000)

    page.evaluate("() => { document.getElementById('exportIncludeAttachments').checked = true; }")
    with page.expect_download(timeout=20000) as info:
        page.evaluate("() => document.getElementById('exportJsonBtn').click()")
    download = info.value
    assert download.suggested_filename.endswith(".zip")
    data = open(download.path(), "rb").read()
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        names = z.namelist()
        assert "data.json" in names and "attachments.json" in names
        files = [n for n in names if n.startswith("attachments/") and n != "attachments/"]
        assert len(files) == 1

    # Replace everything with the zip: the debt comes back with a new id, with its file.
    page.evaluate("() => window.app.switchPage('health')")
    _open_backup(page)
    page.set_input_files("#importJsonInput", {"name": "backup.zip", "mimeType": "application/zip", "buffer": data})
    page.wait_for_selector("#importModeChoice:not(.hidden)", timeout=10000)
    page.click("#importModeReplaceBtn")
    page.wait_for_function("() => /1 attachment/.test(document.getElementById('importResultBanner')?.textContent || '')", timeout=30000)
    new_id = _id(page, "debts", "name", DEBT["name"])
    assert new_id is not None
    wait_for_api(page, "/api/attachments/summary", lambda body: body.get("debt", {}).get(str(new_id)) == 1)
    assert page.evaluate("(id) => window.app.attachmentCounts?.debt?.[String(id)]", new_id) == 1


def test_a_plain_json_export_stays_json(app_page):
    page = app_page
    _seed(page)
    _open_backup(page)
    assert page.evaluate("() => document.getElementById('exportIncludeAttachments').checked") is False
    with page.expect_download(timeout=20000) as info:
        page.evaluate("() => document.getElementById('exportJsonBtn').click()")
    assert info.value.suggested_filename.endswith(".json")


def test_a_broken_zip_is_refused_and_changes_nothing(app_page):
    page = app_page
    _seed(page)
    _open_backup(page)
    page.set_input_files("#importJsonInput", {"name": "backup.zip", "mimeType": "application/zip", "buffer": b"PK\x03\x04 not really a zip"})
    page.wait_for_selector("#importModeChoice:not(.hidden)", timeout=10000)
    page.click("#importModeReplaceBtn")
    page.wait_for_function("() => document.getElementById('importResultBanner')?.classList.contains('target-result--error')", timeout=20000)
    assert _id(page, "debts", "name", DEBT["name"]) is not None


def test_without_the_usage_figures_a_too_large_answer_quotes_no_limit(app_page_no_sw):
    """The usage request failed, so the dialog has no limit to quote: it must not say "up to 0 B"."""
    page = app_page_no_sw
    _seed(page)
    debt_id = _id(page, "debts", "name", DEBT["name"])
    page.route("**/api/attachments/usage", lambda route: route.fulfill(status=500, body="{}", content_type="application/json"))
    page.route("**/api/attachments?ownerType=*", lambda route: route.fulfill(
        status=413, content_type="application/json",
        body='{"error":{"code":"FILE_TOO_LARGE","message":"Files can be at most 10 MB"}}') if route.request.method == "POST" else route.continue_())
    _open_debts(page)
    modal = _open_dialog(page, "debt", debt_id)
    assert modal.locator("#attachUsage").inner_text().strip() == ""
    _upload(page, "big.pdf", "application/pdf", PDF)
    page.wait_for_function("() => document.querySelector('#attachError')?.textContent.trim().length > 0", timeout=10000)
    text = modal.locator("#attachError").inner_text()
    assert "0 B" not in text
    assert text == "Something went wrong. Please try again."


def test_a_zip_import_that_fails_on_the_server_reloads_and_never_claims_nothing_changed(app_page_no_sw):
    """A 5xx can come after the data committed: the app reloads what is there and says so."""
    page = app_page_no_sw
    _seed(page)
    page.route("**/api/import/zip?*", lambda route: route.fulfill(status=500, body='{"error":{"code":"INTERNAL"}}', content_type="application/json"))
    _open_backup(page)
    page.set_input_files("#importJsonInput", {"name": "backup.zip", "mimeType": "application/zip", "buffer": b"PK\x03\x04 anything"})
    page.wait_for_selector("#importModeChoice:not(.hidden)", timeout=10000)
    with page.expect_request(lambda r: r.url.endswith("/api/debts") and r.method == "GET", timeout=20000):
        page.click("#importModeReplaceBtn")
    page.wait_for_function("() => document.getElementById('importResultBanner')?.classList.contains('target-result--error')", timeout=20000)
    text = page.locator("#importResultBanner").inner_text()
    assert "Nothing was changed" not in text
    assert "may have been" in text


def test_a_refused_zip_import_still_says_nothing_changed(app_page_no_sw):
    page = app_page_no_sw
    _seed(page)
    page.route("**/api/import/zip?*", lambda route: route.fulfill(status=400, body='{"error":{"code":"BAD_REQUEST","message":"x"}}', content_type="application/json"))
    _open_backup(page)
    page.set_input_files("#importJsonInput", {"name": "backup.zip", "mimeType": "application/zip", "buffer": b"PK\x03\x04 anything"})
    page.wait_for_selector("#importModeChoice:not(.hidden)", timeout=10000)
    page.click("#importModeReplaceBtn")
    page.wait_for_function("() => document.getElementById('importResultBanner')?.classList.contains('target-result--error')", timeout=20000)
    assert "Nothing was changed" in page.locator("#importResultBanner").inner_text()


def test_replace_warns_that_the_attached_files_go_too(app_page):
    page = app_page
    _seed(page)
    _open_backup(page)
    backup = '{"version":"8.47.0","debts":[{"name":"Other","accountBalance":1,"interestRate":1,"minimumPayment":1}]}'
    # No files: no warning.
    page.set_input_files("#importJsonInput", {"name": "b.json", "mimeType": "application/json", "buffer": backup.encode()})
    page.wait_for_selector("#importModeChoice:not(.hidden)", timeout=10000)
    assert page.locator("#importModeAttachWarning").is_hidden()
    page.click("#importModeMergeBtn")
    page.wait_for_selector("#importModeChoice.hidden", state="attached", timeout=10000)
    page.wait_for_function("() => window.app.debts.some(d => d.name === 'Other')", timeout=20000)

    debt_id = _id(page, "debts", "name", DEBT["name"])
    page.evaluate("() => window.app.closeSettings?.()")
    _open_debts(page)
    _open_dialog(page, "debt", debt_id)
    _upload(page, "receipt.png", "image/png", PNG)
    page.wait_for_selector("#attachList li[data-attach-id]", timeout=10000)
    page.keyboard.press("Escape")
    page.wait_for_selector("#attachmentsModal", state="detached", timeout=5000)

    _open_backup(page)
    page.evaluate("() => { document.getElementById('importJsonInput').value = ''; }")
    page.set_input_files("#importJsonInput", {"name": "b.json", "mimeType": "application/json", "buffer": backup.encode()})
    page.wait_for_selector("#importModeChoice:not(.hidden)", timeout=10000)
    warning = page.locator("#importModeAttachWarning")
    assert warning.is_visible()
    assert "1 attached file" in warning.inner_text()
    assert "Merge" in warning.inner_text()
    page.click("#importModeMergeBtn")


def test_undo_after_deleting_a_debt_brings_its_files_back(app_page):
    page = app_page
    _seed(page)
    old_id = _id(page, "debts", "name", DEBT["name"])
    _open_debts(page)
    _open_dialog(page, "debt", old_id)
    _upload(page, "receipt.png", "image/png", PNG)
    page.wait_for_selector("#attachList li[data-attach-id]", timeout=10000)
    page.keyboard.press("Escape")
    page.wait_for_selector("#attachmentsModal", state="detached", timeout=5000)

    page.click(f'[data-debt-action="delete"][data-debt-id="{old_id}"]')
    page.click("#deleteConfirmBtn")
    page.wait_for_selector("#undoToast:not(.hidden)", timeout=10000)
    wait_for_api(page, "/api/attachments/summary", lambda body: not body.get("debt"))
    page.click("#undoToastBtn")
    page.wait_for_function("() => document.getElementById('undoToastAnnounce').textContent === 'Restored.'", timeout=10000)
    page.wait_for_function("(old) => window.app.debts.some(d => d.name === 'AT Car Loan' && d.id !== old)", arg=old_id, timeout=10000)
    new_id = _id(page, "debts", "name", DEBT["name"])
    wait_for_api(page, "/api/attachments/summary", lambda body: body.get("debt", {}).get(str(new_id)) == 1)
    page.wait_for_function("(id) => window.app.attachmentCounts?.debt?.[String(id)] === 1", arg=new_id, timeout=10000)
    _open_debts(page)
    assert _files_button(page, "debt", new_id).first.inner_text().strip() == "Files (1)"


def test_a_file_missing_from_the_server_is_shown_as_missing_without_a_download(app_page_no_sw):
    page = app_page_no_sw
    _seed(page)
    debt_id = _id(page, "debts", "name", DEBT["name"])
    rows = ('[{"id":777,"ownerType":"debt","ownerId":%d,"fileName":"lost.pdf","mime":"application/pdf","size":10,'
            '"createdAt":"2026-12-01T00:00:00Z","hasThumbnail":false,"exists":false}]') % debt_id
    page.route("**/api/attachments?ownerType=debt*", lambda route: route.fulfill(status=200, body=rows, content_type="application/json")
               if route.request.method == "GET" else route.continue_())
    _open_debts(page)
    modal = _open_dialog(page, "debt", debt_id)
    item = modal.locator('#attachList li[data-attach-id="777"]')
    item.wait_for(timeout=10000)
    assert "missing" in item.inner_text().lower()
    assert item.locator("a.attach-download").count() == 0
    assert item.locator("[data-attach-delete]").count() == 1


def test_the_dialog_closes_while_its_list_is_still_loading(app_page_no_sw):
    page = app_page_no_sw
    _seed(page)
    debt_id = _id(page, "debts", "name", DEBT["name"])
    held = []
    page.route("**/api/attachments?ownerType=debt*", lambda route: held.append(route) if route.request.method == "GET" else route.continue_())
    _open_debts(page)
    _files_button(page, "debt", debt_id).first.click()
    page.wait_for_selector("#attachmentsModal[aria-busy='true']", timeout=5000)
    page.wait_for_function("() => document.getElementById('attachmentsModal')?.contains(document.activeElement)", timeout=5000)
    page.keyboard.press("Escape")
    page.wait_for_selector("#attachmentsModal", state="detached", timeout=5000)
    # The answer arriving afterwards changes nothing.
    for route in held:
        route.fulfill(status=200, body="[]", content_type="application/json")
    assert page.locator("#attachmentsModal").count() == 0


def test_merging_a_zip_says_which_duplicates_it_skipped(app_page):
    page = app_page
    _seed(page)
    _open_backup(page)
    page.evaluate("() => { document.getElementById('exportIncludeAttachments').checked = true; }")
    with page.expect_download(timeout=20000) as info:
        page.evaluate("() => document.getElementById('exportJsonBtn').click()")
    data = open(info.value.path(), "rb").read()
    page.set_input_files("#importJsonInput", {"name": "backup.zip", "mimeType": "application/zip", "buffer": data})
    page.wait_for_selector("#importModeChoice:not(.hidden)", timeout=10000)
    page.click("#importModeMergeBtn")
    page.wait_for_function("() => /Skipped duplicates/.test(document.getElementById('importResultBanner')?.textContent || '')", timeout=30000)
    assert "Debts" in page.locator("#importResultBanner").inner_text()
    assert page.evaluate("() => window.app.debts.filter(d => d.name === 'AT Car Loan').length") == 1
