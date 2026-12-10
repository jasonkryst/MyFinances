# Backup Verification (part A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A restore is all-or-nothing and stops/starts the server itself, the `backup` container is healthy only with a recent readable dump, and CI proves a real dump restores with every row intact.

**Architecture:** Shell only on the ops side (`restore.sh`, `restore.ps1`, `server/scripts/*.sh`, compose). A new drill script (`tools/backup-drill.sh`) runs against an already-started stack and talks HTTP through a small Node client run inside the `server` container (no published ports needed). Static guards extend `tests/features/test_backup_service.py`; the drill is the behavioural test.

**Tech Stack:** bash, POSIX sh (busybox in `postgres:16-alpine`), PowerShell 5.1, Postgres 16 `pg_dump`/`pg_restore`, Node (server image, built-in `fetch`), pytest static checks, GitHub Actions, `tools/ci-local`.

**Spec:** `docs/superpowers/specs/2026-12-10-backup-verification-design.md`

## Global Constraints

- Worktree `C:\_s\MyFinances-backup`, branch `feat/backup-verification`, from `main` at 8.24.0.
- Shell scripts LF-only; bind-mounted scripts are run through `sh`, never chmod-ed.
- `restore.sh` keeps `export MSYS_NO_PATHCONV=1`; `restore.ps1` stays `#Requires -Version 5.1`.
- Restore command exactly: `pg_restore -U myfinances -d myfinances --clean --if-exists --single-transaction --exit-on-error <tmp>`. Never drop `--single-transaction` to make something pass.
- Server stop/start in the restore scripts: `docker compose stop server` / `docker compose start server`, restart on every exit path after the stop, only if it was running before.
- Compose defaults: `BACKUP_ON_START: "${BACKUP_ON_START:-true}"`, `BACKUP_MAX_AGE_HOURS: "${BACKUP_MAX_AGE_HOURS:-26}"`, backup healthcheck `start_period: 10m`, `interval: 60s`.
- Start-up dump waits for the `pgmigrations` table: up to 10 minutes, polling every 5 s, then dumps anyway with a log line.
- New CI job name `test-backup-restore`, in `ci-complete`'s `needs:`; timeout-minutes 15.
- Version: patch bump to 8.24.1 (or the next free patch at merge time): `APP_VERSION`, `CHANGELOG.md` top entry, `sw.js` `CACHE_NAME`. No `WHATS_NEW_ENTRIES` entry.
- Script messages are English (shell scripts are not translated).
- Owner allowed merging this PR once CI is green (2026-12-10).

## Review Focus

