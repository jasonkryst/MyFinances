# Posted date and late-item handling for the Ledger (design)

Status: draft for approval, 2026-12-01.

## Intent and the why

Bills and deposits are scheduled for a date, but they post earlier or later
(pay clears a day early, a card payment posts three days late). The Ledger's
running balance is the starting balance plus every row sorted by its
**scheduled** date (`projectionCore.js`, `buildProjectedAccountTransactions`).
Cleared is informational only and never moves a row. So an early payday leaves
the days before it understated, and a late bill leaves the days after its due
date overstated in outflow, until the user reconciles by hand. The owner clears
things daily (worst case every couple of days) and wants the daily balance to
match the bank.

## Goals

- **A. Posted date.** When a row is marked Cleared the user can record the date
  it actually posted. The row then sits on that date in the running balance,
  so balances match the bank for both early and late items.
- **B. Late items slip forward.** An uncleared row whose date has already passed
  counts from today forward (not from its due date), for income and outflows
  alike, so an unposted bill or paycheck stops distorting past days. The row
  keeps showing its due date so overdue items stay visible.

## Non-goals

- Per-item "usually posts N days off" offsets. The owner's timing is not
  consistent enough to plan for it. Do not add schema for it.
- Changing the weekend due-date rule (`weekendRule`), which stays a fixed rule.
- Automatic detection of early items (the app cannot know). Early items are
  handled only by A.
