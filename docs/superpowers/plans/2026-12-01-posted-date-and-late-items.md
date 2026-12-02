# Posted Date and Late-Item Slip Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a Ledger row's real posting date (set when ticking Cleared) move it in the running balance, and optionally let overdue uncleared rows count from today.

**Architecture:** A pure module `src/ledgerEffectiveDate.js` decides each row's effective date from (scheduled date, Cleared `postedDate`, slip setting, today). `buildProjectionUncached` in `src/projectionCore.js` applies it as a post-pass after `transactionId` is built, then re-sorts, so everything reading `tx.date` (Ledger balance column, Forecast, alerts, calendar) follows. The Cleared entry gains `postedDate` end to end (DB column, route, sanitizers, import). The Ledger tick opens a date prompt modal.

**Tech Stack:** Vanilla ES modules, Jest (`tests/unit`), node:test + Postgres (`server/test`), Playwright/pytest (`tests/features`).

**Spec:** `docs/superpowers/specs/2026-12-01-posted-date-and-late-items-design.md`

## Global Constraints

- Work on a new branch/worktree from `main` (current branch holds unrelated ci-local work). Do not commit to `fix/ci-local-minors-767`.
- `ledgerEffectiveDate.js`, `projectionCore.js`, `ledgerStateCore.js`: pure, no `ui.js`/`postgresSync.js`/`settings.js`/`storage.js`/DOM imports. Read settings via `app.settings` array lookup, not `getSetting`.
- Owner decisions: prompt appears on every single-row tick; default date = scheduled date (today for a slipped row); Escape/Cancel leaves row uncleared; bulk clear/"clear all" skip the prompt; slip setting `ledgerSlipLateItems` is boolean, **off by default**, **14-day** fixed lookback; slip applies to income and outflows; posted date wins over slip; no per-item offsets.
- Key stays `type|id|accountId|<scheduled date>`; `postedDate` never re-keys anything.
- Slipped dates are derived per render, never persisted.
- New migration number = newest on `main` at merge + 1 (currently `1755600000056`); idempotent (`IF NOT EXISTS`); `down()` drops the column with a `MIGRATION SAFETY NOTE` (rollback discards posted dates).
- Every user string via `t()` in `en.js`, `es.js`, `pl.js`; modal closes on Escape, `makeBackgroundInert`, no history entry, 44px phone targets, accessible names naming the item.
- Reports (`getLedgerTransactionsForMonth` month membership) stay by **due month** (pass-based, like the existing dueDay-31 overflow rule); the displayed date is the effective date. Interest stays pass-based. Plan call, flagged to owner.
- Version: minor bump above `main`'s version at execution time; `sw.js` `CACHE_NAME` same; `CHANGELOG.md` entry; `WHATS_NEW_ENTRIES` entry in `src/ui.js`; new `src/*.js` modules into `sw.js` `PRECACHE_URLS`.

## Review Focus

1. Existing Cleared rows with no `postedDate`, setting off: output identical to today (regression). Pinned in Task 2.
2. Slip boundary: row dated today is not slipped; 14 days old slips; 15 days old does not. Pinned in Task 2.
3. Ticking then unticking a slipped/posted row restores its scheduled/slipped position and deletes `postedDate`. Pinned in Tasks 1 and 4.
4. Garbage `postedDate` over the API (non-date string, impossible date, >14 days from scheduled date) is stored null with a 200, never a 500; an old backup with no `postedDate` imports unchanged. Pinned in Task 1.
5. Transfer legs and 401(k) loan rows under slip: both uncleared legs slip identically; interest/reconciliation/rollover rows never slip. Pinned in Task 2.

---

### Task 1: Persist `postedDate` on the Cleared entry

**Files:**
- Create: `server/migrations/1755600000056_add-ledger-cleared-posted-date.js`
- Modify: `server/src/routes/ledgerCleared.js`, `src/sanitizers.js` (~line 519), `src/ledgerStateCore.js`, `src/ledgerCleared.js`
- Create: `src/ledgerEffectiveDate.js` (constants + `isValidPostedDate` only in this task)
- Test: `server/test/ledgerClearedPostedDate.test.js`, `tests/unit/ledgerCleared.test.js`, extend `server/test/migrations.test.js`

