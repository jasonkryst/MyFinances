# Committed Payoff Plan Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the owner commit to a payoff plan and see its payments in every view of future months and in the calendar feed (#853, #865).

**Architecture:** The plan's inputs are stored in `plan_settings.committed_plan`. A pure module, `src/committedPlan.js`, runs the existing engine from those inputs and returns one schedule per debt with the same interface as `buildPayoffSchedule`, so the projection and both calendar feeds only change where they get a schedule.

**Tech Stack:** Vanilla ES modules, Node 24 + Express, PostgreSQL, Jest, node:test, Playwright (pytest), Stryker.

**Spec:** `docs/superpowers/specs/2026-12-17-committed-plan-design.md`

## Global Constraints

- Branch `feat/committed-plan`. No version bump; the What's New entry is `8.34.0`.
- With no committed plan, every projection, feed and engine result is identical to today.
- Calculating a plan never changes a projection. Only Commit, Replace and Stop do.
- Cleared, edited and posted rows, and payments due before the plan's start month, never change.
- `committedPlan.js`, `debtPayoffSchedule.js`, `projectionCore.js` and `calendarCore.js` import no DOM or network module.
- One engine run per projection build. At most 600 lump sums.
- Every string goes through `t()` with real `en`, `es` and `pl` text. Calendar feed text stays English.
- No inline styles, `confirm()`, or unescaped `innerHTML`. New Plan page CSS goes in `styles-pages.css`, without nesting. Controls are at least 44px on phones.
- `docs/architecture/features.md` has mixed line endings: edit it with the Edit tool only.

## Review Focus

1. **Two debts with the same name:** each gets its own payment. Engine rows are matched by `debtIndex`, never by name. (Task 2)
2. **The app left open past the end of a month, then a lump sum edited:** the list is saved with the month it was aligned to, so nothing shifts. (Task 4)
3. **A balance updated the day after a planned payment:** that payment is not deducted twice, and the next month is unchanged. (Task 2)
4. **A 401(k) loan whose income was deleted:** it has no payroll payment, so it is left out instead of making the plan "over 50 years". (Task 2)
5. **A backup restored months after the plan was committed:** the plan keeps its start month and the lump sums keep their months. (Task 4)

## Files

| File | Responsibility |
|---|---|
| `src/debtCalculator.js` | Optional start month, settled months, `noExtra` |
| `src/committedPlan.js` (new) | Pure: start month, per-debt schedules, status, lump sum shift |
| `src/retirementLoan.js`, `src/loanEngineInput.js` | Shared, pure debt preparation |
| `server/src/planEngine.js` (new) | Registers the engine on the server |
| `server/migrations/1755600000071_add-committed-plan.js` (new) | Two columns |
| `src/committedPlanCard.js` (new, lazy) | Plan page card, button and dialog |
| `src/projectionCore.js`, `src/calendarCore.js`, `src/calendarDetails.js`, `src/debts.js`, `src/reportsNetWorth.js` | Read the new schedules |

---

### Task 1: Engine options

**Files:** Modify `src/debtCalculator.js`. Test `tests/unit/debtCalculatorPlanOptions.test.js`.

**Interfaces — Produces:** `DebtCalculator.calculatePaymentPlan(debts, monthlyPayment, strategy, monthlyStimulus, options = {})`, where `options.startMonth` is `'YYYY-MM'` (default: the current month) and `options.settledMonths` is `number[]` by debt index (default: zeros). A debt with `noExtra: true` gets no overage and no stimulus.

