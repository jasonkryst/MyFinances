# Posted transactions stage 3: cutover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Posted rows become the only thing written for Cleared state (#812) and a recurring month stays paid after its template changes (#816), without losing any legacy Cleared key.

**Architecture:** Approach 1 (derived view), chosen by the owner. Writes go to `posted_transactions` only. `app.ledgerClearedTransactions` stays as the home of legacy keys that have no row (orphans, unconverted users, manual/interest keys that cannot be posted). Every reader that listed the map's keys reads a merged view (map plus rows) through two new pure helpers. Two PRs: A = code switch + #816 (8.19.1); B = the SQL migration that deletes only the Cleared rows a posted row already covers, with a rebuilding `down()` (8.19.2).

**Tech Stack:** vanilla ES modules, Node/Express, Postgres (node-pg-migrate), Jest, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-posted-transactions-design.md` (stage 3 of "Staged rollout"). Issues: #812, #816. "Mark both" (#816 item 2) stays deferred: it is a separate UI feature.

## Global Constraints

- Owner ruling (2026-12-09): orphan and unresolved Cleared keys are kept indefinitely; `ledgerKeyRemap.js` and the Undo re-key path stay.
- Pure shared modules (`ledgerStateCore.js`, `postedTransactions.js`, `recurringPaid` helpers that the server imports) must not import DOM, network, `ui.js`, `postgresSync.js`, `settings.js`.
- Every `.amount` read of a row/template carries `// amount-read-ok:`.
- Rollback safety: 8.19.0 already answers `isCleared` from a posted row, so a downgrade after PR A still shows rows as Cleared. Do not break that.
- Versioning: `APP_VERSION`, `sw.js` `CACHE_NAME`, `CHANGELOG.md` entry per bump (patch bumps, no What's New).
- Server tests: `--test-concurrency=1`; a test that drops `posted_transactions` must re-run migration 059 (and 060 once it exists).
- Migration 060 number must exceed the newest on main at merge time.

## Review Focus

- A key cleared when the occurrence cannot be posted (manual, interest, zero amount, unlinked ids) must still persist: it falls back to the legacy map write, never silently vanishes.
- Tick then untick before the POST returns leaves no row and no map key (existing queue behaviour must hold on the new path).
- A failed POST must not leave the UI showing Cleared with nothing stored.
- A template day or amount edit after posting leaves the month paid and does not re-mark it unpaid on reload.
- Migration deletes a Cleared row only when a posted row has the identical key; orphans untouched; `down()` after `up()` restores every deleted row with its `cleared_at`/`posted_date`.
- Old-format backup (map, no rows) imports and converts; a malformed legacy key is skipped, not fatal.

---

## PR A: code switch and paidMonths (8.19.1)

### Task 1: Merged-view helpers in `ledgerStateCore.js`

**Files:** Modify `src/ledgerStateCore.js`; Test `tests/unit/ledgerClearedView.test.js`.

**Interfaces:**
- Produces: `getClearedKeys(app): string[]` (map keys union posted-row keys, no duplicates); `getClearedMap(app): Record<string,{clearedAt?:string,postedDate?:string}>` (map wins; a row contributes `{ clearedAt, postedDate }` with `postedDate` only when it differs from `occurrenceDate`). Both memoized by (map ref, postedTransactions ref, length, first and last row) like `getPostedIndex`.

- [ ] Write failing tests: map-only app returns its keys; rows-only returns row keys; both with the same key returns it once and the map's entry wins; a row posted on its occurrence date yields no `postedDate`; a row posted on another day yields it; empty/missing `app` fields return `[]`/`{}` (negative: malformed row with no key skipped); mutating the map after a call (new key) is reflected (memo must not go stale).
- [ ] Run: `jest.sh tests/unit/ledgerClearedView.test.js`. Expected: FAIL (exports missing).
- [ ] Implement both helpers beside `isCleared`; reuse `getPostedIndex(app).byKey`.
- [ ] Run again. Expected: PASS. Commit.

### Task 2: Consumers read the merged view

**Files:** Modify `src/debts.js:1190`, `src/recurring.js:800`, `src/reportsYearReview.js:23,79`, `src/recurringPaid.js:264,289`, `src/postedSync.js:98`; Tests: extend `tests/unit/postedSync.test.js`, add cases to the existing year-review and recurringPaid unit tests.

**Interfaces:** Consumes Task 1. `clearedKeys: getClearedKeys(app)`; `cleared: getClearedMap(app)`.

- [ ] Write failing tests: a row-only cleared occurrence (no map key) is counted by each of the four consumers (debt payoff clearedKeys, recurring clearedKeys, year review cleared set, `reconcileRecurringPaidState` ledgerOwned). Negative: with neither map key nor row nothing is counted.
- [ ] Run. Expected: FAIL.
- [ ] Swap each `Object.keys(app.ledgerClearedTransactions ...)` / map pass for the helper. `postedSync.js:98` keeps the raw map (it asks whether a legacy key exists).
- [ ] Run the touched unit files. Expected: PASS. Commit.

### Task 3: Writes go to rows only

**Files:** Modify `src/ledgerCleared.js`, `src/postedSync.js`; Test: extend `tests/unit/postedSync.test.js` (and `tests/unit/ledgerCleared*.test.js` if present).

**Interfaces:**
- Consumes: `postedRecordFromTx` status, `findGenerated`.
- Produces: `postedKeyIsPostable(app, key): boolean` exported from `postedSync.js` (true when the key parses, the occurrence is generated and `postedRecordFromTx` returns `ok`). `setLedgerCleared(app, key, cleared, postedDate)` behaviour:
  - cleared and postable: no `pgPut` to `/api/ledger-cleared`; an optimistic in-memory map entry (not persisted) marks it Cleared until the row POST settles, then it is removed; if the POST fails the optimistic entry is removed too (banner already shown by `pgCreate`); if a persisted legacy key exists for the key it is deleted from server and map once the row exists.
  - cleared and not postable: legacy path exactly as today (map write + `pgPut`).
  - un-clear: delete the map key (pgDelete only if it was a persisted legacy key) and the row, as today.

- [ ] Write failing tests (mock `postgresSync`): postable clear issues one POST to `/api/posted-transactions`, zero PUTs to `/api/ledger-cleared`, and `isCleared` is true immediately; manual-type key clear still PUTs the legacy key and creates no row; clear then immediate unclear leaves no row, no key, no pending optimistic entry; POST rejection leaves `isCleared` false afterwards; clearing a key that has a persisted legacy entry creates the row then deletes the legacy key; re-post with a new date PATCHes the row and keeps `clearedAt`.
- [ ] Run. Expected: FAIL.
- [ ] Implement. The optimistic entry lives in `app.ledgerClearedTransactions[key]` tagged `{ clearedAt, pending: true }`; `pgPut` is never called for it; `sanitize`/export paths already read only persisted data, so strip `pending` entries in `dataExport.js` (add a negative test: export omits pending entries).
- [ ] Run. Expected: PASS. Commit.

### Task 4: Paid months survive template edits (#816)

**Files:** Modify `src/recurringPaid.js` (`getRecurringOccurrenceLegs`, status/derive paths); Test: extend `tests/unit/recurringPaid*.test.js`; Playwright: extend `tests/features/test_posted_transactions.py`.

**Interfaces:** A template-month is paid iff the current occurrence count is zero-or-more and every occurrence is cleared (existing rule) OR the month holds posted rows with `source_type='recurring'`, `source_id=template id` and `occurrence_date` in that month whose count is at least the number of occurrences the template generates for that month. `paidMonths` stays the derived cache; calendar feeds are untouched.

- [ ] Write failing tests: post a monthly recurring item, change `dayOfMonth` (or start date) afterwards, `reconcileRecurringPaidState` keeps the month in `paidMonths` (RED: currently dropped); before/after equality of `paidMonths` on a seeded dataset with no edits (must be identical to the Cleared-derived value); a month with fewer rows than occurrences stays unpaid (negative); two-occurrence (weekly) month needs both rows.
- [ ] Run. Expected: FAIL.
- [ ] Implement in the shared helper that `getRecurringMonthPaidStatus` and `_syncMonths` use; keep `getRecurringOccurrenceLegs` mirroring the projection builder.
- [ ] Add the Playwright test (edit the day after posting, reload, month still Paid). Run unit tests. Expected: PASS. Commit.

### Task 5: Undo of a delete re-keys posted rows

**Files:** Modify `src/undo.js` (`LEDGER_MAPS` consumers / `restoreDeletedRecord`); Test: extend `tests/unit/undo*.test.js`.

- [ ] Read how `restoreDeletedRecord` re-keys map entries after a re-create assigns a new id. Write a failing test: delete a bill that has a posted row, undo, the row's `sourceId` PATCHes to the restored bill's new id (RED expected unless already handled; if already handled, record that in the ledger and keep the test as a guard).
- [ ] Implement the re-key by PATCH on `/api/posted-transactions/:id` (`sourceId`), per row, via `mapWithConcurrency`. Negative: rows for other sources untouched.
- [ ] Run. Expected: PASS. Commit.

### Task 6: Import, export and old backups

**Files:** Tests only unless a failure shows otherwise: `tests/unit/importCore.test.js`, `server/test/postedTransactionsImport.test.js`.

- [ ] Add tests: old-format backup (Cleared map, no `postedTransactions`) imports and `safeConvertAfterImport` creates rows; a malformed legacy key in the backup is skipped with a warning and the rest imports (negative); a new-format backup with rows and no map imports and the rows read as Cleared.
- [ ] Run client and server suites. Expected: PASS; fix any real failure with a RED test first. Commit.

### Task 7: Version, docs, CI, PR A

- [ ] Bump `APP_VERSION` and `sw.js` `CACHE_NAME` to 8.19.1; CHANGELOG entry (fixed: paid months survive template edits; changed: Cleared writes go to posted rows); update the "Posted transactions" entry in `docs/architecture/features.md` (stage 3a, known limits) and the spec status line; tick #816 item 1; leave "Mark both" open on #816.
- [ ] Run full Jest, server tests (`--test-concurrency=1`), then push and open the PR (`Part of #690, #812; Refs #816`). Do not close #812 or #816.
- [ ] Wait for CI green (shards, Lighthouse noise rerun if needed); final whole-branch review by a fresh reviewer on the most capable model; fix Important findings with RED tests.

---

## PR B: migration 060 (8.19.2), after PR A has run in real use

### Task 8: Delete covered Cleared rows, with a rebuilding `down()`

**Files:** Create `server/migrations/1755600000060_remove-covered-cleared-rows.js`; Test `server/test/postedClearedCutover.test.js`.

**Interfaces:** `up()` deletes from `ledger_cleared_transactions` the rows whose key equals a posted row's `source_type|source_id|account_id|occurrence_date` for the same user and whose `source_id` is not null. `down()` inserts `(user_id, cleared_key, cleared_at, posted_date)` rebuilt from posted rows (`ON CONFLICT DO NOTHING`, `posted_date` only when different from `occurrence_date`), using `pgm.sql()`. Include a MIGRATION SAFETY NOTE: a rollback re-creates keys for every posted row, including rows that never had one (auto-posted or bank-matched), and loses nothing.

- [ ] Write failing tests: seed Cleared rows (one covered, one orphan, one for another user with the same key) and posted rows; run `up`: only the covered row is gone; run `down`: the covered key is back with identical `cleared_at`/`posted_date`, orphan and other-user rows unchanged; `up` after `down` is a no-op repeat (idempotent); a posted row with `source_id` null deletes nothing (negative).
- [ ] Run. Expected: FAIL. Implement the migration. Run. Expected: PASS.
- [ ] Converter job: after inserting rows, delete the legacy rows it just covered in the same transaction (reuse the same SQL as a shared constant in the job). Extend `server/test/postedBackfill.test.js`; negative: unresolved keys stay.
- [ ] Re-run migrations 059/060 in the table-recreating test (`postedTransactionsTable.test.js`). Commit.

### Task 9: Version, docs, PR B

- [ ] Bump to 8.19.2 (APP_VERSION, CACHE_NAME, CHANGELOG), update features.md and the spec status, run `check-migration-order.sh` locally if possible, full server suite, open PR (`Closes #812`, `Closes #816` only if "Mark both" was split into its own new issue first; otherwise `Part of`). Wait for CI green and a final review.
