# Physical assets (#936) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the user record homes, vehicles, land and valuables, with a value model and linked loans, and count them in net worth, without anything reaching cash figures.

**Architecture:**
- A new CRUD resource, `assets` (its own table, route and `app.assets`), that only net worth, Health and a lazy Property UI read.
- Valuation lives in the pure, server-shared `netWorthCore.js`. Health, snapshots and the server job all get property through `computeNetWorthAssetsDetail`.
- Old snapshots (`propertyAssets` null) get property overlaid at display time, never rewritten.

**Tech Stack:** Vanilla ES modules (no build step), Node + Express + Postgres (node-pg-migrate), Jest unit tests, node:test server tests, Playwright (pytest) browser tests.

**Spec:** `docs/superpowers/specs/2026-12-22-physical-assets-design.md`

## Global Constraints

- The first-paint closure stays within 54 modules and 950 KB (`tests/unit/firstPaintModules.test.js`): no new module statically reachable from `app.js`. `src/assets.js` is reached only through `appFeatures.js` / `lazyFeature`.
- `netWorthCore.js` and `netWorthEstimate.js` stay pure: no DOM, no `ui.js` / `postgresSync.js` / `settings.js` / `storage.js` imports. The server imports them.
- **Asset fields** are as in the spec table:
  - `name` ≤ 60, required.
  - `subtype` ∈ `home|vehicle|land|valuables|other` (default `other`).
  - `value` ≥ 0 and `valueAsOf` (ISO date), both required.
  - `valueModel` ∈ `manual|appreciate|depreciate`. Defaults: home → appreciate, vehicle → depreciate, others → manual.
  - `annualRatePct` 0–50. Defaults: 3 for home and 15 for vehicle; otherwise 0.
  - `salvageValue`, `purchasePrice`, `purchaseDate`: nullable.
  - `linkedDebtIds`: int[].
  - `valueHistory`: `[{date, value}]`, sorted, deduped by date, at most 120.
  - `soldOn`: nullable date.
- **Valuation:**
  - 0 when `soldOn` ≤ date, or when `purchaseDate` > date.
  - The anchor is the latest entered pair dated ≤ date, else the earliest pair, held flat.
  - appreciate: `anchor × (1+r)^(days/365)`.
  - depreciate: `max(salvage ?? 0, anchor × (1−r)^(days/365))`.
  - Rounded to cents.
- A past month's value is taken on its last day; the current month uses today.
- A `retirementLoan` debt is never linkable (the sanitizer drops it). A debt counts in only one asset's equity (the lowest asset id wins).
- FIRE net worth leaves out property **and** the linked balances of unsold assets.
- Every user-visible string goes through `t()` with real en/es/pl translations. Use escapeHtml on every interpolation; no inline styles; no prompt/confirm/alert. Every new modal closes on Escape, calls `makeBackgroundInert`, and adds no history entries. Tappable controls are ≥ 44px on phones. Every chart gets `renderChartDataTable`.
- Migration `1755600000076_add-assets.js`, renumbered above `main`'s newest at merge time.
- PRs never bump versions. The What's New entry goes under the next minor after `APP_VERSION` (at plan time, `8.35.5` with an unreleased `8.36.0` entry on top). Read both before writing it: if `8.36.0` is still unreleased, add items to that entry; otherwise create the next minor.
- Commit titles are user-facing release notes. Commits end with the Co-Authored-By and Claude-Session lines.

## Review Focus

1. **A linked debt is deleted.** Its id stays in `linkedDebtIds`, and arrays have no FK cascade. Expected: equity and LTV ignore the missing id, and the next edit of the asset saves (the form sends only existing debt ids). If the PATCH included the stale id, it would 400 in `findUnownedForeignKeyArray`. Test in Task 6 (browser) and Task 3 (unit).
2. **An asset whose value is 0 and has a linked loan** (a written-off vehicle). Expected: LTV `null`, shown as "—", no `Infinity`/`NaN`; equity negative. Test in Task 3.
3. **`soldOn` in the future.** Expected: the asset counts until that date and shows a "Sells on …" note, not the Sold list. Test in Task 3 (value) and Task 6 (list placement).
4. **A snapshot storing `propertyAssets: 0` taken after the user had assets but before one was added.** Expected: never overlaid, because a stored number is a real record. Test in Task 4.
5. **Live refresh while the Update value or Sold modal is open.** Expected: the refresh defers, because a dialog is open, and the modal's typed value survives. Test in Task 6.

