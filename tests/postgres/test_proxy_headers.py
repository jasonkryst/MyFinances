"""What the stack's nginx tells the server about the original request (SEC-05, SEC-06).

These go through the real nginx.conf, which server/test cannot: the server tests
set X-Forwarded-Proto on Node directly, and that hid nginx overwriting it.

Requires the full stack with Mailpit (CI's test-postgres job).
"""
import os
import re
from urllib.parse import urlsplit

import httpx
import pytest

from tests.postgres.conftest import BASE_URL as BASE, TEST_EMAIL, TEST_PASSWORD

pytestmark = pytest.mark.asyncio

MAILPIT_API = os.environ.get('MAILPIT_URL', 'http://localhost:8025').rstrip('/') + '/api/v1'


def _set_cookies(response):
    """{name: full Set-Cookie line} for every cookie the response sets."""
    return {line.split('=', 1)[0]: line for line in response.headers.get_list('set-cookie')}


async def _login(client, headers=None):
    r = await client.post(f'{BASE}/auth/login', json={'email': TEST_EMAIL, 'password': TEST_PASSWORD},
                          headers=headers or {})
    assert r.status_code == 200, r.text
    return r


async def test_cookies_are_secure_when_the_outer_proxy_terminated_https():
    """SEC-05: NPM/Traefik/Caddy send X-Forwarded-Proto: https; nginx must pass it on."""
    async with httpx.AsyncClient() as client:
        r = await _login(client, {'X-Forwarded-Proto': 'https'})
    cookies = _set_cookies(r)
    for name in ('session', 'csrf'):
        assert name in cookies, f'{name} cookie not set'
        assert re.search(r';\s*Secure', cookies[name], re.I), f'{name} cookie lacks Secure: {cookies[name]}'


async def test_cookies_are_not_secure_over_plain_http_without_a_proxy():
    """Plain-HTTP access on the LAN keeps working: no header, no Secure flag."""
    async with httpx.AsyncClient() as client:
        r = await _login(client)
    cookies = _set_cookies(r)
    assert 'session' in cookies
    assert not re.search(r';\s*Secure', cookies['session'], re.I), cookies['session']


async def test_a_forged_host_header_never_reaches_the_reset_email():
    """SEC-06: the reset link uses the origin the owner signed in on, not the requester's Host."""
    async with httpx.AsyncClient() as client:
        await client.delete(f'{MAILPIT_API}/messages')
        await _login(client)  # remembers this origin, port included
        r = await client.post(f'{BASE}/auth/forgot-password', json={'email': TEST_EMAIL},
                              headers={'Host': 'attacker.example'})
        assert r.status_code == 200
        # The sign-in above can also send a "new sign-in" email (httpx is a new
        # device), in the background: pick the reset email by its subject.
        listing = (await client.get(f'{MAILPIT_API}/messages')).json().get('messages', [])
        resets = [m for m in listing if 'reset your myfinances password' in (m.get('Subject') or '').lower()]
        assert resets, f"Mailpit received no reset email (got {[m.get('Subject') for m in listing]})"
        message = (await client.get(f"{MAILPIT_API}/message/{resets[0]['ID']}")).json()

    text = f"{message.get('Text', '')} {message.get('HTML', '')}"
    assert 'attacker.example' not in text
    link = re.search(r'(https?://[^\s"<]+)/\?reset_token=', text)
    assert link, 'no reset link in the email'
    expected = urlsplit(BASE)
    actual = urlsplit(link.group(1))
    assert (actual.scheme, actual.netloc) == (expected.scheme, expected.netloc.lower()), \
        f'link points at {link.group(1)}, expected {BASE} (nginx must keep the port in Host)'