**Interfaces:**
- Produces (`src/ledgerEffectiveDate.js`): `export const POSTED_DATE_MAX_DRIFT_DAYS = 14`; `export function isValidPostedDate(postedDate: string, scheduledISO: string): boolean` (real `YYYY-MM-DD` calendar date within ±14 days of `scheduledISO`).
- Produces (`ledgerStateCore.js`): `getPostedDate(app, txId): string | null`.
- Produces (`ledgerCleared.js`): `setLedgerCleared(app, transactionId, cleared, postedDate = null)`; PUT body is `{ clearedAt, postedDate }` (`postedDate` omitted when null). Re-posting an already-Cleared row keeps its existing `clearedAt`.

- [ ] **Step 1: Write failing tests.** Server (`ledgerClearedPostedDate.test.js`): PUT `/api/ledger-cleared/<key>` with `postedDate: '2026-12-04'` for key `income|7|3|2026-12-05` then GET returns `postedDate: '2026-12-04'`; PUT with `'not-a-date'`, `'2026-02-30'`, and `'2026-12-25'` (20 days off) each returns 200 with `postedDate: null`; PUT without it returns `postedDate: null`. Migration test: column `posted_date` exists after `up`, gone after `down`, existing rows survive. Jest (`ledgerCleared.test.js`, mock `postgresSync` as in `ledgerOverrides.test.js`): `setLedgerCleared(app, id, true, '2026-12-04')` PUTs `{clearedAt, postedDate:'2026-12-04'}`; calling it again with a new date keeps the original `clearedAt`; `getPostedDate` returns the date, `null` for uncleared; unticking deletes the entry.
- [ ] **Step 2: Run to verify failure.** `cd server && npm test` (node:test; needs `DATABASE_URL`, see CLAUDE.md) and `npx jest tests/unit/ledgerCleared.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.** Migration adds nullable `posted_date date` (idempotent). Route `columns` gains `postedDate: 'posted_date'`; `sanitizeClearedEntry(body, key)` derives the scheduled date from `key.split('|').pop()` and sets `postedDate` to the body value only when `isValidPostedDate`, else `null` (server imports `isValidPostedDate` from `../../src/ledgerEffectiveDate.js` by relative path like other pure modules). Client Cleared sanitizer in `src/sanitizers.js` preserves a valid `postedDate` and still requires `clearedAt`. `date` columns must round-trip as `YYYY-MM-DD` strings (check how other `date` columns are serialised in `keyedRouter.js`). Check `importStore.js` carries the field.
- [ ] **Step 4: Run to verify pass.** Same commands. Expected: PASS; also run `server/test/fieldParity.test.js` and `tests/unit` sanitizer tests.
- [ ] **Step 5: Commit.** `git add` the files above; `git commit -m "feat: persist posted date on ledger Cleared entries"`.

---

### Task 2: Effective date in the projection (A) and slip (B)

**Files:**
- Modify: `src/ledgerEffectiveDate.js`, `src/projectionCore.js` (post-pass before the sort at ~line 397), `src/ledgerTransactions.js` (`toLedgerTxOutput`, `getLedgerTransactions` output), `src/settingsSchema.js`
- Test: `tests/unit/ledgerEffectiveDate.test.js`, `tests/unit/projectionPostedDate.test.js`

**Interfaces:**
- Consumes (Task 1): `getPostedDate(app, txId)`, `POSTED_DATE_MAX_DRIFT_DAYS`.
- Produces (`ledgerEffectiveDate.js`): `export const SLIP_LOOKBACK_DAYS = 14`; `export function getEffectiveDateISO({ scheduledISO, type, cleared, postedDate, slipEnabled, todayISO }): { iso: string, slipped: boolean, posted: boolean }`. Rules: cleared with `postedDate` → that date, `posted: true`; else if `slipEnabled`, not cleared, `type` not in `interest|reconciliation|rollover`, `scheduledISO < todayISO` and `todayISO - scheduledISO <= 14` days → `todayISO`, `slipped: true`; else `scheduledISO`.
- Produces (`settingsSchema.js`): `export const LEDGER_SLIP_LATE_ITEMS = 'ledgerSlipLateItems'` with `isBool` validator in `SETTINGS_EXPORT_SCHEMA`.
- Produces: projection `tx` gains `scheduledDate` (original `Date`), `slipped`, `posted`; `toLedgerTxOutput` and `getLedgerTransactionsForMonth` output carry `dueDate` (scheduled ISO date), `slipped`, `posted`, `postedDate`. `transactionId` is unchanged.

- [ ] **Step 1: Write failing unit tests** for `getEffectiveDateISO`: posted wins over slip; scheduled == today is not slipped; 14 days old slips, 15 does not; cleared-without-postedDate keeps scheduled; `interest`/`reconciliation`/`rollover` never slip; slip disabled returns scheduled. Projection tests (fixture app with one account, an income on 12/5 and a bill on 12/4, `jest.useFakeTimers().setSystemTime`): Cleared income with `postedDate: '2026-12-04'` appears before the bill and the running balance (via `getLedgerTransactions`) includes it on 12/4; with `ledgerSlipLateItems: true` and today 12/10 an uncleared 12/8 bill gets `date` 12/10, `dueDate` '2026-12-08', `slipped: true`, and `transactionId` still ends `|2026-12-08`; both uncleared transfer legs slip identically; a 401(k) loan row slips like a normal debt row; setting off + no `postedDate` yields output deep-equal to the pre-change output (snapshot taken from a run before the edit).
- [ ] **Step 2: Run to verify failure.** `npx jest tests/unit/ledgerEffectiveDate.test.js tests/unit/projectionPostedDate.test.js`. Expected: FAIL.
- [ ] **Step 3: Implement.** `getEffectiveDateISO` is pure and uses `dateToISO` from `utils.js` for formatting. In `projectionCore.js` add a post-pass over every `accountMap[*].txs` before the existing sort: read `slipEnabled` from `app.settings` (`s.key === 'ledgerSlipLateItems' && s.value === true`), `todayISO` from `utils.js`, set `tx.scheduledDate = tx.date`, then `tx.date = new Date(`${iso}T00:00:00`)` when the date moved. Change the sort comparator to date, then rows with `posted` first (stable otherwise). Do not touch `monthStartTxCounts` interest logic. `getProjectionBuildCount` behaviour unchanged. The projection cache is render-scoped and synchronous, so no key change is needed.
- [ ] **Step 4: Run to verify pass.** Same Jest command plus the full `npx jest` (projection/forecast/net worth tests must stay green).
- [ ] **Step 5: Commit.** `git commit -m "feat: effective posted/slipped dates in the ledger projection"`.

---

### Task 3: Settings toggle for slip

**Files:**
- Modify: `index.html` (Advanced page near `#settingReconciliationAdjusts`, ~line 2334), `src/settingsBackup.js` (~line 51), `src/locales/en.js`, `es.js`, `pl.js`, `src/settingsSchema.js` (already has the constant)
- Test: `tests/features/test_ledger_posted_date.py` (first test), `tests/unit/settingsSchema` existing guard

