#!/usr/bin/env python3
"""
The CSP trusts Google only when analytics is on (#758, audit SEC-02).

Before 8.8.9 index.html and every nginx CSP header allowed googletagmanager.com
and google-analytics.com unconditionally, so a default deployment (GA off)
trusted two third-party origins it never used. Now:
- the shipped meta tag and nginx.conf name no Google host;
- nginx.conf sets two empty variables ($csp_ga_script, $csp_ga_connect) that
  every CSP header uses, and includes /tmp/csp-ga*.conf, which
  docker-entrypoint.d/40-ga-env-config.sh fills only when GA_MEASUREMENT_ID is set;
- /index.html's sub_filter rewrites the meta tag to match the header.

The static tests pin that wiring, including a simulation of the GA-on policy for
both the header and the meta. The live test checks the running stack, and
tools/check-csp-ga.sh (CI's docker-build job) runs the real image both ways.
"""

import os
import re

import httpx
import pytest

from tests.conftest import BASE_URL

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
GOOGLE_SCRIPT = 'https://www.googletagmanager.com'
GOOGLE_CONNECT = 'https://www.google-analytics.com'


def _read(name):
    with open(os.path.join(ROOT, name), 'r', encoding='utf-8') as f:
        return f.read().replace('\r\n', '\n')


INDEX = _read('index.html')
NGINX = _read('nginx.conf')
ENTRYPOINT = _read('docker-entrypoint.d/40-ga-env-config.sh')


def _nginx_code():
    return '\n'.join(line for line in NGINX.split('\n') if not line.strip().startswith('#'))


def _meta():
    m = re.search(r'<meta http-equiv="Content-Security-Policy" content="([^"]+)"', INDEX)
    assert m, 'CSP meta tag not found in index.html'
    return m.group(1)


def _headers():
    return re.findall(r'add_header Content-Security-Policy "([^"]+)"', _nginx_code())


def _directives(policy):
    out = {}
    for part in policy.split(';'):
        part = part.strip()
        if part:
            name, *values = part.split()
            out[name] = set(values)
    return out


def _render_header(ga):
    header = _headers()[0]
    return (header.replace('$csp_ga_script', ' ' + GOOGLE_SCRIPT if ga else '')
                  .replace('$csp_ga_connect', ' ' + GOOGLE_CONNECT if ga else ''))


def _sub_filters():
    """(source, replacement) pairs of the /index.html location's sub_filter lines."""
    m = re.search(r'location = /index\.html \{(.*?)\n    \}', _nginx_code(), re.S)
    assert m, 'location = /index.html not found in nginx.conf'
    return re.findall(r'sub_filter "([^"]+)" "([^"]+)";', m.group(1))


def _render_meta(ga):
    meta = _meta()
    for source, replacement in _sub_filters():
        assert meta.count(source) == 1, f'sub_filter source {source!r} must occur once in the meta CSP'
        rendered = (replacement.replace('$csp_ga_script', ' ' + GOOGLE_SCRIPT if ga else '')
                               .replace('$csp_ga_connect', ' ' + GOOGLE_CONNECT if ga else ''))
        meta = meta.replace(source, rendered, 1)
    return meta


# ------------------------------------------------------- shipped files (off) ---

@pytest.mark.security
def test_shipped_meta_csp_names_no_google_host():
    assert 'google' not in _meta().lower()


@pytest.mark.security
def test_nginx_conf_names_no_google_host_outside_comments():
    assert 'googletagmanager' not in _nginx_code()
    assert 'google-analytics' not in _nginx_code()


@pytest.mark.security
def test_every_nginx_csp_header_uses_the_variables_and_matches():
    headers = _headers()
    assert len(headers) >= 7, 'expected the server-level header plus every location override'
    assert len(set(headers)) == 1, 'every CSP header in nginx.conf must be identical'
    assert headers[0].count('$csp_ga_script') == 1
    assert headers[0].count('$csp_ga_connect') == 1
    d = re.findall(r"(script-src|connect-src)[^;]*\$csp_ga_(script|connect)", headers[0])
    assert sorted(d) == [('connect-src', 'connect'), ('script-src', 'script')]