---

### Task 1: The `assets` resource on the server, and the snapshot column

**Files:**
- Create: `server/migrations/1755600000076_add-assets.js`, `server/src/routes/assets.js`, `server/test/assets.test.js`
- Modify:
  - `src/sanitizers.js`: `sanitizeAsset`, `isValidAsset`, `sanitizeNetWorthSnapshot`.
  - `server/src/apiRoutes.js`: mount `/assets`.
  - `server/src/jobs/loadUserState.js`: `USER_STATE_COLLECTIONS.assets`.
  - `server/src/routes/auditLog.js` and `src/changeHistoryCore.js`: `AUDITED_TABLES`, `AUDIT_TABLE_ORDER`, and the collection map entry `assets: { collection: 'assets', path: '/api/assets', recreate: true }`.
  - `server/src/routes/netWorthSnapshots.js`: column `propertyAssets: 'property_assets'`.
  - `src/locales/{en,es,pl}.js`: `history.table.assets`.
  - `server/test/helpers/testDb.js`: add `assets` to the truncate list.
  - `server/test/migrations.test.js`: the `user_id` index map.
  - `server/test/fieldParity.test.js`: the `assets` minimal record.
- Test: `server/test/assets.test.js`, `tests/unit/sanitizers.test.js`

**Interfaces:**
- Produces:
  - Table `assets` with columns `id bigserial PK, user_id → users ON DELETE CASCADE, name, subtype, value numeric(14,2), value_as_of date, value_model, annual_rate_pct numeric(5,2), salvage_value numeric(14,2) NULL, purchase_price numeric(14,2) NULL, purchase_date date NULL, linked_debt_ids integer[] NOT NULL DEFAULT '{}', value_history jsonb NOT NULL DEFAULT '[]', sold_on date NULL, created_at, updated_at, row_version integer NOT NULL DEFAULT 1`. It has an index on `user_id`, and CHECKs on subtype and value_model.
  - `net_worth_snapshots.property_assets numeric(14,2) NULL`, with no default.
  - `sanitizeAsset(record) → Asset | null`, applying the Global Constraints defaults.
  - `isValidAsset(asset) → boolean`: true when the name is non-empty and `valueAsOf` is valid.
  - `sanitizeNetWorthSnapshot`: `propertyAssets` is a finite number ≥ 0, or `null` when absent.
  - The route: `createCrudResource({ table: 'assets', jsonColumns: ['valueHistory'], foreignKeyArrays: { linkedDebtIds: 'debts' }, requiredFields: ['name', 'valueAsOf'], ... })`, validated through `validatedSanitizer(sanitizeAsset, isValidAsset)`.

- [ ] **Step 1: Write the failing unit tests** in `tests/unit/sanitizers.test.js`:
  - `sanitizeAsset applies subtype defaults`. `{name:'Car', subtype:'vehicle', value:20000, valueAsOf:'2026-01-01'}` gives `valueModel 'depreciate'`, `annualRatePct 15`, `linkedDebtIds []`, `valueHistory []`, `soldOn null`.
  - Subtype `home` gives `appreciate`/3. An unknown subtype gives `other`/`manual`/0.
  - `annualRatePct: 80` gives 50; `value: -5` gives 0.
  - `valueHistory` with 130 entries, duplicates and an invalid date comes back sorted, deduped by date (the last wins), with at most 120 entries (the newest kept) and the invalid entry dropped.
  - `linkedDebtIds: ['3', 3, 'x', 4]` gives `[3, 4]`.
  - `isValidAsset` is false for an empty name or a missing `valueAsOf`.
  - `sanitizeNetWorthSnapshot` keeps `propertyAssets: null` when the field is absent, and `1234.5` when it is given.
- [ ] **Step 2: Run** `npm run test:unit -- sanitizers`. Expected: FAIL, because `sanitizeAsset` is not exported.
- [ ] **Step 3: Implement** the sanitizer functions in `src/sanitizers.js`. Add `assets` to `sanitizeParsedState` through `_sanitizeRecordArray`, so import warnings work.
- [ ] **Step 4: Run** the unit tests. Expected: PASS.
- [ ] **Step 5: Write the failing server tests** in `server/test/assets.test.js`, following `planHistory.test.js`:
  - A POST/GET/PATCH/DELETE round trip, with `valueHistory` returned as an array and `linkedDebtIds` as numbers.
  - A POST with another user's debt id answers 400.
  - A PATCH of `value` alone on an asset whose linked debt has since been deleted answers 200 (Review Focus 1: only patched array fields are checked).
  - A `net_worth_snapshots` PUT without `propertyAssets` stores NULL, and one with `0` stores 0.
