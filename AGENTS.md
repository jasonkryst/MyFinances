# AGENTS.md

Operational notes for automated agents (CI bots, Claude Code, Copilot and others) running tasks in this repo.

**Read with:** [`CLAUDE.md`](CLAUDE.md), the project's rulebook for any agent (commands, architecture, cross-cutting rules, security constraints, merge policy). It points to the detailed references in [`docs/architecture/`](docs/architecture/): [testing](docs/architecture/testing.md), [storage](docs/architecture/storage.md) and [features](docs/architecture/features.md). Where this file and CLAUDE.md disagree, CLAUDE.md wins; fix the drift in the same PR.

## Running all of CI locally

`tools/ci-local.sh` (`.\tools\ci-local.ps1` on Windows) runs the jobs of `.github/workflows/ci.yml` in containers, each on its own isolated stack with no published ports, and removes everything it created on exit: `--list`, `--quick`, `--job NAME`, `--dry-run`, `--keep`. The mutation jobs run in CI only. Lighthouse is part of the default run. It never touches your running stack, so prefer it over hand-built stacks before opening a pull request. Details and known local differences: [`docs/architecture/testing.md`](docs/architecture/testing.md#run-ci-locally-toolsci-localsh-767).

## Running the Playwright test suite locally

(The runner above does this per job; use the recipe below to debug one test against your own stack.)

Since 7.0.0 the app has no browser-only mode, so every Playwright test runs against a real stack (nginx + Node API + PostgreSQL). A static file server is not enough.

```powershell
# Start the stack from this checkout (first time: .\setup.ps1 or ./setup.sh creates `.env` with the generated credentials).
# Plain `docker compose up -d` runs the pinned release images, not your branch.
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build

# Credentials of the stack's single user (these are the harness defaults).
# No user yet? Create it the way CI does (bash / Git Bash):
#   printf '%s\n%s\n' testuser@example.com 'ci-Test-Passphrase-2026!' | docker compose run --rm -T server node scripts/create-user.js
# (The harness can also register it, but only with TEST_ALLOW_REGISTER=1 and ALLOW_SETUP=true on the server.)
$env:TEST_EMAIL = "testuser@example.com"
$env:TEST_PASSWORD = "ci-Test-Passphrase-2026!"
# Optional: another URL (default http://localhost:32900/)
$env:TEST_BASE_URL = "http://localhost:32900/"

pytest tests/ -v
```

- **The tests wipe the server's data.** `app_page` empties the server over HTTP before every test. Never point them at a stack that holds real data.
- **One pytest process per stack.** All tests share one user; a lock file makes a second process exit at once.
- **Several stacks side by side.** Run each with its own compose project name (`docker compose -p <name> ...`) and an override that gives its containers unique names and a different host port; never run `docker compose` against another project's containers.
- **Login fails loudly.** If the server has a user and `TEST_EMAIL`/`TEST_PASSWORD` don't match, the run aborts without changing anything. `POSTGRES_TEST_EMAIL`/`POSTGRES_TEST_PASSWORD` are accepted as fallbacks.
- **Session cache.** The harness caches the session cookies in a temp file across pytest processes and logs in again on a 401.
- **Seeding.** Use `seed_state(page, state)` (JSON-export shape, imported through `replaceForPostgres`), and `wait_for_api(page, path, check)` before a reload that must see a fire-and-forget save. Date-dependent tests pin the browser clock with `pin_clock(page, iso)`.
- **Service worker.** It can serve JS modules past `page.route`; tests that intercept module or API requests use the `app_page_no_sw` fixture.
- **Guards.** New test files must be added to a CI shard; no element-missing skips, no new fixed `wait_for_timeout` sleeps, no bare `text=` locators in the guarded files. See CLAUDE.md, "Tests".
- **Frontend edits** show up on refresh with `docker compose -f docker-compose.yml -f docker-compose.build.yml -f docker-compose.dev.yml up -d --build`; without it, rebuild the `myfinances` image.

## Branches, pull requests and merging (issue #380)

`main` is protected by rulesets; see [SECURITY.md](SECURITY.md#repository--ci-governance).

- **Never push to `main` directly.** Work on a branch and open a pull request; direct pushes are rejected.
- **CI runs only on PRs.** The push to `main` runs only `mutation-testing` (#868). Open a **draft** PR to get CI, then mark it ready once it is green.
- **Branches must be up to date to merge.** After any merge, every other open PR needs an update from `main` and a fresh green run. Stack PRs that add a migration instead of opening them in parallel. PRs never bump the version: every merge releases through release-please's self-merging release PR (CLAUDE.md, Versioning), so write commit titles as release notes (`feat:`, `fix:`).
- **Never use the branch-protection override to merge a PR with a failing or missing required check.** Fix it, or leave it unmerged and report it. Commits land under the owner's identity, so this rule binds agents too.
- **Adding a job to `.github/workflows/ci.yml`?** Add it to `ci-complete`'s `needs:` list as well, or `tests/features/test_ci_shard_coverage.py` fails. The ruleset requires only `ci-complete`, so an unlisted job could fail without blocking a merge. Give it `if: github.event_name == 'pull_request'` too, or the same test fails (#868).
- The owner reviews and merges PRs. Agents merge only when the owner explicitly asks, and then only through the normal merge with every required check green.
