# Posted transactions: store what happened, project what will (design)

Status: approved 2026-12-07. Issue #690. Implementation is split into stages (#810 to #814); stage 1 (#810, the table, route, sanitizer and import/export foundation) shipped in 8.18.2; stage 2 (#811, post on Cleared, projection merge, backfill) shipped in 8.19.0 with two rulings against this text: the slot match applies to any month (not only non-future ones), and it may cross accounts for a non-transfer so an account change cannot duplicate a posted occurrence; deriving `paidMonths` from posted rows and the "Mark both" transfer action moved to a follow-up. Stage 3 (#812) is split in two: 3a (8.19.1) writes Cleared marks to posted rows only, keeps legacy keys that have no row (owner ruling 2026-12-09: orphans are kept indefinitely) and derives a recurring month's paid state from rows (#816, "Mark both" shipped in 8.19.3); 3b (8.19.2, migration 060) deletes only the legacy Cleared rows a posted row already covers, with a `down()` that rebuilds them. Stage 4 (#813, 8.20.0) shipped with two owner rulings: a month is closed once it ended more than 14 days ago (the slip lookback), and a user with the slip setting on is never auto-posted; the job acts on one month per closed-month period. The backup carries `APP_VERSION` and no separate format version, so "bump the export format version" was met by adding the `postedTransactions` field, which older backups simply lack.

## Intent and the why

Today the whole Ledger is regenerated from templates on every render
(`buildProjectedAccountTransactions` in `src/projectionCore.js`). What actually
happened lives in two side maps keyed `type|id|accountId|date`
(`ledgerAmountOverrides`, `ledgerClearedTransactions`, the latter now carrying an
optional `postedDate` since 8.11.0) plus the derived `paidMonths` cache. Three
problems follow:

1. **Edits rewrite history.** Changing a template's day, account or weekend rule
   regenerates past months from the current template, so past balances and
   reports move. (Amount edits are already safe for future changes through
   effective-dated amounts, #678; they do not protect a past occurrence's
   amount from a retroactive edit.)
