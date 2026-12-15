# Debt payoff in future months (minimum payments) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Future-month views stop a debt's minimum payment at its projected payoff (interest included, partial last payment), counted from the date its balance was entered.

**Architecture:** One pure, server-importable module (`src/debtPayoffSchedule.js`) walks a debt's due dates from its balance anchor with daily-compounded interest. `projectionCore.js` (Reports calendar, Cash Flow, Forecast, Ledger) and `calendarCore.js` (`.ics`, browser and server) ask it for each month's amount. `balanceAsOf` (migration 064) is generalized from 401(k) loans to every debt. The debt card shows the payoff date.

**Tech Stack:** Vanilla ES modules, Node/Express + Postgres, Jest (`tests/unit`), node:test (`server/test`), Playwright/pytest, Stryker.

**Spec:** `docs/superpowers/specs/2026-12-13-debt-payoff-projection-design.md`

## Global Constraints

- Minimum payments only; Strategy-plan projection is #853 (out of scope).
- The stored `accountBalance` is never changed by this feature.
- 401(k) loans (`debtType === 'retirementLoan'`) keep their existing path everywhere.
- Interest: `balance × ((1 + APR/365)^days − 1)`, promo rate for days before `promoEndDate`, regular after (same as `debtCalculator.js`).
- Erring late is acceptable; a payment must never be dropped while the walk still shows a balance.
- `debtPayoffSchedule.js` imports only `promoApr.js` and `weekendRule.js` (pure-module rule in CLAUDE.md).
- Every user-visible string in `en.js`, `es.js`, `pl.js` (real translations), through `t()` and `escapeHtml`.
- Version 8.27.0: `APP_VERSION`, `sw.js` `CACHE_NAME`, `CHANGELOG.md` `## [8.27.0] — 2026-12-13`, a `WHATS_NEW_ENTRIES` entry; `debtPayoffSchedule.js` joins `sw.js` `PRECACHE_URLS`.
- PR body: `Closes #<feature issue>` (filed in Task 6), `Refs #853`.

## Review Focus

1. Anchor in the same month after the due day (balance entered Dec 20, due the 15th): December's row stays the full minimum, and January is the first countdown payment. Test in Task 1.
2. Weekend rule moving a due date across the anchor day (anchor Fri Mar 13, due Sun 15 with rule `before` → Fri 13 is on the anchor, not after). Test in Task 1.
3. Minimum exactly equal to the period's interest, or a 0 minimum: treated as never paid off, full minimum shown, no endless loop. Test in Task 1.
4. A balance below one minimum (e.g. $40, $75 due): one $40 payment, then nothing. Test in Task 1.
5. A stale `updatedAt` fallback with a balance already "paid" by the walk before today: past months between anchor and today show the countdown amounts, and months after payoff show nothing (owner-approved). Test in Task 3.

---

### Task 1: Pure payoff schedule

**Files:**
- Create: `src/debtPayoffSchedule.js`
- Test: `tests/unit/debtPayoffSchedule.test.js`
- Modify: `tools/strykerScope.mjs` (add `'src/debtPayoffSchedule.js': true`)

**Interfaces:**
- Produces:
  - `resolveBalanceAnchor(debt, todayISO: string) -> string` (YYYY-MM-DD): `debt.balanceAsOf` if a valid date, else `debt.updatedAt`, else `todayISO`.
  - `buildMinimumPayoffSchedule(debt, todayISO: string) -> { anchor: string, paidOffOn: string|null, neverPaysOff: boolean, amountForMonth(year: number, month0: number): number }`
    - `amountForMonth` returns the debt's payment for that month's due date (`getDebtDueDateInMonth`): the full `minimumPayment` when that due date is on or before `anchor`, or when `neverPaysOff`; the scheduled amount (2 dp) for due dates after the anchor up to `paidOffOn`; `0` after `paidOffOn`.
    - `paidOffOn`: the ISO date of the last (partial or full) payment, or `null`.
