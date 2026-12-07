# Posted transactions, stage 2: post on Cleared, project posted rows, backfill Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Marking an occurrence Cleared also stores a posted row; the Ledger projection emits posted rows instead of regenerating those occurrences, so editing a bill, income or recurring template no longer changes what already happened; an idempotent server job converts existing Cleared history into rows.

**Architecture:** Dual-write. The Cleared and override maps stay the source for Cleared state and every existing consumer (Recurring paid, calendar feeds, Reconciliation) so nothing there changes. A new pure module `src/postedTransactions.js` indexes posted rows by the legacy key; `projectionCore.js` consumes the index (exact key match, then same-month slot match, then leftover rows for deleted sources). `setLedgerCleared` is the one client hook that writes and deletes rows. A pure converter (`src/postedBackfill.js`) turns Cleared keys into rows and is run by a server job and after an import.

**Tech Stack:** Vanilla ES modules (pure shared modules also run on the server), Express + Postgres, Jest, `node:test`, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-07-posted-transactions-design.md` (issue #811, stage 2).

## Scope decisions (owner, 2026-12-08)

- **Deferred to stage 3 / a follow-up issue (filed in Task 7):** deriving `paidMonths` from posted rows, and the "Mark both" transfer action. Under dual-write `paidMonths` derived from the Cleared map is identical.
- **Backfill is an automatic server job** (monthly period key, so it runs at the first start after deploy and re-checks monthly, creating nothing when nothing is missing).

## Global Constraints

- Version **8.19.0** (user-visible: past occurrences stop moving). Needs a `## [8.19.0]` CHANGELOG entry, the same version in `sw.js` `CACHE_NAME`, and a `WHATS_NEW_ENTRIES` entry at the top of `src/ui.js` in en/es/pl.
- New statically imported modules (`src/postedTransactions.js`, `src/postedBackfill.js`, `src/postedSync.js`) go into `sw.js` `PRECACHE_URLS`; `src/postedTransactions.js` and `src/postedBackfill.js` are pure (no `ui.js`, `postgresSync.js`, `settings.js`, `storage.js`, DOM or network imports). `app.js`'s static closure stays under 1000 KB (`tests/unit/firstPaintModules.test.js`).
- Posted types are exactly `POSTED_SOURCE_TYPES` (`income`, `bonus`, `debt`, `bill`, `expense`, `transfer`, `recurring`, `savings`). Keys of type `manual`, `interest` or any other never produce a row.
- The row identity is `sourceType|sourceId|accountId|occurrenceDate`, identical to the legacy Cleared key (`postedTransactionKey` in `sanitizers.js`).
- A client never pushes a new row into `app.postedTransactions` before its POST succeeds (`pgCreate`). A delete removes the row from `app` first. A 401 goes through `requestLogin` only (already inside the pg helpers).
- Every code path that clears or un-clears a Cleared key still calls `app.syncRecurringPaidFromLedger(txIds)` (unchanged).
- Migrations: next number `1755600000059`, idempotent, `down()` safe with a MIGRATION SAFETY NOTE.
- Every user-visible string through `t()` with keys in `en.js`, `es.js`, `pl.js`.
- Pytest guards: new `tests/features/` files are added to a shard in `.github/workflows/ci.yml`; no new fixed `wait_for_timeout`; no bare `text=` locators.

## Review Focus

- A template day edit on a bill with a posted occurrence must produce no duplicate row and no change to the past balance (the slot match).
- Clear then un-clear quickly (before the POST returns) must not leave an orphan row or a stuck Cleared key.
- A weekly or biweekly template with two posted occurrences in one month and a changed schedule must not drop or double either.
- A Cleared key whose template was deleted or edited (unresolvable) must stay as a legacy Cleared key and be reported, never deleted or guessed.
- Converting twice, or on a user with no Cleared history, creates nothing the second time.
- A posted row survives deletion of its source and still shows its snapshot name, with the account balance unchanged.

---

