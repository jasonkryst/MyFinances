#!/usr/bin/env python3
"""
Static guards for the docker-compose `backup` service (issue #656).

The service crash-looped from #159 (2026-09-14) until #656 and never wrote a
scheduled backup:
- its entrypoint was a folded (`>`) YAML block whose continuation lines were
  indented further than the first, so YAML kept the line breaks and `sh -c`
  got a line starting with `&&` (syntax error);
- it ran `chmod +x` on a script bind-mounted read-only;
- a failed pg_dump left a 0-byte .dump that looked like a backup;
- a secret file saved with CRLF failed to authenticate.

CI's test-integration job also runs tools/check-backup-service.sh against the
live stack. These checks are pure file parsing (no Docker), written as small
functions so the negative tests can feed them the old broken text.
"""

import re
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
COMPOSE_FILES = [
    REPO_ROOT / 'docker-compose.yml',
    REPO_ROOT / 'docker-compose.dev.yml',
    REPO_ROOT / 'docker-compose.build.yml',
    REPO_ROOT / 'server' / 'docker-compose.test.yml',
]
COMPOSE = REPO_ROOT / 'docker-compose.yml'
# Build sections live here; docker-compose.yml pulls the published images.
BUILD_COMPOSE = REPO_ROOT / 'docker-compose.build.yml'
# Compose files a deployment runs (docker-compose.dev.yml is for a checkout only).
DEPLOYED_COMPOSE_FILES = [
    COMPOSE,
    REPO_ROOT / 'docker-compose.managed.yml',
    REPO_ROOT / 'docker-compose.mailpit.yml',
]
BACKUP_DOCKERFILE = REPO_ROOT / 'server' / 'backup.Dockerfile'
ENTRYPOINT_SH = REPO_ROOT / 'server' / 'scripts' / 'backup-entrypoint.sh'
BACKUP_SH = REPO_ROOT / 'server' / 'scripts' / 'docker-backup.sh'
PRE_UPDATE_SH = REPO_ROOT / 'server' / 'scripts' / 'pre-update-backup.sh'
DB_VERSION_SH = REPO_ROOT / 'server' / 'scripts' / 'db-version.sh'
RESTORE_DUMP_SH = REPO_ROOT / 'server' / 'scripts' / 'restore-dump.sh'
CHECK_SH = REPO_ROOT / 'tools' / 'check-backup-service.sh'
HEALTHCHECK_SH = REPO_ROOT / 'server' / 'scripts' / 'backup-healthcheck.sh'
SERVER_README = REPO_ROOT / 'server' / 'README.md'
CI_YML = REPO_ROOT / '.github' / 'workflows' / 'ci.yml'

# The old, broken entrypoint (main before #656), used by the negative tests.
OLD_BACKUP_SERVICE = """\
services:
  backup:
    image: postgres:16-alpine
    volumes:
      - backup-data:/backups
      - ./server/scripts/docker-backup.sh:/usr/local/bin/docker-backup.sh:ro
    entrypoint: >
      sh -c 'echo "$${BACKUP_SCHEDULE} /usr/local/bin/docker-backup.sh >> /var/log/backup.log 2>&1"
             > /etc/crontabs/root
             && chmod +x /usr/local/bin/docker-backup.sh
             && crond -f -l 2'
"""


def _read(path):
    return path.read_text(encoding='utf-8')


def block_scalar_commands(text):
    """`entrypoint:`/`command:` keys written as a YAML block scalar (`>`, `>-`,
    `|`, ...). Line folding in those depends on indentation, which is how the
    backup entrypoint broke; use a list or a one-line string instead."""
    return [m.group(1) for m in re.finditer(r'^\s*(entrypoint|command):\s*[>|][+-]?\s*$', text, re.M)]


def readonly_mount_targets(text):
    """Container paths bind-mounted with `:ro`."""
    return re.findall(r'^\s*-\s*[^:\s]+:([^:\s]+):ro\s*$', text, re.M)


def chmod_on_readonly_mounts(text):
    """`chmod` of a read-only mounted path fails, ending any `&&` chain."""
    return [t for t in readonly_mount_targets(text) if re.search(r'chmod\b[^\n]*' + re.escape(t), text)]


def relative_bind_mounts(text):
    """Host paths under the compose file's directory (`./x`, `../x`) mounted
    into a container, short syntax or long-syntax `source:`."""
    short = re.findall(r'^\s*-\s*["\']?(\.{1,2}/[^:\s"\']*):', text, re.M)
    long_ = re.findall(r'^\s*source:\s*["\']?(\.{1,2}/[^\s"\']*)', text, re.M)
    return short + long_