**Interfaces:**
- Consumes (Task 2): `LEDGER_SLIP_LATE_ITEMS`.
- Produces: checkbox `#settingLedgerSlipLateItems` (`role="switch"`), saved on `change` via `setSetting(app, LEDGER_SLIP_LATE_ITEMS, checked)`, then `app.refreshCurrentPageData()`; keys `settings.ledgerSlipLate` and `settings.ledgerSlipLateHelp` in all three locales.

- [ ] **Step 1: Write the failing Playwright test** `test_slip_setting_saves_and_moves_late_row`: pin clock to 2026-12-10, seed an account plus an expense scheduled 12/8 with `seed_state`, open Settings > Advanced, toggle the switch, `wait_for_api(page, '/api/settings', ...)` for the `ledgerSlipLateItems` row, open Ledger and assert the row shows an "overdue" badge and its balance applies on 12/10.
- [ ] **Step 2: Run to verify failure.** `pytest tests/features/test_ledger_posted_date.py -v` against a local stack (see CLAUDE.md; never two pytest processes per stack). Expected: FAIL.
- [ ] **Step 3: Implement** the toggle row following the `settings-toggle-row` markup of the reconciliation switch, `settingsBackup.js` `setChecked` binding, change handler, locale strings (real translations), and confirm the settings-only export test still passes (the key is boolean, no account ids).
- [ ] **Step 4: Run to verify pass** (Task 4 supplies the badge; this test finishes passing after Task 4 - mark it `# depends-on: task 4` and run it again there).
- [ ] **Step 5: Commit.** `git commit -m "feat: setting to count overdue ledger items from today"`.