### Task 1: counterpart account on posted rows (migration 059)

A recurring-template transfer leg is classified by `tx.isTransferLeg` and `tx.counterpartAccountId`; a posted row needs both, or a posted transfer leg would be counted as income or an expense.

**Files:**
- Create: `server/migrations/1755600000059_add-posted-counterpart-account.js`
- Modify: `src/sanitizers.js` (`sanitizePostedTransaction`: `counterpartAccountId: sanitizeInteger(record?.counterpartAccountId, null)`), `server/src/routes/postedTransactions.js` (`columns` entry `counterpartAccountId: 'counterpart_account_id'`), `src/importCore.js` (`remapFk`: map `counterpartAccountId` through `idMap` like `targetAccountId`), `server/test/fieldParity.test.js` (fixture already covers the route; add `counterpartAccountId`)
- Test: `tests/unit/postedTransactionSanitizer.test.js`, `tests/unit/postedTransactionImport.test.js`, `server/test/postedTransactions.test.js`, `server/test/postedTransactionsTable.test.js`

**Interfaces:**
- Produces: column `counterpart_account_id bigint NULL` (**no foreign key**, like `source_id`: a deleted account must not strip the transfer-leg flag), and the camelCase field `counterpartAccountId` (integer or null) on the API and in `sanitizePostedTransaction`.

- [ ] **Step 1: Write failing tests.** Sanitizer: `counterpartAccountId: 4` round-trips; `'abc'` and absent become null. Import (replace): a row with `counterpartAccountId: 2` (file id) is created with the new id of account 2. Route: POST with `counterpartAccountId` returns it. Table: migration up is idempotent, down drops only the column and the rows survive, up restores it.
- [ ] **Step 2:** Run `jestfail.sh` on the two unit files and `srv.sh` on the server files; confirm FAIL.
- [ ] **Step 3: Implement** the migration (`ALTER TABLE posted_transactions ADD COLUMN IF NOT EXISTS counterpart_account_id bigint;`, `down` drops it with a MIGRATION SAFETY NOTE that it discards the pairing of transfer legs) and the field in the three places named under Files.
- [ ] **Step 4:** Re-run; confirm PASS, plus `server/test/migrations.test.js`.
- [ ] **Step 5: Commit** `feat(posted): counterpart account on posted rows (#811)`.

### Task 2: the pure posted-row module and Cleared reads

**Files:**
- Create: `src/postedTransactions.js`
- Modify: `src/ledgerStateCore.js` (`isCleared`, `getClearedAt`, `getPostedDate` also answer from a posted row), `sw.js` (`PRECACHE_URLS`)
- Test: `tests/unit/postedTransactions.test.js`, `tests/unit/ledgerStateCore.test.js` (extend or create alongside existing ledger state tests)

**Interfaces:**
- Produces, all pure and exported from `src/postedTransactions.js`:
  - `POSTED_ROW_TYPES: Set<string>`: the eight types (re-export `POSTED_SOURCE_TYPES` from `sanitizers.js` is not allowed; this module must not import `sanitizers.js`, so it holds its own copy and a test asserts it equals `POSTED_SOURCE_TYPES`).
  - `postedKey(row) -> string`: `` `${sourceType}|${sourceId}|${accountId}|${occurrenceDate}` ``.
  - `parseLedgerKey(key) -> { type, sourceId, accountId, date } | null` (null unless four `|` parts and `type` in `POSTED_ROW_TYPES`; `sourceId` and `accountId` kept as strings).
  - `getPostedIndex(app) -> { byKey: Map<string,row>, bySlot: Map<string,row[]> }`: built once per `app.postedTransactions` array identity (a `WeakMap` keyed by the array, so a replaced or mutated-in-place array rebuilds only when the array object or its length changes; store the length and rebuild when it differs). `bySlot` key is `` `${sourceType}|${sourceId}|${accountId}|${occurrenceDate.slice(0,7)}` ``, each value sorted by `occurrenceDate`.
  - `postedRowToTx(row) -> tx`: the projection row shape: `{ date: Date at local midnight of postedDate, name, originalAmount: row.amount, type: row.sourceType, sourceId: row.sourceId, category, transactionId: postedKey(row), postedRowId: row.id, memo?, isTransferLeg: true when counterpartAccountId != null and sourceType === 'recurring', counterpartAccountId when not null }`. The date field is `occurrenceDate` at local midnight (applyEffectiveDates moves it to the posted date); `scheduledDate` is set later by the projection.
  - `transferGroupIdFor(tx) -> string | null`: `` `${type}:${sourceId}:${dateISO}` `` for a tx with `type === 'transfer'` or `isTransferLeg`, else null (at most 40 characters; sourceId is numeric).