def backup_image_copies(dockerfile):
    """Source paths of the backup Dockerfile's COPY lines."""
    return [src for line in re.findall(r'^COPY\s+(.+)$', dockerfile, re.M) for src in line.split()[:-1]]


def service_block(text, name):
    m = re.search(rf'^  {re.escape(name)}:\n((?:    .*\n|\s*\n)+)', text, re.M)
    return m.group(1) if m else ''


# ---------------------------------------------------------------- compose ---

@pytest.mark.parametrize('path', COMPOSE_FILES, ids=lambda p: p.name)
def test_no_block_scalar_entrypoints_or_commands(path):
    assert block_scalar_commands(_read(path)) == [], (
        f'{path.name}: write entrypoint/command as a list (#656), not a folded YAML block')


@pytest.mark.parametrize('path', COMPOSE_FILES, ids=lambda p: p.name)
def test_no_chmod_on_readonly_mounts(path):
    assert chmod_on_readonly_mounts(_read(path)) == []


def test_backup_service_runs_entrypoint_script_from_its_image():
    block = service_block(_read(COMPOSE), 'backup')
    assert block, 'docker-compose.yml has no backup service'
    assert 'entrypoint: ["sh", "/usr/local/bin/backup-entrypoint.sh"]' in block
    build = service_block(_read(BUILD_COMPOSE), 'backup')
    assert re.search(r'^\s+dockerfile: server/backup\.Dockerfile\s*$', build, re.M)
    assert re.search(r'^\s+image: myfinances-backup:latest\s*$', build, re.M)
    assert re.search(r'^\s+image: jasonkryst/myfinances-backup:\$\{MYFINANCES_VERSION:-\d+\.\d+\.\d+\} ', block, re.M)
    copied = backup_image_copies(_read(BACKUP_DOCKERFILE))
    for script in ('backup-entrypoint.sh', 'docker-backup.sh', 'backup-healthcheck.sh',
                   'pre-update-backup.sh', 'db-version.sh', 'restore-dump.sh'):
        assert f'server/scripts/{script}' in copied, f'backup.Dockerfile does not copy {script}'
    assert 'healthcheck:' in block


def test_backup_image_matches_the_database_major_version():
    """pg_dump refuses a server newer than itself: the backup image's base must
    be the `postgres` service's image."""
    m = re.search(r'^FROM\s+(\S+)\s*$', _read(BACKUP_DOCKERFILE), re.M)
    assert m, 'backup.Dockerfile has no FROM line'
    db = re.search(r'^\s+image:\s*(\S+)\s*$', service_block(_read(COMPOSE), 'postgres'), re.M)
    assert db and m.group(1) == db.group(1)


# A Portainer Repository stack resolves `./...` inside Portainer's own copy of
# the repository; the Docker daemon finds no such path on the host and mounts
# an empty directory in its place. The backup service mounted its scripts that
# way and restart-looped, never healthy. Only the dev override, which is run
# from a checkout by design, may bind-mount files from it.
@pytest.mark.parametrize('path', DEPLOYED_COMPOSE_FILES, ids=lambda p: p.name)
def test_deployed_compose_files_bind_mount_nothing_from_the_checkout(path):
    assert relative_bind_mounts(_read(path)) == [], (
        f'{path.name}: copy the file into an image instead of bind-mounting it (Portainer)')


def test_negative_relative_bind_mount_is_flagged():
    assert relative_bind_mounts(OLD_BACKUP_SERVICE) == ['./server/scripts/docker-backup.sh']
    assert relative_bind_mounts('services:\n  a:\n    volumes:\n      - ../x:/x\n') == ['../x']
    named = 'services:\n  a:\n    volumes:\n      - backup-data:/backups\n      - /etc/localtime:/etc/localtime:ro\n'
    assert relative_bind_mounts(named) == []


def test_backup_schedule_follows_tz():
    """BACKUP_SCHEDULE is read in the stack's TZ, like the server's jobs; a .env
    TZ reaches a container only if the service references it."""
    compose = _read(COMPOSE)
    block = service_block(compose, 'backup')
    assert 'TZ: "${TZ:-UTC}"' in block
    assert 'TZ: "${TZ:-UTC}"' in service_block(compose, 'server'), 'one TZ for jobs and backups'
    assert '${TZ:-UTC}' in _read(ENTRYPOINT_SH), 'the startup log line names the time zone'


def test_negative_old_entrypoint_is_flagged():
    assert block_scalar_commands(OLD_BACKUP_SERVICE) == ['entrypoint']
    assert chmod_on_readonly_mounts(OLD_BACKUP_SERVICE) == ['/usr/local/bin/docker-backup.sh']