- [ ] **Step 1: Write failing tests**
  - `no options gives the same plan`: for all four strategies with promo, deferred-interest, fixed-amount and loan debts, `calculatePaymentPlan(d, p, s, st)` deep-equals the call with `{}` and the call with the current month as `startMonth`.
  - `startMonth sets the first month`: `'2027-03'` gives `paymentPlan[0].date` of 1 March 2027.
  - `a settled month keeps the balance`: debt A 1000 at 0% with minimum 100, debt B 1000 at 0% with minimum 100, payment 500, snowball, `settledMonths: [1, 0]`. Month 1 pays A 400 and B 100; after it A's balance is 1000 and B's is 900. Month 2 pays A 400.
  - `a debt cleared in a settled month is still owed`: A 300 at 0%, payment 500, `settledMonths: [1]`. Month 2 pays A 300.
  - `noExtra sends the extra to the next debt`: the first-ranked debt has `noExtra`; it gets only its minimum, and the second gets the rest plus the whole stimulus.
- [ ] **Step 2:** Run `npx jest tests/unit/debtCalculatorPlanOptions.test.js` in the Docker Jest container. Expected: every test except the first fails.
- [ ] **Step 3: Implement.** For a settled month, copy `balance`, `paidOffMonth`, `totalPrincipal`, `totalInterest`, `deferredAccrued` and `deferredCharged` before the month's passes and restore them after the last pass. The payment entries stay; their `balance` becomes the restored one and `paidOff` becomes false.
- [ ] **Step 4:** Run all `tests/unit/debtCalculator*.test.js`. Expected: PASS.
- [ ] **Step 5:** Commit `refactor: let the payoff engine start in a given month (#853)`.

### Task 2: The committed plan module

**Files:** Create `src/committedPlan.js`. Modify `src/retirementLoan.js`, `src/loanEngineInput.js`, `sw.js` (`PRECACHE_URLS`), `tools/strykerScope.mjs` (`'src/committedPlan.js': true`). Test `tests/unit/committedPlan.test.js`.

**Interfaces**
- Consumes: Task 1's options; `buildPayoffSchedule`, `currentPlannedPayment`, `isStatementPaid`, `resolveBalanceAnchor`.
- Produces:
  - `planEngineDebts(debts, { incomes, accounts, mode, today }) => object[]` in `committedPlan.js`; `engineDebts(app, debts)` now calls it.
  - `registerPlanEngine(calculator): void`. Without one, `globalThis.DebtCalculator` is used; with neither, throw `Error('Payoff engine is not loaded')`.
  - `planStartMonth(debts, todayISO) => 'YYYY-MM'`
  - `makeCommittedPlan(app, { strategy, monthlyPayment, stimulus }, todayISO) => CommittedPlan`, where `stimulus[0]` is the current month.
  - `buildDebtSchedules(app, todayISO) => Map<debtId, schedule>`: `buildPayoffSchedule`'s interface plus `fromPlan: boolean`.
  - `committedPlanStatus(app, todayISO, plan = app.committedPlan) => { status: 'none'|'active'|'finished'|'broken', reason: null|'belowRequired'|'tooLong', required: number, debtFreeMonth: string|null, noDueDateCount: number, loanCount: number }`
  - `committedPlanMonths(app, todayISO) => { months, debts } | null`: engine months from the current one, for net worth.
  - `alignStimulus(list, startMonth, currentMonth) => number[]`
  - `CommittedPlan = { strategy, monthlyPayment, lumpSums: [{ month: 'YYYY-MM', amount }], startMonth: 'YYYY-MM', committedOn: 'YYYY-MM-DD' }`