2. **Fragile keys.** Both maps embed the scheduled date and the source id. A date
   change orphans an entry (the known limit in #434, the reason for the #624
   confirm dialog). Import (`ledgerKeyRemap.js`, #520) and Undo
   (`planLedgerRekey`, #577) carry remap code only because of these keys.
3. **No stable thing for a bank import to match** (#260/#269). "Actual" is spread
   over a projected row, an override entry and a Cleared entry.

The owner clears items daily and wants the posted balance to match the bank
(posted-date spec, 2026-12-01). Posted rows make that record permanent.

## Goals

- A **posted transaction** is a stored row holding the actual amount, account,
  posted date, cleared time, memo and a frozen snapshot of what the occurrence
  was (name, category, type, transfer pairing).
- A posted occurrence is **immune to template edits**: amount, day, weekend rule,
  account, rename and delete of the source leave it unchanged.
- The **future stays projected** from templates. Forecast, Plan, notifications
  and calendar feeds keep working from templates.
- Un-posting restores the projected occurrence.
- A row a bank import can match, with room for the match reference, so #269 needs
  no schema rework.
- Existing Cleared and override data converts with balances and reports
  unchanged, proven by a before/after snapshot test.

## Non-goals

- Bank import itself (#269). This spec only reserves the fields it needs.
- Changing which templates exist, the weekend rule, or the late-item slip
  (8.11.0). Slip stays a display rule on **unposted** rows.
- Posting `interest` rows. They are computed from the running balance and stay
  projected in v1. Reconciliation entries and manual transactions are already
  stored and unchanged.
- Making uncleared overrides robust. They stay in the override map (see Overrides).

## Anti-goals (a failure even if it technically works)

- Freezing something that did not happen. A slipped (overdue, unpaid) item is
  never posted by automation.
- Posting rows silently for people who never use Cleared without them being able
  to see and turn that off.
- Any report, balance or Forecast number moving when the migration runs.
- A second source of truth for "paid" that can disagree with the Ledger.

## Constraints (from CLAUDE.md and the code)

- `projectionCore.js`, `ledgerStateCore.js` and the new pure posted-row helpers
  are pure shared modules (also run by the server for notifications, calendar and
  the net-worth snapshot via `loadUserState`): no DOM, network, `ui.js`,
  `postgresSync.js` or `settings.js` imports.
- A new CRUD resource follows the checklist in CLAUDE.md ("Adding a CRUD
  resource"): table with `row_version`, route `columns`, `POSTGRES_RESOURCE_ENDPOINTS`,
  `USER_STATE_COLLECTIONS`, `CRUD_RESOURCES`, `RESOURCE_TABLES`, `RESOURCE_PARENTS`,
  `KEY_FNS`, `AUDITED_TABLES`, `AUDIT_TABLE_ORDER`, a `history.table.*` key. Server
  tests check each list.
- A new persisted field needs a sanitizer, a migration, a route `columns` entry
  and import coverage (`fieldParity.test.js`). A validity rule is an exported
  `isValidPostedTransaction()` used by `sanitizeParsedState` and the route.
- Every code path that sets Cleared on a recurring row calls
  `app.syncRecurringPaidFromLedger(txIds)`; with posted rows this becomes "after
  posting or un-posting".
- Migration numbers must exceed the newest on `main` at merge time, be idempotent,
  and carry a `MIGRATION SAFETY NOTE` where they touch existing data.
- Live refresh: a new `_ledger*` field set by `loadFromPostgres` joins
  `VIEW_STATE_FIELDS`. Code that replaces the collection wholesale calls
  `seedShadows(app)`.
- Import is one transaction through `runImport`; a new keyed Ledger type needs a
  `SOURCE_MAP_BY_TYPE` entry only while the legacy maps exist.
- Strings through `t()` in `en.js`, `es.js`, `pl.js`; new overlays follow the
  overlay, Escape, inert and 44px rules.

## Approaches considered

1. **Extend `manual_transactions`** with `sourceType`, `sourceId`, `occurrenceDate`.
   Reuses CRUD, audit, import and Undo. Rejected: every report treats a manual
   outflow as an expense and an inflow as income, so posted transfer legs,
   401(k) loan payments and debt payments would be misclassified, and "manual"
   would stop meaning one-off.
2. **A new `posted_transactions` table (chosen).** Stable identity, a frozen
   snapshot, room for bank-match fields. Costs the full new-resource checklist
   and a projection merge.
3. **Snapshot on the existing Cleared entries** (keep the composite keys). Smallest
   change. Rejected: it keeps the fragile keys and remap code, and gives bank
   import nothing stable to match.

The owner chose approach 2.

## Design

### Data model

Table `posted_transactions` (one per user, `row_version integer NOT NULL DEFAULT 1`):

| Field | Meaning |
|---|---|
| `id` | row id |
| `accountId` | FK `accounts`, `ON DELETE CASCADE` (account deletes already are not undoable) |
| `sourceType` | the Ledger row type: `income`, `bonus`, `debt`, `bill`, `expense`, `transfer`, `recurring`, `savings` (the keyed types in `ledgerKeyRemap.js`; not `manual`, `interest`, `reconciliation`) |
| `sourceId` | id of the source record. **No foreign key**: it spans several tables, and the row must outlive the source. Treated as an opaque value |
| `occurrenceDate` | the scheduled date the occurrence had (YYYY-MM-DD), i.e. the date segment of the legacy key |
| `postedDate` | date it hit the account; defaults to `occurrenceDate` |
| `amount` | actual signed amount for this account's leg (income and transfer-in positive, outflow negative) |
| `name`, `category` | snapshot at posting time, so renaming or deleting the source does not change history |
| `memo` | free text |
| `clearedAt` | timestamp of the act that posted it |
| `transferGroupId` | shared id of the legs of one transfer, else null |
| `autoPosted` | true when created by the opt-in month-close job and not yet confirmed |
| `bankRef` | nullable reserved column for #269 (match reference); unused in v1 |
| `createdAt`, `row_version` | standard |

Unique index `(user_id, source_type, source_id, account_id, occurrence_date)`
mirrors the legacy key one-to-one, so backfill and idempotent re-runs are exact.
Secondary index `(user_id, account_id, posted_date)` for date-window reads.

### Projection

`buildProjectedAccountTransactions` keeps generating occurrences from templates,
then merges posted rows in `applyEffectiveDates`' neighbourhood:

1. Index posted rows once per build in a `Map` keyed by the unique key (O(1) lookup;
   build cost stays linear in occurrences + rows).
2. **Exact match:** a generated occurrence whose key equals a posted row is dropped
   and the posted row is emitted in its place (its own amount, snapshot name and
   category, `postedDate` as its date, `posted: true`, `scheduledDate =
   occurrenceDate`).
3. **Slot match (the template-edit case):** a posted row whose `occurrenceDate` has
   no generated twin (the template's day or weekend rule changed) is still emitted,
   and it suppresses one still-unmatched generated occurrence of the same source,
   account and calendar month, earliest first, provided that month is not in the
   future. This stops a day edit from producing a duplicate. Posted rows whose
   source no longer exists or no longer generates anything for that month are
   emitted as is.
4. Posted rows are emitted even when the source was deleted (the account still
   exists), so history survives.
5. The late-item slip applies only to **unposted** rows. Posted rows never slip
   or move except by their `postedDate`.
6. Posted rows outside the requested window are skipped by the same
   month-window test the builder uses for reconciliation entries.

The Cleared map and override map remain readable during the transition (see
Staged rollout); a legacy Cleared key with no posted row still behaves as today.

### Posting and un-posting

- **Posting.** Marking a projected occurrence Cleared (any of the current paths:
  Ledger tick, bulk clear, Recurring mark-as-paid) creates the row from the
  occurrence's *current effective* values (override amount if present, else
  `getAmountOn`), with the chosen posted date. The posted-date prompt from 8.11.0
  stays. Re-posting an already posted occurrence edits the row.
- **Editing a posted row's amount** edits the row, not the override map.
- **Un-posting** deletes the row; the projected occurrence reappears (with its
  template amount, or with a legacy override if one still exists). Un-posting is
  audited by the existing audit log and undoable like other deletes.
- **Bank-matched rows** (`bankRef` set, #269): un-post is refused until the match
  is removed, so a bank line is never left pointing at a deleted row.
- **Source deleted or renamed:** posted rows are kept with their snapshot. The UI
  shows the snapshot name and, for a missing source, no link back.

### Transfers

Each leg is its own row, linked by `transferGroupId`. Banks post the two sides
on different days and across institutions, and today each leg already has its own
Cleared state, so independent rows keep the current semantics. A "Mark both"
convenience posts both legs together. A recurring occurrence is **Paid** when
every one of its legs is posted (unchanged definition, now read from rows). Report
classifiers keep skipping transfer legs through `isTransferLegTx`; posted transfer
legs carry `type: 'transfer'` and the same leg flags.

### Overrides

- An override on a **posted** occurrence folds into the row's `amount`; its key is
  removed at conversion.
- An override on an **unposted** occurrence stays in `ledgerAmountOverrides`
  (it still has a fragile key; that limit stays documented). It folds into the
  row when the occurrence posts.

### paidMonths

Stays a derived cache read by `calendarFeed.js`, the server's `calendarGenerator.js`
and `isOverdue`. After conversion `reconcileRecurringPaidState` derives it from posted
rows (a month is listed iff every occurrence in it has a posted row).

### Auto-posting at month close (opt-in)

- Setting `autoPostClosedMonths` (add to `settingsSchema.js`, Settings control,
  locale keys), **off by default** because it acts on data.
- A job in the `JOBS` registry, idempotent, never started from `createApp()`.
  For each user with the setting on, it posts occurrences in **closed** months
  (the month has ended) that are unposted and **not slipping**, at their scheduled
  date and amount, with `autoPosted = true`.
- **A slipped item is never auto-posted.** With the slip setting on, every overdue
  unposted item is slipping, so it stays projected, stays visible as overdue and
  keeps rolling forward until it is cleared or a bank import matches it. Auto-post
  is therefore aimed at people who do not use Cleared and have the slip setting
  off. The owner's flow (clear daily, slip on) is unaffected.
- Auto-posted rows show an "auto-posted" marker and a one-click "Confirm" that
  clears the flag. A later bank match corrects the row in place.
- Example: a bill due the 31st, paid on the 2nd, is cleared with `postedDate` the
  2nd. The row keeps `occurrenceDate` the 31st (old month's occurrence) and sits
  on the 2nd in the running balance.

### Migration and backfill

- **Migration 1** only creates the table and indexes (idempotent, trivial `down`
  that drops an empty-in-practice table at that stage).
- **Backfill is code, not SQL**, because it needs the pure projection and
  effective-dated amounts. A one-time, idempotent, per-user converter (a pure
  function used by both a server startup job guarded by a marker row and by import
  of old backups) walks every Cleared key: resolve the source and its occurrence,
  take the override amount if any (else `getAmountOn` for that date), snapshot name
  and category, write the row with `ON CONFLICT DO NOTHING` on the unique key.
- Cleared keys whose source or occurrence can no longer be resolved (the orphans
  the #434 limit already produces) are **left in place and reported**, never
  deleted or guessed.
- **Phase 3 removes the legacy Cleared keys** only after a user's converter run
  reports zero unresolved-and-unreported keys; that migration needs a `down()` that
  rebuilds Cleared keys from posted rows so it cannot lose data, and a
  `MIGRATION SAFETY NOTE` naming what a rollback discards (anything posted after the
  cutover that has no legacy key, e.g. auto-posted or bank-matched rows).
- Verification: a seeded dataset (recurring, debts, 401(k) loan, transfers,
  bonuses, weekend rule, effective-dated amounts, overrides, slip on and off) is
  snapshotted before conversion (every account's month balances, Reports totals,
  Forecast series, paidMonths) and compared after. Any difference fails.

### Import and export

- Backups include `postedTransactions`; bump the export format version. Old backups
  (no such field) import unchanged and run through the same converter.
- `postedTransactions` joins `CRUD_RESOURCES` after all source collections (the
  create order rule); `sourceId` is remapped per `sourceType` with the existing
  `ledgerIdMaps`, `accountId` through the account map; `transferGroupId` is regenerated
  per import so merges never collide. `KEY_FNS` dedupes on
  `(sourceType, sourceId, accountId, occurrenceDate)`. A row whose source cannot be
  mapped imports with its snapshot and a `coerced` warning (history is kept).
- `ledgerKeyRemap.js` and the Undo re-key path keep serving unposted overrides
  and shrink only when those become robust (out of scope here).

### Other touch points

- **Reports, Forecast, Spending, category budgets, notifications, reconciliation,
  net worth, calendar feeds** all consume the projection output or
  `getLedgerTransactionsForMonth`, so they pick posted rows up through the
  projection. The implementation must verify each, plus the server-side copies
  (`loadUserState`, `calendarGenerator.js`, notifications job), against the
  before/after snapshot. Reports, Forecast and Health derive from the same data:
  check all three.
- **Projection cache** (`src/projectionCache.js`): the posted-row collection is
  part of its invalidation, and the map stays read-only to consumers.
- **Live refresh**: posted rows are a collection loaded by `loadFromPostgres`; the
  refresh defers while a write is pending, as for other collections.
- **Audit log and Undo**: `AUDITED_TABLES` entry, `history.table.posted_transactions`;
  un-post is an undoable delete type that restores the row.

### Security and scale

- Server-side: sanitizer plus `isValidPostedTransaction` (finite non-zero amount,
  valid dates, known `sourceType`, bounded text lengths, enum check); route
  scoped by `user_id` on every query; `accountId` ownership checked like other
  account-referencing routes; `sourceId` is never trusted as a foreign key or used in
  dynamic SQL. Read-only API tokens may read, not write.
- No inline styles, no `innerHTML` with raw values: names go through `escapeHtml()`.
- Scale: a user accrues on the order of hundreds of posted rows per year. The
  projection builds an in-memory index once per build, and the table is read with
  the unique and date indexes. If a user's history grows large, boot can load a
  date window (recent N months) and fetch older rows on demand; the spec reserves
  the `(account_id, posted_date)` index for that but does not require it in v1.
  Bulk writes (backfill, auto-post, import) go in batches inside one transaction
  per user, never one request per row from the client
  (`mapWithConcurrency`/`POST /api/import`).

## Staged rollout

1. **Foundation (no behavior change):** table, sanitizer, validity, CRUD route,
   audit, import/export, all resource checklist entries, `loadUserState`.
2. **Post on Cleared and project posted rows:** dual-write (Cleared map still
   written), the projection merge with slot matching, the backfill converter and
   the before/after snapshot test, UI marks, `paidMonths` derivation.
3. **Cutover:** posted rows become the source of truth for Cleared; legacy Cleared
   keys removed with the safe migration; override folding; Undo and
   `ledgerKeyRemap` simplified accordingly.
4. **Auto-post at month close** (opt-in setting and job).
5. **Bank import matching on top (#269):** populate `bankRef`, match projected
   occurrences to import rows, post on match.

Each stage is shippable alone and each follows the version, changelog and
What's-new rules in CLAUDE.md.

## Acceptance (for the implementation)

- [ ] Editing a template's amount, day, account or weekend rule leaves every posted
      occurrence unchanged, with no duplicate row for the edited month.
- [ ] Deleting or renaming a source leaves its posted rows and their displayed name.
- [ ] Existing Cleared and override data converts with balances and reports
      unchanged (before/after snapshot of a seeded dataset); unresolvable keys are
      reported, not dropped.
- [ ] Un-clearing restores the projected occurrence; a bank-matched row refuses
      un-post.
- [ ] Transfers post per leg with a shared group; Paid means all legs posted.
- [ ] A slipped item is never auto-posted; auto-post is off by default.
- [ ] Positive and negative tests at each layer: sanitizer and validity (bad
      amount, date, type, over-length text), route (ownership, 400s, row-version
      conflict), projection (exact match, slot match, deleted source, future month),
      converter (idempotent re-run, orphans), import (old and new backups, id remap,
      dedupe), and Playwright (post, edit template, un-post, month close).

## Left to the builder

Exact SQL types and index names; UI treatment of the posted and auto-posted badges
within the existing row layout; the converter's progress reporting; whether a v1
date-window load is needed once real row counts are measured.

## Open questions for the owner

None blocking. Calls made without the owner and flagged for review: independent
per-leg transfer rows (the issue said "likely both legs together"); `interest` not
posted in v1; no foreign key on `sourceId`; uncleared overrides stay in the
override map; auto-post off by default.
