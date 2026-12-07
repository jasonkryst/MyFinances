# Posted transactions, stage 1: foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add the `posted_transactions` table and every registry entry a new CRUD resource needs (sanitizer, validity, route, import/export, audit, deletion order), with no behavior change: nothing in the UI or projection reads or writes it yet.

**Architecture:** A standard `createCrudResource` route over a new table, following `manualTransactions`. The sanitizer and validity rule live in `src/sanitizers.js` (shared with the server). Import remaps `sourceId` by reusing `remapLedgerKey` from `src/ledgerKeyRemap.js`, so the polymorphic source id follows the same per-type id maps as Ledger keys.

**Tech Stack:** Vanilla ES modules, Node `node:test` server tests, Jest unit tests, node-pg-migrate, Postgres.

**Spec:** `docs/superpowers/specs/2026-12-07-posted-transactions-design.md` (issue #810, stage 1; PR #809).

## Global Constraints

- Migration number `1755600000058`, idempotent (`IF NOT EXISTS`), `row_version integer NOT NULL DEFAULT 1`, `down()` drops the table with a MIGRATION SAFETY NOTE.
- `sourceId` has **no foreign key** (it spans several tables and must outlive its source). `account_id` is `REFERENCES accounts(id) ON DELETE CASCADE`.
- `sourceType` enum: `income`, `bonus`, `debt`, `bill`, `expense`, `transfer`, `recurring`, `savings`.
- Unique index on `(user_id, source_type, source_id, account_id, occurrence_date) WHERE source_id IS NOT NULL`; index on `(user_id, account_id, posted_date)`.
- Amount: finite, non-zero, `|amount| <= 1e9`, signed for this account's leg. Text caps: name 100, category 40, memo 200, `transferGroupId` 40, `bankRef` 100.
- Pure shared modules never import `ui.js`, `postgresSync.js`, `settings.js` or any DOM/network module.
- Every user-visible string through `t()` with keys in `en.js`, `es.js`, `pl.js`.
- Version bump: 8.18.2 (patch: no user-facing change). Matching CHANGELOG entry and `sw.js` `CACHE_NAME`.

## Review Focus

- Importing two rows with the same unique key in one file must not 500 the import (dedupe with a warning in `sanitizeParsedState`).
- An import row whose `sourceId` cannot be mapped keeps the row (history is preserved) with `sourceId` null and a `coerced` warning, never colliding with an unrelated new record's id.
- A second POST of the same occurrence returns a 400, not a 500.
- A row for an account the user does not own is a 400; another user's rows never appear in GET.
- A row whose account is missing from the import is rejected with a warning, like manual transactions.

---

### Task 1: Sanitizer and validity rule

**Files:**
- Modify: `src/sanitizers.js` (add beside `sanitizeManualTransaction`, ~line 803; wire into `sanitizeParsedState` ~lines 967 and 1029)
- Test: `tests/unit/postedTransactionSanitizer.test.js`

**Interfaces:**
- Produces: `POSTED_SOURCE_TYPES` (array of the 8 strings above), `sanitizePostedTransaction(record, idFallback) -> object`, `isValidPostedTransaction(tx) -> boolean`, `postedTransactionKey(tx) -> string` (`"sourceType|sourceId|accountId|occurrenceDate"`), and `state.postedTransactions` in `sanitizeParsedState`.

- [ ] **Step 1: Write the failing tests** in `tests/unit/postedTransactionSanitizer.test.js`:
  - valid record round-trips: `{id:1, accountId:2, sourceType:'bill', sourceId:7, occurrenceDate:'2026-03-31', postedDate:'2026-04-02', amount:-45.5, name:'Rent', category:'Housing', memo:'', clearedAt:'2026-04-02T10:00:00.000Z', transferGroupId:null, autoPosted:false, bankRef:null}`; `isValidPostedTransaction` is true; `postedDate` defaults to `occurrenceDate` when absent or invalid.
  - negatives, each `isValidPostedTransaction(...) === false`: `amount` 0, NaN, `1e9+1`; `sourceType:'manual'` and `'interest'`; invalid `occurrenceDate` (`'2026-02-30'`, missing); `accountId` null; empty `name`.
  - text caps: name 101 chars truncated to 100; `autoPosted:'yes'` coerces to false; `bankRef` over 100 truncated.
  - `postedTransactionKey` matches `bill|7|2|2026-03-31`.
  - `sanitizeParsedState`: a row whose `accountId` is not in `accounts` is dropped with a `rejected` warning; two rows with the same key keep the first and warn `kind:'duplicate'`; absent field yields `[]`.
- [ ] **Step 2:** Run `npx jest tests/unit/postedTransactionSanitizer.test.js` and confirm FAIL (exports missing).
- [ ] **Step 3: Implement** the four exports in `src/sanitizers.js`. `sanitizePostedTransaction` mirrors `sanitizeManualTransaction` (use `sanitizeInteger`, `sanitizeDateISO`, `sanitizeFiniteNumber(…, NaN)`, `normalizeText`); an unknown `sourceType` becomes `''` so validity rejects it; `sourceId` is `sanitizeInteger(…, null)`. Add `postedTransactions: _sanitizeRecordArray(parsed.postedTransactions, sanitizePostedTransaction, now + 9000, isValidPostedTransaction, 'Posted transaction', (raw, i) => raw?.name ? String(raw.name) : \`Posted transaction #${i + 1}\`, warnings)` and, next to the manual-transactions account filter, an equivalent filter plus a first-wins dedupe on `postedTransactionKey` (skip dedupe for `sourceId` null).
- [ ] **Step 4:** Re-run the test file; confirm PASS. Run `npx jest tests/unit/sanitizers*.test.js tests/unit/importCore.test.js` to confirm no regression.
- [ ] **Step 5: Commit** `feat(posted): sanitizer and validity rule for posted transactions (#810)`.

### Task 2: Migration and table

**Files:**
- Create: `server/migrations/1755600000058_add-posted-transactions.js`
- Test: `server/test/postedTransactions.test.js` (created here, extended in Task 3)

**Interfaces:**
- Produces: table `posted_transactions(id bigserial pk, user_id, account_id, source_type text NOT NULL, source_id bigint NULL, occurrence_date date NOT NULL, posted_date date NOT NULL, amount numeric NOT NULL, name text NOT NULL DEFAULT '', category text NOT NULL DEFAULT 'Other', memo text NOT NULL DEFAULT '', cleared_at timestamptz NOT NULL DEFAULT now(), transfer_group_id text NULL, auto_posted boolean NOT NULL DEFAULT false, bank_ref text NULL, created_at timestamptz NOT NULL DEFAULT now(), row_version integer NOT NULL DEFAULT 1)` with a CHECK that `source_type` is in the enum.

- [ ] **Step 1: Write the failing test:** after `npm run migrate up`, inserting a row with `source_type='bill'` succeeds; `source_type='manual'` violates the CHECK; two inserts with the same `(user, type, source_id, account, occurrence_date)` violate the unique index, while two with `source_id NULL` both succeed; deleting the account cascades the row; deleting the user cascades.
- [ ] **Step 2:** Run `cd server && npm test -- test/postedTransactions.test.js` and confirm FAIL (no table).
- [ ] **Step 3: Implement** the migration with `pgm.sql` and `IF NOT EXISTS` for the table and both indexes; `down()` is `DROP TABLE IF EXISTS posted_transactions;` with a MIGRATION SAFETY NOTE (drops every posted row; export a backup first).
- [ ] **Step 4:** Run `npm run migrate up` then the test; confirm PASS. Run `server/test/migrations.test.js` to confirm the order check passes.
- [ ] **Step 5: Commit** `feat(posted): posted_transactions table (#810)`.

### Task 3: Route and the resource checklist

**Files:**
- Create: `server/src/routes/postedTransactions.js`
- Modify: `server/src/app.js` (import + `api.use('/posted-transactions', ...)` beside manual-transactions), `server/src/jobs/loadUserState.js` (`postedTransactions: postedTransactionsRouter`), `server/src/routes/auditLog.js` (`AUDITED_TABLES`), `src/resourceDeletion.js` (`RESOURCE_TABLES` `'/api/posted-transactions': 'posted_transactions'`, `RESOURCE_PARENTS` `['/api/accounts']`), `src/changeHistoryCore.js` (`AUDIT_TABLE_ORDER` after `manual_transactions`), `src/storage.js` (`POSTGRES_RESOURCE_ENDPOINTS` entry and `app.postedTransactions = []` at ~line 282), `src/app.js` (constructor `this.postedTransactions = []` beside `manualTransactions`), `src/locales/en.js`, `es.js`, `pl.js` (`history.table.posted_transactions`: "Posted transaction" / "Transacción registrada" / "Transakcja zaksięgowana"), `server/test/fieldParity.test.js` (a `postedTransactions` fixture), `server/test/jobs.test.js` (endpoint map ~line 344 if it enumerates collections).
- Test: `server/test/postedTransactions.test.js`

**Interfaces:**
- Consumes: `sanitizePostedTransaction`, `isValidPostedTransaction` from Task 1; the table from Task 2.
- Produces: REST resource `/api/posted-transactions` (GET/POST/PATCH/DELETE) with `columns` for every field, `foreignKeys: { accountId: 'accounts' }`, `requiredFields: ['accountId']`, `rowVersion` support through `createCrudResource`.

- [ ] **Step 1: Write the failing tests** in `server/test/postedTransactions.test.js` (pattern: `server/test/crudResources.test.js`): POST valid row returns 201 with camelCase fields; GET lists only the caller's rows (a second user sees none); POST with another user's `accountId` is 400; POST with amount 0, bad `sourceType`, bad date each 400; a duplicate POST of the same key is 400 (not 500); PATCH `postedDate` with the current `rowVersion` succeeds and bumps it, a stale `rowVersion` returns the conflict status the other resources return; DELETE returns 204/200 and the row is gone; a read-only API token can GET and cannot POST; an audit row exists for create. Extend `fieldParity.test.js` with the fixture and let the existing assertions run.
- [ ] **Step 2:** Run the new server tests and `auditLog.test.js`, `resourceDeletion.test.js`; confirm FAIL.
- [ ] **Step 3: Implement** the route with `createCrudResource({ table: 'posted_transactions', sanitize: sanitizeOrReject, requiredFields: ['accountId'], foreignKeys: { accountId: 'accounts' }, columns: {...} })` where `sanitizeOrReject` returns null for an invalid record (as `manualTransactions.js`). In `server/src/crudRouter.js` add an optional config `conflictMessage`: when set, a Postgres `23505` raised by the insert or update is returned as `{ error: conflictMessage }` (400) instead of reaching `next(err)`; the posted route sets it to `'That occurrence is already posted'`. Add every registry entry listed under Files.
- [ ] **Step 4:** Run `cd server && npm test` fully and `npx jest tests/unit/resourceDeletion.test.js tests/unit/changeHistoryCore.test.js`; confirm PASS (the registry-coverage tests now include the new table).
- [ ] **Step 5: Commit** `feat(posted): /api/posted-transactions route and resource registry entries (#810)`.

### Task 4: Export, import remap and merge dedupe

**Files:**
- Modify: `src/dataExport.js` (add `postedTransactions: app.postedTransactions || []` beside line 41 and the merge-summary counts near 389-422), `src/importCore.js` (add `{ field: 'postedTransactions', path: '/api/posted-transactions' }` as the **last** entry of `CRUD_RESOURCES`; in both `replaceAll` and `mergeInto` remap each posted row's `sourceId` before create), `src/mergeDedupe.js` (`KEY_FNS.postedTransactions`: join of `sourceType`, `sourceId`, `accountId`, `occurrenceDate`), `src/ledgerKeyRemap.js` if a small exported helper is cleaner.
- Test: `tests/unit/importCore.test.js`, `tests/unit/mergeDedupe.test.js`, `server/test/import.test.js`

**Interfaces:**
- Consumes: `remapLedgerKey(key, idMaps)` (`src/ledgerKeyRemap.js`), `ledgerIdMaps` as built in `replaceAll`/`mergeInto`.
- Produces: `remapPostedSource(row, idMaps, warnings) -> row` in `src/importCore.js`: builds the legacy-style key `type|oldSourceId|oldAccountId|occurrenceDate`, runs `remapLedgerKey`, and on success returns the row with the mapped `sourceId`; on `null` returns the row with `sourceId: null` and pushes `{ recordType: 'Posted transaction', recordName: row.name, kind: 'coerced', field: 'sourceId', from: row.sourceId, to: null }`.

- [ ] **Step 1: Write the failing tests:**
  - `importCore`: replace-mode import maps a bill's posted row to the new bill id; an `emergencyFunds` vs `sinkingFunds` id tie resolves by the account segment; a posted row with an unknown source imports with `sourceId` null and one `coerced` warning; accounts remap; rows import after all source collections.
  - `mergeDedupe`: re-importing the same backup into a populated database skips every posted row and reports the skipped count; a row differing only in `postedDate` is a duplicate (key excludes it).
  - `server/test/import.test.js`: a full backup containing posted rows round-trips through `POST /api/import` (counts include `posted_transactions`), an import with a row for a missing account is rejected by the sanitizer with a warning and still succeeds overall, and an import with two same-key rows keeps one.
- [ ] **Step 2:** Run the three test files; confirm FAIL.
- [ ] **Step 3: Implement.** In `replaceAll`, keep a running `ledgerIdMaps` as each CRUD field completes (the existing post-loop construction moves into the loop; the post-loop code keeps using it), so `remapPostedSource` has every earlier collection's map when `postedTransactions` is processed. In `mergeInto`, `ledgerIdMaps` is already built in-loop; apply `remapPostedSource` to `postedTransactions` rows before `planMerge`. `KEY_FNS.postedTransactions` uses the existing `join`, `idPart`, `dayPart` helpers.
- [ ] **Step 4:** Re-run the three files plus `npx jest` and `cd server && npm test`; confirm PASS. Export test: `tests/unit/dataExport*.test.js` confirms `postedTransactions` is in the export and an old backup without it imports as `[]`.
- [ ] **Step 5: Commit** `feat(posted): export, import remap and merge dedupe for posted transactions (#810)`.

### Task 5: Version, docs and verification

**Files:**
- Modify: `src/utils.js` (`APP_VERSION` 8.18.2), `sw.js` (`CACHE_NAME`), `CHANGELOG.md` (new `## [8.18.2] — 2026-12-07` entry), `docs/architecture/storage.md` and `docs/architecture/features.md` (one entry: posted transactions foundation, with the table, route, import remap and that nothing reads it yet), `docs/superpowers/specs/2026-12-07-posted-transactions-design.md` (status line: stage 1 implemented in this PR).

- [ ] **Step 1:** Apply the version, CHANGELOG, `CACHE_NAME` and docs edits.
- [ ] **Step 2:** Run `node --check` on every edited JS file; `npx jest`; `cd server && npm test` against the test Postgres; `pytest tests/features/test_versioning.py tests/features/test_pwa.py tests/features/test_community_files.py -v`.
- [ ] **Step 3:** Run `tools/ci-local.sh --quick` (or `.\tools\ci-local.ps1 -Quick`) and confirm green; failures are fixed, not skipped.
- [ ] **Step 4:** Push the branch, open a draft PR that `Refs #810` (the PR for stage 1 closes #810), wait for CI green, then mark it ready. Do not merge.
- [ ] **Step 5: Commit** `chore: 8.18.2 posted transactions foundation: version, changelog, docs (#810)`.

## Self-review notes

- Spec coverage for stage 1: table and indexes (Task 2), sanitizer and validity (1), CRUD route and every checklist list (3), import/export, dedupe, remap (4), version and docs (5). Out of scope here, by design: projection, posting, backfill, UI (stages 2+).
- Dependencies between tasks: 1 before 3 and 4; 2 before 3; 3 before 4.