- Bank import / statement matching (separate work, #260/#269).

## Anti-goals (a failure even if it technically works)

- Rewriting the history of someone who never uses Cleared. B must never
  collapse a long past into "today".
- Breaking override/Cleared keys. The key `type|id|accountId|<scheduled date>`
  stays the identity; moving a row must not re-key it, orphan its override, or
  break Recurring paid sync.
- Persisting a derived "slipped" date. B is computed for display and never
  written.

## Constraints (from CLAUDE.md and the code)

- `projectionCore.js`, `ledgerStateCore.js` are pure shared modules also run on
  the server (notifications, calendar). No DOM/network imports.
- A new persisted field needs: sanitizer, migration, `columns` entry in
  `server/src/routes/ledgerCleared.js` (`fieldParity.test.js`), import path
  (`importCore.js`/`importStore.js`), and `sanitizers.js` Cleared sanitizer
  (currently drops entries without `clearedAt`, ~line 519).
- New setting goes in `settingsSchema.js` (`SETTINGS_EXPORT_SCHEMA` or
  `isAllowedSetting`), a Settings control saved on `change`, locale keys in
  `en.js`/`es.js`/`pl.js`.
- Every Cleared toggle path calls `app.syncRecurringPaidFromLedger(txIds)`.
- Migration number must exceed the newest on `main` at merge time; idempotent.
- Any new keydown/overlay/modal follows the existing overlay rules (Escape,
  `makeBackgroundInert`, `markFieldInvalid`, 44px targets, a11y names).
- Every string via `t()` with keys in all three locales.

## Approaches considered

1. **A + B (chosen).** A gives exact correctness once the real date is known and
   keeps the data model clean. B is view-only and corrects the common "bill
   hasn't posted yet" case with no action.
2. A only. Simpler, but an unposted late bill distorts balances until cleared.
3. B only. No schema, but cannot express an early deposit.
4. Per-item typical offsets (C). Rejected: owner's timing is inconsistent.

Chosen by the owner: A and B, no C.

## Design

### A. Posted date (data)

- The Cleared entry gains an optional `postedDate` (`YYYY-MM-DD`). Absent means
  "posted on the scheduled date" (all existing rows keep working unchanged).
- Migration adds nullable `posted_date date` to `ledger_cleared_transactions`;
  `down()` drops the column (MIGRATION SAFETY NOTE: a rollback discards posted
  dates). Route `columns` gains `postedDate: 'posted_date'`; the route sanitizer
  validates a real calendar date and clamps it to within the lookback window
  below of the scheduled date, else drops it to null.
- Both sanitizers (`src/sanitizers.js` Cleared map and the server
  `sanitizeClearedEntry`) preserve `postedDate`. Import/export carry it.
- `ledgerStateCore.js` gains `getPostedDate(app, txId)`.
- `setLedgerCleared(app, txId, cleared, postedDate?)` sends `postedDate` in the
  PUT. Re-posting an already-Cleared row (changing the date) goes through the
  same PUT and must not bump `clearedAt`.

### A. Posted date (UI)

- **Ticking Cleared on a Ledger row opens a small "posted on" date prompt**
  (owner's decision), defaulted to the scheduled date (today for a slipped row).
  Confirming saves the Cleared entry with that `postedDate` and re-renders the
  Ledger grid, so the row moves to its posted date and all balances update.
  Escape or Cancel leaves the row uncleared (the checkbox reverts). The prompt
  is a modal: Escape closes it, no history entry, `makeBackgroundInert`, a
  focused date input, Enter confirms, accessible names naming the item.
- The same date edit is available on an already-Cleared row (to correct it).
  Unticking removes the Cleared entry and its `postedDate`.
- Bulk clear/"clear all" skip the prompt and use each row's scheduled date
  (today for slipped rows); a posted date can be edited per row afterward.
- A Cleared row with a posted date different from its scheduled date shows
  "posted 12/4 (due 12/5)".
- The Recurring Mark-as-paid modal gets the same optional per-occurrence date.
- The date control validates through `markFieldInvalid`, rejects dates outside
  the allowed window, and goes through `withBusy`.

### A. Projection

- `buildProjectedAccountTransactions` assigns each row an **effective date**:
  `postedDate` if Cleared with one, else (B) today if slipped, else the
  scheduled date. `transactionId` keeps using the scheduled date.
- Sorting, the running balance, per-month totals, end-of-month balances and the
  monthly interest calculation use the effective date. A row whose effective
  date falls in another month is generated into that month. This requires
  building the preceding month(s) so a late item posted next month and an early
  item posted last month are not lost.
- Consumers that must use the effective date: Ledger list and balance column,
  Forecast, Health, overdrawn/low-balance notifications (`notificationsCore.js`),
  calendar feed and server `calendarGenerator.js`, reconciliation statement-range
  selection (`getExpectedTransactionsInRange`), and `paidMonths` derivation.
  Reports that bucket by month follow the effective date, consistent with the
  bank statement. The builder confirms each consumer's behavior and covers it
  with a test.

### B. Late items slip forward

- Setting `ledgerSlipLateItems` (boolean, **off by default**, since it changes
  displayed balances). Placed on the Ledger/Display Settings page.
- When on: a row is *slipped* if it is not Cleared, its scheduled date is before
  today, and it is within **14 days** of today. Its effective date becomes
  today. Rows older than 14 days stay on their scheduled date (assumed
  untracked), which protects users who never use Cleared.
- Applies to income and outflows, including transfer legs (both legs slip
  together or neither; a half-slipped transfer must not change net worth).
  Interest rows and reconciliation rows never slip. Retirement-loan rows follow
  the same rule as other debt rows.
- The row shows a "due 11/28 · overdue" badge (accessible text, not color alone).
  Ticking Cleared on a slipped row records `postedDate` = today (the day it was
  already displayed on), so clearing never makes past balances jump back to the
  due date. The user can then edit the date. (Builder: owner has not confirmed
  this default; see "Calls made".)
- Slipping is derived each render and never persisted. "Today" comes from the
  existing pinned-clock helper (`todayISO()`), so tests can pin it.
- Projection caching (`withProjectionCache`) must key on the setting and on the
  date so a stale cache cannot survive midnight.

## Open edge cases the builder must decide and test

- Posted date later than month-end carrying interest into the next month.
- A recurring occurrence paid late where the next occurrence is already due.
- Slipped transfer legs where only one account is within the window.
- Undo of a Cleared row removes `postedDate` with it.
- Server-side jobs (notifications, calendar) read the same setting; the server
  loads settings through `loadUserState.js`.

## What is left to the builder

File-level breakdown, migration number, test layout (Jest for projection core,
server tests for route/migration/field parity, Playwright for the UI and a shard
entry in `ci.yml`), CHANGELOG, version bump, `sw.js` `CACHE_NAME`, a minor-bump
`WHATS_NEW_ENTRIES` entry, and the `features.md` entry.

## Calls made without the owner (flagged for review)

- (Superseded by owner: the date prompt appears on every single-row tick; see UI.)
- Bulk clear skips the prompt (my call), since asking per row defeats it.
- Slip applies to income as well as bills.
- Setting is off by default with a fixed 14-day lookback (not configurable).
- Effective-date rule: posted date wins over slip.
- Clearing a slipped row defaults its posted date to today.
- Minor version bump (new setting, user-facing feature).
