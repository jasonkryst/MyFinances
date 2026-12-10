"""Optional TOTP two-factor sign-in (#682), the screens: the code step on the sign-in gate and
the Settings > Security panel (turn on with a QR code, recovery codes, new codes, turn off).
The server side has its own tests; these drive the real pages against the real server (the CI
stack runs with TOTP_ENCRYPTION_KEY set).

A code can be used once, so each test spends at most two app codes (one to confirm, one a step
later to sign in) and uses recovery codes for everything else. A fixture turns the factor off
again afterwards, because the harness signs in with the password alone."""
import base64
import hashlib
import hmac
import struct
import time

import httpx
import pytest

from tests.conftest import BASE_URL, TEST_EMAIL, TEST_PASSWORD, open_settings_page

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

# Recovery codes of every factor a test turned on, so the fixture can turn it off again.
_codes = []


def api(page, method, path, body=None):
    return page.evaluate(API_JS, [method, path, body])


def totp_code(secret, offset=0):
    """The 6-digit code of an authenticator app for `secret` (base32) at this moment, +/- steps."""
    clean = secret.replace(' ', '').upper()
    key = base64.b32decode(clean + '=' * (-len(clean) % 8))
    step = int(time.time() // 30) + offset
    mac = hmac.new(key, struct.pack('>Q', step), hashlib.sha1).digest()
    o = mac[-1] & 15
    return f'{(struct.unpack(">I", mac[o:o + 4])[0] & 0x7FFFFFFF) % 10 ** 6:06d}'


@pytest.fixture(autouse=True)
def _back_to_password_only():
    _codes.clear()
    yield
    if not _codes:
        return
    with httpx.Client(base_url=BASE_URL.rstrip('/'), timeout=30) as c:
        res = c.post('/auth/login', json={'email': TEST_EMAIL, 'password': TEST_PASSWORD})
        if res.status_code == 200 and res.json().get('totpRequired'):
            c.post('/auth/login/totp', json={'recoveryCode': _codes.pop()})
        c.post('/auth/totp/disable', json={'password': TEST_PASSWORD, 'recoveryCode': _codes.pop()},
               headers={'X-CSRF-Token': c.cookies.get('csrf') or ''})


def take_code():
    return _codes.pop()


def enable_through_api(page):
    """Turns the factor on for the signed-in test user. Returns the base32 secret."""
    setup = api(page, 'POST', '/auth/totp/setup', {'password': TEST_PASSWORD})
    assert setup['status'] == 200, setup
    confirm = api(page, 'POST', '/auth/totp/confirm', {'code': totp_code(setup['body']['secret'])})
    assert confirm['status'] == 200, confirm
    _codes.extend(c.replace('-', '') for c in confirm['body']['recoveryCodes'])
    return setup['body']['secret']


def open_security(page):
    open_settings_page(page, 'security')
    page.wait_for_function(
        "() => (document.getElementById('settingsTwoFactorState') || { textContent: '' }).textContent.trim() !== ''", timeout=10000)


def show_sign_in_gate(page):
    api(page, 'POST', '/auth/logout', {})
    page.reload()
    page.wait_for_selector('#loginGate.flex-visible', timeout=15000)


def password_step(page):
    page.fill('#loginGateEmail', TEST_EMAIL)
    page.fill('#loginGatePassword', TEST_PASSWORD)
    page.click('#loginGateSubmit')
    page.wait_for_selector('#loginGateTotpForm:not(.hidden)', timeout=10000)


# --- turning it on ---------------------------------------------------------------------

def test_turn_on_with_a_qr_code_then_save_the_recovery_codes(app_page):
    page = app_page
    open_security(page)
    assert page.inner_text('#settingsTwoFactorState') == 'Two-factor sign-in is off.'
    page.click('#settingsTwoFactorEnableBtn')
    page.fill('#settingsTwoFactorStartPassword', 'not the password at all')
    page.click('#settingsTwoFactorStartForm button[type="submit"]')
    page.wait_for_function("() => /not right/.test(document.getElementById('settingsTwoFactorError').textContent)")
    assert page.is_hidden('#settingsTwoFactorConfirmForm')

    page.fill('#settingsTwoFactorStartPassword', TEST_PASSWORD)
    page.click('#settingsTwoFactorStartForm button[type="submit"]')
    page.wait_for_selector('#settingsTwoFactorConfirmForm:not(.hidden)', timeout=10000)
    assert page.locator('#settingsTwoFactorQr svg path').count() == 1
    assert page.get_attribute('#settingsTwoFactorQr', 'role') == 'img'
    secret = page.inner_text('#settingsTwoFactorSecret').replace(' ', '')
    assert len(secret) == 32

    page.fill('#settingsTwoFactorConfirmCode', '000000' if totp_code(secret) != '000000' else '000001')
    page.click('#settingsTwoFactorConfirmForm button[type="submit"]')
    page.wait_for_function("() => /isn.t right/.test(document.getElementById('settingsTwoFactorError').textContent)")
    assert page.is_visible('#settingsTwoFactorConfirmForm')
    assert api(page, 'GET', '/auth/totp/status')['body']['enabled'] is False

    page.fill('#settingsTwoFactorConfirmCode', totp_code(secret))
    page.click('#settingsTwoFactorConfirmForm button[type="submit"]')
    page.wait_for_selector('#settingsTwoFactorCodes:not(.hidden)', timeout=10000)
    codes = [li.inner_text() for li in page.locator('#settingsTwoFactorCodeList li').all()]
    assert len(codes) == 10 and all(len(c) == 11 and c[5] == '-' for c in codes)
    _codes.extend(c.replace('-', '') for c in codes)
    assert api(page, 'GET', '/auth/totp/status')['body']['enabled'] is True
    # The secret is gone from the page once the code is confirmed.
    assert page.inner_text('#settingsTwoFactorSecret') == ''
    assert page.locator('#settingsTwoFactorQr svg').count() == 0

    page.click('#settingsTwoFactorSavedBtn')
    page.wait_for_selector('#settingsTwoFactorManage:not(.hidden)', timeout=10000)
    assert 'Recovery codes left: 10' in page.inner_text('#settingsTwoFactorState')
    assert page.locator('#settingsTwoFactorCodeList li').count() == 0


def test_cancelling_the_setup_leaves_it_off(app_page):
    page = app_page
    open_security(page)
    page.click('#settingsTwoFactorEnableBtn')
    page.click('#settingsTwoFactorStartCancel')
    page.wait_for_selector('#settingsTwoFactorEnableBtn:not(.hidden)')
    page.click('#settingsTwoFactorEnableBtn')
    page.fill('#settingsTwoFactorStartPassword', TEST_PASSWORD)
    page.click('#settingsTwoFactorStartForm button[type="submit"]')
    page.wait_for_selector('#settingsTwoFactorConfirmForm:not(.hidden)')
    page.click('#settingsTwoFactorConfirmCancel')
    page.wait_for_selector('#settingsTwoFactorEnableBtn:not(.hidden)')
    status = api(page, 'GET', '/auth/totp/status')['body']
    assert [status['enabled'], status['pendingEnrolment']] == [False, False]


def test_a_server_without_the_key_explains_how_to_turn_it_on(app_page_no_sw):
    page = app_page_no_sw
    page.route('**/auth/totp/status', lambda route: route.fulfill(
        status=200, content_type='application/json',
        body='{"available":false,"enabled":false,"enabledAt":null,"pendingEnrolment":false,"recoveryCodesRemaining":0}'))
    open_security(page)
    assert 'TOTP_ENCRYPTION_KEY' in page.inner_text('#settingsTwoFactorState')
    assert page.is_hidden('#settingsTwoFactorEnableBtn')
    page.unroute('**/auth/totp/status')


# --- signing in -----------------------------------------------------------------------------

def test_sign_in_asks_for_the_code_and_a_wrong_one_counts_down(app_page):
    page = app_page
    secret = enable_through_api(page)
    show_sign_in_gate(page)
    password_step(page)
    assert page.is_hidden('#loginGateForm')
    assert page.inner_text('#loginGateSubtitle') == 'Two-step verification'
    assert page.eval_on_selector('#loginGateTotpCode', 'e => document.activeElement === e')
    assert page.get_attribute('#loginGateTotpCode', 'autocomplete') == 'one-time-code'

    page.click('#loginGateTotpSubmit')
    assert 'Enter the 6-digit code' in page.inner_text('#loginGateTotpError')
    assert page.get_attribute('#loginGateTotpCode', 'aria-invalid') == 'true'

    wrong = '000000' if totp_code(secret, 1) != '000000' else '000001'
    page.fill('#loginGateTotpCode', wrong)
    page.click('#loginGateTotpSubmit')
    page.wait_for_function("() => /Tries left: 4/.test(document.getElementById('loginGateTotpError').textContent)")
    assert page.input_value('#loginGateTotpCode') == ''
    assert page.eval_on_selector('#loginGateTotpCode', 'e => document.activeElement === e')

    # The code of the next 30-second step is later than the one that confirmed the setup.
    page.fill('#loginGateTotpCode', totp_code(secret, 1))
    page.click('#loginGateTotpSubmit')
    page.wait_for_selector('#loginGate', state='hidden', timeout=15000)
    assert page.evaluate("() => document.documentElement.getAttribute('data-app-ready')") == 'true'
    assert api(page, 'GET', '/api/accounts')['status'] == 200


def test_a_recovery_code_signs_in_once(app_page):
    page = app_page
    enable_through_api(page)
    show_sign_in_gate(page)
    password_step(page)
    page.click('#loginGateTotpToggle')
    assert page.is_visible('#loginGateTotpRecovery')
    assert page.is_hidden('#loginGateTotpCode')
    assert 'recovery codes' in page.inner_text('#loginGateTotpIntro')
    code = take_code()
    page.fill('#loginGateTotpRecovery', f'{code[:5]}-{code[5:]}'.lower())
    page.click('#loginGateTotpSubmit')
    page.wait_for_selector('#loginGate', state='hidden', timeout=15000)

    # The same code does not work a second time.
    show_sign_in_gate(page)
    password_step(page)
    page.click('#loginGateTotpToggle')
    page.fill('#loginGateTotpRecovery', code)
    page.click('#loginGateTotpSubmit')
    page.wait_for_function("() => /already used|isn.t right/.test(document.getElementById('loginGateTotpError').textContent)")
    assert page.is_visible('#loginGateTotpForm')
    # Use another one to get back in.
    page.fill('#loginGateTotpRecovery', take_code())
    page.click('#loginGateTotpSubmit')
    page.wait_for_selector('#loginGate', state='hidden', timeout=15000)


def test_back_returns_to_the_password_step(app_page):
    page = app_page
    enable_through_api(page)
    show_sign_in_gate(page)
    password_step(page)
    page.click('#loginGateTotpBack')
    assert page.is_visible('#loginGateForm')
    assert page.is_hidden('#loginGateTotpForm')
    assert page.inner_text('#loginGateSubtitle') == 'Sign in to your account'
    assert page.eval_on_selector('#loginGatePassword', 'e => document.activeElement === e')
    # The password step still works afterwards.
    page.fill('#loginGatePassword', TEST_PASSWORD)
    page.click('#loginGateSubmit')
    page.wait_for_selector('#loginGateTotpForm:not(.hidden)', timeout=10000)
    page.click('#loginGateTotpToggle')
    page.fill('#loginGateTotpRecovery', take_code())
    page.click('#loginGateTotpSubmit')
    page.wait_for_selector('#loginGate', state='hidden', timeout=15000)


def test_an_expired_sign_in_sends_the_person_back_to_the_password(app_page_no_sw):
    """The server destroys a ticket after five wrong codes or five minutes; the gate must say so and
    return to the password step. The answer is stubbed: really spending five codes would lock the
    account for a minute (that path is covered by the server tests)."""
    page = app_page_no_sw
    enable_through_api(page)
    show_sign_in_gate(page)
    page.route('**/auth/login/totp', lambda route: route.fulfill(
        status=401, content_type='application/json',
        body='{"error":{"code":"PENDING_EXPIRED","message":"expired"}}'))
    password_step(page)
    page.fill('#loginGateTotpCode', '123456')
    page.click('#loginGateTotpSubmit')
    page.wait_for_selector('#loginGateForm:not(.hidden)', timeout=10000)
    assert 'password again' in page.inner_text('#loginGateError')
    assert page.is_hidden('#loginGateTotpForm')
    assert page.eval_on_selector('#loginGatePassword', 'e => document.activeElement === e')
    page.unroute('**/auth/login/totp')


# --- managing it ----------------------------------------------------------------------------

def test_new_recovery_codes_replace_the_old_set(app_page):
    page = app_page
    enable_through_api(page)
    old = list(_codes)
    open_security(page)
    page.click('#settingsTwoFactorNewCodesBtn')
    page.fill('#settingsTwoFactorActionPassword', TEST_PASSWORD)
    page.click('#settingsTwoFactorActionToggle')
    assert page.is_visible('#settingsTwoFactorActionRecovery')
    spent = take_code()
    page.fill('#settingsTwoFactorActionRecovery', spent)
    page.click('#settingsTwoFactorActionSubmit')
    page.wait_for_selector('#settingsTwoFactorCodes:not(.hidden)', timeout=15000)
    fresh = [li.inner_text().replace('-', '') for li in page.locator('#settingsTwoFactorCodeList li').all()]
    assert len(fresh) == 10 and not set(fresh) & set(old)
    _codes.clear()
    _codes.extend(fresh)
    page.click('#settingsTwoFactorSavedBtn')
    page.wait_for_selector('#settingsTwoFactorManage:not(.hidden)')
    assert 'Recovery codes left: 10' in page.inner_text('#settingsTwoFactorState')


def test_turning_it_off_needs_the_password_and_a_code(app_page):
    page = app_page
    enable_through_api(page)
    open_security(page)
    page.click('#settingsTwoFactorDisableBtn')
    page.click('#settingsTwoFactorActionSubmit')
    assert 'Enter your password' in page.inner_text('#settingsTwoFactorError')
    page.fill('#settingsTwoFactorActionPassword', TEST_PASSWORD)
    page.click('#settingsTwoFactorActionSubmit')
    assert 'Enter the 6-digit code' in page.inner_text('#settingsTwoFactorError')

    page.click('#settingsTwoFactorActionToggle')
    page.fill('#settingsTwoFactorActionPassword', 'not the password at all')
    page.fill('#settingsTwoFactorActionRecovery', take_code())
    page.click('#settingsTwoFactorActionSubmit')
    page.wait_for_function("() => /not right/.test(document.getElementById('settingsTwoFactorError').textContent)")
    assert api(page, 'GET', '/auth/totp/status')['body']['enabled'] is True

    page.fill('#settingsTwoFactorActionPassword', TEST_PASSWORD)
    page.fill('#settingsTwoFactorActionRecovery', take_code())
    page.click('#settingsTwoFactorActionSubmit')
    page.wait_for_selector('#settingsTwoFactorEnableBtn:not(.hidden)', timeout=15000)
    assert page.inner_text('#settingsTwoFactorState') == 'Two-factor sign-in is off.'
    assert api(page, 'GET', '/auth/totp/status')['body']['enabled'] is False
    _codes.clear()
