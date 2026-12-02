#!/usr/bin/env python3
"""
Container hardening (#757, audit SEC-01).

nginx (`myfinances`) was the only service with no-new-privileges, cap_drop ALL
and a read-only root filesystem. `server` and `postgres` now match it, each
keeping only what it needs:

- server: no capabilities at all, read-only filesystem, /tmp tmpfs.
- postgres: the five capabilities the official entrypoint needs to chown the
  data directory and drop to the postgres user; not read-only.
- backup: already had no-new-privileges.

Pure static checks over docker-compose.yml (no stack needed). The positive tests
pin what must be present; the negative ones stop a later edit from widening it.
"""

import re
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
COMPOSE = (ROOT / 'docker-compose.yml').read_text(encoding='utf-8').replace('\r\n', '\n')

POSTGRES_CAPS = {'CHOWN', 'SETUID', 'SETGID', 'FOWNER', 'DAC_OVERRIDE'}
NGINX_CAPS = {'CHOWN', 'SETUID', 'SETGID', 'NET_BIND_SERVICE'}


def _service_block(name):
    m = re.search(rf'^  {name}:\n(.*?)(?=^  \S|^\S)', COMPOSE, re.M | re.S)
    assert m, f'{name} service not found in docker-compose.yml'
    return m.group(1)


def _code(block):
    """The block without comment lines, so commented-out examples don't count."""
    return '\n'.join(line for line in block.split('\n') if not line.strip().startswith('#'))


def _list(block, key):
    """Items of a 4-space-indented `key:` list (empty when the key is absent)."""
    m = re.search(rf'^    {key}:\n((?:      - .*\n?)+)', _code(block), re.M)
    return [i.strip()[2:].strip() for i in m.group(1).strip().split('\n')] if m else []


def _scalar(block, key):
    m = re.search(rf'^    {key}: (.+?)\s*$', _code(block), re.M)
    return m.group(1) if m else None


SERVICES = ['myfinances', 'postgres', 'server', 'backup']


# --------------------------------------------------------------- positive ---

@pytest.mark.parametrize('service', SERVICES)
def test_every_service_blocks_privilege_escalation(service):
    assert 'no-new-privileges:true' in _list(_service_block(service), 'security_opt')


@pytest.mark.parametrize('service', ['myfinances', 'postgres', 'server'])
def test_service_drops_all_capabilities(service):
    assert _list(_service_block(service), 'cap_drop') == ['ALL']


def test_server_has_no_capabilities_back():
    assert _list(_service_block('server'), 'cap_add') == []


def test_server_is_read_only_with_a_tmp_tmpfs():
    block = _service_block('server')
    assert _scalar(block, 'read_only') == 'true'
    assert _list(block, 'tmpfs') == ['/tmp']


def test_postgres_keeps_exactly_the_entrypoint_capabilities():
    assert set(_list(_service_block('postgres'), 'cap_add')) == POSTGRES_CAPS


def test_nginx_capabilities_unchanged():
    block = _service_block('myfinances')
    assert set(_list(block, 'cap_add')) == NGINX_CAPS
    assert _scalar(block, 'read_only') == 'true'


# --------------------------------------------------------------- negative ---

def test_postgres_is_not_read_only():
    """Postgres writes its socket and lock files outside the data volume; a
    read-only root filesystem would crash-loop it (not covered by the issue)."""
    assert _scalar(_service_block('postgres'), 'read_only') in (None, 'false')


@pytest.mark.parametrize('service', SERVICES)
def test_no_service_is_privileged_or_shares_the_host(service):
    code = _code(_service_block(service))
    assert not re.search(r'^    privileged:\s*true', code, re.M)
    assert not re.search(r'^    (network_mode|pid|ipc|userns_mode):\s*[\'"]?host', code, re.M)
    assert '/var/run/docker.sock' not in code


@pytest.mark.parametrize('service', SERVICES)
def test_no_service_adds_a_dangerous_capability(service):
    caps = set(_list(_service_block(service), 'cap_add'))
    assert not caps & {'ALL', 'SYS_ADMIN', 'NET_ADMIN', 'SYS_PTRACE', 'NET_RAW', 'SYS_MODULE'}


def test_the_checker_rejects_an_unhardened_service():
    """Self-check: the helpers see a service with no hardening as unhardened."""
    bare = '    image: x\n    restart: unless-stopped\n'
    assert _list(bare, 'security_opt') == []
    assert _list(bare, 'cap_drop') == []
    assert _scalar(bare, 'read_only') is None
    commented = '    # cap_drop:\n    #   - ALL\n'
    assert _list(commented, 'cap_drop') == []


# ------------------------------------------------- graceful shutdown (#752) ---

def _seconds(value):
    m = re.fullmatch(r'(\d+)(ms|s|m)', value or '')
    assert m, f'unsupported duration {value!r}'
    n = int(m.group(1))
    return n / 1000 if m.group(2) == 'ms' else n * (60 if m.group(2) == 'm' else 1)


def test_server_grace_period_outlasts_the_shutdown_timer():
    """The server's hard shutdown timer must fire before Docker's SIGKILL."""
    src = (ROOT / 'server' / 'src' / 'shutdown.js').read_text(encoding='utf-8')
    m = re.search(r'SHUTDOWN_TIMEOUT_MS = (\d+) \* 1000', src)
    assert m, 'SHUTDOWN_TIMEOUT_MS not found in server/src/shutdown.js'
    grace = _seconds(_scalar(_service_block('server'), 'stop_grace_period'))
    assert grace > int(m.group(1)), 'stop_grace_period must exceed the shutdown hard timer'


def test_server_installs_shutdown_handlers_from_main():
    """Negative: without the handler, node as PID 1 ignores SIGTERM again."""
    index = (ROOT / 'server' / 'src' / 'index.js').read_text(encoding='utf-8')
    assert 'installShutdownHandlers(' in index
    assert re.search(r'const server = app\.listen\(', index), 'the http.Server must be kept to close it'