- Walk: start at `anchor` with `round2(accountBalance)` (plus `deferredInterestAccrued` handling below). For each month whose due date is after the anchor, add interest for the days since the previous point, then pay `min(minimumPayment, balance)`, and round the balance to cents. Stop when the balance is ≤ 0.005. Cap at 600 periods; hitting the cap, or a payment that does not exceed the period's interest, means `neverPaysOff = true`. Precompute into a `Map<'YYYY-MM', amount>` once; `amountForMonth` is O(1).
- Deferred interest (`deferredInterest === true`): while the promo runs, accrue `balance × ((1 + interestRate/365)^promoDays − 1)` on top of the stored `deferredInterestAccrued`. At the first due date after `promoEndDate`, if a balance remains, add the accrued total to the balance.
- A missing or 0 `interestRate` is 0%. A debt with no `dueDate`, or a `minimumPayment` ≤ 0: `amountForMonth` returns `minimumPayment || 0` (callers already skip these).

- [ ] **Step 1: Write the failing tests** (`describe('buildMinimumPayoffSchedule')`):
  - `$300 at 0%, $75 due the 15th, anchor 2026-12-10`: Dec 2026, Jan, Feb, Mar 2027 → 75; Apr 2027 → 0; `paidOffOn === '2027-03-15'`.
  - `12% APR worked example` (same debt, `interestRate: 12`): Dec → 75, Jan → 75, Feb → 75, Mar → 75, Apr → 5.15, May → 0; `paidOffOn === '2027-04-15'`.
  - `due dates on or before the anchor keep the full minimum`: anchor 2026-12-20 → Dec 2026 → 75 and Nov 2026 → 75; Jan 2027 is the first countdown payment.
  - `weekend rule date on the anchor is not counted`: `dueDate: 15, weekendRule: 'before'`, anchor 2026-03-13 (Mar 15 2026 is a Sunday) → Mar 2026 → full minimum.
  - `balance below one minimum`: $40, $75 due → first month after anchor 40, next 0.
  - `zero balance`: `accountBalance: 0` → every month after the anchor is 0, `paidOffOn === null`.
  - `minimum not above interest never pays off`: $10,000 at 24%, $150 due → `neverPaysOff === true`, every month → 150. Also `minimumPayment: 0` → `neverPaysOff`, amounts 0.
  - `promo rate before promoEndDate`: $1,000 anchored 2026-12-10, promo 0% to 2027-02-01, regular 24%, $100 due the 15th → Jan 2027 payment leaves exactly $800.00 (no interest during the promo); a later month has a balance above the 0% walk.
  - `deferred interest is added at promo end when a balance remains`: compare the `paidOffOn` of `deferredInterest: true` against the same debt with `false`; deferred is later.
  - `anchor fallbacks`: `resolveBalanceAnchor({ balanceAsOf: '2026-11-01', updatedAt: '2026-10-01' }, '2026-12-13') === '2026-11-01'`; `({ updatedAt: '2026-10-01' }) === '2026-10-01'`; `({ balanceAsOf: 'bad' }) === '2026-12-13'`.