@pytest.mark.security
def test_defaults_are_empty_and_the_include_cannot_break_startup():
    """Variables default to '' before the include; the include's wildcard means a
    missing file is not an nginx config error."""
    code = _nginx_code()
    assert 'set $csp_ga_script "";' in code
    assert 'set $csp_ga_connect "";' in code
    assert code.index('set $csp_ga_script ""') < code.index('include /tmp/csp-ga*.conf;')
    assert 'include /tmp/csp-ga*.conf;' in code


# --------------------------------------------------------------- GA on / off ---

@pytest.mark.security
@pytest.mark.parametrize('ga', [False, True])
def test_meta_and_header_agree_for_both_variants(ga):
    meta, header = _directives(_render_meta(ga)), _directives(_render_header(ga))
    shared = set(meta) & set(header)
    assert {n for n in shared if meta[n] != header[n]} == set()
    assert set(meta) <= set(header)


@pytest.mark.security
def test_ga_off_policy_trusts_no_google_origin():
    for policy in (_render_meta(False), _render_header(False)):
        assert 'google' not in policy.lower()


@pytest.mark.security
def test_ga_on_policy_adds_exactly_the_two_hosts_to_the_right_directives():
    for policy in (_render_meta(True), _render_header(True)):
        d = _directives(policy)
        assert GOOGLE_SCRIPT in d['script-src'] and GOOGLE_CONNECT in d['connect-src']
        # not granted anywhere else, and never as a wildcard or a broader origin
        for name, values in d.items():
            if name != 'script-src':
                assert GOOGLE_SCRIPT not in values
            if name != 'connect-src':
                assert GOOGLE_CONNECT not in values
        assert not any('*' in v for values in d.values() for v in values)
        assert 'unsafe-inline' not in policy and 'unsafe-eval' not in policy


@pytest.mark.security
def test_sub_filter_covers_both_directives():
    sources = [s for s, _ in _sub_filters()]
    assert len(sources) == 2
    assert any(s.startswith('script-src') for s in sources)
    assert any(s.startswith('connect-src') for s in sources)


@pytest.mark.security
def test_entrypoint_only_ever_writes_the_two_reviewed_google_hosts():
    hosts = set(re.findall(r'https://[A-Za-z0-9.-]+', ENTRYPOINT))
    assert hosts == {GOOGLE_SCRIPT, GOOGLE_CONNECT}


# ------------------------------------------------------------- running stack ---

@pytest.mark.security
def test_live_stack_csp_follows_the_ga_setting():
    """The stack's header and served meta tag carry the Google hosts exactly when
    its env-config.js names a measurement id (CI's stack has GA off, so they must
    be absent there)."""
    with httpx.Client(base_url=BASE_URL, timeout=30, follow_redirects=True) as client:
        ga_on = 'GA_MEASUREMENT_ID' in client.get('/env-config.js').text
        for path in ('/', '/index.html', '/some/deep/link'):
            r = client.get(path)
            assert r.status_code == 200, path
            header = r.headers['content-security-policy']
            m = re.search(r'<meta http-equiv="Content-Security-Policy" content="([^"]+)"', r.text)
            assert m, f'no CSP meta tag served for {path}'
            for policy in (header, m.group(1)):
                assert (GOOGLE_SCRIPT in policy) == ga_on, f'{path}: script-src host vs GA setting'
                assert (GOOGLE_CONNECT in policy) == ga_on, f'{path}: connect-src host vs GA setting'
            assert _directives(m.group(1)).keys() <= _directives(header).keys()
        for path in ('/guide.html', '/env-config.js', '/sw.js'):
            policy = client.get(path).headers['content-security-policy']
            assert (GOOGLE_SCRIPT in policy) == ga_on, path