- [ ] **Step 1: Write failing tests.** Base case: today 2026-12-10, start `2026-12`, $500, avalanche. A: 1000 at 0%, minimum 100, due the 15th, priority by rate (B 10%, A 0%). B: 600 at 10%, minimum 100, due the 20th.
  - Amounts: B pays 400 in December; once B is paid off, A's payment rises to 500; the month after A's last payment is 0.
  - Sum of a month's amounts never exceeds `monthlyPayment` plus that month's lump sum.
  - A `2027-02` lump sum adds to February, whether today is in December or January.
  - `planStartMonth`: due the 15th gives `2026-12` on the 14th, and `2027-01` on the 15th and 16th. December rolls to the next year. Archived, statement-paid and loan debts are ignored.
  - `makeCommittedPlan` moves a December lump sum to `2027-01` when the plan starts then, adding it to any January amount.
  - Months before the start equal `buildPayoffSchedule`'s.
  - Balance dated before the start: carried to the start with usual payments.
  - Balance dated after a due date (Review Focus 3): January's amount is the same before and after recording B's expected balance on 21 December. The settled month shows `max(usual, share)`.
  - Two debts named "Card" (Review Focus 1) get different amounts.
  - Loan with no income (Review Focus 4): status stays `active`. A loan's schedule is never in the map, and extra goes to the next debt.
  - Statement-paid and fixed-amount debts return their usual schedule with `fromPlan: false`.
  - A debt with minimum 0 and a due date gets plan payments.
  - `broken` with `belowRequired` and the `required` sum; `broken` with `tooLong`; `finished` with zero balances; `none` without a plan. All but `active` return the usual schedules.
  - `alignStimulus([5, 0, 9], '2026-12', '2027-02')` is `[9]`; a future or null start returns the list unchanged.
  - No engine: throws.
- [ ] **Step 2:** Run the file. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Settled months for a debt: the number of months from the start whose due date is on or before its balance date; with no due date, use the month's last day. The carried balance is `buildPayoffSchedule(debt).balanceOn(<last day before the start month>)`. Read `retirementLoanRanking` from `app.settings` with the `settingsSchema.js` constant; do not import `settings.js`. Wrap the engine run in `getCachedProjection(app, 'plan|' + todayISO, …)`.
- [ ] **Step 4:** Run `committedPlan`, `loanEngineInput`-related, `paymentMethodFigures` and `firstPaintModules` tests. Expected: PASS, with the static closure still under 950 KB.
- [ ] **Step 5:** Commit `refactor: work out a committed payoff plan per debt (#853)`.

### Task 3: Storage

**Files:** Create the migration and `server/src/planEngine.js`. Modify `src/sanitizers.js`, `server/src/sanitizers/index.js`, `server/src/routes/planSettings.js`, `server/src/routes/import.js`, `server/src/jobs/loadUserState.js`, `src/planSettingsPatch.js`, `src/planSettingsDefaults.js`, `src/importCore.js`, `tests/conftest.py` (defaults and `_APP_STATE_KEYS`), the change-log field labels. Test `tests/unit/sanitizers.test.js`, `planSettingsPatch.test.js`, `importCore.test.js`, `server/test/planSettings.test.js`, `import.test.js`, `migrations.test.js`.

**Interfaces — Produces:** `sanitizeCommittedPlan(raw) => CommittedPlan | null`; `sanitizeMonth(raw) => 'YYYY-MM' | null`; API fields `committedPlan` and `stimulusStartMonth`; `loadUserState` sets `app.committedPlan`.

- [ ] **Step 1: Write failing tests**
  - Sanitizer: a valid plan is unchanged; unknown strategy, amount 0, negative, NaN, `2026-13`, array, string and `__proto__` input give null; 601 lump sums keep 600; bad lump sums are dropped; extra keys are removed.
  - Server: PATCH then GET round-trips; null clears; an invalid plan stores null; another user sees null; a PATCH without the field leaves it; `perMonthStimulus` without a month stores the current month; a change-log row is written.
  - Import: replace restores both fields; a backup without them gives null; merge keeps the existing plan unless the file has one.
  - Migration: up twice is safe; a non-empty list gets the current month, an empty one null; `down()` succeeds on a row with a plan.