- [ ] **Step 2: Run** `npx jest tests/unit/debtPayoffSchedule.test.js` (Docker recipe in memory if no local node). Expected: FAIL, module not found.
- [ ] **Step 3: Implement** `src/debtPayoffSchedule.js` per the Interfaces block. Use `getDebtDueDateInMonth` for dates and `hasPromo`/`isPromoActive` from `promoApr.js` for the rate split. Do not import anything else.
- [ ] **Step 4: Run** the tests. Expected: PASS. Run `node tools/strykerScope.mjs --check` (or the repo's scope check script) and confirm it passes.
- [ ] **Step 5: Commit** `feat: minimum-payment payoff schedule for debts (#<issue>)`.

### Task 2: `balanceAsOf` for every debt

**Files:**
- Modify: `src/sanitizers.js` (`sanitizeDebt` `balanceAsOf` line; `asPlainDebt`)
- Modify: `src/retirementLoan.js` (`nextBalanceAsOf`: drop the `isRetirementLoan` guard; update its comment)
- Modify: `src/debts.js`: the add path (~line 132) sets `balanceAsOf: todayISO()`; the Update Balance (~378), edit-form (~447) and inline-save (~1337) paths call `nextBalanceAsOf` for every debt type (`paidOffOn` stays loan-only).
- Test: `tests/unit/sanitizers.test.js:138-145, 1233-1234`, `tests/unit/retirementLoan.test.js:220+`

**Interfaces:**
- Produces: every debt record carries `balanceAsOf: string|null`, kept by the sanitizer and the server route (the `columns` entry already exists).

- [ ] **Step 1: Update the tests first:** the sanitizer keeps `balanceAsOf` for a `creditCard` and a `fixedAmount` (`'2026-02-20'`), still nulls an invalid date, and `asPlainDebt` keeps it. `nextBalanceAsOf` on a credit card: a changed balance → today; unchanged → the old date; `confirmed` → today.
- [ ] **Step 2: Run** `npx jest tests/unit/sanitizers.test.js tests/unit/retirementLoan.test.js`. Expected: the new cases FAIL.
- [ ] **Step 3: Implement** the four source changes above.
- [ ] **Step 4: Run** the full `npm run test:unit` and `node --check src/debts.js`. Expected: PASS. Then run the server suite (`fieldParity`, `importCore` coercion tests) on the Docker Postgres. Expected: PASS.
- [ ] **Step 5: Commit** `feat: date every debt balance (balanceAsOf) (#<issue>)`.

### Task 3: Projection uses the schedule

**Files:**
- Modify: `src/projectionCore.js` (`addDebtBillAndExpenseTxs`, `createProjectionState`/`buildProjectionUncached`)
- Test: `tests/unit/projectionDebtPayoff.test.js` (new)

**Interfaces:**
- Consumes: `buildMinimumPayoffSchedule(debt, todayISO)` from Task 1.
- Change: build one schedule per non-loan debt per `buildProjectionUncached` call (a `Map` passed into `addDebtBillAndExpenseTxs`; "today" is `now` when given, else the real date). Emit `-amountForMonth(year, month)` and skip the row when it is 0. The loan branch is unchanged.

- [ ] **Step 1: Write the failing tests** with an app fixture shaped like `tests/unit/projectionPostedRows.test.js`:
  - `stops after payoff`: the $300/$75 debt anchored 2026-12-10, `now` 2026-12-10, 6 months from Dec 2026 → `debt` rows of 75 in Dec through Mar, none in Apr and May.
  - `partial last payment`: the 12% debt → Apr 2027 row is −5.15.
  - `never pays off keeps the minimum`: every month −150.
  - `stale updatedAt fallback` (Review Focus 5): `updatedAt: '2026-08-10'`, no `balanceAsOf`, `now` 2026-12-10 → a window starting Aug 2026 shows 75 for Sep–Dec, and none from Jan 2027.
  - `one schedule per build`: spy on the schedule builder via a 3-debt app over 24 months; it is built 3 times (or assert on the projection build counter plus a module-level counter exported for tests, as `getProjectionBuildCount` does).
- [ ] **Step 2: Run** the test. Expected: FAIL (rows every month).
- [ ] **Step 3: Implement** the change.
- [ ] **Step 4: Run** `npm run test:unit`. Expected: PASS (existing projection, posted-row and cache tests included).
- [ ] **Step 5: Commit** `feat: future months stop a debt's payment at payoff (#<issue>)`.

### Task 4: `.ics` feed uses the schedule

**Files:**
- Modify: `src/calendarCore.js` (debt branch of `buildIcs`)
- Modify: `server/src/calendarGenerator.js:14,27-33` (also select `promo_rate, promo_end_date, deferred_interest, deferred_interest_accrued, updated_at` and map them to camelCase)
- Test: `tests/unit/calendarCore.test.js`, `server/test/calendarShared.test.js`

**Interfaces:**
- Consumes: `buildMinimumPayoffSchedule(debt, isoOf(now))` from Task 1, one per debt per `buildIcs` call.
- Change: for a non-loan debt, `amount = schedule.amountForMonth(y, mo)`. When it is 0, emit no event that month. Otherwise the description uses `amount` instead of `debt.minimumPayment`. Event dates and UIDs are unchanged.

- [ ] **Step 1: Write failing tests:** in `calendarCore.test.js`, `buildIcs` with `now` 2026-12-10 and the $300/$75 debt → events `debt-<id>-20261215`, `…20270115`, `…20270215`, `…20270315`; no `…20270415`. The 12% debt's April event description shows `$5.15`. In `calendarShared.test.js`, a server-generated feed for a debt row with `balance_as_of` produces the same text as the browser builder (extend the existing parity case with a payoff debt).
- [ ] **Step 2: Run** both. Expected: FAIL.
- [ ] **Step 3: Implement** the change.
- [ ] **Step 4: Run** `npm run test:unit` and the server suite. Expected: PASS.
- [ ] **Step 5: Commit** `feat: calendar feed stops a debt's events at payoff (#<issue>)`.

### Task 5: Debt card "Est. payoff (minimums)" tile and UI tests

**Files:**
- Modify: `src/debts.js` (`standardDebtViewHtml`: a tile after the due-date tile, when `accountBalance > 0` and `minimumPayment > 0` and `dueDate`)
- Modify: `src/locales/en.js`, `es.js`, `pl.js`: `debts.tileEstPayoff` ("Est. payoff (minimums)"), `debts.estPayoffNever` ("Not paid off at minimums")
- Test: `tests/features/test_debts.py`, `tests/features/test_reports.py` (both already in CI shards)

**Interfaces:**
- Consumes: `buildMinimumPayoffSchedule(debt, todayISO())`; shows `formatShortDate(paidOffOn)`, or `t('debts.estPayoffNever')` when `neverPaysOff`.

- [ ] **Step 1: Write failing Playwright tests:**
  - `test_debt_card_shows_estimated_payoff`: `pin_clock(page, '2026-12-10T12:00:00')`; `seed_state` with the $300/$75/0% debt (`dueDate: 15`, `balanceAsOf: '2026-12-10'`); the debt card's tile labelled "Est. payoff (minimums)" contains the `formatShortDate` text for 2027-03-15 (read the expected text with `page.evaluate` of the app's formatter, not a hard-coded locale string).
  - `test_debt_card_never_paid_off_at_minimums`: $10,000/24%/$150 → the tile reads "Not paid off at minimums".
  - `test_reports_calendar_drops_debt_after_payoff` (`test_reports.py`): same pinned clock and debt; on the Reports calendar for March 2027 the debt event shows $75.00; for April 2027 there is no debt event. Scope locators to `#reportsCalendar`.