- [ ] **Step 6: Write** the migration (idempotent, with `IF NOT EXISTS` and a `MIGRATION SAFETY NOTE`: a rollback drops every asset and the property column), the route and every registration in Files. Run the server suite per `docs/architecture/testing.md`.
  - Expected: `assets.test.js`, `fieldParity`, `migrations`, `openapi`, `auditLog` and `jobs` all PASS.
- [ ] **Step 7: Commit:** `feat: assets resource and snapshot property column (#936)`.

### Task 2: Client storage, import/export, merge and deletion

**Files:**
- Modify:
  - `src/storage.js`: `POSTGRES_RESOURCE_ENDPOINTS.assets = '/api/assets'`, plus the reset line.
  - `src/app.js`: `this.assets = []`, and the `liveRefresh` collection list next to the others at line ~424.
  - `src/importCore.js`: `CRUD_RESOURCES` entry after `debts`, and `remapAssetDebtIds` on both the replace and merge paths.
  - `src/resourceDeletion.js`: `RESOURCE_TABLES['/api/assets'] = 'assets'` and `RESOURCE_PARENTS['/api/assets'] = ['/api/debts']`.
  - `src/mergeDedupe.js`: `KEY_FNS.assets = r => join([textPart(r?.name), textPart(r?.subtype)])`, using the existing part helpers.
  - `src/dataExport.js`: include `assets`.
- Test:
  - `tests/unit/importCore.test.js`
  - `tests/unit/mergeDedupe.test.js`
  - `tests/unit/resourceDeletion.test.js`
  - `tests/unit/storage*.test.js` (whichever already asserts the endpoint list)

**Interfaces:**
- Consumes: the Task 1 route at `/api/assets`.
- Produces: `app.assets: Asset[]`, loaded by `loadFromPostgres` and included in export/import. `remapAssetDebtIds(asset, debtIdMap: Map<oldId,newId>) → Asset` drops ids that have no mapping.

- [ ] **Step 1: Write the failing tests:**
  - `runImport` creates assets after debts and maps `linkedDebtIds [10]` to the debt's new id. An unmapped id is dropped, not sent.
  - A merge import of an asset with the same name and subtype as an existing one is skipped as a duplicate.
  - `deletionLayers()` puts `/api/assets` in a layer before `/api/debts`.
  - The export object holds `assets`.
- [ ] **Step 2: Run** `npm run test:unit -- importCore mergeDedupe resourceDeletion dataExport`. Expected: FAIL.
- [ ] **Step 3: Implement** the registrations listed in Files.
- [ ] **Step 4: Run** the same tests, plus the whole unit suite. Expected: PASS, including `firstPaintModules` (no new module).
- [ ] **Step 5: Commit:** `feat: assets in backups, merges and the data reset (#936)`.

### Task 3: Valuation and the net-worth total

**Files:**
- Modify: `src/netWorthCore.js`, `src/health.js` (FIRE `currentNetWorth`, around line 1240), `tools/strykerScope.mjs` (scope the new functions under `src/netWorthCore.js`)
- Test: `tests/unit/assetValuation.test.js` (new), `tests/unit/netWorthCore*.test.js`

**Interfaces:**
- Produces (all exported from `netWorthCore.js`):
  - `assetValueOn(asset, isoDate: string) → number`
  - `assetLinkedBalance(app, asset) → number`: sums the non-archived linked debts that the asset owns under the one-asset rule, using `fixedAmount` for fixed debts and `accountBalance` otherwise. It never counts a `retirementLoan`.
  - `assetEquity(app, asset, isoDate) → { value, linkedBalance, equity, ltv: number|null }`
  - `computePropertyAssets(app, isoDate) → number`
  - `computeLinkedBalanceOfHeld(app, isoDate) → number`: the linked balances of assets with value > 0 on that date.
  - `monthValueDate(year, month, now = new Date()) → 'YYYY-MM-DD'`: the last day of the month, or today for the current month.
  - `computeNetWorthAssetsDetail(...)` now returns `{ totalAssets, countedAccountIds, propertyAssets }`, with `totalAssets` including `propertyAssets`.
  - `computeSnapshotMetrics` adds `propertyAssets` (rounded to cents).

