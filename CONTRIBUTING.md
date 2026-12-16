# Contributing to MyFinances

Thanks for your interest in MyFinances! Bug reports, fixes, tests, translations and
documentation are all welcome. This guide covers how to get a working stack, how
to run the tests, and the conventions a pull request has to follow.

By taking part you agree to the [Code of Conduct](CODE_OF_CONDUCT.md).

## Before you start

- **Found a security problem?** Don't open an issue. Report it privately; see
  [SECURITY.md](SECURITY.md#vulnerability-reporting).
- **Have a question or an idea you want to discuss?** Use
  [Discussions](https://github.com/jasonkryst/MyFinances/discussions).
- **Found a bug or an accessibility barrier, or want to request a feature?**
  [Open an issue](https://github.com/jasonkryst/MyFinances/issues/new/choose) using
  one of the forms.
- **Looking for something to work on?** Issues labelled
  [`good first issue`](https://github.com/jasonkryst/MyFinances/labels/good%20first%20issue)
  are small and self-contained. Comment on the issue before starting larger work,
  so two people don't build the same thing.

## How the project is built

- The frontend is **vanilla ES modules with no build step and no framework**. (The published image
  minifies each file; you never do.)
  Every calculation runs in the browser. The only frontend dependency is Chart.js,
  loaded from a CDN.
- Since v7.0.0 the **self-hosted Node.js + PostgreSQL server (`server/`) is the
  only storage**. The app needs the Docker stack (nginx + server + Postgres);
  a plain static file server no longer works.
- [CLAUDE.md](CLAUDE.md) is the project's rulebook: commands, architecture,
  the cross-cutting rules and the merge policy. The detail behind it is in
  [docs/architecture/](docs/architecture/): [testing](docs/architecture/testing.md),
  [storage](docs/architecture/storage.md) and [features](docs/architecture/features.md).
  [AGENTS.md](AGENTS.md) has the operational notes for running the suite and
  opening PRs. They're written for AI coding agents but are just as useful to people.

## Set up a local stack

```bash
./setup.sh                 # or setup.ps1 on Windows: writes POSTGRES_PASSWORD (and optional SMTP_*) to .env
docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build   # your checkout, http://localhost:32900
```

Plain `docker compose up -d` pulls the released images that `docker-compose.yml` pins;
`docker-compose.build.yml` builds them from your checkout instead (or set
`COMPOSE_FILE=docker-compose.yml:docker-compose.build.yml` in `.env`).

To edit the frontend without rebuilding the image, use the dev override, which
bind-mounts `index.html`, `src/`, the stylesheets and the service worker:

```bash
docker compose -f docker-compose.yml -f docker-compose.build.yml -f docker-compose.dev.yml up -d --build
```

See [DEPLOYMENT.md](DEPLOYMENT.md) for every setting.

## Run the tests

To run what CI runs, on isolated stacks that never touch your own, use
`tools/ci-local.sh` (`.\tools\ci-local.ps1` on Windows): `--quick` for a fast
check, no options for every gating job including Lighthouse, `--list` to see
the jobs. It needs Docker and bash only; see
[docs/architecture/testing.md](docs/architecture/testing.md#run-ci-locally-toolsci-localsh-767).

To run one test against a stack you started yourself:

> **Warning:** the browser tests wipe all server data before every test. Never
> point them at a stack that holds real data.

**Browser tests** (pytest + Playwright, against a running stack):

```bash
pip install -r tests/requirements.txt
playwright install chromium

# Once per fresh stack: create the test user (email line, then password line)
printf '%s\n%s\n' testuser@example.com 'ci-Test-Passphrase-2026!' \
  | docker compose run --rm -T server node scripts/create-user.js

pytest tests/features/test_debts.py -v   # one file
pytest tests/ -v                         # everything (slow)
```

Run only one pytest process per stack; parallel runs share one user and wipe
each other's data.

**Unit tests** (Jest) for the pure calculation modules:

```bash
npm install
npm run test:unit
```

**Server tests** (node:test, against a throwaway Postgres):

```bash
cd server
docker compose -f docker-compose.test.yml up -d
export DATABASE_URL="postgres://myfinances_test:myfinances_test@localhost:5433/myfinances_test"
npm run migrate up && npm test
```

CI runs all of these on every pull request.

## Conventions a pull request must follow

Many of these are enforced by tests, so CI fails if one is missed.

### Code

- **Feature-module pattern.** Put logic in a module function `featureFn(app, ...)`
  and add a one-line delegating method on `DebtTrackerApp` in `src/app.js`.
- **Strict CSP.** No inline `<script>`, no `style="..."`, no `eval`. Style through
  CSS classes (`styles-csp-classes.css`) toggled with `classList`. Rules for Health, the page frame and the
  sign-in screens go in `styles.css`; rules for other pages and dialogs go in `styles-pages.css`.
- **Escape user data.** Anything user-supplied that goes into `innerHTML` passes
  through `escapeHtml()`; prefer `textContent`.
- **New persisted field.** It needs an entry in its `sanitizeX()` function in
  `src/sanitizers.js`, a database migration, and a `columns` entry in its
  `server/src/routes/*.js` route. Otherwise the server silently drops it.
- **Migrations.** Number a new migration higher than the newest one on `main`
  *when your PR merges*, and write it idempotently (`IF NOT EXISTS`).
- **No financial data in browser storage.** Only device preferences belong in
  `localStorage`.

### Text and accessibility

- **Translations.** Every user-visible string needs a key in all three locale
  files, `src/locales/{en,es,pl}.js`, with a real translation rather than an
  English copy. If you can't translate, say so in the PR and we'll help.
- **Accessible controls.** Every button needs an accessible name, and an
  `aria-label` starts with the button's visible text. Toggle buttons carry
  `aria-pressed`. Charts need a `renderChartDataTable()` fallback.
- **Dialogs and errors.** A dialog with an explanatory paragraph points
  `aria-describedby` at it. A full-screen overlay makes the rest of the page
  inert with `makeBackgroundInert()` (`src/overlayFocus.js`). It must close on
  Escape and add no history entry, because Back closes it by sending Escape
  (`closeInnermost` in `src/router.js`); a popover (menu, panel) counts too and
  claims Escape through `claimEscape`. An error about one
  field is linked to it with `markFieldInvalid()` (`src/utils.js`).
- **Contrast.** Text colours must reach 4.5:1. Use `var(--danger-text)` for
  error text, and don't dim text with `opacity`.

### Tests

- **Add positive and negative tests** for new behaviour, including what happens
  when bad input is rejected.
- **New test files must be listed in a CI shard.** A new `tests/features/` or
  `tests/ui/` file goes into a shard in `.github/workflows/ci.yml`, or it never
  runs.
- **Assert; don't skip.** Never write `if not el: pytest.skip(...)`. A missing
  control should fail the test.
- **Wait for saves.** After submitting a form, wait for the save to finish
  before acting on the result (see the `submit_*_form` helpers in
  `tests/conftest.py`).

### Versions and the changelog

Never change the version yourself. Every merge to `main` is released by
[release-please](https://github.com/googleapis/release-please): it reads the
[conventional commit](https://www.conventionalcommits.org/) titles, bumps
`APP_VERSION`, `sw.js`'s `CACHE_NAME` and the image tags in `docker-compose.yml`,
writes `CHANGELOG.md`, publishes the images and merges its own release PR.

- Start each commit title with its type: `feat:` (a minor release), `fix:` or `perf:`
  (a patch), `feat!:` or a `BREAKING CHANGE:` footer (a major); `docs:`, `test:`,
  `chore:`, `ci:` and `refactor:` release nothing. The titles become the release notes.
- A `feat:` PR adds its What's New entry (`WHATS_NEW_ENTRIES` in `src/whatsNew.js`) under
  the next minor version.

## Pull requests

1. Fork the repository, and branch from the latest `main`.
2. Keep each PR focused on one change. Reference the issue it closes
   (`Closes #123`).
3. Fill in the pull request template, including how you tested it.
4. Make sure CI is green. `main` is protected: every change goes through a PR and
   must pass the required checks before it can merge.
5. The maintainer reviews and merges. If changes are requested, push more
   commits to the same branch.

Thank you for helping make MyFinances better!
