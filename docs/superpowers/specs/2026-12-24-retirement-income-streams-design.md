# Retirement income streams (#929): design

## Why

The Retirement page turns balances into a withdrawal income, but for most US households the largest retirement income is Social Security, a pension or an annuity. None of those come from a balance. Leaving them out understates income by $1,500 to $3,000 a month, and the FIRE number (25 × annual expenses) ignores income that already covers part of those expenses.

## Goals

- A new record, the **retirement income stream**: Social Security, pension, annuity or other.
- The Retirement projection shows **guaranteed income**, **withdrawal income**, their **total**, and the **gap** against today's spending, all at the retirement target date.
- Social Security can hold up to three **claiming options** side by side, with one chosen for the plan.
- The Health FIRE number subtracts the guaranteed income that has started by the retirement date.
- Amounts follow the today's money / face value toggle (#928).

## Non-goals

- No SSA benefit formula: the user copies figures from their my Social Security statement.
- No ages or birth dates (#971). Every start is a date.
- Streams are plan figures, not transactions: they never appear in the Ledger, Forecast or Reports.
- Survivor percentage is stored and shown, but nothing is computed from it in v1.

## Decisions (owner, 2026-12-24)

1. **Claiming alternatives.** A Social Security stream holds one to three options, each a start date and a monthly amount, and marks the one the plan uses. The others are shown beside it. Other kinds have exactly one option.
2. **Amount basis per stream.** `basis: 'today'` means the amount is in today's money (as SSA statements show it). `basis: 'start'` means it is the amount paid on the start date (as pension quotes are). The app converts both for the toggle.
3. **FIRE counts streams started by retirement.** Only streams whose chosen start date is on or before the retirement target date lower the FIRE number; the card says how much, and that later streams are left out. With no target date, only streams that have already started count.

## Approaches considered

- **A. One table with an `options` JSONB array (chosen).** This is the same shape as recurring templates' `amountChanges`. It means one record, one route, one sanitizer, and import, merge and audit work as for any other resource.
- B. A child table of options. That needs real foreign keys and a cascade, plus a second resource in every checklist list, for at most three rows. The extra weight isn't worth it.
- C. Store streams in a plan setting. No row versions, no audit, no per-person remap. Rejected.

## Record

Collection `app.retirementIncomes`, table `retirement_incomes`, endpoint `/api/retirement-incomes`.

| field | rule |
|---|---|
| `name` | 1 to 80 characters |
| `kind` | `socialSecurity`, `pension`, `annuity`, `other` |
| `personId` | optional person, `ON DELETE SET NULL`, remapped on import |
| `basis` | `today` (default) or `start` |
| `colaPct` | 0 to 10, hundredths, default 0 (the yearly rise once paying) |
| `survivorPct` | null or 0 to 100, display only |
| `options` | 1 to 3 of `{ startDate, monthlyAmount }`. `startDate` is a valid date and `monthlyAmount` is 0 to 100,000. Start dates are distinct and stored sorted. Only `socialSecurity` may have more than one. |
| `chosenOption` | index into `options` |
| `archived` | boolean |
| `rowVersion` | as every resource |

`isValidRetirementIncome` holds the cross-field rules (option count by kind, `chosenOption` in range). It is shared by the sanitizer and the route.

## Arithmetic (pure `src/retirementIncomeCore.js`, server-safe, mutation-scoped)

Let `i` be the plan inflation rate (#928) and `factor(a→b)` be `inflationFactor(months between a and b, i)`.

- **Face value of the chosen option on date `d`**: 0 before its start date. Otherwise:
  - `basis 'today'`: `amount × factor(today→start) × (1 + cola)^(years from start to d)`. The amount keeps pace with prices until it starts, as SSA's indexing does.
  - `basis 'start'`: `amount × (1 + cola)^(years from start to d)`.
- **On screen**: `forView(app, faceValue, months from today to d)`. In today's money, a `today` stream with COLA equal to inflation therefore shows its statement amount.
- **Guaranteed income at `d`**: the sum over unarchived streams.
- **Retirement panel at the target date**: guaranteed (monthly), withdrawal (the existing moderate figure), total, and the gap against today's monthly spending (bills plus budgeted expenses, the FIRE card's figure) inflated to the target date. A non-positive gap shows as covered.
- **FIRE number**: `multiplier × max(0, annual expenses − 12 × guaranteed income at the target date, in today's money, counting only streams started by then)`. `computeFireNumber` changes, so Coast FIRE's default target follows; a custom Coast target is untouched.
- **Claiming comparison** (Social Security with more than one option): for each option, the monthly amount when it starts (in the view) and the date its cumulative payments pass the earliest option's (breakeven, in today's money). An option that never catches up within 40 years of the earliest start shows as never.

## Interface

- **Retirement page**: a new **Income streams** card below the projection panel. It lists each stream with its owner, kind, chosen start and the monthly amount in the current view, and has Add, Edit, Delete (undoable) and Archive.
- The form is a modal in the `assets.js` `openModal` style. It has name, kind, owner, basis (as a radio pair with a one-line explanation), COLA and survivor %, and the options. Social Security gets "Add a claiming option" (up to 3) and a "Use for the plan" radio. Field errors use `markFieldInvalid`, saves go through `withBusy`, and creates through `pgCreate`.
- **Projection panel**: a "Retirement income at {date}" block with the four figures, shown when at least one stream exists.
- **Health FIRE card**: when guaranteed income lowers the number, one line says by how much a year, and whether streams starting later are left out.
- Strings in en/es/pl (`retireIncome.*`), What's New under the next minor.

## Checklist (CLAUDE.md, "Adding a CRUD resource")

Migration 080 (higher than main's newest at merge time), route with `columns` and `foreignKeys` (`personId`), `POSTGRES_RESOURCE_ENDPOINTS`, `USER_STATE_COLLECTIONS`, `CRUD_RESOURCES` (after persons), `RESOURCE_TABLES`, `RESOURCE_PARENTS` (persons), `KEY_FNS` (kind, name and owner), `remapFk` (personId), `AUDITED_TABLES`, `AUDIT_TABLE_ORDER`, `history.table.retirement_incomes`, `fieldParity`, OpenAPI (factory routes are picked up automatically), a sanitizer in `sanitizers.js` (no new first-paint module), and an undo handler for delete.

## Tests

- **Unit**: the core arithmetic (both bases, COLA, before start, archived, the view, breakeven including never, FIRE floored at 0 when guaranteed income meets expenses, the start-after-retirement exclusion and no target date) and the sanitizer/validity rules (option count by kind, chosen index, distinct sorted dates, bounds).
- **Server**: route CRUD, validity 400s, person foreign key and `SET NULL`, import remap, merge dedupe and audit.
- **Playwright** (new file in a shard): add Social Security with three options and pick one; the panel figures; the toggle; a pension in start-date money; the FIRE card line; edit, delete and undo; and persistence across reload.

## Left to the builder

Card layout and CSS, exact string wording (plain, currency-neutral), and whether Archive sits in the row or the form.
