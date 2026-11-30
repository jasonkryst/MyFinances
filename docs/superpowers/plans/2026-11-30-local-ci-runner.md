# Local CI Runner Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One command (`tools/ci-local.sh`, with a PowerShell wrapper) runs the repo's gating CI jobs in containers on an isolated stack and prints a pass/fail table, with the workflow `ci.yml` as the only source of truth.

**Architecture:** A Node parser reads `.github/workflows/ci.yml` into a job catalogue (jobs, needs, steps, environment, versions). A bash runner turns each job into container runs: a per-run image build, a generated compose override (no published ports, unique project, container names reset), a Playwright-python container on the stack's network for browser jobs, Node containers for unit/server jobs, and a Chrome container sharing nginx's network namespace for Lighthouse. Guard tests keep the parser and the workflow in step.

**Tech Stack:** Bash, Node (parser, `js-yaml`), Docker Compose v2, Jest (`tests/unit`), pytest (existing guard shards).

**Spec:** `docs/superpowers/specs/2026-11-30-local-ci-runner-design.md` (its "Calls made after the builder check" section and the Lighthouse decision are binding).

## Global Constraints

- `ci.yml` is not modified. The runner never keeps its own copy of a shard list, a `python-version`/`node-version`, the LHCI version or the exported `TEST_*` variables: it reads them from the workflow and the two composite actions.
- Host needs only Docker and a shell: bash (Git for Windows on Windows). No Docker-in-Docker, no PowerShell port, no host ports published, no host Node/Python.
- Never touch a running `myfinances` stack, container, volume or image: every run uses a run-scoped compose project, network, volume and image tags; teardown on exit and on interrupt (unless `--keep`).
- Never report green when a job was skipped or could not run: the summary lists every job with PASS, PASS (BORDERLINE), FAIL, SKIPPED (reason) or CANNOT RUN (reason); the exit code is non-zero for any FAIL or CANNOT RUN of a selected gating job.
- Same environment as CI: `JOBS_ENABLED=false`, `API_RATE_LIMIT_PER_MINUTE` raised as in `start-stack`, `POSTGRES_PASSWORD` generated, the test user `testuser@example.com` / `ci-Test-Passphrase-2026!`, the `TEST_*`/`POSTGRES_TEST_*` variables `start-stack` exports.
- Lighthouse is part of the default run and `--all` (it gates `ci-complete`); `--quick` excludes it; mutation only with `--with-mutation`. Lighthouse runs alone and last.
- Files copied into containers come from `git ls-files -co --exclude-standard`, normalised to LF; shell scripts in containers must be LF.
- New JS under `tools/` follows the repo's no-build ES-module style; no new runtime dependency except `js-yaml` as a pinned devDependency. Test files go in `tests/unit/` (Jest, runs in `test-unit`) or an existing pytest shard; any new `tests/features|ui` file must be added to a shard in `ci.yml` (not needed if none is added).
- Versioning: tooling-only change: PATCH bump (8.10.2) with a CHANGELOG entry and the same version in `sw.js` `CACHE_NAME` (the repo's guards require it on any `APP_VERSION` bump); no What's New entry.
- Strings printed by the runner are English only (developer tooling, not app UI).

## Review Focus

1. A job the parser cannot fully understand (a new step kind in `ci.yml`): must be reported CANNOT RUN, never skipped silently and never run partially. (Task 1, 2)
2. Windows: paths with spaces and drive letters, CRLF in copied scripts, `MSYS_NO_PATHCONV`, Docker Desktop volume behaviour. (Tasks 3, 4, 9)
3. Interrupt and failure cleanup: Ctrl-C, a failed `build`, a container that never becomes healthy must not leave projects, networks, volumes or images behind. (Tasks 3, 5)
4. Two runs at once and a running developer stack: names/networks never collide, nothing on the host port 32900 is used. (Tasks 4, 5)
5. Lighthouse results are CPU-sensitive: exclusive scheduling, borderline retry only for a near-threshold performance failure, never masking a real failure (accessibility, SEO, best-practices, verify step). (Task 7)

---

### Task 1: Workflow parser and job catalogue

**Files:**
- Create: `tools/ci-local/parseWorkflow.mjs`, `tests/unit/ciLocalParser.test.js`, `tests/unit/fixtures/ci-local/*.yml` (small fixture workflows)
- Modify: `package.json`, `package-lock.json` (add `js-yaml` as a pinned devDependency)

**Interfaces (produces):**
- `parseWorkflow(yamlText: string): Catalogue` where `Catalogue = { jobs: Record<string, Job>, ciCompleteNeeds: string[] }` and `Job = { name, needs: string[], env: Record<string,string>, services: object|null, workingDirectory: string|null, timeoutMinutes: number, steps: Step[] }`
- `Step` is one of `{kind:'checkout'}`, `{kind:'setup-python', version}`, `{kind:'setup-node', version}`, `{kind:'cache'}`, `{kind:'composite', action:'start-stack'|'install-playwright'}`, `{kind:'setup-chrome', channel}`, `{kind:'artifact'}`, `{kind:'run', name, script, workingDirectory, env, condition}`, `{kind:'unknown', raw}`
- `selectJobs(catalogue, {names, quick, withMutation}): string[]` (exact name or prefix; `quick` per the spec; `test-unit` never matches `mutation-testing`)
- `cliMain(argv)`: `node tools/ci-local/parseWorkflow.mjs <ci.yml> --list | --job-json <name> | --select ...` printing JSON for the bash runner.

- [ ] Write failing Jest tests: fixture with checkout + setup-python 3.14 + pytest `run` step parsed to the exact `Step[]`; `./.github/actions/start-stack` and `install-playwright` recognised; an unrecognised `uses:` yields `{kind:'unknown'}`; `needs` as string or list; job-level `env`, `services`, `defaults.run.working-directory` captured; comments in `run:` kept intact; `selectJobs` prefix and exact matching; the real `.github/workflows/ci.yml` parses with zero `unknown` steps and every `ci-complete` `needs` entry exists as a job.
- [ ] Run them (`npx jest tests/unit/ciLocalParser.test.js` via the Docker recipe in `docs/architecture/testing.md`); expect FAIL.
- [ ] Implement with `js-yaml`'s safe loader; the `uses:` matching table is a single data structure (not scattered conditionals). Run; expect PASS. Commit.

### Task 2: Guard tests that tie the runner to the workflow

**Files:** Create `tests/unit/ciLocalGuard.test.js`; modify `tools/ci-local/parseWorkflow.mjs` only to export helpers.

**Interfaces (consumes):** Task 1 `parseWorkflow`, `selectJobs`. **Produces:** `CI_ONLY` (documented set of job names the runner reports CANNOT RUN: initially empty) and `NOT_GATING` (`['mutation-testing']`, mirrors `tests/features/test_ci_shard_coverage.py`) exported from `tools/ci-local/catalogue.mjs` (create).

- [ ] Tests: every job in `ci.yml` is runnable by the runner's catalogue or listed in `CI_ONLY`; `ciCompleteNeeds` minus `NOT_GATING` equals the gating jobs the runner lists by default; the env vars `start-stack` exports in its "Export test environment" step (parsed from `.github/actions/start-stack/action.yml`) equal the set the runner sets (`tools/ci-local/env.mjs`, create with `testEnvironment(baseUrl): Record<string,string>`); the shard test files named in `ci.yml` equal what `--list` reports for each shard (no second copy).
- [ ] RED, implement `catalogue.mjs` and `env.mjs` (reading the composite action for the variable names, not hardcoding them), GREEN. Commit.

### Task 3: Runner skeleton, `--list`, `--dry-run`, summary, cleanup

**Files:** Create `tools/ci-local.sh`, `tools/ci-local/lib.sh`, `tests/unit/ciLocalCli.test.js`.

**Interfaces:** `ci-local.sh [--list] [--all|--quick] [--job NAME]... [--jobs N] [--with-mutation] [--keep] [--logs DIR] [--dry-run]`. `--dry-run` prints, per selected job, the ordered docker commands it WOULD run (no Docker needed): this is the testable seam. Exit code 0 only when every selected gating job PASSED. The summary is a table: job, result, seconds, log path. Cleanup: a `trap` on EXIT/INT/TERM runs `cleanup_run` (compose `down -v` for each project, remove run network/volume/image tags), skipped with `--keep`.

- [ ] Tests (Jest spawning `bash tools/ci-local.sh ...` with `--dry-run`, skipped by nothing: bash is present in CI): `--list` prints every job and its shard files; `--job test-unit --dry-run` prints the Node container commands and no compose commands; `--job test-features-k --dry-run` shows the stack project name containing the run id and no `-p`/`ports:` host mapping; an unknown job name exits 2 with a message; `--quick` selects exactly the spec's set; selecting a CI_ONLY job reports CANNOT RUN and a non-zero exit; unknown flag exits 2.
- [ ] RED, implement (bash `set -euo pipefail`, run id `date +%s`-based with randomness, all state under `.ci-local/<run>/`, which is git-ignored: add to `.gitignore`), GREEN. Commit.

### Task 4: Images, repo copy volume, generated compose override

**Files:** Create `tools/ci-local/genOverride.mjs`, `tests/unit/ciLocalOverride.test.js`; extend `tools/ci-local/lib.sh` (`build_images`, `make_repo_volume`).

**Interfaces:** `genOverride({runId, project, withMailpit}): string` returns compose YAML that: resets every `container_name` (`!reset null`), sets `image:` to `ci-local-<runId>-web` / `-server`, replaces `ports` with `!reset []` for `myfinances`, sets the server environment (`JOBS_ENABLED`, `API_RATE_LIMIT_PER_MINUTE`, `POSTGRES_PASSWORD`), and (with mailpit) adds the mailpit service config with its container name reset. `make_repo_volume`: creates a run-scoped volume and fills it from `git ls-files -co --exclude-standard` with LF-normalised copies (tar piped into a helper container; no bind mount of the host path).

- [ ] Jest: the override for a run contains no `ports` entry with a host port, no `container_name`, unique image tags per run id; two different run ids give disjoint names; mailpit variant adds the service.
- [ ] RED/GREEN. Add a bash step that `docker compose -f docker-compose.yml -f <override> config` validates the generated file (run only when Docker is available: guarded by `docker info`; part of the hand-run checks, not CI). Commit.

### Task 5: Stack jobs (features, ui, integration, postgres)

**Files:** Modify `tools/ci-local/lib.sh` (`run_stack_job`), `tests/integration/test_smoke.py` (read `TEST_BASE_URL`), `tests/postgres/test_postgres_notifications.py` (read `MAILPIT_URL`, default `http://localhost:8025`), generate `ci-local-python` image recipe in `tools/ci-local/images/python.Dockerfile` (python version from the workflow: build arg).

**Interfaces:** `run_stack_job NAME` brings up the project's `postgres`, `server`, `myfinances`, `backup` (+ mailpit for `test-postgres`), waits for `server` healthy and nginx answering, creates the test user (`create-user.js` through `compose run --rm -T server`), then runs each of the job's `run:` steps inside a `ci-local-python` container on the project network with `TEST_BASE_URL=http://myfinances/`, `POSTGRES_TEST_BASE_URL=http://myfinances`, `MAILPIT_URL=http://mailpit:8025`, the repo volume mounted, and `testEnvironment()` variables. The `ci-local-python` image is `python:<version>-slim` + `tests/requirements.txt` + `playwright install --with-deps chromium`, tagged by the hash of requirements.txt and cached. `test-integration` also runs `bash tools/check-backup-service.sh` with `BACKUP_CONTAINER` set to the run's backup container. Always teardown the project afterwards (success or failure).

- [ ] Python/pytest edits first with tests: `test_smoke.py` honours `TEST_BASE_URL` (default unchanged); the mailpit test honours `MAILPIT_URL`; the existing guard shards still pass (`tests/features/test_ci_shard_coverage.py`).
- [ ] `--dry-run` tests (extend `ciLocalCli.test.js`): the commands for a feature shard include the `ci-local-python` container with the exact pytest command from the workflow, the network, `TEST_BASE_URL`, no host ports; `test-postgres` adds the mailpit service and `MAILPIT_URL`; `test-integration` adds the backup check.
- [ ] Implement; hand-run one cheap shard on this machine (record the command and result in the PR). Commit.

### Task 6: Node jobs and docker-build

**Files:** Modify `tools/ci-local/lib.sh` (`run_node_job`, `run_docker_build_job`), `tools/ci-local/images/node.Dockerfile` if needed.

**Interfaces:** `test-unit`: a `node:<version>` container with the repo volume, `npm ci`, the workflow's steps (including the "fail on leaked handles" script). `test-server`: a Postgres service container (image and env from the job's `services:`) on a run network, `DATABASE_URL` pointing at its service name, working directory `server`, `npm ci`, `npm run migrate up`, `npm test`, and the migration-order check against `origin/<base>` computed locally (the step is `if: pull_request`: the runner runs it when the base ref exists locally, else reports SKIPPED (no base ref)). `docker-build`: `docker build -t ci-local-<run>-img .` then `bash tools/check-csp-ga.sh <that tag>`; removes the image after. `mutation-testing-pr` only with `--with-mutation` (Node container, the workflow's commands, `--incremental`).

- [ ] Dry-run tests for each job's command list; unit tests for the "skipped because the step's `if:` does not hold locally" rule (events other than `pull_request` are treated as `pull_request` for the runner, documented).
- [ ] Implement; hand-run `test-unit` and `test-server` and record results. Commit.

### Task 7: Lighthouse (part of the default run)

**Files:** Create `tools/ci-local/images/lighthouse.Dockerfile`; modify `lib.sh` (`run_lighthouse_job`).

**Interfaces:** Image: the workflow's Node image + Google Chrome stable (apt repo) + `@lhci/cli` at the version parsed from the workflow's `npx --yes @lhci/cli@<v>` step. The job: stack up (as Task 5), then a container started with `--network container:<nginx container>` that runs a relay (`socat TCP-LISTEN:32900,fork,reuseaddr TCP:127.0.0.1:80`) and the workflow's steps unchanged (`node tools/lighthouseAuth.mjs setup ...`, `npx @lhci/cli ... autorun --config=lighthouserc.auth.json`, `... verify .lighthouseci`) with `CHROME_PATH` set. Result classification `classifyLighthouse(lhciOutput): {status:'pass'|'fail'|'borderline-candidate'}` (pure, in `tools/ci-local/lighthouse.mjs`): borderline-candidate only when the sole failing assertions are `categories:performance` and the found score is within 0.05 below `minScore`; any other failure is `fail`. On borderline-candidate the runner retries the whole LHCI run once: pass then reports PASS (BORDERLINE), fail then FAIL. Scheduling: the scheduler (Task 8) runs this job alone and last; the runner warns when Docker reports fewer than 4 CPUs.

- [ ] Jest for `classifyLighthouse` with real LHCI output samples (the failure text seen in CI: `categories.performance failure for minScore assertion ... expected: >=0.8 found: 0.78` is borderline; accessibility 0.7 is fail; performance 0.6 is fail; a verify-step failure is fail; clean output is pass), and a dry-run test asserting the netns/relay command shape and that no host port is published.
- [ ] Implement; hand-run Lighthouse on this machine and record the scores. Commit.

### Task 8: Scheduler, `--quick`, `--jobs`, summary polish

**Files:** Modify `tools/ci-local.sh`, `lib.sh`; extend `tests/unit/ciLocalCli.test.js`.

**Interfaces:** Jobs run with at most `--jobs N` (default 2) stack jobs in parallel; `build-images` runs first once; Node-only jobs may overlap with stack jobs; `lighthouse` always runs last and alone; a failed build aborts dependent jobs with CANNOT RUN (build failed). Summary table sorted by job order in `ci.yml`, with total wall time. `--quick` per the spec.

- [ ] Dry-run tests of the schedule (ordering and exclusivity are asserted from the printed plan); a unit test that two simulated parallel stack jobs get different project names. Implement; commit.

### Task 9: PowerShell wrapper and Windows hand-verification

**Files:** Create `tools/ci-local.ps1`; modify `tests/unit/ciLocalCli.test.js` for a static check of the wrapper (it contains no `Invoke-Expression`, resolves Git Bash from `$env:ProgramFiles`/`PATH`, forwards arguments quoted).

**Behaviour:** finds `bash.exe` (Git for Windows), converts the script path, sets `MSYS_NO_PATHCONV=1`, runs `tools/ci-local.sh @args`, propagates the exit code; prints install guidance if bash is missing.

- [ ] Static tests; implement; hand-run from PowerShell on this machine (`--list`, `--quick`, one Playwright shard, Lighthouse) and record the output in the PR. Commit.

### Task 10: Docs, version, final hand-run

**Files:** `AGENTS.md`, `docs/architecture/testing.md`, `CONTRIBUTING.md`, `CLAUDE.md` (one line in Commands), `docs/architecture/features.md` if it lists tooling, `CHANGELOG.md`, `src/utils.js` (`APP_VERSION` 8.10.2), `sw.js` (`CACHE_NAME`).

- [ ] Write a "Run CI locally" section replacing the scattered recipes (keep the old recipes as an appendix titled "What the runner automates"); changelog entry 8.10.2 (Added: local CI runner; Changed: two tests read env vars); run `test_versioning.py`, `test_community_files.py`, `test_pwa.py`, the new Jest tests and the full Jest suite; one full default run of the runner on this machine (all gating jobs including Lighthouse) with the summary table pasted in the PR description. Commit.

---

## Self-review notes

- Spec coverage: parser and no-drift (1, 2), CLI/summary/cleanup (3), isolation and override (4), stack jobs with env parity and the two test edits (5), Node jobs, docker-build, mutation flag (6), Lighthouse incl. netns relay, exclusivity and borderline rule (7), scheduling and `--quick` (8), Windows wrapper (9), docs and version (10).
- Type consistency: `parseWorkflow`, `selectJobs`, `testEnvironment`, `genOverride`, `classifyLighthouse`, `CI_ONLY`, `NOT_GATING` are each defined once and consumed by name.
- Risk to watch: the generated override relies on Compose's `!reset` tag (Compose v2.24+): the runner checks the Compose version up front and fails with a clear message otherwise.