def test_negative_list_and_one_line_forms_pass():
    ok = 'services:\n  a:\n    entrypoint: ["sh", "/x.sh"]\n    command: sh -c "echo hi && exit 0"\n'
    assert block_scalar_commands(ok) == []
    assert chmod_on_readonly_mounts(ok) == []


# ---------------------------------------------------------------- scripts ---

@pytest.mark.parametrize('path', [ENTRYPOINT_SH, BACKUP_SH, CHECK_SH, HEALTHCHECK_SH,
                                  PRE_UPDATE_SH, DB_VERSION_SH, RESTORE_DUMP_SH], ids=lambda p: p.name)
def test_scripts_are_lf_only(path):
    assert b'\r' not in path.read_bytes(), f'{path.name} has CRLF; sh in the container would choke'


def test_entrypoint_runs_args_or_cron_in_foreground():
    src = _read(ENTRYPOINT_SH)
    assert 'exec "$@"' in src, 'with arguments it must run them (docker compose run backup sh ...)'
    assert re.search(r'^exec crond -f\b', src, re.M), 'crond must be PID 1 in the foreground'
    assert 'sh /usr/local/bin/docker-backup.sh' in src, 'run the read-only script through sh'
    assert '/proc/1/fd/1' in src, 'cron output must reach docker logs'
    assert not re.search(r'^\s*[^#\n]*\bchmod\b', src, re.M), 'never chmod a read-only mount'


def test_backup_script_never_leaves_a_fake_backup():
    src = _read(BACKUP_SH)
    assert '-f "$PARTIAL"' in src and 'mv "$PARTIAL" "$FILE"' in src
    # #934: the attachments tar's partial file goes with it.
    assert re.search(r"trap 'rm -f \"\$PARTIAL\" \"\$TAR_PARTIAL\"' EXIT", src)
    assert src.index('pg_dump') < src.index('mv "$PARTIAL" "$FILE"')


def test_backup_script_reads_the_password_variable_and_strips_crlf():
    """8.0.0: the password is POSTGRES_PASSWORD, never the old secret file; a
    trailing CR (a value saved on Windows) is still stripped (#656)."""
    src = _read(BACKUP_SH)
    assert '"${POSTGRES_PASSWORD:?' in src
    assert re.search(r"POSTGRES_PASSWORD[^\n]*\| tr -d '\\r\\n'", src)
    assert '/run/secrets/postgres_password' not in src


# ------------------------------------------- healthcheck and start-up dump ---
# Before part A the healthcheck was `pgrep -x crond`: it proved the scheduler
# was alive, not that a dump had been written.

def test_backup_healthcheck_is_the_script():
    block = service_block(_read(COMPOSE), 'backup')
    assert 'test: ["CMD", "sh", "/usr/local/bin/backup-healthcheck.sh"]' in block
    assert 'server/scripts/backup-healthcheck.sh' in backup_image_copies(_read(BACKUP_DOCKERFILE))
    assert re.search(r'^\s+start_period: 10m\s*$', block, re.M), 'room for the start-up dump'
    assert re.search(r'^\s+interval: 60s\s*$', block, re.M)


def test_backup_env_has_start_and_age_settings():
    block = service_block(_read(COMPOSE), 'backup')
    assert 'BACKUP_ON_START: "${BACKUP_ON_START:-true}"' in block
    assert 'BACKUP_MAX_AGE_HOURS: "${BACKUP_MAX_AGE_HOURS:-26}"' in block


def test_healthcheck_checks_age_size_and_readability():
    src = _read(HEALTHCHECK_SH)
    assert 'pgrep -x crond' in src, 'the scheduler must still be alive'
    assert 'myfinances-*.dump' in src and 'myfinances-*.dump*' not in src, \
        'judge finished dumps only, never a .dump.partial'
    assert re.search(r'\[ -s ', src), 'an empty newest dump is unhealthy'
    assert 'BACKUP_MAX_AGE_HOURS' in src and '-mmin' in src, 'age check'
    assert 'pg_restore -l' in src, 'readability check'
    assert re.search(r"BACKUP_MAX_AGE_HOURS[^\n]*\| tr -d '\\r\\n'", src), \
        'a value saved on Windows ends in CR (#656)'