- [ ] **Step 1: Write the failing tests** in `assetValuation.test.js`. Use `home = {value:400000, valueAsOf:'2026-01-01', valueModel:'appreciate', annualRatePct:3}`.
  - **manual:** flat at `value` one year later.
  - **appreciate:** `assetValueOn(home,'2027-01-01')` = 412000.00, ±0.01 (365 days).
  - **depreciate:** a 20000 vehicle at 15% gives 17000.00 after 365 days. With `salvageValue 15000`, after 3 years it is 15000.
  - **Before the first anchor:** the earliest pair, held flat. Before `purchaseDate`: 0. On or after `soldOn`: 0, and the day before it is positive.
  - **History anchor:** `valueHistory [{date:'2025-01-01', value:380000}]` with a date of 2025-06-01 uses 380000 as the anchor.
  - **Equity:** the home linked to a 300000 mortgage gives equity 100000 and ltv 0.75 on 2026-01-01. Paying the mortgage down to 250000 gives equity 150000.
  - **Deleted and archived debts:** a linked id with no debt is ignored, and an archived linked debt counts 0.
  - **Value 0 with a linked loan:** ltv null, equity −loan (Review Focus 2).
  - **Two assets linking the same debt:** the debt counts only in the lower-id asset.
  - **A `retirementLoan`** linked id is ignored.
  - **`soldOn` in the future:** it counts today (Review Focus 3).
  - **Snapshot metrics:** with the home, `computeSnapshotMetrics(app, new Date(2026,0,15))` has `propertyAssets` ≈ 400000 + 14 days of growth, and `totalAssets` includes it.
  - **Untouched figures:** a fixture with accounts, debts, incomes and recurring templates gives the same `computeAccountBalance` per account, Ledger rows for the month (`getLedgerTransactionsForMonth`) and Surplus figure (the health/surplus pure function already used in tests) before and after adding an asset with a linked debt.
- [ ] **Step 2: Run** `npm run test:unit -- assetValuation netWorthCore`. Expected: FAIL (not exported).
- [ ] **Step 3: Implement.** `days` is the whole-day difference between local dates (use the existing date helpers). Health's FIRE: `currentNetWorth = dtaAssets - dtaLiabilities - propertyAssets + computeLinkedBalanceOfHeld(app, today)`. Add a unit or browser assertion that a home of 400k plus a 300k mortgage leaves FIRE `currentNetWorth` unchanged.
- [ ] **Step 4: Run** the unit suite. Expected: PASS. Also `node tools/strykerScope.mjs`'s check, via the existing scope test.
- [ ] **Step 5: Commit:** `feat: homes and vehicles count in net worth (#936)`.

### Task 4: Trend overlay, projection and the Reports Property line

**Files:**
- Modify: `src/netWorthEstimate.js`, `src/reportsNetWorth.js`, `src/reportsSummary.js`
- Test: `tests/unit/netWorthEstimate.test.js`, `tests/unit/reportsNetWorth*.test.js` (or a new `netWorthProperty.test.js`)

**Interfaces:**
- Consumes: `computePropertyAssets` and `monthValueDate` from Task 3.
- Produces:
  - `buildNetWorthTrend({ ..., propertyOn = null })`, where `propertyOn(monthKey) → number`.
    - Snapshots whose `propertyAssets` is `null`/absent get `totalAssets += p` and `netWorth += p`, with `propertyAssets: p` and `propertyOverlaid: true`.
    - Estimated points add `p` and carry `propertyAssets`.
    - Stored numbers (0 included) are untouched.
  - `getNetWorthTrend` passes `propertyOn = k => computePropertyAssets(app, monthValueDate(...))`.
  - `computeNetWorthProjection`:
    - The start is the overlaid latest snapshot.
    - Each point adds `computePropertyAssets(app, monthEnd_i) − startProperty` to `netWorth` (and to assets in the plan branch).

