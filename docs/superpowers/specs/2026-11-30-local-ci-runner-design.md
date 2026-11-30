# Local CI runner: design

Status: draft for approval. Issue #767. Nothing is built.

## Intent

A developer (or an agent) should be able to prove a branch is green on their own machine, with the same checks as `.github/workflows/ci.yml`, before opening a pull request. Today CI only runs on a PR or a push to `main`, a full run takes 15 to 20 minutes, and running it by hand means several fragile recipes (Jest and server tests in throwaway containers, pytest in a venv, an isolated compose stack with a port override, per-run environment variables) that fail in different ways on Windows.

## Goals

1. One command runs the CI jobs in containers and prints a pass/fail table.
2. The workflow stays the source of truth: the runner reads `ci.yml`, so a changed shard list or command is picked up with no second copy to maintain.
3. Fully containerized: the host needs only Docker and a shell (bash, or PowerShell through a thin wrapper). Node, Python, Playwright browsers and Postgres all come from images.
4. Isolated by default: every run and every job gets its own compose project, network and volumes, and publishes no host ports, so it never touches a running `myfinances` stack and jobs can run in parallel.
5. Same environment as CI (`JOBS_ENABLED=false`, `API_RATE_LIMIT_PER_MINUTE` raised, the test user, `TEST_*` variables) so results match.
6. Works on Windows (Docker Desktop, Git Bash and PowerShell), Linux and macOS, with no host path-mangling and LF scripts inside containers.
7. Selectable: everything, one job, a shard family, or `--quick`; `--list` shows what exists.

## Non-goals

- Reproducing GitHub's runner image, caching, artifacts or the required-check ruleset. This is a pre-flight, not a replacement for CI.
- CodeQL, Trivy and dependency-review stay CI-only (an optional flag may run Trivy through its image later).
- Changing `ci.yml` (no shared manifest in this change).
- Running the mutation job by default (slow: opt-in flag `--with-mutation`). Lighthouse is NOT optional: it is a gating job in `ci-complete`, so it is part of the default run and of `--all`.

## Anti-goals

- Never touch the developer's running stack, ports, containers or data.
- Never report green when a job was skipped or could not run: the summary names every skipped job and why.
- No drift: a local-only list of shards that CI does not have, or the reverse.

## Constraints

- `ci.yml` jobs spell their commands inline (about 11 feature shards, 4 UI shards, plus server, Jest, Postgres, integration, mutation, docker-build, lighthouse). The two composite actions (`start-stack`, `install-playwright`) carry the stack and browser setup.
- Tests reach the stack through `TEST_BASE_URL` (default `http://localhost:32900/`), so a container on the project's network can use `http://myfinances/` with no published port. `tools/check-backup-service.sh` and `tools/check-csp-ga.sh` take container names or images as arguments or environment.
- One pytest process per stack (the harness lock), `pytest.ini` 120 s per-test timeout, shards budgeted to about 360 s.
- `act` is installed on the owner's machine but was rejected as the engine (fidelity with composite actions, artifacts and the fixed port is uncertain). It is not a dependency.

## Approach (chosen by the owner)