def test_entrypoint_dumps_on_start_after_migrations():
    """The server listens only after its migrations finish (server/src/index.js),
    so its /health answering means the schema is complete. Waiting for the
    pgmigrations table alone could dump a half-migrated schema, or dump during
    an upgrade's migrations and slow their ALTER TABLEs."""
    src = _read(ENTRYPOINT_SH)
    args_branch = src.index('exec "$@"')
    wait = src.find('http://server:4000/health')
    dump = src.find('sh /usr/local/bin/docker-backup.sh', wait)
    cron = src.index('exec crond')
    assert args_branch < wait < dump < cron, \
        'cron path only: wait for the migrated server, dump, then crond'
    assert 'pgmigrations' not in src, 'the table existing does not mean migrations finished'
    assert 'BACKUP_ON_START' in src
    assert re.search(r'sh /usr/local/bin/docker-backup\.sh[^\n]*\|\|', src[wait:cron]), \
        'a failed start-up dump must not stop the container'


def test_backup_starts_after_the_server():
    """On an upgrade the new server container must exist before the start-up
    dump looks for /health, or the old one could answer. service_started (not
    service_healthy): a broken server never stops backups."""
    block = service_block(_read(COMPOSE), 'backup')
    assert re.search(r'^\s+server:\n\s+condition: service_started\s*$', block, re.M)


def test_entrypoint_warns_about_a_malformed_age_limit():
    """The healthcheck falls back to 26 for a value like '170h'; say so at
    start, or a weekly schedule goes unhealthy with no explanation."""
    src = _read(ENTRYPOINT_SH)
    assert 'BACKUP_MAX_AGE_HOURS' in src and 'is not a whole number of hours' in src


def test_backup_container_reaps_its_processes():
    """The start-up dump runs in the background and outlives the entrypoint
    shell; under crond as PID 1 it became a zombie. init: true puts tini at
    PID 1, which reaps it, but only an orphan: the entrypoint shell becomes
    crond with `exec`, so a direct child stays crond's (a zombie, seen
    2026-12-10). The dump is started from a subshell that exits at once, so
    tini adopts it."""
    assert re.search(r'^\s+init: true\s*$', service_block(_read(COMPOSE), 'backup'), re.M)
    assert re.search(r'^\s+\(\n\s+\(\n(?:.*\n)*?\s+\) &\n\s+\)\n', _read(ENTRYPOINT_SH), re.M), \
        'double fork: ( ( ... ) & )'


def test_restore_sh_exit_codes_follow_the_signal():
    src = _read(RESTORE_SH)
    assert "trap 'exit 130' INT" in src and "trap 'exit 143' TERM" in src


# ------------------------------------------------------------ docs and CI ---

def test_readme_manual_backup_command_goes_through_sh():
    readme = _read(SERVER_README)
    assert 'docker compose run --rm --no-deps backup sh /usr/local/bin/docker-backup.sh' in readme
    assert 'docker compose run --rm backup /usr/local/bin/docker-backup.sh' not in readme


def test_ci_runs_the_live_backup_check():
    assert 'bash tools/check-backup-service.sh' in _read(CI_YML)


DEPLOYMENT_MD = REPO_ROOT / 'DEPLOYMENT.md'


def test_restore_dump_is_all_or_nothing_and_reads_the_password_like_the_backup():
    """The dump becomes SQL first (a cut-off file never reaches the database),
    then one transaction. A .env saved on Windows ends the password in CR (#656)."""
    src = _read(RESTORE_DUMP_SH)
    assert src.index('pg_restore --exit-on-error -f -') < src.index('psql -X')
    psql = next(l for l in src.splitlines() if l.startswith('psql '))
    assert '--single-transaction' in psql and 'ON_ERROR_STOP=1' in psql
    assert re.search(r"POSTGRES_PASSWORD[^\n]*\| tr -d '\\r\\n'", src)


@pytest.mark.parametrize('path', [DEPLOYMENT_MD, SERVER_README], ids=lambda p: p.name)
def test_docs_never_restore_with_clean(path):
    """`pg_restore --clean` keeps tables the dump doesn't know, so going back to
    an older version failed on their foreign keys (#897)."""
    assert '--clean' not in _read(path)


def test_docs_never_name_the_backup_container():
    """container_name differs per project; compose service names always work."""
    for path in (DEPLOYMENT_MD, SERVER_README):
        bad = re.findall(r'docker (?:inspect|logs)[^\n`]*myfinances-backup', _read(path))
        assert bad == [], f'{path.name}: {bad}'


DRILL_SH = REPO_ROOT / 'tools' / 'backup-drill.sh'


def _ci_job_text(name):
    """A job's block in ci.yml, as text (PyYAML is not a test dependency)."""
    m = re.search(rf'^  {re.escape(name)}:\n(.*?)(?=^  [a-z][\w-]*:\n|\Z)', _read(CI_YML), re.M | re.S)
    return m.group(1) if m else ''