---

### Task 4: Ledger UI - posted-date prompt, badges, edit

**Files:**
- Create: `src/ledgerPostedDateModal.js`
- Modify: `src/ledger.js` (checkbox handler ~line 752; row rendering ~line 511; bulk handlers ~lines 789-807 only to pass a default date), `src/ledgerCleared.js`, `sw.js` (`PRECACHE_URLS`), `src/locales/{en,es,pl}.js`, `src/styles.css` or the existing ledger section (no CSS nesting)
- Test: `tests/features/test_ledger_posted_date.py`, `tests/unit/ledgerPostedDateModal.test.js` (pure parts only)

**Interfaces:**
- Consumes (Tasks 1-2): `setLedgerCleared(app, id, cleared, postedDate)`, `isValidPostedDate`, output fields `dueDate`, `slipped`, `posted`, `postedDate`.
- Produces: `export function openPostedDateModal(app, tx, { onConfirm, onCancel }): void` in `ledgerPostedDateModal.js`; modal id `#ledgerPostedDateModal`, date input `#ledgerPostedDateInput`, buttons `#ledgerPostedDateConfirmBtn`, `#ledgerPostedDateCancelBtn`. Default input value = `tx.dueDate`, or today when `tx.slipped`. Out-of-range or invalid date shows `markFieldInvalid` error (keys `ledger.postedDateInvalid`), confirm disabled while busy (`withBusy`). Escape/Cancel/overlay click call `onCancel` and the checkbox reverts. Modeled on `openRecurringMarkPaidModal` (`src/recurringPaid.js:280`) including focus trap and focus restore, plus `makeBackgroundInert`.
- Produces: a Cleared row with `posted` shows "posted 12/4 (due 12/5)" (using `formatShortDate`); a slipped row shows an "overdue, due 11/28" badge with text, not colour alone; a Cleared row gets an edit-date button `data-ledger-edit-posted="<txId>"` named `ledger.editPostedAria` with the row name.

