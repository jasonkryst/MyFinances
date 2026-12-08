# Posted transactions stage 4: opt-in auto-post Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline) or superpowers:subagent-driven-development. Steps use checkbox syntax.

**Goal:** An opt-in setting `autoPostClosedMonths` and a server job that posts the unposted occurrences of one closed month with `autoPosted = true`, plus an "auto-posted" marker with a Confirm action in the Ledger. Closes the stage 4 scope of #813.

**Architecture:** A pure builder (`src/postedAutoPost.js`) projects the target month with the same code the browser uses and builds rows through `postedRecordFromTx` (the converter's row builder). A new job (`posted-auto-post`) loads each opted-in user's state, runs the builder and inserts through the posted route's `insertRecord`, one savepoint per row. The Ledger gets a marker and a one-click Confirm that PATCHes `autoPosted: false`.

**Tech Stack:** vanilla ES modules, Node/Express/Postgres, node:test, Jest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-posted-transactions-design.md` ("Auto-posting at month close"). Owner rulings 2026-12-09: a month counts as closed only when it ended **more than 14 days ago** (the slip lookback, `SLIP_LOOKBACK_DAYS`), whatever the slip setting; a user with `ledgerSlipLateItems` **on** is never auto-posted (anything still overdue is "slipping" and stays projected).

## Global Constraints
- Setting off by default; a missing setting means off. Never started from `createApp()`; the job is idempotent and registered in `JOBS`.
- A job acts on **one month per run**, the latest closed month (ended > 14 days ago), so enabling the setting never rewrites older history, and a row the user un-posts is not re-posted (the job's month period key runs once per closed month).
- Never post: a cleared or already-posted occurrence, `manual`/`interest`/`reconciliation`/`rollover` rows, a zero amount, anything `postedRecordFromTx` refuses, any occurrence for a user with slip on.
- Pure modules import no DOM/network/`ui.js`/`postgresSync.js`/`settings.js`. New `src/*.js` go in `sw.js` PRECACHE_URLS.
- A new user-visible string needs `en.js`, `es.js` and `pl.js` keys; targets are at least 44px on phones; every control has an accessible name starting with its visible text; new tests in `tests/features` or `tests/ui` join a CI shard; the sleep ratchet must not rise.
- A minor version bump (8.20.0): `APP_VERSION`, `sw.js` CACHE_NAME, CHANGELOG, a `WHATS_NEW_ENTRIES` entry (`src/ui.js`).

## Review Focus
- A bill due the 31st, paid late, in a month with an override and an effective-dated amount: the posted amount is the effective amount, `occurrenceDate` the scheduled day.
- A transfer: both legs post with one `transferGroupId`, or neither.
- The user ticks Cleared on a row, un-ticks an auto-posted row, runs the job again: nothing is duplicated or re-posted.
- Two users, one opted in: the other is untouched. A user with slip on and the setting on: nothing posts.
- A server time zone ahead of or behind UTC: "today" and the month boundary use the same local clock as the period key.

---

### Task 1: The setting
**Files:** Modify `src/settingsSchema.js`, `src/settings.js`, `src/settingsBackup.js`, `index.html` (Settings, next to `settingLedgerSlipLateItems`), `src/locales/{en,es,pl}.js`; Test `tests/unit/settingsSchema*.test.js`, a Playwright settings test.
- [ ] Failing tests: `AUTO_POST_CLOSED_MONTHS = 'autoPostClosedMonths'` is a boolean in `SETTINGS_EXPORT_SCHEMA`; a non-boolean value is rejected (negative); default is off; the Settings switch persists across reload and appears in a settings-only export/import.
- [ ] Add the constant, schema entry (`isBool`), a `settings.js` re-export, the backup `setChecked` line, the switch (`role="switch"`, `change` handler, no Done button) with label `settings.autoPostClosedMonths` and help `settings.autoPostClosedMonthsHelp`, which says it posts a month's unpaid items 14 days after it ends, never when "Count overdue items from today" is on, and can be confirmed or removed in the Ledger. Real es/pl text.
- [ ] Run Jest and the new Playwright test; commit.

### Task 2: Pure builder
**Files:** Create `src/postedAutoPost.js`; Modify `src/postedBackfill.js` (`postedRecordFromTx` accepts `autoPosted`), `sw.js`; Test `tests/unit/postedAutoPost.test.js`.
**Interfaces:** Produces `closedMonthFor(todayISO) -> { year, month } | null` (latest month whose last day is more than `SLIP_LOOKBACK_DAYS` before `todayISO`) and `buildAutoPostRows(app, todayISO) -> { rows, skipped }`, where `rows` are posted-row records with `autoPosted: true`, `clearedAt` the run time and `postedDate` null.
- [ ] Failing tests: month boundary (14 days after the 31st is not closed, 15 days is; year rollover); an uncleared bill, income, recurring item and both legs of a transfer are built; an override and an effective-dated amount are used; a cleared occurrence, a posted occurrence, a `manual` row, a zero amount and an unpostable row are skipped; slip setting on returns no rows (negative); a month other than the target is never built.
- [ ] Implement over `buildProjectedAccountTransactions` with the target month as the window, reusing `postedRecordFromTx` and `isCleared`; run again to green; commit.

### Task 3: The job
**Files:** Create `server/src/jobs/postedAutoPost.js`; Modify `server/src/jobs/index.js`; Test `server/test/postedAutoPost.test.js`.
**Interfaces:** `postedAutoPostJob = { name: 'posted-auto-post', periodKey(now), run({ now, log }) }`; `periodKey` is the closed month's `YYYY-MM` (so it changes once a month, 15 days after month end); `autoPostForUser(userId, now)` resolves `{ created, failed }`.
- [ ] Failing tests: setting off or missing posts nothing; setting on posts the closed month's bill with `auto_posted = true`, scheduled date and amount; a second run creates nothing (duplicate-free through the unique key); a bill due the 31st keeps its occurrence date; slip on posts nothing; another user is untouched; a row the user deleted after the run is not re-posted by a re-run of the same period (the period is complete); the job is in `JOBS`, never started from `createApp()`.
- [ ] Implement: for each user whose `autoPostClosedMonths` setting is true, lock the user row, read state inside the transaction, build rows, insert through `insertRecord` under a savepoint each (like `convertClearedForUser`); one user's failure does not stop the rest; commit; green; commit.

### Task 4: Ledger marker and Confirm
**Files:** Modify `src/postedTransactions.js` (`postedRowToTx` carries `autoPosted`), `src/ledger.js` and the row template, `src/postedSync.js` (a `confirmAutoPosted(app, key)` that PATCHes `autoPosted: false`, serialized per key), `src/locales/{en,es,pl}.js`, `styles.css`, `sw.js` if a module is added; Test `tests/unit/postedSync.test.js`, `tests/features/test_posted_auto_post.py` (add to a CI shard).
- [ ] Failing tests: an auto-posted row renders an "Auto-posted" note and a Confirm button named `Confirm {name}`; a confirmed or ordinary row shows neither (negative); Confirm sends `PATCH { autoPosted: false }` and the note disappears, the row stays Cleared; a failed PATCH keeps the note; un-ticking the Cleared box on an auto-posted row removes the row (existing path); the button is at least 44px on a phone viewport and carries no bare `text=` locators.
- [ ] Implement, using `markFieldInvalid`-free simple controls, the existing escaping and `t()`; green; commit.

### Task 5: Version, docs, PR
- [ ] Bump to 8.20.0 (`APP_VERSION`, CACHE_NAME, CHANGELOG, `WHATS_NEW_ENTRIES`), `features.md` (stage 4 text), the spec status, the CLAUDE.md note if a rule changed; `check-migration-order.sh` (no migration expected); full Jest and server suites; Playwright for the new and settings tests; open the PR with `Closes #813`; wait for CI green and a fresh whole-branch review on the most capable model.
