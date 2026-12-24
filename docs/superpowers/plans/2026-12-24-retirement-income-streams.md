# Retirement income streams Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Social Security, pension, annuity and other income streams in the retirement plan: a new CRUD record, a Retirement card and projection block, claiming options side by side, and a FIRE number that subtracts guaranteed income.

**Architecture:** One table `retirement_incomes` with an `options` JSONB array (spec, Approach A), served by `createCrudResource`. The arithmetic lives in a pure module `src/retirementIncomeCore.js`, and the UI in a lazy module `src/retirementIncome.js` imported by `retirement.js`. `computeFireNumber` gains an optional guaranteed-income argument; Health loads the core lazily only when streams exist.

**Tech Stack:** Vanilla ES modules, Express + Postgres (node-pg-migrate), Jest, node:test, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-24-retirement-income-streams-design.md`

**Base:** this branch must contain #928 (PR #973: `src/inflation.js`, `src/dollarsView.js`). Merge `origin/main` once #973 is merged, before Task 2.

## Global Constraints

- Kinds `socialSecurity | pension | annuity | other`; basis `today | start` (default `today`); `colaPct` 0 to 10 (hundredths, default 0); `survivorPct` null or 0 to 100; `options` 1 to 3 `{ startDate, monthlyAmount }`, amounts 0 to 100,000, distinct dates stored sorted ascending; more than one option only for `socialSecurity`; `chosenOption` in range; `name` 1 to 80 characters.
- Migration number 080, or higher than main's newest at merge time.
- No new module in the first-paint closure: it is at the 54-module cap (`tests/unit/firstPaintModules.test.js`). `retirementIncomeCore.js` and `retirementIncome.js` are reached only through `retirement.js` (lazy) and a `lazyModules.js` loader.
- Every figure shown goes through `forView` (`dollarsView.js`); never divide by inflation by hand.
- Strings in en/es/pl under `retireIncome.*`. Keys used only by lazy pages may go in `enPages.js`, but not keys under a prefix that a first-paint module uses (`health.*` stays in en.js).
- CSP: no inline styles; `escapeHtml` everything put into `innerHTML`; no `confirm()`; modals close on Escape.
- PRs never bump versions; What's New goes under the next minor that has not shipped.

## Review Focus

1. **A stream that starts after the retirement date.** It must not lower the FIRE number, and it must still show in the card and in the panel block as "starts {date}". Tested in Tasks 2 and 6.
2. **A person deleted while they own a stream.** The stream survives (`SET NULL`) and shows no owner. Tested in Task 3 (server) and Task 6 (page renders).
3. **Guaranteed income at least equal to expenses.** The FIRE number is 0, not negative, and the card says the expenses are covered. Tested in Task 2.
4. **Editing a Social Security stream down from three options to one.** `chosenOption` must stay in range, so the remaining option becomes the chosen one. Tested in Task 1 (sanitizer) and Task 6.
5. **No retirement target date.** The panel block is hidden, and FIRE counts only streams already started. Tested in Task 2.

---

### Task 1: Sanitizer and validity

**Files:**
- Modify: `src/sanitizers.js` (beside `sanitizeScenario`)
- Test: `tests/unit/retirementIncomeSanitizer.test.js`

**Interfaces:**
- Produces: `sanitizeRetirementIncome(raw, id?) -> object`, `isValidRetirementIncome(record) -> boolean`, and `RETIREMENT_INCOME_KINDS` (an array of the four kinds).

- [ ] **Step 1: Write the failing tests.**
  - Defaults: `sanitizeRetirementIncome({ name: 'SS', kind: 'socialSecurity', options: [{ startDate: '2047-01-01', monthlyAmount: 2400 }] })` gives `basis: 'today'`, `colaPct: 0`, `survivorPct: null`, `chosenOption: 0`, `archived: false`, `personId: null`.
  - Clamping and dropping:
    - An unknown kind becomes `'other'`.
    - `colaPct: 12` is clamped to 10, and `colaPct: 2.345` becomes 2.35.
    - A `survivorPct` of 150 becomes null.
    - An option with a bad date, or an amount below 0 or above 100,000, is dropped.
    - Duplicate start dates keep the first.
    - Options are sorted by date and capped at 3.
  - Options and the chosen index:
    - For a `pension` with two options, only the first (earliest) is kept.
    - A `chosenOption` pointing at a dropped or out-of-range option becomes `options.length - 1`, capped at 0.
    - Three options with `chosenOption: 2` that are edited down to one give `chosenOption: 0`.
  - `isValidRetirementIncome`:
    - false for an empty `name`, an empty `options`, or a non-SS kind with two options;
    - true for a sanitized SS record with three options.
  - Strings: a `name` longer than 80 characters is cut to 80, and `<b>` stays as text (no HTML is stripped or built here).
- [ ] **Step 2: Run the tests.** `bash jest.sh tests/unit/retirementIncomeSanitizer.test.js`. Expected: FAIL, because `sanitizeRetirementIncome` is not exported.
- [ ] **Step 3: Implement both functions in `sanitizers.js`.** Use the existing `sanitizeDateISO` and number helpers. Add `'sanitizeRetirementIncome', 'isValidRetirementIncome'` to the `src/sanitizers.js` entry in `MUTATE_SCOPE` (`tools/strykerScope.mjs`).
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** (`feat: retirement income stream sanitizer (#929)`).

### Task 2: Pure arithmetic

**Files:**
- Create: `src/retirementIncomeCore.js` (imports only `./inflation.js`)
- Test: `tests/unit/retirementIncomeCore.test.js`
- Modify: `tools/strykerScope.mjs` (`'src/retirementIncomeCore.js': true`), `tools/mutationFloors.json` (placeholder 50, replaced from the CI report before merge), `sw.js` `PRECACHE_URLS`

**Interfaces:**
- Consumes: `inflationFactor(months, pct)` from `inflation.js`.
- Produces:
  - `chosenStart(stream) -> 'YYYY-MM-DD' | null`
  - `monthsBetween(fromISO, toISO) -> number` (whole months plus a day fraction, negative if `to` is earlier)
  - `streamFaceValueOn(stream, dateISO, todayISO, inflationPct, optionIndex = stream.chosenOption) -> number`
  - `guaranteedFaceValueOn(streams, dateISO, todayISO, inflationPct) -> number` (unarchived streams only)
  - `fireGuaranteedAnnual(streams, targetISO | null, todayISO, inflationPct) -> { annual, counted, later }`. `annual` is in today's money at the target date (or today when `targetISO` is null), counting only streams whose chosen start is on or before it; `counted` and `later` are the stream counts.
  - `claimingComparison(stream, todayISO, inflationPct) -> [{ index, startDate, monthlyAtStartToday, breakevenISO | null }]`, where `breakevenISO` is null for the earliest option and for an option that never catches up within 480 months of the earliest start.

- [ ] **Step 1: Write the failing tests** with the spec's formulas. Today is `2026-12-15` and inflation is 3% throughout.
  - Basis `today`, $2,000 starting `2046-12-15`, COLA 0. The value is 0 on `2046-11-15`. On `2046-12-15` it is `2000 * 1.03 ** 20` (within 0.01).
  - The same stream with COLA 3: on `2056-12-15` it is `2000 * 1.03 ** 30`.
  - Basis `start`, $2,000 starting `2046-12-15`, COLA 2: on `2048-12-15` it is `2000 * 1.02 ** 2`.
  - Archived streams count 0 in `guaranteedFaceValueOn`.
  - `fireGuaranteedAnnual`:
    - Target `2046-12-15` with one stream starting then and one starting `2050-01-01` gives `{ counted: 1, later: 1 }`. Its `annual` is `12 * 2000` for a `today` stream with COLA 0, within 0.01: inflated to the start, then converted back.
    - With a null target, only streams started by today count.
  - FIRE floor: `computeFireNumber(app, 1_000_000)` with annual expenses of 30,000 returns 0. That test sits in `tests/unit/fireNumber.test.js` in Task 5, named here so Review Focus 3 is covered.
  - `claimingComparison`: SS options of `[2038-12-15 $1,400, 2043-12-15 $2,000, 2046-12-15 $2,480]` (`today` basis, COLA 3 = inflation) give `monthlyAtStartToday` of 1400, 2000 and 2480. The breakeven of option 1 against option 0 is the first month where cumulative real payments `1400·n` and `2000·(n−60)` cross, which is 200 months after 2038-12-15 = `2055-08-15`. An option of $1,401 at 2046 gives null (never).
- [ ] **Step 2: Run the tests.** Expected: FAIL (the module does not exist).
- [ ] **Step 3: Implement.** Compound by the year fraction `months / 12` (the same rule as `inflationFactor`). Find the breakeven by a month-by-month sum in today's money, up to 480 months.
- [ ] **Step 4: Run again.** Expected: PASS.
- [ ] **Step 5: Commit** (`feat: retirement income arithmetic (#929)`).

### Task 3: Server resource

**Files:**
- Create: `server/migrations/1755600000080_add-retirement-incomes.js`, `server/src/routes/retirementIncomes.js`, `server/test/retirementIncomes.test.js`
- Modify:
  - `server/src/apiRoutes.js`: mount `/retirement-incomes`.
  - `server/src/jobs/loadUserState.js`: `retirementIncomes`.
  - `server/src/routes/auditLog.js`: `AUDITED_TABLES`, plus the order list.
  - `server/src/sanitizers/index.js`: re-export if it is a list.
  - `server/test/helpers/testDb.js`: table cleanup.
  - `server/test/fieldParity.test.js`, `server/test/migrations.test.js` and `server/test/apiRoutes.test.js`, where they enumerate resources.
  - `server/README.md`: the endpoint list.

**Interfaces:**
- Produces: `GET/POST /api/retirement-incomes` and `GET/PATCH/DELETE /api/retirement-incomes/:id`. The JSON fields match Task 1's record.

- [ ] **Step 1: Write the failing server tests.**
  - A create round-trips every field.
  - PATCH bumps `rowVersion`.
  - A pension with two options gets 400 `VALIDATION_ERROR`.
  - A `personId` of another user's person gets 400.
  - Deleting the person sets `personId` to null and keeps the stream.
  - A second user cannot read or patch the stream (404).
  - The audit log records create and delete under `retirement_incomes`.
- [ ] **Step 2: Run the tests** with `server-test.sh test/retirementIncomes.test.js`. Expected: FAIL (404 on the route).
- [ ] **Step 3: Migration.**
  - Table columns: `id bigserial`, `user_id ... ON DELETE CASCADE`, `person_id bigint REFERENCES persons(id) ON DELETE SET NULL`, `name text NOT NULL`, `kind text NOT NULL`, `basis text NOT NULL DEFAULT 'today'`, `cola_pct numeric NOT NULL DEFAULT 0`, `survivor_pct numeric`, `options jsonb NOT NULL DEFAULT '[]'`, `chosen_option integer NOT NULL DEFAULT 0`, `archived boolean NOT NULL DEFAULT false`, `created_at`, `row_version integer NOT NULL DEFAULT 1`.
  - An index on `user_id`. Use `IF NOT EXISTS` throughout.
  - A `MIGRATION SAFETY NOTE` saying that a rollback drops every stream.
- [ ] **Step 4: Route.** Use `createCrudResource` with `validatedSanitizer(sanitizeRetirementIncome, isValidRetirementIncome, ['name'])`, `jsonColumns: ['options']`, `foreignKeys: { personId: 'persons' }`, and the `columns` map.
- [ ] **Step 5: Run** the new tests plus `fieldParity`, `migrations`, `apiRoutes`, `openapi` and `jobs`. Expected: PASS.
- [ ] **Step 6: Commit** (`feat: retirement income streams on the server (#929)`).

### Task 4: Client plumbing, import, merge, undo

**Files:**
- Modify:
  - `src/storage.js`: `POSTGRES_RESOURCE_ENDPOINTS.retirementIncomes`, and the empty reset.
  - `src/app.js`: `this.retirementIncomes = []`.
  - `src/dataExport.js`
  - `src/importCore.js`: a `CRUD_RESOURCES` entry after persons.
  - `src/mergeDedupe.js`: in `KEY_FNS`, kind, lower-case name and personId.
  - `src/resourceDeletion.js`: `RESOURCE_TABLES`, and `RESOURCE_PARENTS: ['/api/persons']`.
  - `src/changeHistoryCore.js`: the audited table, plus `retirement_incomes: { collection: 'retirementIncomes', path: '/api/retirement-incomes', recreate: true, ledgerType: null }`.
  - `src/sanitizers.js` `sanitizeParsedState`: `_sanitizeRecordArray`.
  - `history.table.retirement_incomes` in en/es/pl.
  - `tests/conftest.py`: `_APP_STATE_KEYS`.
  - `tests/features/i18n_render_support.py`: a fixture record.
- Test: extend `tests/unit/importCore.test.js` (person remap and order), `tests/unit/resourceDeletion.test.js` and `tests/unit/changeHistoryCore.test.js` beside their scenario cases.

**Interfaces:**
- Produces: `app.retirementIncomes` (the array loaded at boot), and import of `retirementIncomes` from a backup with `personId` remapped through `remapFk`.

- [ ] **Step 1: Write the failing unit tests.**
  - An imported stream's `personId` 5 maps to the new person id.
  - A stream is created after persons.
  - Deletion layers put `/api/retirement-incomes` before `/api/persons`.
  - The history config entry exists.
- [ ] **Step 2: Run them.** Expected: FAIL.
- [ ] **Step 3: Add the entries listed above.**
- [ ] **Step 4: Run the whole Jest suite.** Expected: all pass, including `firstPaintModules` at 54 modules or fewer.
- [ ] **Step 5: Commit** (`feat: retirement income streams in backups, merge and history (#929)`).

### Task 5: FIRE number and the Health line

**Files:**
- Modify: `src/settings.js` (`computeFireNumber(app, guaranteedAnnual = 0)`, which returns `max(0, annualExpenses − guaranteedAnnual) × multiplier`), `src/health.js` (FIRE card), `src/lazyModules.js` (`loadRetirementIncomeCore`), locales (`health.fireGuaranteed`, `health.fireGuaranteedLater`, `health.fireCovered`)
- Test: `tests/unit/fireNumber.test.js` (create, or extend an existing settings test)

**Interfaces:**
- Consumes: `fireGuaranteedAnnual` (Task 2), `app.retirementIncomes` (Task 4).
- Produces:
  - `computeFireNumber(app, guaranteedAnnual?)`.
  - The Health FIRE card. When `app.retirementIncomes` has an unarchived stream, Health awaits `loadRetirementIncomeCore()`, then re-renders only `#healthFireCard` with the reduced number and a line `#healthFireGuaranteed`: "Guaranteed income of {amount} a year lowers this." When `later > 0` it adds "{count} stream starting after your retirement date is left out" (`plural()`).
- Coast FIRE (`retirement.js`) passes the same `annual` when it has no custom target.

- [ ] **Step 1: Write the failing tests.**
  - `computeFireNumber(app, 6000)` with $2,500 of monthly bills and multiplier 25 gives `(30000 − 6000) × 25 = 600000`.
  - `computeFireNumber(app, 40000)` gives 0.
  - With no argument the result is unchanged.
- [ ] **Step 2: Run them.** Expected: FAIL (600,000 expected, 750,000 received).
- [ ] **Step 3: Implement.** Health's first render stays synchronous and stream-free, so the first paint is unchanged.
- [ ] **Step 4: Run** Jest, including `firstPaintModules`. Expected: PASS.
- [ ] **Step 5: Commit** (`feat: FIRE number subtracts guaranteed retirement income (#929)`).

### Task 6: Retirement page UI

**Files:**
- Create: `src/retirementIncome.js`
- Modify:
  - `src/retirement.js`: render the card below the projection panel, add the panel block, and give Coast its `annual`.
  - `styles-pages.css`: `.retire-income-*` classes, 44px controls on phones.
  - locales: `retireIncome.*`.
  - `sw.js`
- Test: `tests/features/test_retirement_income.py` (Task 7).

**Interfaces:**
- Consumes: Tasks 1, 2 and 4; `forView`, `getInflationRate` (`dollarsView.js`); `openModal`-style markup copied from `assets.js` (do not export from `assets.js`); `offerUndo` and `restoreDeletedRecord` (`undo.js`); `pgCreate`, `pgPatch` and `pgDelete`; `withBusy`, `markFieldInvalid` and `showDeleteConfirmModal`.
- Produces:
  - `renderRetirementIncomeCard(app) -> string` and `bindRetirementIncomeCard(app, root, rerender)`.
  - `renderRetirementIncomeSummary(app, targetISO, withdrawalMonthly) -> string`: the block `#retireIncomeSummary`, with ids `retireIncomeGuaranteedVal`, `retireIncomeWithdrawalVal`, `retireIncomeTotalVal` and `retireIncomeGapVal`. It returns `''` with no streams or no target date.
  - `openRetirementIncomeForm(app, id?)`: modal `#retireIncomeFormModal`, fields `#retireIncomeName`, `#retireIncomeKind`, `#retireIncomePerson`, basis radios `name="retireIncomeBasis"`, `#retireIncomeCola`, `#retireIncomeSurvivor`, option rows `.retire-income-option` (date `[data-option-date]`, amount `[data-option-amount]`, radio `name="retireIncomeChosen"`), and the button `#retireIncomeAddOption`, shown only for Social Security and disabled at 3.
  - `deleteRetirementIncome(app, id)`: confirm, remove, `pgDelete`, `offerUndo(t('undo.deleted', { name }))`.
  - Card rows `#retireIncome-{id}` with `[data-retire-income-action="edit|delete|archive"]`. Each action's accessible name includes the stream's name.

- [ ] **Step 1:** The Playwright tests in Task 7 are written first and fail. Run them to confirm.
- [ ] **Step 2: Implement the card, form, summary and comparison table.** The comparison table `#retireIncomeCompare-{id}` has a row per option: start, monthly at start in the current view, and breakeven ("Never" when null). Rows and the summary go through `forView(app, faceValue, monthsBetween(today, date))`. Changing kind away from Social Security keeps only the chosen option. A deleted owner shows "No owner".
- [ ] **Step 3: Run** Task 7's tests, the i18n render tests and `test_retirement*.py`. Expected: PASS.
- [ ] **Step 4: Commit** (`feat: retirement income streams on the Retirement page (#929)`).

### Task 7: Browser tests, docs, What's New

**Files:**
- Create: `tests/features/test_retirement_income.py`, added to the CI shard that holds `test_inflation_view.py`.
- Modify: `src/whatsNew.js` (the next unshipped minor), `docs/architecture/features.md` (entry "Retirement income streams (#929)"), and CLAUDE.md, adding one line under Money: "Guaranteed retirement income comes from `retirementIncomeCore.js`; the FIRE number takes it through `computeFireNumber(app, guaranteedAnnual)`."

All tests pin the clock at `2026-12-15`, use a retirement target of `2046-12-15` and a 0% inflation setting unless stated, and seed through `seed_state` with `retirementIncomes`.

- [ ] **Step 1: Write the tests.**
  - `test_add_social_security_with_three_options_and_choose_one`: the form, three options, choose the second; it saves and persists after reload (`wait_for_api('/api/retirement-incomes', ...)`), and the card shows the second option's start.
  - `test_kind_other_than_social_security_has_one_option`: the Add-option button is hidden for a pension.
  - `test_summary_shows_guaranteed_withdrawal_total_and_gap`: seed one 401(k) and a $2,000 stream starting at the target. Check that the guaranteed figure is $2,000.00, that total equals withdrawal plus guaranteed, and that the gap is today's monthly bills minus the total, or "covered".
  - `test_start_date_money_pension_in_todays_money`: at 3% inflation, a `start` stream of $2,000 shows `2000 / 1.03 ** 20` in today's money and $2,000.00 at face value.
  - `test_fire_card_subtracts_started_streams_only`: one stream starting at the target and one in 2050. Health shows the reduced number and the "left out" line.
  - `test_invalid_option_is_refused`: an amount of -5 shows a field error and nothing is saved.
  - `test_delete_and_undo`: delete, Undo, and the stream is back with the same fields.
  - `test_deleted_owner_shows_no_owner`.
  - `test_claiming_comparison_breakeven`: the three-option fixture from Task 2 shows "Aug 2055" for the second option.
- [ ] **Step 2:** These run red before Task 6 and green after it.
- [ ] **Step 3: Docs and What's New.** Run `test_whats_new.py`, `test_community_files.py` and `test_ci_shard_coverage.py`. Expected: PASS.
- [ ] **Step 4:** Run the full Jest suite, the server suite, and the browser set (retirement, health, net worth, i18n, storage, import, history). Expected: green.
- [ ] **Step 5: Commit, push and open the PR** with "Closes #929". Replace the provisional mutation floor from that PR's `mutation-report-pr` artifact before marking it ready.