- [ ] **Step 2:** Run the Jest files and the server suite. Expected: the new tests fail.
- [ ] **Step 3: Implement.** Columns: `committed_plan jsonb`, `stimulus_start_month text`, with `ADD COLUMN IF NOT EXISTS` and a `MIGRATION SAFETY NOTE`. `planEngine.js` calls `registerPlanEngine(createRequire(import.meta.url)('../../src/debtCalculator.js'))` and is imported by `loadUserState.js`. Update that file's comment saying plan settings are not read.
- [ ] **Step 4:** Run both suites. Expected: PASS.
- [ ] **Step 5:** Commit `feat: store the payoff plan you commit to (#853)`.

### Task 4: Browser state and lump sum months

**Files:** Modify `src/storage.js`, `src/app.js`, `src/dataExport.js`, `src/strategyPlanCalculation.js`, `src/strategyScheduleTable.js`. Test `tests/unit/storage.test.js`, `tests/features/test_plan_settings_partial_save.py`.

**Interfaces**
- Consumes: `alignStimulus`, the API fields.
- Produces: `app.committedPlan`, `app._stimulusStartMonth`, and `app._planInputs = { strategy, monthlyPayment, stimulus }`, set wherever `app.lastPaymentPlan` is set and cleared with it.

- [ ] **Step 1: Write failing tests**
  - Loading `[0, 0, 1000]` saved for `2026-12` in January gives `[0, 1000]` and `_stimulusStartMonth` `2027-01`.
  - Review Focus 2: load in December, move the clock to January, edit a lump sum; the PATCH sends `stimulusStartMonth: '2026-12'`.
  - Review Focus 5: export with a plan, restore with the clock three months later; the plan and lump sum months are the same.
  - Clear All Data sets `committedPlan` to null.
  - `calculateRequiredPayment` with no date records `stimulus: []`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement.** Saving `perMonthStimulus` always sends `stimulusStartMonth` with it.
- [ ] **Step 4:** Run them, then `pytest tests/features/test_harness_reset.py tests/features/test_harness_state_keys.py`. Expected: PASS.
- [ ] **Step 5:** Commit `fix: keep a lump sum in the month you entered it for (#853)`.

### Task 5: Projections

**Files:** Modify `src/projectionCore.js`, `src/debts.js`, `src/reportsNetWorth.js`. Test `tests/unit/projectionCommittedPlan.test.js`, `tests/unit/netWorthCore.test.js`.

**Interfaces — Consumes:** `buildDebtSchedules`, `committedPlanMonths`.

- [ ] **Step 1: Write failing tests**
  - Task 2's base case appears as ledger rows on the 15th and 20th, with no row after payoff.
  - A Cleared, an overridden and a posted January row keep their amounts.
  - Auto-post for a closed plan month stores the plan's amount.
  - An account that stays positive with usual payments raises an overdrawn alert with the plan's.
  - A 12-month build with 10 debts runs the engine once.
  - Without a plan, `projectionDebtPayoff.test.js` passes unchanged.
  - Net worth projection uses the committed plan over `lastPaymentPlan`.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement.** Replace the per-debt `buildPayoffSchedule` call with one `buildDebtSchedules` per build. Emit a row when `schedule.fromPlan` even if the usual payment is 0. The debt card's tile uses `debts.tileEstPayoffPlan` ("Est. payoff (your plan)") when `fromPlan`.
