"""Settings > Backup & Restore, "Server backups" (#582 part B): the state of
the bundled backup service, from GET /api/backups/status. The server side is
covered by server/test/backupStatus.test.js; these tests stub the response to
drive every state through the real page."""
import json

import pytest

pytestmark = pytest.mark.feature

NEWEST = {'name': 'myfinances-20261209-020000.dump', 'modifiedAt': '2026-12-09T02:00:00.000Z',
          'sizeBytes': 1258291, 'ageMinutes': 2280}


def status(state, **extra):
    body = {'state': state, 'newest': None, 'count': 0, 'maxAgeHours': 26}
    if state in ('ok', 'stale'):
        body.update(newest=dict(NEWEST), count=7)
    body.update(extra)
    return body


def stub(page, body, http_status=200, content_type='application/json'):
    page.unroute('**/api/backups/status')
    text = body if isinstance(body, str) else json.dumps(body)
    page.route('**/api/backups/status',
               lambda route: route.fulfill(status=http_status, body=text, content_type=content_type))


def open_backup_page(page):
    page.evaluate("() => window.app.openSettings({ page: 'backup' })")
    section = page.locator('#serverBackupSection')
    section.wait_for(state='visible', timeout=10000)
    page.wait_for_function(
        "() => document.getElementById('serverBackupStatus')?.getAttribute('aria-busy') === 'false'",
        timeout=10000)
    return section


def badge(page):
    return page.locator('#serverBackupBadge')


def test_ok_shows_the_newest_backup_without_a_warning(app_page_no_sw):
    page = app_page_no_sw
    stub(page, status('ok', newest=dict(NEWEST, ageMinutes=90)))
    section = open_backup_page(page)
    assert badge(page).inner_text().strip() == 'OK'
    assert 'server-backup-badge--warn' not in (badge(page).get_attribute('class') or '')
    text = section.inner_text()
    assert '1 hour ago' in text
    assert '1.2 MB' in text
    assert '7 backups kept' in text
    assert '26 hours' in text


def test_the_version_that_made_the_backup_is_shown(app_page_no_sw):
    page = app_page_no_sw
    for fields, expected in (
        ({'version': '8.33.0'}, 'Made by version 8.33.0'),
        ({'version': '8.33.0', 'beforeVersion': '8.34.0'}, 'Taken before the update from version 8.33.0 to 8.34.0'),
        ({'version': None, 'beforeVersion': '8.33.0'}, 'Taken before the update to version 8.33.0'),
    ):
        stub(page, status('ok', newest=dict(NEWEST, **fields)))
        assert expected in open_backup_page(page).inner_text()
        page.keyboard.press('Escape')
    stub(page, status('ok', newest=dict(NEWEST, version=None, beforeVersion=None)))
    assert 'version' not in open_backup_page(page).inner_text().lower()


def test_stale_warns_and_uses_the_server_age_not_the_browser_clock(app_page_no_sw):
    page = app_page_no_sw
    # modifiedAt far in the past, but the server says 38 hours: the server's
    # clock decides the age (a wrong browser clock must not change it).
    old = dict(NEWEST, modifiedAt='2020-06-15T12:00:00.000Z', ageMinutes=2280)
    stub(page, status('stale', newest=old))
    section = open_backup_page(page)
    assert badge(page).inner_text().strip() == 'Stale'
    assert 'server-backup-badge--warn' in (badge(page).get_attribute('class') or '')
    text = section.inner_text()
    assert '38 hours ago' in text
    assert '2020' in text, 'the newest backup time is shown'


def test_missing_points_at_the_backup_container(app_page_no_sw):
    page = app_page_no_sw
    stub(page, status('missing'))
    section = open_backup_page(page)
    assert badge(page).inner_text().strip() == 'Missing'
    assert 'server-backup-badge--warn' in (badge(page).get_attribute('class') or '')
    assert 'docker compose ps backup' in section.inner_text()


def test_not_configured_explains_the_managed_database_case(app_page_no_sw):
    page = app_page_no_sw
    stub(page, status('notConfigured'))
    section = open_backup_page(page)
    assert badge(page).inner_text().strip() == 'Not configured'
    assert 'server-backup-badge--warn' not in (badge(page).get_attribute('class') or '')
    assert "provider's backups" in section.inner_text()


@pytest.mark.parametrize('body,http_status,ctype', [
    ('{"error":{"message":"boom"}}', 500, 'application/json'),
    ('<html><body>Bad gateway</body></html>', 200, 'text/html'),
    ('{"state":"weird"}', 200, 'application/json'),
], ids=['500', 'html-200', 'unknown-state'])
def test_a_failed_or_strange_response_shows_an_error_and_no_old_values(app_page_no_sw, body, http_status, ctype):
    page = app_page_no_sw
    stub(page, status('ok'))
    section = open_backup_page(page)
    assert '7 backups kept' in section.inner_text()
    page.evaluate("() => window.app.closeSettings()")
    stub(page, body, http_status=http_status, content_type=ctype)
    section = open_backup_page(page)
    text = section.inner_text()
    assert "Couldn't load the backup status" in text
    assert '7 backups kept' not in text
    assert 'undefined' not in text
    assert badge(page).count() == 0 or not badge(page).is_visible()


def test_the_section_is_a_labelled_region(app_page_no_sw):
    page = app_page_no_sw
    stub(page, status('ok'))
    open_backup_page(page)
    region = page.get_by_role('region', name='Server backups')
    assert region.count() == 1


def test_the_real_endpoint_answers_on_the_test_stack(app_page):
    """No stub: whatever the stack's state, the section renders one of the four
    states (CI's stack runs the backup service)."""
    page = app_page
    open_backup_page(page)
    assert badge(page).inner_text().strip() in ('OK', 'Stale', 'Missing', 'Not configured')


def test_the_attached_files_in_the_backup_are_shown_when_there_are_some(app_page_no_sw):
    """#934: the backup writes the attached files beside the dump; the status shows their size."""
    page = app_page_no_sw
    stub(page, status('ok', newest=dict(NEWEST, attachmentsBytes=3145728)))
    assert 'Attached files in this backup: 3 MB' in open_backup_page(page).inner_text()
    page.keyboard.press('Escape')
    # No tar beside the dump (attachments off, or an older backup): no line.
    stub(page, status('ok', newest=dict(NEWEST, attachmentsBytes=None)))
    assert 'Attached files' not in open_backup_page(page).inner_text()
