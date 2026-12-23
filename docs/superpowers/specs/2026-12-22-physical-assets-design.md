# Physical assets (#936): design

Date: 2026-12-22. Issue: #936. Status: approach A approved (a separate collection). The builder-check questions are answered (see "Owner decisions"). This is the design for review.

## Intent

Net worth today counts only accounts. A homeowner's mortgage or a car loan therefore counts as debt, while the house or car it paid for counts as nothing. For a homeowner, net worth and Health's debt-to-asset ratio are wrong by six figures. The fix is to let the user record what they own (a home, a vehicle, land, valuables), how its value changes over time, and which loan it secures. That gives:

- net worth that includes them (the live figure, the monthly snapshots and the trend);
- the equity and loan-to-value of each asset.

Spendable money must not change: an asset is never cash.

Success: a user with a $400k home and a $300k mortgage adds the home and links the mortgage. Then:

- Health's net worth and debt-to-asset ratio move to the right figures.
- Reports > Net Worth shows the property.
- The home's card reads "Equity $100,000 · LTV 75%".
- The Ledger, Forecast, Surplus, transfers, cash flow and alerts read exactly as before.

## Goals

- A new kind of record, **asset**, with these subtypes: Home, Vehicle, Land, Valuables, Other.
- **Value models.** Every model starts from the latest value the user entered:
  - **manual:** the value stays flat until the next update;
  - **appreciate:** it grows by a yearly percentage (default 3% for Home);
  - **depreciate:** it falls by a yearly percentage (default 15% for Vehicle), never below an optional salvage value.
- An **Update value** action. It records a dated value, and earlier values are kept as the asset's value history.
- **Linked loans.** Any number of debts can be linked to one asset. Equity is the value minus the linked balances. LTV is the linked balances divided by the value.
- **Net worth includes assets:**
  - Health's net worth and debt-to-asset ratio;
  - the monthly snapshot, from both the browser and the server job;
  - the Reports > Net Worth trend, including months estimated without a snapshot;
  - the projection.
  - A new snapshot field, `propertyAssets`, records the asset part of `totalAssets`. Reports and Health show it as a separate "Property" line.
- **Selling.** A **Sold** action sets a sold date. From that date the asset stops counting, and its card moves to a collapsed "Sold" list. The Sold modal lists the linked loans, each with a pre-ticked "Paid off at the sale, archive it" checkbox; the ticked ones are archived. A note says to record the sale money as a one-off Ledger transaction. Sold itself writes no Ledger row. Delete is separate: it removes the asset outright, after a confirm modal.
- Health:
  - The debt-to-asset card shows the property line.
  - A recommendation appears when a Home asset's LTV is above 80%: "PMI may apply above 80% loan-to-value", with a link to the Home card.
- Import/export, merge, change history, the command palette search and the en/es/pl translations.
- A What's New entry under the next minor version.

## Non-goals

- Market lookups (Zillow, KBB) and any third-party call.
- **Owners:** an asset has no owners in v1, so People's per-person totals leave assets out. *(My call: joint ownership needs the account owner-split machinery. It can follow if wanted.)*
- Mortgage or auto **debt types**. Linking is the pairing.
- Depreciation schedules beyond a yearly percentage (no straight-line, no MACRS). *(My call: a yearly percentage with a salvage floor covers vehicles well enough, and it is one formula.)*
- Changing the Home Purchase tab. It keeps its own browser-only plan.

## Anti-goals

- An asset's value showing up anywhere as spendable money: the Ledger, Forecast, Surplus, transfers, cash flow, reconciliation, balance alerts, emergency-fund coverage or the account pickers. This is why assets are a separate collection: none of that code ever reads `app.assets`.
- **FIRE progress counting the house.** Health's FIRE card uses net worth without the assets *and* without their linked loans' balances: a house and its mortgage both leave, so a $400k home with a $300k mortgage does not cost FIRE progress $300k. Coast FIRE does not read the net-worth total, so it needs no change. *(My call: a home you live in does not fund retirement spending, and standard FIRE practice leaves the primary residence out.)*
- A rendering path that persists anything (the existing net-worth rule).

## Constraints (from the project)