- [ ] **Step 1: Write the failing tests:**
  - A snapshot `{date:'2026-03-01', netWorth:1000, totalAssets:1000}` and `propertyOn = () => 5000` gives `netWorth 6000` and `propertyOverlaid true`.
  - The same snapshot with `propertyAssets:0` stays at 1000 (Review Focus 4).
  - An estimated month adds `p`.
  - `propertyOn` returning 0 before the purchase date leaves older points unchanged.
  - **Projection:** the appreciating home from Task 3 makes month 12's `netWorth` exceed the same app without it by ≈ 400000 × 1.03, ±1% (start plus growth), and a manual asset adds a flat amount.
- [ ] **Step 2: Run** `npm run test:unit -- netWorthEstimate reportsNetWorth`. Expected: FAIL.
- [ ] **Step 3: Implement.** Reports' latest-snapshot summary (`netWorthReportHtml`) and `reportsSummary.js` show a "Property" row when `propertyAssets > 0` (key `reports.nwProperty`).
- [ ] **Step 4: Run** the unit suite. Expected: PASS.
- [ ] **Step 5: Commit:** `feat: net worth history and projection include property (#936)`.

### Task 5: Health: the property line and the LTV recommendation

**Files:**
- Modify: `src/health.js` (the `healthDebtToAssetCardHtml` property line; a new `homeLtvRecommendation(app, todayIso)` beside `subscriptionRecommendation`, pushed into the same recommendations list), `src/locales/{en,es,pl}.js`
- Test: `tests/unit/health*.test.js` (pure part), `tests/features/test_physical_assets.py` (created here; joins a CI shard in `.github/workflows/ci.yml` by measured time)

**Interfaces:**
- Consumes: `assetEquity` and the `propertyAssets` returned by Task 3.
- Produces: `homeLtvRecommendation(app, todayIso) → Recommendation | null`, with `actionPage 'accounts'` and severity 1. Only unsold `home` assets with LTV > 0.80 qualify; the highest LTV wins.
  - en text: "{name} is {ltv}% loan-to-value. PMI may apply above 80%."
  - Action label: "View property".

- [ ] **Step 1: Write the failing tests:**
  - **Unit:** LTV 0.81 gives a recommendation, 0.80 gives none, a `vehicle` at 0.95 gives none, and a sold home gives none.
  - **Browser (`test_physical_assets.py`):** seed a home 400000 and a mortgage 300000 linked, then pin the clock to `2026-12-15`.
    - The Health debt-to-asset card shows "Property $400,000".
    - The ratio uses assets that include the home.
    - A recommendation appears for an LTV above 80% case.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement.** Keep Health's first view free of the lazy assets module: `health.js` already imports `netWorthCore.js`.
- [ ] **Step 4: Run** the tests plus `tests/ui/test_css_load.py`, `tests/features/test_health*.py` and `firstPaintModules`. Expected: PASS.
- [ ] **Step 5: Commit:** `feat: Health shows property and flags a home loan above 80% (#936)`.

### Task 6: The Property section on Accounts

**Files:**
- Create: `src/assets.js`, the lazy UI module. It exports `renderAssetsSection(app)`, `addAsset(app)`, `saveEditAsset(app, id)`, `openUpdateValueModal(app, id)`, `openSoldModal(app, id)`, `openValueHistoryModal(app, id)` and `deleteAsset(app, id)`.
- Modify:
  - `src/appFeatures.js`: the re-exports.
  - `src/ui.js`: the `accounts` branch of `renderPageDataUncached` calls `lazyFeature('renderAssetsSection')(app)`.
  - `index.html`: a `#assetsSection` container and add form under the account list; every string uses `data-i18n`.
  - `src/commandPalette.js`: the `RECORD_TARGETS.asset` entry and the `buildRecordEntries` rows.
  - `src/styles-pages.css`, with any new card class added to `CARD_SELECTORS`.
  - `src/locales/{en,es,pl}.js`, with keys under `assets.*`.
  - `sw.js` `PRECACHE_URLS`, only if `src/assets.js` becomes statically imported. It must not; it is reached through `appFeatures.js`, which is already listed.
- Test: `tests/features/test_physical_assets.py`