- [ ] **Step 4:** Run all of `tests/unit`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: show your committed plan in future months (#853)`.

### Task 6: Calendar feed (#865)

**Files:** Modify `src/calendarCore.js`, `src/calendarDetails.js`. Test `tests/unit/calendarDetails.test.js`, `calendarCore.test.js`, `server/test/calendarShared.test.js`.

- [ ] **Step 1: Write failing tests**
  - A plan payment of 400 with minimum 100 gives `Planned payment: $400.00`, `Minimum due: $100.00`, the plan's `Balance after this payment`, and `Est. payoff (your plan): Jan 2027`.
  - A plan payment equal to the minimum gives only `Minimum due`.
  - The short description shows 400. There is no event after the plan's payoff.
  - The server feed equals `buildIcs` for the same user with a plan; without one, both equal today's text.
- [ ] **Step 2:** Run. Expected: FAIL.
- [ ] **Step 3: Implement** with one `buildDebtSchedules(state, todayISO)` per call. `data.state` null falls back to the usual schedules.
- [ ] **Step 4:** Run both suites. Expected: PASS.
- [ ] **Step 5:** Commit `feat: show the planned payment in calendar events (#865)`.

### Task 7: Plan page

**Files:** Create `src/committedPlanCard.js`, `tests/features/test_committed_plan.py`, `tests/ui/test_committed_plan_ui.py`. Modify `index.html`, `src/appFeatures.js`, `src/lazyModules.js` callers in `src/app.js`, `src/strategy.js`, `src/ui.js` (a confirm dialog that takes a title, body rows and button label), `styles-pages.css`, the three locale files, `.github/workflows/ci.yml` (both files in a shard with room), the i18n render-guard fixtures.

**Interfaces — Produces:** `renderCommittedPlanCard(app)`, `commitPlan(app)`, `stopCommittedPlan(app)`, through `lazyFeature`. Elements: `#committedPlanCard`, `#commitPlanBtn`, `#stopPlanBtn`.

- [ ] **Step 1: Write failing browser tests**, clock pinned to 2026-12-10
  - Calculate, then read the Ledger: January is the usual payment. Commit and confirm: January is the plan's. Reload: unchanged.
  - Cancel and Escape in the dialog save nothing.
  - Change the form without calculating, then commit: the calculated inputs are saved.
  - A different calculation shows "Replace committed plan", and projections stay on the old plan until confirmed. The same calculation hides the button.
  - Stop and confirm: usual payments return.
  - A failed PATCH leaves the old plan in place and shows the sync banner.
  - Raise a minimum above the amount: the card names the required total and January is the usual payment.
  - The card names the debt-free month, 401(k) loans and debts with no due date when there are any.
  - A debt named `<img src=x onerror=…>` renders as text.
  - UI: focus enters the dialog and returns to the button; 44px controls and no overflow at 375px; contrast in light, dark and high contrast; Spanish and Polish render.
- [ ] **Step 2:** Run both files on an isolated stack. Expected: FAIL.
- [ ] **Step 3: Implement.** Set `app.committedPlan` only after `saveToStorage` resolves true, then call `app.refreshCurrentPageData()`.
- [ ] **Step 4:** Run both files plus `test_strategy.py`, `test_i18n*.py`, `test_css_load.py` and `test_ci_shard_coverage.py`. Expected: PASS.
- [ ] **Step 5:** Commit `feat: commit to a payoff plan (#853)`.

### Task 8: Docs, full checks and PR

**Files:** Modify `src/whatsNew.js`, `docs/architecture/features.md`, `docs/architecture/storage.md`, `CLAUDE.md`, `AGENTS.md`, `guide.html`, `README.md` where they describe projections or the feed.

- [ ] **Step 1:** Add the 8.34.0 What's New entry, including "Check your lump sums: each now belongs to a month." Add one `CLAUDE.md` rule: future debt payments come from `buildDebtSchedules` (`committedPlan.js`), never from `buildPayoffSchedule` or the engine directly.
- [ ] **Step 2:** Review the full diff for bugs and security, and fix what is found.
- [ ] **Step 3:** Run `tools/ci-local.sh`. Expected: every gating job passes. Rerun a timing or Lighthouse failure alone before judging it.
- [ ] **Step 4:** Rebase on `origin/main`, renumber the migration if needed, push, and open a **draft** PR titled `feat: commit to a payoff plan and see it in future months`, with `Closes #853` and `Closes #865` on separate lines.
- [ ] **Step 5:** When CI finishes, set `committedPlan.js`'s floor in `tools/mutationFloors.json` from the `mutation-report-pr` artifact (`floor(score) - 3`) and push.
- [ ] **Step 6:** Mark the PR ready when every check is green. Do not merge it.