- **No first-paint growth.** `app.js`'s static closure is capped at 54 modules and 950 KB. The valuation function goes in `netWorthCore.js`, which is already in the closure and server-shared. The Property UI goes in a new lazy module, reached through `lazyModules.js`.
- **`netWorthCore.js` stays pure.** The server imports it.
- **A new CRUD resource needs every item on the CLAUDE.md checklist:**
  - a migration: `assets` table with `row_version`;
  - a route with `columns` and `foreignKeyArrays: { linkedDebtIds: 'debts' }`;
  - `POSTGRES_RESOURCE_ENDPOINTS`, `USER_STATE_COLLECTIONS`, `CRUD_RESOURCES`, `RESOURCE_TABLES`, `RESOURCE_PARENTS` (debts), `KEY_FNS` (name + subtype);
  - `AUDITED_TABLES`, `AUDIT_TABLE_ORDER` and `history.table.assets`;
  - `sanitizeAsset` + `isValidAsset`;
  - the OpenAPI document (factory route, so no custom entry).
- **Migration number** is 076, or higher if `main` moved.
- **Import create order:** assets come after debts, so `linkedDebtIds` are remapped.
- The usual UI rules: escapeHtml everywhere, no inline styles, 44px targets on phones, a chart data table, no native dialogs, and overlays that close on Escape.

## Owner decisions (after the builder check)

- **History before assets existed:** overlay property onto pre-asset snapshots when drawing; never rewrite stored snapshots (option b).
- **Sold:** archive the linked loans, pre-ticked per loan. Record no sale money; a note points to a one-off Ledger transaction.
- My calls the owner accepted with "as recommended": month-end values for past months; one asset per loan; FIRE leaves out assets and their linked loans.

## Approaches