**Interfaces:**
- Consumes: `app.assets` (Task 2), `assetEquity`/`assetValueOn` (Task 3), `pgCreate`/`pgPatch`/`pgDelete`, `withBusy`, `makeBackgroundInert`, `markFieldInvalid`, `app.archiveDebt(id)`, `renderChartDataTable`, and `installLazyChart`.
- Behaviour fixed by the spec:
  - **Add form:** the subtype choice preselects the default model and rate. Linked loans are a checkbox list of non-archived, non-`retirementLoan` debts not linked to another unsold asset. On save, `linkedDebtIds` holds only existing debt ids (Review Focus 1).
  - **Card:** the subtype icon and name, the model ("Appreciates 3%/yr"), value today with "entered $X on {date}", the linked loans with balances, equity and LTV ("—" when null), and buttons Update value, Value history, Edit, Sold and Delete. Each button's aria-label names the asset.
  - **Update value:** pushes `{date: valueAsOf, value}` into `valueHistory` and sets the new pair. A same-date update replaces the value without a history entry.
  - **Sold modal:**
    - a date (default today);
    - one pre-ticked checkbox per linked loan, labelled "Paid off at the sale, archive it";
    - the note "Record the sale money as a one-off transaction in the Ledger."
    - Confirm PATCHes `soldOn`, then calls `app.archiveDebt` for each ticked loan.
  - **Sold list:** assets with `soldOn` ≤ today go in `<details>` "Sold (n)". A future `soldOn` keeps the card in the main list with "Sells on {date}".
  - **Value history modal:** a Chart.js line with the entered points and the model curve monthly to today, plus `renderChartDataTable`.
  - **Delete:** the app confirm modal, then `pgDelete`. Not undoable.

- [ ] **Step 1: Write the failing browser tests** in `test_physical_assets.py`, using `app_page`, `seed_state`, `pin_clock(page, '2026-12-15')` and `wait_for_api`:
  - Add a home with the form and a linked mortgage. The card shows "Equity" and "LTV 75%", and it persists across a reload.
  - Update value replaces the value, and Value history lists both points; the chart table is present.
  - Sold with the box ticked archives the mortgage. Net worth on Health drops by equity, not by value. The card moves under "Sold (1)".
  - A future `soldOn` keeps the card in the main list (Review Focus 3).
  - Delete the linked debt, then edit the asset's name. The save succeeds (Review Focus 1).
  - The Transfers account picker and the Ledger account filter do not list the asset.
  - While the Update value modal is open, a live refresh is deferred and the typed value stays (Review Focus 5; use the existing liveRefresh test pattern).
  - The Escape key closes each of the three modals, and Back does not leave the page.
  - On phones (390×844), each card button is ≥ 44px in both directions.
  - The command palette finds the asset by name and opens Accounts at its card.
- [ ] **Step 2: Run** `pytest tests/features/test_physical_assets.py -v`. Expected: FAIL.
- [ ] **Step 3: Implement**, following the file and behaviour list above. Add the test file to a shard in `.github/workflows/ci.yml`.
- [ ] **Step 4: Run** the file, plus:
  - `tests/features/test_i18n*.py` and its render-guard fixtures (add an asset fixture to `tests/features/i18n_render_support.py` if Accounts is covered there)
  - `tests/ui/test_phone_polish.py`
  - `tests/ui/test_back_overlays.py`
  - `tests/features/test_command_palette*.py`
  - `tests/security`
  - the unit suite
  
  Expected: PASS.
- [ ] **Step 5: Commit:** `feat: add homes, vehicles and other property on the Accounts page (#936)`.

### Task 7: What's New, feature reference and mutation floors

**Files:**
- Modify: `src/whatsNew.js` (see Global Constraints for the version), `docs/architecture/features.md` (a "Physical assets (#936)" entry; splice bytes, because the file has mixed line endings), `tools/mutationFloors.json` (only if CI reports a score for a newly mutated file; derived from the CI `mutation-report-pr` artifact as floor(score) − 3)
- Test: `tests/features/test_whats_new.py`, `tests/features/test_community_files.py`

- [ ] **Step 1: Add** the What's New items:
  - "Add your home, car and other property, and see them in net worth."
  - "Link a loan to see equity and loan-to-value."
  - "Health flags a home loan above 80% of the home's value."
  
  Translate them into es and pl if the entries are translated.
- [ ] **Step 2: Add** the features.md entry. It covers the collection and why it is not an account type, the valuation rule, the overlay rule for pre-asset snapshots, FIRE leaving property out, and the one-asset-per-loan rule.
- [ ] **Step 3: Run** `pytest tests/features/test_whats_new.py tests/features/test_community_files.py -v` and `npm run test:unit`. Expected: PASS.
- [ ] **Step 4: Commit:** `docs: physical assets in the feature reference (#936)`. The What's New change rides in the same commit, or in Task 6's commit if made there.