- Consumes: nothing from earlier tasks.

- [ ] **Step 1: Write failing tests:** `parseLedgerKey` accepts `bill|7|2|2026-03-31`, rejects `manual|1|2|2026-03-31`, `interest|2|2|2026-03-31`, three parts, empty date; `postedKey`; `getPostedIndex` byKey/bySlot, memoized (same array and length returns the same object; a pushed row rebuilds), sorted bySlot; `postedRowToTx` for a bill row (`originalAmount` -45.5, `transactionId` equals `postedKey`, `postedRowId`, no transfer flags), for a recurring transfer leg (`isTransferLeg` true, `counterpartAccountId`), for a one-off `transfer` row (`type` transfer, no flag needed); `transferGroupIdFor` deterministic and equal for both legs of one transfer, null for a bill; `POSTED_ROW_TYPES` equals `POSTED_SOURCE_TYPES` from `sanitizers.js`. In `ledgerStateCore` tests: `isCleared(app, key)` is true when only a posted row has that key; `getPostedDate` returns the row's `postedDate` when the Cleared map has no entry and the map's entry when both exist; `getClearedAt` falls back to the row's `clearedAt`; an app with no `postedTransactions` behaves exactly as before.
- [ ] **Step 2:** Run both test files; confirm FAIL.
- [ ] **Step 3: Implement** `src/postedTransactions.js` (no imports) and extend the three `ledgerStateCore.js` readers (the map wins when present; otherwise `getPostedIndex(app).byKey.get(txId)`), importing only from `./postedTransactions.js`. Add the file to `PRECACHE_URLS`.
- [ ] **Step 4:** Run `tests/unit` fully; confirm PASS, including `firstPaintModules`.
- [ ] **Step 5: Commit** `feat(posted): pure posted-row index and Cleared reads (#811)`.

### Task 3: the projection merge

**Files:**
- Modify: `src/projectionCore.js` (`buildProjectionUncached`, `applyEffectiveDates`, `effectiveDateFields`), `src/ledgerStateCore.js` (`getEffectiveAmount`)
- Test: `tests/unit/projectionPostedRows.test.js`, extend `tests/unit/postedDateConsumers.test.js` only if it breaks

**Interfaces:**
- Consumes: `getPostedIndex`, `postedRowToTx`, `postedKey` (Task 2).
- Produces: projection rows for posted occurrences with `postedRowId`, `posted: true` and `scheduledDate` = the row's `occurrenceDate`; `getEffectiveAmount(app, tx)` returns `tx.originalAmount` when `tx.postedRowId != null` (the row is the actual; the override map is ignored for it).