- [ ] **Step 2: Run** `pytest tests/features/test_debts.py tests/features/test_reports.py -k "payoff" -v` against the local stack. Expected: FAIL (no tile; April shows $75).
- [ ] **Step 3: Implement** the tile and locale keys.
- [ ] **Step 4: Run** the same tests, then `pytest tests/security tests/ui/test_i18n*.py -v` (escaping, translation coverage). Expected: PASS.
- [ ] **Step 5: Commit** `feat: estimated payoff tile on debt cards (#<issue>)`.

### Task 6: Release, docs, issue and PR

**Files:**
- Modify: `src/utils.js` (`APP_VERSION = '8.27.0'`), `sw.js` (`CACHE_NAME`, `PRECACHE_URLS` + `./src/debtPayoffSchedule.js`), `CHANGELOG.md`, `src/ui.js` (`WHATS_NEW_ENTRIES` top entry with locale keys in all three locales), `docs/architecture/features.md` (new "[Debt payoff projection]" entry, byte-splice or Edit: mixed line endings), `CLAUDE.md` (Money rule: "Future-month debt payments come from `buildMinimumPayoffSchedule` (`debtPayoffSchedule.js`); never emit `minimumPayment` per future month directly. [Debt payoff projection]"), `tools/mutationFloors.json` (after CI)

- [ ] **Step 1:** `gh issue create` for the feature (label `enhancement`; body: the spec's intent and decisions; link #853). Put its number into the commit messages/PR body.
- [ ] **Step 2:** Apply the version, changelog, What's New, `sw.js`, `features.md` and `CLAUDE.md` changes. Run `npm run test:unit` and `pytest tests/features/test_versioning.py tests/features/test_pwa.py tests/features/test_whats_new.py tests/features/test_community_files.py -v`. Expected: PASS.
- [ ] **Step 3:** Run `tools/ci-local.sh --quick`. Expected: all jobs green (rerun a timing flake alone before calling it a regression).
- [ ] **Step 4:** Commit, push, open a **draft** PR (`Closes #<issue>`, `Refs #853`). Wait for CI. From the `mutation-report-pr` artifact, set `src/debtPayoffSchedule.js` floor = `floor(score) − 3` and recheck `src/projectionCore.js`, `src/sanitizers.js` and `src/retirementLoan.js` against their floors (never lower one silently). Commit, push, CI green.
- [ ] **Step 5:** Mark the PR ready. Do not merge.