def test_ci_runs_the_restore_drill():
    job = _ci_job_text('test-backup-restore')
    assert job, 'ci.yml has no test-backup-restore job'
    assert 'uses: ./.github/actions/start-stack' in job, 'the drill runs on a started stack'
    assert 'run: bash tools/backup-drill.sh' in job
    assert re.search(r'^      - test-backup-restore$', _ci_job_text('ci-complete'), re.M)


def _backup_compose_runs(text):
    return re.findall(r'docker compose run[^\n`]*\bbackup sh\b', text)


@pytest.mark.parametrize('path', [
    REPO_ROOT / 'DEPLOYMENT.md',
    SERVER_README, COMPOSE, ENTRYPOINT_SH, CHECK_SH, DRILL_SH,
], ids=lambda p: p.name)
def test_one_off_backup_commands_never_touch_the_server(path):
    """`backup` depends on `server` (so the start-up backup follows the
    migrations). A plain `docker compose run backup` starts that dependency
    too, and re-creates the server if its settings differ: on CI that dropped
    the start step's rate limit and every later test got 429. One-off runs
    use --no-deps."""
    runs = _backup_compose_runs(_read(path))
    assert runs, f'{path.name}: no one-off backup command found'
    assert [r for r in runs if '--no-deps' not in r] == []


def test_container_health_is_checked_by_the_drill_not_test_integration():
    """Waiting for the first healthcheck costs up to an interval (60 s): the
    drill's own job pays it, test-integration's pytest shard does not."""
    assert '.State.Health' not in _read(CHECK_SH)
    assert 'wait_healthy backup' in _read(DRILL_SH)


@pytest.mark.parametrize('rel', ['backup.sh', 'restore.sh', 'tools/backup-drill.sh'])
def test_documented_scripts_are_executable(rel):
    """DEPLOYMENT.md says `./restore.sh`; without the executable bit that is
    'Permission denied' on Linux and macOS (the drill found it on CI). Windows
    checkouts ignore file modes, so the git index is the source of truth."""
    import subprocess
    out = subprocess.run(['git', 'ls-files', '-s', rel], cwd=REPO_ROOT,
                         capture_output=True, text=True, check=True).stdout
    assert out.startswith('100755 '), f'{rel}: {out.strip() or "not tracked"}'


def test_drill_script_is_lf_only():
    assert b'\r' not in DRILL_SH.read_bytes()


# --------------------------------------------------------------- restore ---
# A restore is all-or-nothing (design 2026-12-10, part A): the dump is checked
# before anything is touched, the restore runs as one transaction, and the
# server is stopped during it and started again on every exit path.

RESTORE_SH = REPO_ROOT / 'restore.sh'

# The essential lines of restore.sh before part A, for the negative test.
OLD_RESTORE_SH = """\
FILE="$1"
read -r -p "Type 'yes' to continue: " CONFIRM
CONTAINER_TMP="/tmp/myfinances-restore-$(date +%Y%m%d-%H%M%S).dump"
docker compose cp "$FILE" "postgres:$CONTAINER_TMP"
docker compose exec -T postgres pg_restore -U myfinances -d myfinances --clean --if-exists "$CONTAINER_TMP"
docker compose exec -T postgres rm -f "$CONTAINER_TMP"
echo "  docker compose restart server"
"""


def restore_sh_problems(src):
    """Every way a restore.sh text breaks the all-or-nothing contract."""
    problems = []
    if 'restore-dump.sh' not in src or re.search(r'^[^#\n]*pg_restore[^\n]*-d myfinances', src, re.M):
        problems.append('restore does not go through restore-dump.sh')
    prompt = src.find('read -r -p')
    check = src.find('pg_restore -l')
    if check < 0 or (prompt >= 0 and check > prompt):
        problems.append('archive is not checked before the prompt')
    if '--yes' not in src:
        problems.append('no --yes flag')
    stop = src.find('docker compose stop server')
    trap = src.find('trap ')
    if stop < 0 or trap < 0 or trap > stop or 'docker compose start server' not in src:
        problems.append('server is not restarted on every exit')
    if 'docker compose restart server' in src:
        problems.append('still tells the user to restart the server')
    return problems


def test_restore_sh_is_all_or_nothing():
    assert restore_sh_problems(_read(RESTORE_SH)) == []