Behaviour (the spec's Projection section, with one ruling: **the slot match applies to any month, past or future**, because a posted row is a real occurrence wherever it falls and suppressing the regenerated twin never loses data):

1. In `addTx`, after the key is built: if the posted index has that exact key, do **not** push the generated tx; push `postedRowToTx(row)` instead (preserving generation order and the month slice) and mark the row consumed for this build.
2. At the end of each month's generation (before the interest pass), for each unconsumed posted row whose `occurrenceDate` falls in this loop month (year, month), find in that month's slice (`accountMap[acct].txs` from `monthStartTxCounts[acct]`) the earliest generated, unposted tx with the same `type`, `sourceId` and account and **remove** it; then push the posted row's tx and mark it consumed. If none exists (deleted source or a template that no longer generates), just push the posted tx. Rows for an account missing from `accountMap` are skipped.
3. A posted row whose `occurrenceDate` is outside the window's months is never emitted.
4. `applyEffectiveDates`: a tx with `postedRowId` is treated as cleared with the row's `postedDate` (not the Cleared map); `posted` is true when the posted date differs from the scheduled date, exactly like a Cleared row today; the late-item slip never applies to it.
5. `effectiveDateFields` returns `postedDate` from the row for a posted tx.
6. Interest, reconciliation rows, manual rows and projection-cache behaviour are untouched.

- [ ] **Step 1: Write failing tests** (`projectionPostedRows.test.js`, using the `postedDateApp` fixture pattern in `tests/unit/fixtures/postedDateApp.js`): (a) **exact match:** a posted bill row for 2026-03-31 replaces the generated one: one row, posted amount, snapshot name, `postedRowId` set, balance equals the posted amount; (b) **template edit immunity (acceptance 1):** bill `dueDay` changed from 31 to 15 after posting: March still has exactly one bill row, dated by the row, amount unchanged, no duplicate, and the April projection follows the new day; same for an amount edit (March keeps the posted amount, April uses the new amount) and for an account change (row stays on its account); (c) **deleted source:** remove the bill from `app.bills`: the posted row is still emitted, balance unchanged; (d) **weekly template**, two posted occurrences in one month plus a changed weekday: both rows kept, no duplicates, the other generated occurrences remain; (e) **recurring transfer leg row** keeps `isTransferLeg` and `counterpartAccountId` and `isTransferLegTx(tx)` is true; a one-off `transfer` row has `type: 'transfer'`; (f) **slip:** with the slip setting on and a past unposted bill, the posted row does not slip and the unposted one does; (g) **window:** a row outside the window is not emitted; (h) **negative:** a row whose account is not in `app.accounts` is skipped; an app without `postedTransactions` produces the same output as before (assert deep equality with a build whose `postedTransactions` is `[]`); (i) **override ignored for a posted row:** an override map entry for the key does not change a posted row's effective amount; (j) a posted row dated 2026-02 projected with `buildProjectedAccountTransactions(app, 2026, 0, 12)` appears in the February slice (month membership) so `computeAccountBalance` for February includes it.
- [ ] **Step 2:** Run `jestfail.sh tests/unit/projectionPostedRows.test.js`; confirm FAIL.
- [ ] **Step 3: Implement** the merge in `projectionCore.js` as described (a small local `emitPosted(row)` helper and a `consumed` Set created per build), `getEffectiveAmount` in `ledgerStateCore.js`, and `applyEffectiveDates`/`effectiveDateFields`. Keep `getRecurringOccurrenceLegs` in `recurringPaid.js` untouched (it does not read posted rows; its known limit on a template day edit is unchanged and documented).
- [ ] **Step 4:** Run the new file, then all of `tests/unit` (the existing `projection*`, `postedDate*`, `amountScheduleProjection`, `ledger*` suites must stay green).
- [ ] **Step 5: Commit** `feat(posted): projection emits posted rows and survives template edits (#811)`.

### Task 4: the converter and the before/after snapshot

**Files:**
- Create: `src/postedBackfill.js`
- Modify: `sw.js` (`PRECACHE_URLS`)
- Test: `tests/unit/postedBackfill.test.js`

**Interfaces:**
- Consumes: `parseLedgerKey`, `postedKey`, `transferGroupIdFor` (Task 2); `buildProjectedAccountTransactions` (`projectionCore.js`); `getEffectiveAmount` (`ledgerStateCore.js`).
- Produces: `buildPostedRowsFromCleared(app, { now? }) -> { rows: PostedRowInput[], unresolved: string[], skipped: number }`. `rows` are API-shaped records (`accountId`, `sourceType`, `sourceId` as numbers, `occurrenceDate`, `postedDate`, `amount`, `name`, `category`, `memo: ''`, `clearedAt`, `transferGroupId`, `autoPosted: false`, `counterpartAccountId`) for every Cleared key that has no posted row yet and resolves to a generated occurrence; `unresolved` lists keys of a postable type that no generated occurrence matched (orphans); `skipped` counts keys of non-postable types and keys that already have a row. The projection used is built on `{ ...app, postedTransactions: [] }` so it sees the *generated* occurrences, over the months spanned by the keys (cap the window at 240 months from the earliest key; later keys count as unresolved).
  Amount is `getEffectiveAmount(app, tx)` (override-aware) of the generated tx; `postedDate` is the Cleared entry's `postedDate` or the occurrence date; `clearedAt` is the entry's `clearedAt`; account is the tx's account (keys whose account is `__unlinked__` are unresolved).

- [ ] **Step 1: Write failing tests:** resolves a cleared bill, a cleared income (net amount), a cleared debt, a transfer's two legs (both rows share `transferGroupId` and carry each other's `counterpartAccountId` for a recurring transfer), a cleared savings row; applies an override amount and a `postedDate`; skips `manual` and `interest` keys; skips a key that already has a posted row (`skipped` counts it); a key whose bill was deleted or whose day was edited is `unresolved` and creates no row; idempotent (`rows` empty when every key already has a row); empty `ledgerClearedTransactions` returns empty arrays; a key far beyond the window cap is `unresolved`. **Before/after snapshot (acceptance):** build one seeded app (two accounts; biweekly income with withholding; weekly and monthly recurring templates; a recurring transfer; a one-off transfer; a bill with weekend rule; a debt; a 401(k) loan deduction; a bonus; effective-dated amount changes; overrides; cleared and uncleared items; slip on and off) and assert that `computeAccountBalance` for every account and month in the window, the daily rows from `getLedgerTransactionsForMonth` (date, amount, name, category) and the Cash Flow monthly totals (`computeMonthCashFlowTotals`) are **identical** before and after adding the converter's rows to `app.postedTransactions`.
- [ ] **Step 2:** Run `jestfail.sh tests/unit/postedBackfill.test.js`; confirm FAIL.
- [ ] **Step 3: Implement** `src/postedBackfill.js` (pure; imports only `./postedTransactions.js`, `./projectionCore.js`, `./ledgerStateCore.js`, `./utils.js` for `dateToISO`). Add to `PRECACHE_URLS` only if a statically imported module imports it (it is imported by server code and, lazily, nothing in the browser; if no browser module imports it, do **not** add it, and say so in the ledger).
- [ ] **Step 4:** Run the file and all `tests/unit`; confirm PASS.
- [ ] **Step 5: Commit** `feat(posted): Cleared-to-posted converter with before/after snapshot (#811)`.

