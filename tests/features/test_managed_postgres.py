#!/usr/bin/env python3
"""
Managed PostgreSQL support (#96). Static checks, no stack needed.

- docker-compose.managed.yml makes DATABASE_URL required, moves the bundled
  postgres and backup services to a profile, and stops the server waiting for a
  database container that is not there.
- The server uses one connection config for the pool and the start-up migrations,
  so the migrations cannot run unencrypted while the pool is on TLS.
- The deployment guide documents the setup, the TLS rule and the CA file.
"""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MANAGED = (ROOT / 'docker-compose.managed.yml').read_text(encoding='utf-8')
INDEX_JS = (ROOT / 'server' / 'src' / 'index.js').read_text(encoding='utf-8')
DB_JS = (ROOT / 'server' / 'src' / 'db.js').read_text(encoding='utf-8')
DEPLOYMENT = (ROOT / 'DEPLOYMENT.md').read_text(encoding='utf-8')


def _live(text):
    """The file without comment-only lines (the CA lines are commented out on purpose)."""
    return '\n'.join(l for l in text.splitlines() if not l.lstrip().startswith('#'))


def test_the_override_requires_a_database_url():
    assert re.search(r'DATABASE_URL:\s*\$\{DATABASE_URL:\?[^}]+\}', MANAGED), 'DATABASE_URL must be required'


def test_the_bundled_database_and_its_backup_do_not_start_by_default():
    live = _live(MANAGED)
    for service in ('postgres', 'backup'):
        block = re.search(rf'^  {service}:\n((?:    .*\n)+)', live + '\n', re.M)
        assert block and 'profiles: ["bundled-db"]' in block.group(1), f'{service} must be in the bundled-db profile'


def test_the_server_no_longer_waits_for_a_database_container():
    live = _live(MANAGED)
    assert re.search(r'depends_on:\n\s+postgres:\n\s+condition: service_started\n\s+required: false', live)


def test_the_ca_lines_ship_commented_out():
    """A CA mount left on would fail every start for a user who has no db-ca.pem."""
    live = _live(MANAGED)
    assert 'NODE_EXTRA_CA_CERTS' not in live and 'db-ca.pem' not in live
    assert re.search(r'^\s+# CA: NODE_EXTRA_CA_CERTS: /etc/ssl/db-ca\.pem$', MANAGED, re.M)
    assert re.search(r'^\s+# CA:\s+- \./db-ca\.pem:/etc/ssl/db-ca\.pem:ro$', MANAGED, re.M)


def test_migrations_use_the_same_connection_config_as_the_pool():
    assert 'databaseUrl: connectionConfig' in INDEX_JS, 'the migration runner must get the pool\'s TLS settings'
    assert 'databaseUrl: process.env.DATABASE_URL' not in INDEX_JS
    assert 'buildConnectionConfig(process.env.DATABASE_URL)' in DB_JS
    assert '...connectionConfig' in DB_JS


def test_the_guide_documents_the_setup():
    assert '### Managed PostgreSQL (Optional)' in DEPLOYMENT
    for needle in ('docker-compose.managed.yml', 'direct connection string', 'NODE_EXTRA_CA_CERTS', 'db-ca.pem',
                   'unable to verify the first certificate', 'sslmode=no-verify', 'POSTGRES_PASSWORD=unused'):
        assert needle in DEPLOYMENT, f'DEPLOYMENT.md should mention {needle}'