1. **A dump path with a space** (`C:\Users\Jane Doe\backups\x.dump`, Windows users): restore works. Test: drill restores from a host directory whose name contains a space (Task 4).
2. **Restore run while `postgres` is down**: refused with a clear "postgres is not running" message, nothing stopped. Test: drill runs `restore.sh --yes` before starting the empty Postgres in step 5 and expects non-zero plus that message (Task 4).
3. **A `.dump.partial` newer than the last good dump** (a dump in progress or killed): health judges the newest *finished* `.dump`. Test: drill creates a fresh `myfinances-x.dump.partial` and the healthcheck still passes (Task 4).
4. **`BACKUP_MAX_AGE_HOURS` with a trailing CR** (a `.env` saved on Windows, the #656 failure mode): treated as `26`, not an arithmetic error. Test: drill runs the healthcheck with `BACKUP_MAX_AGE_HOURS=$'26\r'` and expects healthy (Task 4); static test that the script strips `\r` (Task 3).
5. **Ctrl+C after the server was stopped**: the server comes back. Test: static test that the trap/finally that restarts the server is installed before `docker compose stop server` (Tasks 1, 2).

---

### Task 1: Safe `restore.sh`

**Files:**
- Modify: `restore.sh`
- Test: `tests/features/test_backup_service.py`

**Interfaces:**
- Produces: CLI `./restore.sh [--yes] <dump-file>`. Exit 0 on success; non-zero on refusal or failure. Messages (grep-able by the drill): `not a readable pg_dump archive`, `the database was not touched`, `postgres is not running`, `Restore failed`, `database is unchanged`, `Done`.

- [ ] **Step 1: Write the failing static tests** in `test_backup_service.py`, each a small function over the script text so a negative test can feed the old script (`OLD_RESTORE_SH`, the current file verbatim):
  - `test_restore_uses_one_transaction`: `--single-transaction` and `--exit-on-error` on the `pg_restore` line that has `-d myfinances`.
  - `test_restore_checks_the_archive_before_confirming`: `pg_restore -l` appears before `read -r -p`.
  - `test_restore_has_yes_flag`: `--yes` parsed; usage text mentions it.
  - `test_restore_restarts_server_on_every_exit`: a `trap` that runs `docker compose start server` is set before the line `docker compose stop server`.
  - `test_restore_no_longer_tells_user_to_restart`: no `docker compose restart server` text.
  - `test_negative_old_restore_is_flagged`: the checks above fail on `OLD_RESTORE_SH`.
- [ ] **Step 2: Run, expect FAIL:** `pytest tests/features/test_backup_service.py -k restore -v`.
- [ ] **Step 3: Rewrite `restore.sh`** in the design's order: args (`--yes` anywhere before the file) → local file checks (exists, regular, `-s`) → `docker compose ps --status running -q postgres` non-empty else `postgres is not running` exit 1 → copy into container → `pg_restore -l` (fail: `ERROR: <file> is not a readable pg_dump archive; the database was not touched`) → prompt unless `--yes` → record whether `server` is running → trap (remove container temp; start server if it was running) → `docker compose stop server` → restore → success `Done.` / failure `Restore failed; the transaction was rolled back and the database is unchanged.` exit 1. One trap function handles both cleanups (bash `trap ... EXIT INT TERM`).
- [ ] **Step 4: Run, expect PASS:** same command; plus `bash -n restore.sh`.
- [ ] **Step 5: Commit** `fix: restore.sh checks the dump first, restores in one transaction and stops the server during it`.

### Task 2: `restore.ps1` parity

**Files:**
- Modify: `restore.ps1`
- Test: `tests/features/test_backup_service.py`

**Interfaces:**
- Produces: `.\restore.ps1 -Path <dump> [-Yes]`; same messages and exit codes as Task 1.

- [ ] **Step 1: Failing static tests** mirroring Task 1 for the `.ps1` text: `--single-transaction`/`--exit-on-error`; `pg_restore -l` before `Read-Host`; `[switch]$Yes`; `docker compose start server` inside a `finally` whose `try` begins before `docker compose stop server`; no `docker compose restart server`; negative test on the current file. Also `test_restore_ps1_checks_native_exit_codes`: every `docker compose exec` is followed by a `$LASTEXITCODE` check (PS 5.1 does not stop on native-command failure with `$ErrorActionPreference = "Stop"`).
- [ ] **Step 2: Run, expect FAIL:** `pytest tests/features/test_backup_service.py -k ps1 -v`.
- [ ] **Step 3: Rewrite `restore.ps1`** with the same steps as Task 1; `try { ... } finally { remove temp; if ($serverWasRunning) { docker compose start server } }`.
- [ ] **Step 4: Run, expect PASS**, plus `pwsh -NoProfile -Command "[ScriptBlock]::Create((Get-Content -Raw restore.ps1)) | Out-Null"` parses.
- [ ] **Step 5: Commit** `fix: restore.ps1 matches restore.sh (check first, one transaction, server stopped)`.

### Task 3: Backup service: start-up dump and a real healthcheck

**Files:**
- Create: `server/scripts/backup-healthcheck.sh`
- Modify: `server/scripts/backup-entrypoint.sh`, `docker-compose.yml` (backup service), `docker-compose.dev.yml` / `server/docker-compose.test.yml` only if they redefine the backup service
- Test: `tests/features/test_backup_service.py`

**Interfaces:**
- Produces: `sh /usr/local/bin/backup-healthcheck.sh` exit 0 healthy / 1 unhealthy, one line on failure naming the check: `crond is not running`, `no backup in /backups`, `newest backup <f> is empty`, `newest backup <f> is older than <N> hours`, `pg_restore cannot read <f>`. Env: `BACKUP_MAX_AGE_HOURS` (CR/LF stripped; non-numeric or empty → 26), `BACKUP_DIR` (default `/backups`).
- Produces: compose volume line `./server/scripts/backup-healthcheck.sh:/usr/local/bin/backup-healthcheck.sh:ro`.

- [ ] **Step 1: Failing static tests:**
  - `test_backup_healthcheck_is_the_script`: backup `healthcheck.test` is `["CMD", "sh", "/usr/local/bin/backup-healthcheck.sh"]`, `start_period: 10m`, and the script is mounted read-only.
  - `test_backup_env_has_start_and_age_settings`: `BACKUP_ON_START` and `BACKUP_MAX_AGE_HOURS` with the defaults from Global Constraints.
  - `test_healthcheck_checks_age_size_and_readability`: script text contains `pg_restore -l`, `-s`, a `find`/`stat` age check using `BACKUP_MAX_AGE_HOURS`, `pgrep -x crond`, `tr -d '\r\n'`, and the glob `myfinances-*.dump` (not `*.dump*`).
  - `test_entrypoint_dumps_on_start_after_migrations`: in the no-argument branch, a `pgmigrations` wait and a `docker-backup.sh` call precede `exec crond`; the with-arguments branch is unchanged; the start-up dump's failure is not fatal (`|| echo`).
  - Extend `test_scripts_are_lf_only`'s parametrize with the new script.
- [ ] **Step 2: Run, expect FAIL:** `pytest tests/features/test_backup_service.py -v`.
- [ ] **Step 3: Implement.** Healthcheck age via busybox: `find "$f" -mmin -"$((hours*60))"` returns the file when fresh. Entrypoint wait: `psql -h postgres -U myfinances -d myfinances -tAc "select to_regclass('public.pgmigrations')"` non-empty, with `PGPASSWORD` derived as in `docker-backup.sh`; 120 tries × 5 s.
- [ ] **Step 4: Run, expect PASS;** `sh -n` both scripts; `docker compose config -q` (with `POSTGRES_PASSWORD=x`).
- [ ] **Step 5: Commit** `fix: backup container is healthy only with a recent readable dump; dump on start`.

### Task 4: The restore drill and its CI job

**Files:**
- Create: `tools/backup-drill.sh`, `tools/backup-drill/client.mjs`, `tools/backup-drill/seed.json`
- Modify: `.github/workflows/ci.yml` (new job, `ci-complete` needs), `tools/check-backup-service.sh` (health assertion)
- Test: `tests/features/test_backup_service.py`

**Interfaces:**
- Consumes: Task 1's CLI and messages; Task 3's healthcheck messages.
- Produces: `bash tools/backup-drill.sh` against the compose project in `COMPOSE_PROJECT_NAME`/`COMPOSE_FILE` (or the default), stack already up with the test user (`TEST_EMAIL`/`TEST_PASSWORD`, defaults `testuser@example.com` / `ci-Test-Passphrase-2026!`). Exit 0 only if every step passes; prints `backup drill OK` last.
- Produces: `client.mjs`, run as `docker compose exec -T -e DRILL_CMD=<cmd> -e TEST_EMAIL -e TEST_PASSWORD server node --input-type=module - < tools/backup-drill/client.mjs`. Commands: `seed` (POST `/auth/login`, take the `csrf` cookie, `POST /api/import` `{mode:'replace', data:<seed.json>}` with `X-CSRF-Token`; the seed JSON is passed in env `DRILL_SEED`), `signin-check` (login, `GET /api/accounts`, exit 0 only if the seeded account name `Drill Checking` is present). Base URL `http://127.0.0.1:4000`.

- [ ] **Step 1: Failing static tests:** `test_ci_runs_the_restore_drill` (job `test-backup-restore` exists, uses `./.github/actions/start-stack`, runs `bash tools/backup-drill.sh`, and is in `ci-complete`'s `needs`); `test_backup_check_asserts_healthy` (`check-backup-service.sh` reads `.State.Health.Status` and requires `healthy`); add `backup-drill.sh` to the LF guard. Run: FAIL.
- [ ] **Step 2: Write `seed.json`**: a backup in the app's export shape with at least one account (`Drill Checking`), a debt, an income, a bill, a recurring template and a manual transaction. Check it imports by running `seed` once against a local stack; fix fields against `src/sanitizers.js` until `POST /api/import` returns 200 with no `coerced` warnings.
- [ ] **Step 3: Write `client.mjs`** (commands above).
- [ ] **Step 4: Write `backup-drill.sh`**, steps from the design §3 plus Review Focus 1–4:
  1. wait for `backup` healthy (up to 10 min); `seed`.
  2. `counts()` = `docker compose exec -T postgres psql -U myfinances -d myfinances -tA` over every table in `pg_tables where schemaname='public'` (`select '<t>', count(*) from "<t>"` per table), sorted; save `before.txt`.
  3. Dump via `docker compose run --rm -T backup sh /usr/local/bin/docker-backup.sh`; `docker compose cp` the newest dump to `"$TMP/dir with space/drill.dump"`.
  4. Healthcheck cases via `docker compose exec -T backup sh /usr/local/bin/backup-healthcheck.sh`: healthy; healthy with `-e BACKUP_MAX_AGE_HOURS=$'26\r'`; healthy with a fresh `myfinances-zzz.dump.partial`; unhealthy after `touch -d "@$(( $(date +%s) - 2*86400 ))"` on the newest dump; unhealthy after truncating a copy as the newest file; healthy again after a new dump. Remove the planted files after.
  5. Stop `server` and `postgres`; `restore.sh --yes` must fail with `postgres is not running`. Remove the postgres volume (`docker volume rm "${project}_postgres-data"`, project from `docker compose ls`/`COMPOSE_PROJECT_NAME`), `up -d postgres`, wait healthy.
  6. `./restore.sh --yes "$TMP/dir with space/drill.dump"` → exit 0.
  7. `counts` → `after.txt`; `diff before.txt after.txt` (print the diff on failure).
  8. `up -d server`, wait healthy, `signin-check`.
  9. Cut-off: `head -c $((size/2))` copy; record counts; `restore.sh --yes` must exit non-zero; counts equal; wait healthy; `signin-check`.
  10. Part-way failure: build a dump that fails late. Suggested construction: in a scratch database inside the same postgres (`createdb drillbad`), restore the good dump, `create role drill_ghost; create table zz_late(x int); alter table zz_late owner to drill_ghost;`, `pg_dump -Fc` it, then drop `drillbad` and the role. Restoring it runs every `--clean` drop first, then fails at `ALTER TABLE zz_late OWNER TO drill_ghost` (role does not exist). Run `restore.sh --yes` with it: non-zero, `database is unchanged` printed, counts equal, `signin-check` passes. Any construction is fine as long as the restore log shows objects were dropped before the error.
  11. `backup drill OK`.
- [ ] **Step 5: Add the CI job** (copy `test-integration`'s checkout/setup lines that `start-stack` needs; no Playwright) and the health assertion in `check-backup-service.sh` (poll `docker inspect -f '{{.State.Health.Status}}'` up to 10 min for `healthy`).
- [ ] **Step 6: Run** the static tests (PASS) and the drill against a fresh local stack on a spare port/project (never the user's data stack): `COMPOSE_PROJECT_NAME=mfdrill` with an override publishing nothing; expected last line `backup drill OK`.
- [ ] **Step 7: Sabotage:** remove `--single-transaction` from `restore.sh`, run the drill: step 10 must fail. Restore the flag. Record both runs for the PR.
- [ ] **Step 8: Commit** `test: restore drill restores a real dump, compares every table and signs in (CI job test-backup-restore)`.

### Task 5: `ci-local` runs the drill

**Files:**
- Modify: `tools/ci-local/lib.sh` (`job_needs_backup`, `run_backup_check`, the step loop at the `check-backup-service` grep)
- Test: `tests/unit/ciLocalRunner.test.js` (or the existing test file that covers `lib.sh` step dispatch)

**Interfaces:**
- Consumes: Task 4's CI job and drill env contract.
- Produces: `job_needs_backup JOB` true when a step names `check-backup-service` **or** `backup-drill`; `run_backup_check JOB SCRIPT` rewrites either script path to the repo copy and runs it on the host with `COMPOSE_PROJECT_NAME`/`COMPOSE_FILE` and `TEST_EMAIL`/`TEST_PASSWORD` set.

- [ ] **Step 1: Failing unit test** in the existing ci-local test style: a job whose step runs `bash tools/backup-drill.sh` is classified `stack`, adds `backup` to the started services, and is dispatched through the host hook (not the Python container).
- [ ] **Step 2: Run, expect FAIL:** `npm run test:unit -- ciLocal`.
- [ ] **Step 3: Generalise** with one pattern variable (`BACKUP_STEP_RE='check-backup-service|backup-drill'`) used by both places; the `sed` rewrite handles both paths. The drill's `restore.sh` must run from the job's tree (`$RUN_DIR/tree`), which already contains the LF copies of the bind-mounted scripts; add `restore.sh` and `tools/backup-drill/` to `prepare_tree` if they are not copied.
- [ ] **Step 4: Run** unit tests (PASS) and `tools/ci-local.sh --job test-backup-restore` (expected: job PASS).
- [ ] **Step 5: Commit** `fix: ci-local runs the backup restore drill on the job's own stack`.

### Task 6: Docs, version, Windows check, PR

**Files:**
- Modify: `DEPLOYMENT.md` (Backup and Restore), `server/README.md` (Automated backups), `docs/architecture/testing.md`, `.env.example` if it exists, `CHANGELOG.md`, `src/utils.js`, `sw.js`

- [ ] **Step 1: Docs** per design §6: all-or-nothing restore, `--yes`/`-Yes`, the pre-check, server stopped and restarted by the script, `BACKUP_ON_START`, `BACKUP_MAX_AGE_HOURS` and "a schedule less often than daily needs a higher value (weekly: 170 or more)", what the healthcheck checks, the new CI job.
- [ ] **Step 2: Version** 8.24.1: `APP_VERSION`, `## [8.24.1] — 2026-12-10` at the top of CHANGELOG, `sw.js` `CACHE_NAME`. Run `pytest tests/features/test_versioning.py tests/features/test_pwa.py tests/features/test_community_files.py tests/features/test_backup_service.py -v`: PASS.
- [ ] **Step 3: Windows check** of `restore.ps1` under `powershell.exe` (5.1) against a scratch stack (`COMPOSE_PROJECT_NAME=mfps`, port not 32900, not the user's data stack): good dump → `Done` and server running; cut-off dump → non-zero, counts unchanged, server running; a text file → refused before the prompt. Record the output for the PR. Tear the scratch stack down (`down -v`).
- [ ] **Step 4: Commit** `docs: backup restore, healthcheck and drill (8.24.1)`; push; open the PR (body: summary, the sabotage and Windows runs, deployment notes: two new optional env vars, healthcheck start-up allowance, restore now stops the server; `Refs #582`).
- [ ] **Step 5:** When CI is green (`ci-complete`, CodeQL, trivy, dependency-review, code-scanning gate), merge (owner-approved). If `main` moved, update the branch, re-check the version is still the next patch, wait for green again.