### Task 5: server conversion job and import hook

**Files:**
- Create: `server/src/jobs/postedBackfill.js`
- Modify: `server/src/jobs/index.js` (register the job), `server/src/routes/import.js` (after the transaction commits, best-effort conversion for the user; failure logged, never fails the import), `server/test/jobs.test.js` only if it enumerates job names
- Test: `server/test/postedBackfill.test.js`

**Interfaces:**
- Consumes: `buildPostedRowsFromCleared` (Task 4); `loadUserState` (`server/src/jobs/loadUserState.js`); `postedTransactionsRouter.crudConfig.insertRecord(userId, record, db)` for every row (sanitizer, validity, ownership, audit).
- Produces: `convertClearedForUser(userId) -> { created, unresolved, skipped, failed }` and `postedBackfillJob = { name: 'posted-backfill', periodKey: monthPeriodKey, run }` that loops all users (a failing user is counted and logged, never aborts the loop; same shape as `netWorthSnapshotJob`).

- [ ] **Step 1: Write failing server tests** (pattern: `server/test/jobs.test.js` and `postedTransactionsImport.test.js`): seed through `POST /api/import` a user with a bill, an income, a one-off transfer and Cleared keys (one with an override and a `postedDate`), an orphan key (bill id that is not in the file after mapping) and a `manual|` key; `convertClearedForUser` creates the expected rows (amount, posted date, snapshot name, `transferGroupId` shared by both transfer legs), reports the orphan in `unresolved`, creates nothing for the `manual` key, and a **second call creates 0**; audit rows exist for the created rows; another user's data is untouched; a user with no Cleared keys is a no-op; the job over two users converts both and survives a user whose conversion throws; a backup import of an old file (Cleared keys, no posted rows) ends with rows present after the request completes; an import whose conversion throws still returns 200.
- [ ] **Step 2:** Run `srv.sh test/postedBackfill.test.js`; confirm FAIL.
- [ ] **Step 3: Implement** both pieces. The job registers in `JOBS`; it must be idempotent and never start from `createApp()` (the scheduler already owns that).
- [ ] **Step 4:** Run the file, `test/jobs.test.js` and `test/import.test.js`; then the full server suite.
- [ ] **Step 5: Commit** `feat(posted): server job converts Cleared history to posted rows (#811)`.