**An own runner that reads `ci.yml`.** Alternatives considered: running the workflow with `act` (zero drift but uncertain on this repo's actions, port 32900 and Windows Docker Desktop) and moving the shard lists to a shared manifest that CI also reads (cleanest, but changes CI itself, the riskier change). The owner picked the own runner. A guard test keeps the parser in step with the workflow.

## Design

### Entry points
`tools/ci-local.sh` (bash) and `tools/ci-local.ps1` (PowerShell, calls the same logic through Docker so Windows users need no bash). Options: `--list`, `--job <name>` (repeatable, accepts a family such as `test-features`), `--quick` (Jest, static guards, one feature shard, server tests), `--all`, `--jobs N` (parallelism, default 2), `--keep` (leave containers for debugging), `--logs DIR` (default `.ci-local/<timestamp>/`, git-ignored). A summary table at the end lists every job, its result, duration and log path, and the exit code is non-zero if anything failed or could not run.

### Reading the workflow
A small parser in a throwaway container (`python:3.14-slim` with PyYAML, or a Node image with a YAML library: the builder picks one) reads `.github/workflows/ci.yml` and emits a job list as JSON: job name, `needs`, the ordered `run:` commands and the environment the steps set, with the composite-action steps recognised by name (`./.github/actions/start-stack`, `./.github/actions/install-playwright`, `actions/setup-python`, `actions/setup-node`, `actions/checkout` and `upload/download-artifact`, which the runner replaces with its own equivalent). Any step the parser does not recognise is reported as "cannot run locally" in the summary, never silently skipped.

### Running a job
- **Build once:** the images CI builds in `build-images` are built once per run with `docker compose build` under a run-scoped project name and tag (`ci-local-<id>-web`, `-server`) and reused by every job that `needs: build-images`.
- **Stack jobs** (feature, UI, integration, postgres shards, lighthouse): bring up `postgres`, `server`, `myfinances` and `backup` from the repo's compose file with an override (generated by the runner into the run directory) that sets unique container names, publishes **no** ports, and sets `JOBS_ENABLED=false`, a high `API_RATE_LIMIT_PER_MINUTE` and a generated `POSTGRES_PASSWORD`. Create the test user as `start-stack` does. Then run the job's pytest command in a Playwright image container (`mcr.microsoft.com/playwright/python`, version matched to `tests/requirements.txt`) attached to the stack's network with `TEST_BASE_URL=http://myfinances/`, the repo mounted read-only plus a writable temp, and the same `TEST_*` variables CI exports.
- **Node jobs** (unit, server, mutation): a `node` image container with the repo copied in (not bind-mounted, so Windows file-system quirks and CRLF are avoided: files are normalised to LF on copy), `npm ci`, then the job's commands; the server job gets a Postgres service container on the project network and the `DATABASE_URL` CI uses.
- **docker-build** runs `docker build` and `tools/check-csp-ga.sh` against the image; **test-integration** also runs `tools/check-backup-service.sh` with the run's backup container name.
- Teardown on exit and on interrupt: `docker compose -p <project> down -v` for every project the run created, the run network and the tagged images (unless `--keep`).

### Staying in step with CI
`tests/features/test_ci_local_runner.py` (static, in the existing guard shard) runs the parser against the real `ci.yml` and fails if a job has a step the runner can neither run nor explicitly mark as CI-only, if a job listed in `ci-complete`'s `needs` is missing from the runner's catalogue, or if the shard files in `ci.yml` differ from what `--list` reports. The runner never keeps its own copy of a shard list.

### Known local gaps (documented, handled)
`tests/unit/refreshPolicy.test.js` fails on CRLF checkouts (the copy normalises to LF, so it should pass in the container); the Playwright suite is flaky under load (the runner limits parallelism and offers `--jobs 1`); the CI runner reserves port 32900 (not needed here, no published ports); each Playwright job needs about 2 GB of RAM (documented, with a warning when Docker has less).

### Documentation
`AGENTS.md`, `docs/architecture/testing.md` and `CONTRIBUTING.md` get a "Run CI locally" section replacing the scattered recipes (the recipes stay as the "what it automates" appendix). `CLAUDE.md` gets one line in Commands.

## Testing the runner itself
Parser unit tests (Jest or pytest, whichever the repo's tooling already runs in CI without new dependencies: the builder decides, preferring pytest in the static guard shard); a smoke test of the whole runner on the cheapest job (`--job test-unit`) in CI's `docker-build` job is **not** added (too heavy); instead the runner is exercised by hand on Windows (this machine) for `--list`, `--quick` and one Playwright shard, and the results go in the PR description.

## Left to the builder
The exact parsing language (Python or Node), image tags and pinning, the log layout, the parallelism scheduler, the PowerShell wrapper's details, the table format, and how to detect Docker's memory.

## Open items (not blocking)
Whether to also run Trivy locally through its image later; whether `--quick` should include one UI shard.

## Calls made after the builder check (the owner can overrule any of them)

1. **Hardcoded localhost URLs.** `tests/integration/test_smoke.py` hardcodes `http://localhost:32900/` and `tests/postgres/test_postgres_notifications.py` hardcodes mailpit at `localhost:8025`. Both are changed to read `TEST_BASE_URL` / a new `MAILPIT_URL` environment variable with the same defaults (CI is unaffected), so the "no published ports" goal holds for every job. The postgres job also needs the mailpit override (`docker-compose.mailpit.yml`), which the runner adds to its generated override and reaches by service name; `POSTGRES_TEST_BASE_URL` is set alongside `TEST_BASE_URL`.
2. **What may change.** Only `ci.yml` is off limits. Tests, `tools/*.sh`, the guard tests and docs may change. The compose files do not need to change: the runner's generated override handles names. The `start-stack` action's bash (port reservation, socket waits, retries) exists to survive a shared runner and a fixed port, which an isolated, port-less stack does not need; the runner keeps its own small equivalent (bring the stack up, wait for health, create the test user, export the `TEST_*` variables). A guard test parses the action's "Export test environment" step and fails if the variables CI exports differ from what the runner sets.
3. **Fixed `container_name`s.** The generated override resets every `container_name` (`container_name: !reset null`) so Compose names containers from the project, and leaves service names (`myfinances`, `server`, `postgres`, `backup`) alone, because nginx proxies to `http://server:4000` and tests reach `http://myfinances/` by service name on the project network.
4. **Images.** Compose services reference `image:` names (`myfinances:latest`, `myfinances-server:latest`). The runner builds once per run and the override retags them per run (`ci-local-<id>-web` / `-server`) so the developer's own images are never overwritten; every job's project reuses those tags.
5. **Repo copy.** Playwright and Node jobs run against a per-run copy of the working tree made from `git ls-files -co --exclude-standard` (tracked plus untracked, not ignored: no `node_modules`, no `.git`), normalised to LF, written once into a run-scoped volume and mounted read-write into each job's container (pytest needs a writable tree for caches). Not a bind mount of the host path.
6. **`--quick`** = Jest (`test-unit`), `test-server`, the feature shard whose pytest command includes `test_ci_shard_coverage.py` (found by parsing, currently shard K, the static-guards shard) and the shortest other feature shard. `--job` matches an exact job name or a prefix (`--job test-features` runs every shard; `test-unit` does not match `mutation-testing`).
7. **Versions.** The runner reads `python-version` and `node-version` from the `with:` blocks in `ci.yml`. Playwright jobs use a locally built, hash-cached image: `python:<version>-slim` plus `tests/requirements.txt` plus `playwright install --with-deps chromium`, exactly what CI's two steps do (not the official Playwright image, whose bundled browser version may differ).
8. **Lighthouse is part of the default run (owner decision).** It is in `ci-complete`'s `needs:`, so the runner treats it like every other gating job (the default run and `--all` include it; `--quick` leaves it out because it takes a few minutes; `--job lighthouse` selects it).
   - **Chrome:** a locally built, hash-cached image: the Node image for the version in `ci.yml` plus Google Chrome stable from Google's apt repository (what `browser-actions/setup-chrome` with `chrome-version: stable` provides) plus the LHCI CLI at the version `ci.yml` pins (`@lhci/cli@0.15.1`, read from the workflow, not copied). `CHROME_PATH` is set as in CI.
   - **URL:** `lighthouserc.json` hardcodes `http://localhost:32900/` and its assertion matrix matches that string. The runner does not edit the config: the Lighthouse container joins the nginx container's network namespace (`--network container:<nginx>`) and runs a small relay so `localhost:32900` reaches nginx's port 80, so the config, `tools/lighthouseAuth.mjs setup` and `verify` run unchanged, exactly as in CI.
   - **Score variance:** the same config and thresholds and the same three runs and median as CI. Lighthouse runs alone and last (never in parallel with other jobs: CPU load skews the performance score) and the runner warns if Docker has fewer than 4 CPUs available. If the only failing assertion is the performance score and it is within 0.05 of its threshold, the runner retries once and, if it then passes, reports the job as PASSED (BORDERLINE) in the summary; a repeat failure is a FAIL. Anything else failing is a FAIL immediately.
   - **Mutation:** `--with-mutation` runs the `mutation-testing-pr` commands in a Node image. The `ci-complete` guard compares `needs:` with the runner's catalogue, with a documented excluded set (mutation-testing, which is not in `needs`) mirroring `NOT_GATING` in `test_ci_shard_coverage.py`.
9. **PowerShell wrapper.** On Windows the runner needs bash (Git for Windows, already needed by the repo's `setup.sh` flow). `tools/ci-local.ps1` finds Git Bash, converts paths and runs `tools/ci-local.sh`, and prints install guidance if bash is missing. No PowerShell port and no Docker-in-Docker; the orchestration runs on the host with Docker.