def interrupted_restore_problems(src, start_server):
    """Ctrl+C on the host kills the `docker compose exec` client, not the
    restore it started in the container: it would carry on and
    commit after the script said it stopped. The cleanup must stop it
    (its transaction then rolls back) before it starts the server again."""
    kill = src.find('pkill -TERM -f ')
    start = src.find(start_server, src.find('docker compose stop server'))
    if kill < 0:
        return ['an interrupted restore is not stopped in the container']
    if start >= 0 and kill > src.rfind(start_server):
        return ['the server is started before the interrupted restore is stopped']
    return []


def test_restore_sh_stops_an_interrupted_restore():
    assert interrupted_restore_problems(_read(RESTORE_SH), 'docker compose start server') == []


def test_restore_sh_waits_on_the_restore_so_a_signal_is_handled_at_once():
    """bash runs a trap only after the foreground command ends: a TERM during
    a foreground restore waited for the commit (seen 2026-12-10, 66 MB dump).
    A background job plus `wait` lets the trap run immediately, and the trap
    reads the job's own status so it never claims a rollback that did not
    happen."""
    src = _read(RESTORE_SH)
    assert re.search(r'sh "\$CONTAINER_SCRIPT" "\$CONTAINER_TMP" &\s*$', src, re.M)
    assert 'wait "$RESTORE_PID"' in src
    assert 'had already finished' in src


def test_restore_ps1_stops_an_interrupted_restore():
    assert interrupted_restore_problems(_read(RESTORE_PS1), 'docker compose start server') == []


def test_restore_sh_usage_mentions_yes():
    assert re.search(r'Usage: \./restore\.sh \[--yes\]', _read(RESTORE_SH))


RESTORE_PS1 = REPO_ROOT / 'restore.ps1'

OLD_RESTORE_PS1 = """\
$confirm = Read-Host "Type 'yes' to continue"
docker compose cp $Path "postgres:${containerTmp}"
docker compose exec -T postgres pg_restore -U myfinances -d myfinances --clean --if-exists $containerTmp
docker compose exec -T postgres rm -f $containerTmp
Write-Host "  docker compose restart server"
"""


def restore_ps1_problems(src):
    """restore.ps1's version of restore_sh_problems."""
    problems = []
    if 'restore-dump.sh' not in src or re.search(r'^[^#\n]*pg_restore[^\n]*-d myfinances', src, re.M):
        problems.append('restore does not go through restore-dump.sh')
    prompt = src.find('Read-Host')
    check = src.find('pg_restore -l')
    if check < 0 or (prompt >= 0 and check > prompt):
        problems.append('archive is not checked before the prompt')
    if not re.search(r'\[switch\]\$Yes', src):
        problems.append('no -Yes switch')
    stop = src.find('docker compose stop server')
    try_at = src.rfind('try {', 0, stop) if stop >= 0 else -1
    finally_at = src.find('finally {', max(stop, 0))
    start_at = src.find('docker compose start server', max(finally_at, 0))
    if stop < 0 or try_at < 0 or finally_at < 0 or start_at < 0:
        problems.append('server is not restarted on every exit')
    if 'docker compose restart server' in src:
        problems.append('still tells the user to restart the server')
    # Windows PowerShell 5.1 does not stop on a failing native command, even
    # with $ErrorActionPreference = "Stop": each one needs $LASTEXITCODE.
    lines = src.splitlines()
    for i, line in enumerate(lines):
        s = line.strip()
        if s.startswith(('docker compose cp', 'docker compose exec -T postgres pg_restore',
                         'docker compose exec -T postgres sh ')):
            if not any('$LASTEXITCODE' in l for l in lines[i:i + 4]):
                problems.append(f'no exit-code check after: {s[:50]}')
    return problems


def test_restore_ps1_is_all_or_nothing():
    assert restore_ps1_problems(_read(RESTORE_PS1)) == []


def test_negative_old_restore_ps1_is_flagged():
    problems = restore_ps1_problems(OLD_RESTORE_PS1)
    assert problems[:5] == [
        'restore does not go through restore-dump.sh',
        'archive is not checked before the prompt',
        'no -Yes switch',
        'server is not restarted on every exit',
        'still tells the user to restart the server',
    ]
    assert any(p.startswith('no exit-code check') for p in problems)


def test_negative_old_restore_sh_is_flagged():
    assert restore_sh_problems(OLD_RESTORE_SH) == [
        'restore does not go through restore-dump.sh',
        'archive is not checked before the prompt',
        'no --yes flag',
        'server is not restarted on every exit',
        'still tells the user to restart the server',
    ]


# ------------------------------------------------- backup status (#582 B) ---

MANAGED_COMPOSE = REPO_ROOT / 'docker-compose.managed.yml'