### Task 6: client dual-write

**Files:**
- Create: `src/postedSync.js`
- Modify: `src/ledgerCleared.js` (`setLedgerCleared` calls the sync), `src/ledgerOverrides.js` (`setLedgerAmountOverride` / `clearLedgerAmountOverride` keep a posted row's amount in step), `sw.js` (`PRECACHE_URLS`)
- Test: `tests/unit/postedSync.test.js`, `tests/features/test_posted_transactions.py`

**Interfaces:**
- Consumes: `parseLedgerKey`, `getPostedIndex`, `transferGroupIdFor` (Task 2); `buildProjectedAccountTransactions` (read the generated tx for a key from a one-month projection built on `{ ...app, postedTransactions: [] }`); `pgCreate`, `pgPatch`, `pgDelete` (`postgresSync.js`).
- Produces: `syncPostedForKey(app, key, cleared, postedDate)` (fire-and-forget, never throws, never rejects) with per-key serialization (`app._postedOps: Map<key, Promise>`): when `cleared` and no row exists, create one from the generated occurrence (`pgCreate(app, 'postedTransactions', '/api/posted-transactions', record)`); when it exists and the posted date changed, `pgPatch` the row's `postedDate`; when `!cleared`, remove the row from `app.postedTransactions` first, then `pgDelete`. `syncPostedAmount(app, key, amount)`: PATCH an existing row's `amount`. A key of a non-postable type, or one with no matching generated occurrence, does nothing.

- [ ] **Step 1: Write failing unit tests** with `postgresSync.js` mocked: clear creates one row with the effective (override-aware) amount, snapshot name and category, `clearedAt`, `postedDate`, `transferGroupId` and `counterpartAccountId` for a transfer leg; re-clearing with a new date patches `postedDate` and creates nothing; un-clear removes the row from `app` before the DELETE and sends one DELETE for its id; **clear then un-clear before the POST resolves** ends with no row in `app` and a DELETE queued after the POST (per-key serialization); `manual` and `interest` keys do nothing; a key with no generated occurrence does nothing; a failed POST leaves `app.postedTransactions` unchanged and does not throw; an override edit on a posted key patches the row's amount, on an unposted key nothing is sent; two keys for the two legs of a transfer both create rows with the same `transferGroupId`.
- [ ] **Step 2:** Run `jestfail.sh tests/unit/postedSync.test.js`; confirm FAIL.
- [ ] **Step 3: Implement** `src/postedSync.js`; call `syncPostedForKey` at the end of `setLedgerCleared` (both branches) and `syncPostedAmount` from the override setters; do not import `ui.js` or `settings.js`. Add to `PRECACHE_URLS`.
- [ ] **Step 4: Playwright** `tests/features/test_posted_transactions.py` (`app_page`, `seed_state`, `wait_for_api`, `pin_clock`): seed an account and a monthly bill; mark a past occurrence Cleared with the posted-date modal; `wait_for_api('/api/posted-transactions', ...)` shows one row with the snapshot name, amount and posted date; edit the bill's day and amount; the Ledger still shows the past occurrence at its old date and amount and the balance for that month is unchanged while next month follows the new template; un-clear it, wait for the API, the row is gone and the projected occurrence shows again; a deleted bill still shows its posted occurrence. Add the file to a shard in `.github/workflows/ci.yml` (balance by measured time, under about 360 s) and keep `test_ci_shard_coverage.py` green.
- [ ] **Step 5:** Run the unit tests; run the Playwright file locally against an isolated stack (`-p mf811`, see the local-test-env notes) or leave it to CI and say so in the ledger; **Commit** `feat(posted): Cleared writes and deletes posted rows (#811)`.

### Task 7: version, docs, follow-up issues

**Files:**
- Modify: `src/utils.js` (`APP_VERSION` 8.19.0), `sw.js` (`CACHE_NAME`), `CHANGELOG.md`, `src/ui.js` (`WHATS_NEW_ENTRIES` top entry) and `src/locales/en.js`, `es.js`, `pl.js` (its keys), `docs/architecture/features.md` (extend the Posted transactions entry: dual-write, projection merge and slot match, converter and job, known limit that Recurring paid still derives from the Cleared map and a template day edit still orphans a past *paid* mark until stage 3), `docs/architecture/testing.md` (new test files), `docs/superpowers/specs/2026-12-07-posted-transactions-design.md` (status line and the one ruling: slot match applies to any month)
- Create (GitHub): a follow-up issue "Posted transactions: derive paidMonths from posted rows; Mark both transfer action" (labels `enhancement`, `p2`, `complexity: medium`), linked from #690 and #812.

- [ ] **Step 1:** Make the edits; add the What's New entry (a short, user-facing sentence: past Ledger entries no longer change when you edit a bill, income or recurring item).
- [ ] **Step 2:** Run `node --check` on every edited JS file, the full Jest suite, the full server suite, and the pytest guards (`test_versioning`, `test_pwa`, `test_whats_new`, `test_community_files`, `test_ci_shard_coverage`, `test_sleep_ratchet`, `test_skip_guard`) via the venv or leave them to CI.
- [ ] **Step 3:** File the follow-up issue and add it to the #690 checklist comment.
- [ ] **Step 4:** Push, open a draft PR that `Closes #811` and refs #690, wait for CI green (rerun an unrelated flaky shard once; investigate a repeat), mark ready, do not merge.
- [ ] **Step 5: Commit** `chore: 8.19.0 posted transactions stage 2: version, changelog, docs (#811)`.

## Self-review notes

- Spec coverage for stage 2: posting on Cleared (Tasks 3, 6), projection merge with exact, slot and leftover matching (3), deleted-source rows keep their snapshot (3), slip only on unposted rows (3), backfill converter, idempotence, orphans reported not deleted (4, 5), before/after snapshot (4), un-post deletes the row and is audited by the route's audit CTE (6), transfers post per leg with a shared group (2, 4, 6), `paidMonths` derivation and Mark both deferred by the owner (7), projection-cache invalidation (6: the pg helpers already invalidate; `getPostedIndex` rebuilds on length change; Task 3 tests call the projection after mutating the array).
- Interfaces: `postedKey`/`parseLedgerKey`/`getPostedIndex`/`postedRowToTx`/`transferGroupIdFor` are defined in Task 2 and used by 3, 4, 6; `buildPostedRowsFromCleared` defined in 4, used by 5.
- Risk to watch: Task 3 changes the one function every report depends on; the "same output when there are no posted rows" test (h) and the full Jest run are the gate.