- [ ] **Step 1: Write failing Playwright tests** (all using `pin_clock`, `seed_state`, `wait_for_api('/api/ledger-cleared', ...)`): (a) ticking Cleared on a 12/5 paycheck opens the prompt defaulting to 2026-12-05, setting 2026-12-04 and confirming moves the row above a 12/4 bill and the 12/4 balance includes the paycheck, and the API row has `postedDate`; (b) Escape leaves the checkbox unchecked and no API row; (c) unticking a posted row removes the entry and returns the row to 12/5; (d) a date 20 days away shows the error and does not save; (e) bulk "clear" on two rows saves them with no `postedDate` and no prompt; (f) editing the date of a Cleared row re-sorts the grid. Jest: modal date validation helper only.
- [ ] **Step 2: Run to verify failure.** `pytest tests/features/test_ledger_posted_date.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement.** Checkbox `onchange`: when `checked`, revert the box immediately, open the modal, and on confirm call `setLedgerCleared(app, txId, true, iso)`, `app.syncRecurringPaidFromLedger([txId])`, `renderLedgerPage(app)`; when unchecked keep today's path. Bulk clear passes the row's scheduled date (today for slipped rows) as `postedDate` only when it differs from the scheduled date. Add `ledgerPostedDateModal.js` to `PRECACHE_URLS`; `ledger.js` imports it statically (it is not a lazy module - confirm it is not on the lazy list and `tests/unit/firstPaintModules.test.js` budget still passes).
- [ ] **Step 4: Run to verify pass.** Same pytest file (includes Task 3's test) and `npx jest`.
- [ ] **Step 5: Commit.** `git commit -m "feat: posted-date prompt and overdue/posted badges on the Ledger"`.

---

### Task 5: Recurring Mark-as-paid date and other consumers

**Files:**
- Modify: `src/recurringPaid.js` (`openRecurringMarkPaidModal`, `applyRecurringPaidEdits`, `getRecurringOccurrenceLegs` call to `setLedgerCleared`), `src/reconciliation.js` / `src/reconciliationExport.js` only if they read scheduled dates, locale files
- Test: `tests/features/test_recurring_paid_ledger_sync.py` (extend), `tests/unit/postedDateConsumers.test.js`

**Interfaces:**
- Consumes (Tasks 1-2): `setLedgerCleared(..., postedDate)`.
- Produces: per-occurrence optional date input `#recurringPaidDate-<i>` in the Mark-as-paid modal (default = occurrence date; validated with `isValidPostedDate`); `applyRecurringPaidEdits` edits gain `postedDate: string | null`; unmark removes it.

- [ ] **Step 1: Write failing tests:** Jest: a Cleared posted-date row appears at its posted date in `getAccountForecastSeries` month buckets, in `notificationsCore` overdrawn projection (low balance falls on the posted day), and in the calendar feed ordering; Playwright: Mark-as-paid with a date of 12/4 for a 12/5 template sets `postedDate` and the Ledger row moves; unmark clears it; `paidMonths` still derives from the scheduled occurrence.
- [ ] **Step 2: Run to verify failure.** `npx jest tests/unit/postedDateConsumers.test.js` and the pytest file.
- [ ] **Step 3: Implement** the modal field and plumbing. Verify, and adjust only where a test fails, that reconciliation statement-range selection (`getExpectedTransactionsInRange`) uses the effective date; if it reads `scheduledDate`/keys, switch it to `tx.date`.
- [ ] **Step 4: Run to verify pass.** Plus `tests/features/test_reconciliation*.py`.
- [ ] **Step 5: Commit.** `git commit -m "feat: posted date for recurring mark-as-paid; effective date in consumers"`.

---

### Task 6: Docs, versioning, CI shard

**Files:**
- Modify: `CHANGELOG.md`, `src/utils.js` (`APP_VERSION`), `sw.js` (`CACHE_NAME`), `src/ui.js` (`WHATS_NEW_ENTRIES`), `docs/architecture/features.md` (new entry), `docs/architecture/testing.md` if shard text changes, `.github/workflows/ci.yml` (add `tests/features/test_ledger_posted_date.py` to a shard, keep under ~360 s), `ACCESSIBILITY.md` only if a known limitation changes
- Test: existing `test_versioning.py`, `test_pwa.py`, `test_whats_new.py`, `test_ci_shard_coverage.py`, `test_community_files.py`

**Interfaces:** none new.

- [ ] **Step 1: Run the guards first** (`pytest tests/features/test_ci_shard_coverage.py tests/features/test_versioning.py -v`); expect FAIL for the unsharded new test file.
- [ ] **Step 2: Implement** the doc and version edits; new minor above `main`; `features.md` entry named "Posted date and late items" recording the due-month report rule, the 14-day lookback, the key-stays-scheduled rule and the slip-is-derived rule.
- [ ] **Step 3: Run the full local gate.** `tools/ci-local.sh --quick`, plus `npm run test:unit`, the server suite, and `pytest tests/features/test_ledger_posted_date.py tests/features/test_ledger.py tests/features/test_recurring_paid_ledger_sync.py -v`. Expected: all PASS. Recheck migration number against `origin/main` before pushing.
- [ ] **Step 4: Commit and open a draft PR** (do not merge; owner merges).