def test_server_reads_the_backup_volume_read_only():
    block = service_block(_read(COMPOSE), 'server')
    assert re.search(r'^\s+- backup-data:/backups:ro\s*$', block, re.M), \
        'the server reads backup status from the volume, never writes it'
    # SERVER_BACKUP_DIR, never BACKUP_DIR: that is backup.sh's host folder, and a
    # host path exported for it would point the server at a folder it lacks.
    assert 'BACKUP_DIR: "${SERVER_BACKUP_DIR:-/backups}"' in block
    assert 'BACKUP_MAX_AGE_HOURS: "${BACKUP_MAX_AGE_HOURS:-26}"' in block, \
        'one age limit, shared with the backup healthcheck'


def test_managed_database_override_reports_backups_not_configured():
    block = service_block(_read(MANAGED_COMPOSE), 'server')
    assert 'BACKUP_DIR: "${SERVER_BACKUP_DIR:-}"' in block, \
        'no bundled backup service: "Not configured", never "Missing"'


# ------------------------------------------------ before an update (#897) ---

def test_the_server_waits_for_the_pre_update_backup():
    compose = _read(COMPOSE)
    assert re.search(r'^\s+pre-update-backup:\n\s+condition: service_completed_successfully\s*$',
                     service_block(compose, 'server'), re.M)
    block = service_block(compose, 'pre-update-backup')
    assert re.search(r'^    restart: "no"\s*$', block, re.M), 'it runs once'
    assert re.search(r'^\s+- backup-data:/backups\s*$', block, re.M)
    assert 'PRE_UPDATE_BACKUP: "${PRE_UPDATE_BACKUP:-true}"' in block


def test_an_older_image_without_the_script_still_starts():
    """MYFINANCES_VERSION pins every image: going back to a version before 8.33.0
    runs a backup image that has no pre-update-backup.sh."""
    block = service_block(_read(COMPOSE), 'pre-update-backup')
    assert '[ ! -f /usr/local/bin/pre-update-backup.sh ] || exec sh /usr/local/bin/pre-update-backup.sh' in block


def test_the_managed_database_override_drops_the_pre_update_backup():
    text = _read(MANAGED_COMPOSE)
    assert 'profiles: ["bundled-db"]' in service_block(text, 'pre-update-backup')
    assert re.search(r'^\s+pre-update-backup:\n\s+condition: \S+\n\s+required: false\s*$',
                     service_block(text, 'server'), re.M)


def test_the_build_override_builds_the_pre_update_image_like_the_backup():
    """Without its own build section, `docker compose pull --ignore-buildable` looks
    for the local image name on Docker Hub, which failed every CI stack job."""
    text = _read(BUILD_COMPOSE)
    block = service_block(text, 'pre-update-backup').strip()
    assert 'dockerfile: server/backup.Dockerfile' in block
    assert block == service_block(text, 'backup').strip()

# ----------------------------------------------------- attachments (#934) ---

def test_attachments_volume_is_written_by_the_server_and_read_by_the_backups():
    compose = _read(COMPOSE)
    assert re.search(r'^\s+- attachments-data:/data/attachments\s*$', service_block(compose, 'server'), re.M), \
        'the server stores uploads on the named volume'
    for service in ('backup', 'pre-update-backup'):
        assert re.search(r'^\s+- attachments-data:/data/attachments:ro\s*$', service_block(compose, service), re.M), \
            f'{service} tars the files beside each dump and must never change them'
    assert re.search(r'^  attachments-data:\s*$', compose, re.M), 'a named volume, never a bind mount (Portainer)'
    server = service_block(compose, 'server')
    assert 'ATTACHMENTS_MAX_MB: "${ATTACHMENTS_MAX_MB:-10}"' in server
    assert 'ATTACHMENTS_QUOTA_MB: "${ATTACHMENTS_QUOTA_MB:-1024}"' in server


def test_negative_attachments_volume_check_catches_a_writable_backup_mount():
    writable = 'services:\n  backup:\n    volumes:\n      - attachments-data:/data/attachments\n'
    assert not re.search(r'^\s+- attachments-data:/data/attachments:ro\s*$', service_block(writable, 'backup'), re.M)


def test_backups_write_the_attachments_tar_beside_the_dump_and_prune_it_with_it():
    script = _read(REPO_ROOT / 'server' / 'scripts' / 'docker-backup.sh')
    assert 'TAR="${FILE%.dump}.attachments.tar"' in script
    assert '--exclude=./.tmp' in script, 'uploads in flight are never backed up'
    assert script.index('mv "$PARTIAL" "$FILE"') < script.index('tar -cf'), 'the dump first, then the files it names'
    assert 'mv "$TAR_PARTIAL" "$TAR"' in script, 'a cut-off tar never looks like a backup'
    assert re.search(r'find "\$BACKUP_DIR" -name "myfinances-\*\.attachments\.tar" ! -name "\*-before-v\*" -mtime', script)
    pre = _read(REPO_ROOT / 'server' / 'scripts' / 'pre-update-backup.sh')
    assert 'rm -f "$old" "${old%.dump}.attachments.tar"' in pre


