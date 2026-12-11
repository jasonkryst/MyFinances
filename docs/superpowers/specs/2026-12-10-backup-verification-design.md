# Backup verification, part A: safe restore, a real healthcheck, a restore drill

Date: 2026-12-10. Status: design, owner-approved in conversation. Part B (status in Settings → Data,
a stale-backup notification, off-host copy docs, the rest of #582) is a separate design and PR.

Ported from BookWheel PR #732 (merged 2026-12-10, its #627 and #628), adapted to MyFinances.

## Why

Two failures can happen today without anyone noticing, and both lose data:

1. **A failed backup looks healthy.** The `backup` service's healthcheck is `pgrep -x crond`. It
   proves the scheduler is alive, not that a dump was written. The service already crash-looped for
   two months unnoticed (#656); a dump that fails every night (wrong password, full disk) would be
   just as silent today.
2. **A bad restore leaves a half-dropped database.** `restore.sh` and `restore.ps1` run
   `pg_restore --clean --if-exists` without `--single-transaction`. `pg_restore` keeps going after
   an error by default, so a truncated or incompatible dump drops tables and reloads only some of
   them. The user finds out when the app is broken and the old data is gone. Nothing checks the
   file before connecting either.

CI only proves that `pg_restore -l` can read a fresh dump (`tools/check-backup-service.sh`). Nothing
ever restores one and checks the data came back.

## Goals

- A restore either applies the whole dump or leaves the database exactly as it was, and says which.
- A file that is missing, empty or not a `pg_dump` custom-format archive is refused before the
  script touches the database.
- The `backup` container is healthy only when a recent, readable dump exists.
- A fresh install has a dump (and is healthy) shortly after start, not after the first 2 am run.
- CI restores a real dump of seeded data into an empty database, compares every table, signs in on
  the restored copy, and proves the two failure cases leave the database unchanged. The same drill
  runs through `tools/ci-local.sh`.

## Non-goals (part B or never)

- Any UI, API endpoint, setting or notification (part B).
- Off-host copies (part B docs).
- Changing the dump format (`-Fc` stays), the retention rule or the schedule.
- Restoring from the app's JSON export (Settings → Backup & Restore); that is `POST /api/import`
  and already transactional (#529).

## Anti-goals

- A healthcheck that can flap a working install to unhealthy for a normal schedule. The age limit
  is configurable and documented next to `BACKUP_SCHEDULE`.
- A drill that runs against, or could touch, a developer's real stack. It uses its own compose
  project and volumes, like every `ci-local` job.
- A restore that can no longer be run interactively the way DEPLOYMENT.md documents it today. The
  prompt stays; `--yes` is an addition. The only visible change besides safety: the script now
  stops and restarts the server itself.

## Constraints

- Shell scripts stay LF-only (`.gitattributes`), are bind-mounted read-only and run through `sh`
  (never chmod-ed). The backup image is `postgres:16-alpine` (busybox: `find`, `stat`, `date`).
- `restore.sh` must keep working under Git Bash on Windows (`MSYS_NO_PATHCONV=1`); `restore.ps1`
  under Windows PowerShell 5.1.
- A new CI job must join `ci-complete`'s `needs:` (`test_ci_shard_coverage.py`). `tools/ci-local`
  reads `ci.yml` as its only source of truth and keeps no job list of its own.
- Credentials are environment variables (8.0.0): the drill uses `POSTGRES_PASSWORD` the same way.
- Version bump: patch (`APP_VERSION`, `CHANGELOG.md`, `sw.js` `CACHE_NAME`). No minor, so no
  `WHATS_NEW_ENTRIES` entry.

## Approaches considered

| Approach | Trade-off | Verdict |
|---|---|---|
| **A. Separate drill script + its own CI job** (BookWheel's shape) | A new job and a few minutes of CI; the drill is reusable by `ci-local` and by hand | **Picked.** The drill wipes the database, so it can't share `test-integration`'s stack. |
| B. Extend `check-backup-service.sh` inside `test-integration` | No new job; but restoring would destroy the data the job's other tests use, and ordering would be fragile | Rejected |
| C. Restore into a second database in the same Postgres (`createdb restore_check`) | No volume wipe, faster; but it doesn't exercise `restore.sh` as users run it (it targets `myfinances`) | Rejected: the point is to test the real script |

Owner decisions (2026-12-10): two PRs (this is part A); a dump on sidecar start, on by default;
backup status in part B is visible to every signed-in user; the restore scripts stop the server
for the restore and start it again afterwards.

## Design

### 1. `restore.sh` and `restore.ps1`

Same behaviour in both; the steps in order:

1. **Arguments.** `restore.sh [--yes] <dump>`; `restore.ps1 -Path <dump> [-Yes]`. Anything else
   prints usage and exits 1.
2. **Local checks**, before any `docker` call: the file exists, is a regular file and is non-empty.
3. **Format check.** Copy the file into the `postgres` container (as today) and run
   `pg_restore -l <tmp>` there. A non-zero exit refuses the file: "not a readable pg_dump archive;
   the database was not touched". This catches wrong files and a cut-off header; it does **not**
   catch a file cut off in the data section, because the table of contents comes first. Step 5
   covers that case.
4. **Confirmation** prompt as today, skipped with `--yes`/`-Yes`. (The prompt moves after the
   checks, so a bad file is refused without asking.)
5. **Stop the server** (`docker compose stop server`), so no request blocks on the restore's
   table locks and no pooled connection outlives the old data (owner decision, 2026-12-10). A
   trap / `finally` starts it again (`docker compose start server`) on every exit path after this
   point, success or failure. If the server was not running before, it is left stopped.
6. **Restore:** `pg_restore -U myfinances -d myfinances --clean --if-exists --single-transaction
   --exit-on-error <tmp>`. `--single-transaction` already implies exit-on-error; pass both so the
   intent is plain.
7. **Outcome.** On success: "Done" (the restart hint goes, the script already restarted it). On
   failure: "Restore failed; the transaction was rolled back and the database is unchanged", plus
   `pg_restore`'s error, exit non-zero.
8. **Cleanup.** The temp file in the container is removed on every exit path (a `trap` in bash,
   `try/finally` in PowerShell). Today a failed restore leaves it behind.

To verify during the build: `--clean --if-exists` inside one transaction must not fail on objects
the dump owns (for example the `public` schema comment on Postgres 15+). The drill's happy path
proves this against a real dump; if it fails, the fix goes in the restore flags, never by dropping
`--single-transaction`.

### 2. The `backup` service

- **`BACKUP_ON_START`** (compose default `true`): `backup-entrypoint.sh` runs `docker-backup.sh`
  once before starting `crond`. On a fresh install the server may not have migrated yet, and a
  dump of an empty database would pass the healthcheck while meaning nothing. *Builder's call:* the
  entrypoint first waits (up to 10 minutes, polling every 5 s) for the `pgmigrations` table, then
  dumps anyway with a log line if it never appears. Not `depends_on: server`, so a broken server
  never stops backups of the data that is already there. A failed start-up dump is logged and does **not** stop the
  container (crond still starts; the healthcheck reports it). Only the no-argument (cron) path
  does this; `docker compose run --rm backup sh ...` is unchanged.
- **`BACKUP_MAX_AGE_HOURS`** (compose default `26`): read by the healthcheck.
- **Healthcheck script** `server/scripts/backup-healthcheck.sh` (bind-mounted read-only, run with
  `sh`). Healthy only when all of these hold:
  1. crond is running (kept from today);
  2. the newest `/backups/myfinances-*.dump` exists (the glob excludes `*.dump.partial`, and #656's
     rename-on-success means a `.dump` file is always a finished dump);
  3. it is non-empty;
  4. its modification time is less than `BACKUP_MAX_AGE_HOURS` hours ago;
  5. `pg_restore -l` reads it.
  Each failure prints one line saying which check failed (visible in `docker inspect`'s health log).
- Compose: `healthcheck.test` becomes `["CMD", "sh", "/usr/local/bin/backup-healthcheck.sh"]`;
  `start_period` 10 minutes so the start-up dump of a large database finishes first; `interval`
  stays 60 s (the checks are cheap: one `ls`, one `stat`, one `pg_restore -l`).
- The new variables go in `.env.example` (if present), DEPLOYMENT.md and `server/README.md`, with
  the rule: **a schedule less often than daily needs `BACKUP_MAX_AGE_HOURS` above its interval**
  (weekly: 170 or more).

### 3. The restore drill: `tools/backup-drill.sh`

One script, used by CI and `ci-local`. It runs against the compose project it is given (CI: the
default project on the runner; `ci-local`: the job's project via `COMPOSE_PROJECT_NAME` and
`COMPOSE_FILE`, the same mechanism `run_backup_check` uses now) and never against a hard-coded one.

*Builder's call:* the drill does **not** start the stack. The CI job uses the existing
`./.github/actions/start-stack` action (it loads the `stack-images` artifact and writes `.env`), so
`ci-local` classifies it as a stack job and starts it the same way. The `backup` service must be in
the started set (`ci-local` already adds it when a job's steps name the backup scripts). `ci-local`
stacks publish no ports, so **every HTTP call in the drill goes through a container**
(`docker compose exec -T myfinances wget ...` against `http://127.0.0.1/`), never `localhost:32900`
from the host; this works identically in CI.

1. **Stack is up** (start-stack, test user already created). Assert `backup` is healthy.
2. **Seed through the API** as that user: an account, a debt, an income, a recurring bill, a
   manual Ledger transaction, a plan-settings change. Through the API, not SQL, so the rows are
   what the app really writes.
3. **Record** the row count of every table in the `public` schema (query `pg_tables`, so a table
   added later is covered without editing the drill), plus `pgmigrations`.
4. **Dump** with the sidecar's own script (`docker compose run --rm -T backup sh
   /usr/local/bin/docker-backup.sh`), so the dump is exactly what users get nightly. Copy the
   newest dump to a temp directory on the host. Assert the backup container is healthy.
5. **Wipe:** stop `server` and `postgres`, remove and recreate the `postgres` volume, start
   `postgres` alone (an empty `myfinances` database with no tables). `restore.sh` then finds the
   server stopped and leaves it stopped; the drill starts it in step 8.
6. **Restore** with `./restore.sh --yes <dump>`.
7. **Compare** every table's row count with step 3; any difference fails and prints the table.
8. **Sign in:** start `server` on the restored database, sign in as the test user and read one
   seeded record back through the API.
9. **Negative: cut-off dump.** (`restore.sh` stops and restarts the server itself; the drill waits
   for it to be healthy again before signing in, here and in steps 8 and 10.) Record counts, truncate a copy of the dump to half its size, run
   `restore.sh --yes`; it must exit non-zero, and the counts must equal the ones just recorded and
   sign-in must still work.
10. **Negative: failure part-way.** Make a dump whose restore fails late (for example: a dump of a
    database with one extra table whose data violates a constraint the restore creates, or another
    construction that fails after `--clean` has dropped objects); `restore.sh --yes` must exit
    non-zero with counts and sign-in unchanged. This is the case that proves `--single-transaction`.
11. **Sabotage check (manual, recorded in the PR):** with `--single-transaction` removed from
    `restore.sh`, step 10 must fail.

The drill cleans up its temp files on exit. Stack teardown belongs to the caller (CI's runner is
discarded; `ci-local` already removes each job's project).

### 4. CI and `ci-local`

- New job `test-backup-restore` in `ci.yml`: `needs: build-images`, checkout,
  `./.github/actions/start-stack`, then `bash tools/backup-drill.sh`. Added to `ci-complete`'s `needs:`.
- `test-integration` keeps `tools/check-backup-service.sh` (it checks the container stays up on a
  shared stack, which the drill doesn't); the check gains one assertion: the container's health
  becomes `healthy` (it will, since `BACKUP_ON_START` dumps at start).
- `tools/ci-local`: the drill job runs on the host against its own project, like
  `run_backup_check`. Generalise that hook (`job_needs_backup` / `run_backup_check`) to recognise
  both scripts rather than adding a second copy.

### 5. Tests

*Builder's call:* `restore.ps1` is run for real before merge, on this Windows machine under Windows
PowerShell 5.1 against a scratch stack: a good dump, a cut-off dump and a non-dump file. The PR
records the result, like the sabotage check. CI runs only `restore.sh`.


- `tests/features/test_backup_service.py` (static, no Docker): the healthcheck is the script, not
  `pgrep` alone; `start_period` is at least the start-up allowance; `BACKUP_ON_START` and
  `BACKUP_MAX_AGE_HOURS` are wired; both restore scripts contain the pre-check and
  `--single-transaction`, and the confirmation comes after the checks; negative tests feed the old
  text and expect failure.
- `tests/unit/` or `server/test/`: none needed; the logic is shell, tested by the drill.
- The healthcheck script gets its own small check inside the drill (or `check-backup-service.sh`):
  healthy after a dump; unhealthy with the newest dump backdated past the limit (`touch -d`);
  unhealthy with the newest dump truncated; healthy again after a new dump.

### 6. Docs and version

- DEPLOYMENT.md "Backup and Restore": the restore is all-or-nothing, stops and restarts the server, `--yes`/`-Yes`, the
  pre-check, the two new variables and the schedule rule, the healthcheck meaning.
- `server/README.md` "Automated backups": the same, briefly.
- `docs/architecture/testing.md`: the new job and the drill.
- CHANGELOG patch entry; `APP_VERSION` and `sw.js` `CACHE_NAME` bumped together.

## Left to the builder

- How step 10's mid-restore failure is constructed, as long as it fails after objects were
  dropped and the test proves the rollback.
- Exact wording of the script messages (English only; shell scripts are not translated).
- Whether the healthcheck's checks share a helper with `check-backup-service.sh`.
- The CI job's timeout (aim under 10 minutes).