- **A. A separate `assets` collection** (picked by the owner). Only net worth, Health and the Property UI read it, so the no-cash-leak rule holds by construction. It costs the full CRUD-resource checklist and its own value history.
- **B. An Asset account type** (the issue's proposal). It reuses account plumbing, but 38 files (124 sites) read `app.accounts` and each would need a spendable-account filter. Future features would have to remember it too. Rejected: one missed filter puts a house into Surplus.
- **C. A "property" flag on Other accounts.** Dropped: it has B's leak risk with less structure.

## Design

### Record (`app.assets`, table `assets`)

| field | type | rule |
|---|---|---|
| id | serial | |
| name | text ≤ 60 | required |
| subtype | `home` \| `vehicle` \| `land` \| `valuables` \| `other` | default `other` |
| value | number ≥ 0 | the latest entered value |
| valueAsOf | ISO date | required; the date of `value` |
| valueModel | `manual` \| `appreciate` \| `depreciate` | default by subtype: home → appreciate, vehicle → depreciate, others → manual |
| annualRatePct | 0–50 | default 3 (home appreciate) or 15 (vehicle depreciate); ignored when manual |
| salvageValue | number ≥ 0 or null | used only when depreciating |
| purchasePrice | number ≥ 0 or null | informational, shown on the card |
| purchaseDate | ISO date or null | informational |
| linkedDebtIds | int[] | debts; FK array, nulled out when a debt is deleted. A debt can be linked to only one asset. The add/edit form leaves out debts already linked to another unsold asset, and equity counts a debt only in the lowest-id asset that links it (a per-record validator cannot see the other assets). *(My call: so equity never counts a loan twice.)* |
| valueHistory | JSON `[{date, value}]` | earlier entered values; sorted, deduped by date, at most 120 entries |
| soldOn | ISO date or null | counts strictly before this date |

**Update value** pushes the current `{valueAsOf, value}` into `valueHistory` and sets the new pair. A same-date update replaces it. The edit form changes `value` and `valueAsOf` in place, without adding history.

### Valuation (`netWorthCore.js`, pure)

- `assetValueOn(asset, isoDate)`:
  1. Returns 0 when `soldOn` ≤ the date.
  2. Picks the anchor: the latest entered pair (current or history) dated on or before the date. When no pair is that early, it uses the earliest pair, so the value is held flat back to the earliest anchor. *(My call: no back-projection before the first known value.)*
  3. **manual** returns the anchor value.
  4. **appreciate** returns `anchor × (1 + r)^(days / 365)`.
  5. **depreciate** returns `max(salvage, anchor × (1 − r)^(days / 365))`.
  6. Rounds to cents.
- `assetEquity(app, asset, isoDate)` returns `{ value, linkedBalance, equity, ltv }`:
  - `linkedBalance` sums the linked, non-archived debts' current balances: `fixedAmount` for fixed debts, otherwise `accountBalance`.
  - `ltv` is null when the value is 0.
  - A `retirementLoan` cannot be linked: the sanitizer drops it.
- `computePropertyAssets(app, isoDate)` sums `assetValueOn` over every asset.
- **Net worth wiring.** `computeNetWorthAssetsDetail` gains `propertyAssets` (the value for the month's date; "today" for the current month) and adds it to `totalAssets`.
  - Health's debt-to-asset ratio and net worth, the snapshot metrics and the server job therefore all pick it up through the one function.
  - Health's FIRE `currentNetWorth` subtracts `propertyAssets` and adds back the linked balances of unsold assets (the anti-goal above).
  - A past month's value is taken on its last day; the current month uses today. *(My call.)*
- `computeSnapshotMetrics` adds `propertyAssets` to the snapshot. The migration adds a nullable `property_assets` column with no default. Every new snapshot stores a number (0 when there are no assets). `null` means the snapshot was saved before assets existed. The sanitizer keeps `null` as null.
- **History before assets existed (owner decision: overlay at display time).** When the trend or the summary reads a snapshot whose `propertyAssets` is null, it adds the property value at that snapshot's date to `totalAssets` and `netWorth` for display. Nothing is written back.
  - An asset with a `purchaseDate` counts only on or after that date.
  - An asset without one counts at its earliest anchor value, held flat back.
  - A snapshot with a stored number (0 included) is never overlaid: a real record beats an estimate.
  - Estimated trend months (`buildNetWorthTrend`) add the property value at each month's end, with the same purchase-date rule.
- **Projection** (`computeNetWorthProjection`) starts from the latest snapshot with the overlay applied. Each future month then adds the property value at that month minus the starting value, so appreciation and depreciation show in the line.

### UI

- **Accounts page, new "Property" section** below the account list, rendered by the lazy module `src/assets.js`. It has:
  - an "Add asset" form: name, subtype, value, as-of date, model, rate, salvage, purchase price and date, linked loans as a checkbox list of active debts;
  - one card per asset, sketched below.

  ```
  🏠 Home · 12 Elm St                         Appreciates 3%/yr
  Value today  $412,300   (entered $400,000 on Jan 3, 2026)
  Linked loans  Mortgage — $298,400
  Equity  $113,900 · LTV 72%
  [Update value] [Value history] [Edit] [Sold] [Delete]
  ```

  - Sold assets sit in a `<details>` "Sold (n)" list below the cards.
- **Value history** is a modal with a Chart.js line: entered points as dots, and the model curve to today. It has `renderChartDataTable` and closes on Escape.
- **Update value** and **Sold** are small app modals with a date and an amount; Sold asks for a date only.
- **Health:** the debt-to-asset card adds "Property $X" under assets. There is one new recommendation (LTV above 80% on a Home).
- **Reports > Net Worth:** the latest-snapshot summary adds a Property line. The trend chart is unchanged in shape.
- **Command palette:** an `asset` entry in RECORD_TARGETS opens Accounts and scrolls to the card.

### What stays untouched (to be proved by tests)

- A unit test seeds accounts, debts and incomes, computes the Forecast and Surplus totals, adds an asset with a linked debt, and recomputes. The totals must be identical.
- A browser test checks that the account pickers (transfers, Ledger account filter) don't list the asset.

## Acceptance (from the issue, kept)

- One unit test per value model, including the salvage floor and a date before the first anchor.
- Equity and LTV are correct after the linked loan is paid down, and when a linked debt is deleted.
- A pre-asset snapshot (property null) shows the overlay; a snapshot storing 0 does not; the purchase date is respected.
- Sold archives the ticked loans only, and net worth on the sale date drops by equity, not by value.
- FIRE progress is the same with and without a home and its linked mortgage.
- The Forecast and Surplus totals are unchanged when an asset is added.
- An import/export round trip remaps `linkedDebtIds`, and a merge dedupes by name + subtype.
- Translations (en, es, pl) and What's New.

## Left to the builder

- File layout inside `src/assets.js`, and the CSS class names (in `styles-pages.css`).
- Locale key names under `assets.*`.
- Which shard the new browser test file joins (by measured time).