def test_restore_scripts_take_the_attachments_tar():
    sh = _read(REPO_ROOT / 'restore.sh')
    assert '[<path-to-attachments-tar>]' in sh
    assert sh.index('is not a readable attachments tar') < sh.index('docker compose stop server'), \
        'the tar is checked before the database is touched'
    assert 'attachments were not restored' in sh
    ps1 = _read(REPO_ROOT / 'restore.ps1')
    assert '[string]$Attachments' in ps1
    assert ps1.index('is not a readable attachments tar') < ps1.index('docker compose stop server')


def test_restore_ps1_mounts_the_tar_instead_of_copying_into_a_read_only_container():
    # The server container is read_only with a tmpfs /tmp: docker cp cannot write there.
    ps1 = _read(REPO_ROOT / 'restore.ps1')
    assert 'docker cp' not in ps1
    assert ':/in/attachments.tar:ro' in ps1, 'the tar is mounted read-only'
    scripts = re.findall(r"Invoke-AttachmentsShell '((?:[^']|'')*)'", ps1)
    assert len(scripts) == 2
    for script in scripts:
        assert '"' not in script, 'Windows PowerShell 5.1 passes a double quote to sh unescaped'


def test_restore_scripts_refuse_a_tar_holding_links():
    for name in ('restore.sh', 'restore.ps1'):
        script = _read(REPO_ROOT / name)
        assert 'tar -tvf' in script and ' -> ' in script, f'{name}: a symlink or hard link entry is refused before anything changes'


def test_manual_backup_scripts_stream_the_tar_out_of_the_server():
    sh = _read(REPO_ROOT / 'backup.sh')
    ps1 = _read(REPO_ROOT / 'backup.ps1')
    for text in (sh, ps1):
        assert '/tmp/attachments-' not in text, 'never staged in the server\'s tmpfs /tmp (memory)'
        assert 'exec -T server tar -cf - -C /data/attachments' in text
    assert 'mv "$TAR_PART" "$TAR"' in sh, 'a cut-off tar never looks like a backup'
    assert 'cmd /c' in ps1 and '%MF_TAR_PART%' in ps1, 'Windows PowerShell 5.1 re-encodes a native redirect; cmd does not'
    assert 'Move-Item' in ps1


def test_every_tar_of_the_volume_leaves_out_uploads_in_flight_and_set_aside_files():
    for path in (REPO_ROOT / 'server' / 'scripts' / 'docker-backup.sh', REPO_ROOT / 'backup.sh', REPO_ROOT / 'backup.ps1'):
        text = _read(path)
        assert '--exclude=./.tmp' in text and '--exclude=./.orphaned' in text, path.name


def test_nginx_lets_an_attachment_through_unbuffered_up_to_the_server_cap():
    nginx = _read(REPO_ROOT / 'nginx.conf')
    m = re.search(r'location = /api/attachments \{(.*?)\n    \}', nginx, re.S)
    assert m, 'a location of its own: /api/ allows only 1m'
    block = m.group(1)
    assert re.search(r'client_max_body_size\s+101m;', block), 'ATTACHMENTS_MAX_MB is capped at 100'
    assert 'proxy_request_buffering off;' in block, 'the server cuts an oversized upload off as it arrives'
    assert 'add_header' not in block, 'a location add_header drops the inherited security headers'


def test_nginx_carries_backup_zips_with_their_own_limits():
    nginx = _read(REPO_ROOT / 'nginx.conf')
    def block(loc):
        m = re.search(r'location = ' + re.escape(loc) + r' \{(.*?)\n    \}', nginx, re.S)
        assert m, f'{loc} needs a location of its own: /api/ allows only 1m'
        assert 'add_header' not in m.group(1), 'a location add_header drops the inherited security headers'
        return m.group(1)
    imp = block('/api/import/zip')
    assert re.search(r'client_max_body_size\s+1100m;', imp), 'the server caps ATTACHMENTS_IMPORT_MAX_MB at 1100'
    assert 'proxy_request_buffering off;' in imp
    assert re.search(r'client_max_body_size\s+25m;', block('/api/export/zip')), 'the JSON backup, as /api/import'
