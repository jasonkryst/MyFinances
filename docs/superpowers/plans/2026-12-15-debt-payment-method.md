# Debt Payment Method Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each ordinary debt records how it is paid (minimum, fixed amount, statement balance), and every projection uses the payment that will really be made.

**Architecture:** Two new debt fields and one pure shared rule, `plannedDebtPayment`, imported by the browser and server. The payoff schedule, projections, cash-flow figures and strategy engine input read the rule; debt-to-income keeps reading `debtMinimumPayment`. Statement-balance debts repeat their usual amount forever and are left out of the payoff plan.

**Tech Stack:** Vanilla ES modules, Node + PostgreSQL server, Jest, node:test, Playwright (pytest).

**Spec:** `docs/superpowers/specs/2026-12-15-debt-payment-method-design.md`

## Global Constraints

- Field names and values: `paymentMethod` (`'minimum'` default, `'fixed'`, `'statement'`), `paymentAmount` (number or null).
- Copy, verbatim: "Statement Balance" / "Paid statement balance"; "Fixed Amount" / "A fixed amount at or above minimum"; "Minimum Balance" / "Minimum monthly payment amount".
- Default method: every projection, plan and fingerprint is identical to today.
- 401(k) loans and `fixedAmount` debts are always `'minimum'`, null.
- New strings in `en.js`, `es.js`, `pl.js`; calendar descriptions stay English, as now.
- No version bump. Pure shared modules import no DOM or network module. No inline styles; `escapeHtml` on user data; phone targets at least 44px.
- Migration number must be the highest on `main` at merge (currently 064, so 065).

## Review Focus

1. Every active debt is Statement Balance: the Plan page, Health and the bonus advisor must show their "no debts" state, not an error. (Task 4)
2. A monthly update raises the minimum above the fixed amount: the minimum is projected and the card says so. (Tasks 1, 5)
3. A PATCH carrying only `paymentMethod`, or switching back to minimum: no stale amount survives. (Task 1)
4. A statement card with a $0 balance or $0 minimum still projects its usual amount. (Task 2)
5. A fixed debt's real payment exceeds the sum of minimums: Health's timeline and the bonus advisor must not fall below the engine's required total and fail. (Task 4)

---

### Task 1: Fields, sanitizer, migration and the rule

**Files:**
- Create: `src/plannedPayment.js`, `server/migrations/1755600000065_add-debt-payment-method.js`, `tests/unit/plannedPayment.test.js`, `server/test/debtPaymentMethod.test.js` (model: `debtPromo.test.js`)
- Modify: `src/sanitizers.js` (`sanitizeDebt`), `server/src/routes/debts.js` (`columns`), `sw.js` (`PRECACHE_URLS`), `tools/strykerScope.mjs` (`'src/plannedPayment.js': true`), `tests/unit/sanitizers.test.js`

**Interfaces (produces), in `src/plannedPayment.js`:**
- `PAYMENT_METHODS: readonly ['minimum', 'fixed', 'statement']`
- `isStatementPaid(debt): boolean`, true only for `debtType` `'creditCard'` with method `'statement'` (a missing `debtType` counts as `'creditCard'`)
- `plannedDebtPayment(debt, incomes): number`
- `isFixedBelowMinimum(debt): boolean`

`sanitizers.js` imports `PAYMENT_METHODS`; check this creates no import cycle, and define the constant in `sanitizers.js` instead if it does.

- [ ] **Step 1: Write failing unit tests**

```js
const card = (o) => ({ debtType: 'creditCard', minimumPayment: 35, ...o });
expect(plannedDebtPayment(card(), [])).toBe(35);
expect(plannedDebtPayment(card({ paymentMethod: 'fixed', paymentAmount: 150 }), [])).toBe(150);
expect(plannedDebtPayment(card({ paymentMethod: 'fixed', paymentAmount: 20 }), [])).toBe(35);
expect(plannedDebtPayment(card({ paymentMethod: 'statement', paymentAmount: 800 }), [])).toBe(800);
expect(plannedDebtPayment(card({ debtType: 'fixedAmount', paymentMethod: 'fixed', paymentAmount: 150 }), [])).toBe(35);
expect(isFixedBelowMinimum(card({ paymentMethod: 'fixed', paymentAmount: 20 }))).toBe(true);
expect(isFixedBelowMinimum(card({ paymentMethod: 'fixed', paymentAmount: 35 }))).toBe(false);
```
Plus: a 401(k) loan returns `debtMinimumPayment(loan, incomes)`. Sanitizer: a valid pair is kept and rounded to cents; unknown method, or amount null, 0, negative or `'abc'`, gives `'minimum'`/null; `'minimum'` with an amount gives null; loans and `fixedAmount` debts give `'minimum'`/null; a record without the fields gives the defaults.

- [ ] **Step 2: Run** `npx jest tests/unit/plannedPayment.test.js tests/unit/sanitizers.test.js`. Expected: new tests FAIL.
- [ ] **Step 3: Implement** the module and sanitizer. Migration: `payment_method text NOT NULL DEFAULT 'minimum'`, `payment_amount numeric`, both `ADD COLUMN IF NOT EXISTS`; `down()` drops both, with a `MIGRATION SAFETY NOTE` saying projections return to the minimum. Add both columns to the route.
- [ ] **Step 4: Write server tests:** POST and GET round-trip of `statement`/800; PATCH `{paymentMethod:'minimum'}` alone on that row returns null `paymentAmount`; PATCH `{paymentMethod:'fixed'}` alone on a minimum debt stays `'minimum'`; import of a debt without the fields gives the defaults.
- [ ] **Step 5: Run** the Jest files and, in `server/`, `npm test` (recipe in `docs/architecture/testing.md`). Expected: PASS, including `fieldParity` and `migrations`.
- [ ] **Step 6: Commit** `feat: record how each debt is paid`

### Task 2: Payoff schedule and projections

**Files:**
- Modify: `src/debtPayoffSchedule.js`, `src/projectionCore.js` (`addDebtBillAndExpenseTxs`), `src/calendarCore.js`, `src/debts.js` (import only)
- Test: `tests/unit/debtPayoffSchedule.test.js`, `tests/unit/projectionDebtPayoff.test.js`

**Interfaces:**
- Consumes: `plannedDebtPayment`, `isStatementPaid`
- Produces: `buildPayoffSchedule(debt, todayISO)`, a rename of `buildMinimumPayoffSchedule` everywhere (tests included), with the same return shape plus `revolving: boolean`

- [ ] **Step 1: Write failing tests** (existing helper: 300 balance, 75 minimum, 0% APR, due the 15th)

```js
const fixed = buildPayoffSchedule(debt({ paymentMethod: 'fixed', paymentAmount: 200 }), TODAY);
// first payment 200, second 100, then 0; paidOffOn is the second due date; revolving false
const full = buildPayoffSchedule(debt({ paymentMethod: 'statement', paymentAmount: 800, accountBalance: 0, minimumPayment: 0 }), TODAY);
expect(full).toMatchObject({ revolving: true, paidOffOn: null, neverPaysOff: false });
expect(full.amountForMonth(2030, 5)).toBe(800);
expect(full.balanceAfterMonth(2030, 5)).toBeNull();
```
Projection: a statement debt with $0 balance and $0 minimum emits a `-800` `debt` leg in each of 24 future months; a fixed debt stops after payoff; a default debt's transactions equal those of the same debt without the new fields.

- [ ] **Step 2: Run** both files. Expected: FAIL.
- [ ] **Step 3: Implement.** The walk uses the planned payment in place of `minimum`. A revolving debt skips the walk; `balanceOn` returns the stored balance. In `projectionCore.js` and `calendarCore.js`, the gates on `debt.minimumPayment` become gates on the planned payment.
- [ ] **Step 4: Run** `npm run test:unit` and `grep -rn buildMinimumPayoffSchedule src server tests`. Expected: PASS; no matches.
- [ ] **Step 5: Commit** `feat: project the payment each debt will really get`

### Task 3: Calendar descriptions

**Files:**
- Modify: `src/calendarDetails.js` (`describeDebt`), `tests/unit/fixtures/calendarFixture.js` (one fixed and one statement debt)
- Test: `tests/unit/calendarDetails.test.js`, `server/test/calendarShared.test.js`

**Interfaces:** Consumes `plannedDebtPayment`, and `schedule.revolving` from Task 2.

- [ ] **Step 1: Write failing tests** for the exact lines:
  - fixed 150, minimum 35: `Planned payment: $150.00`, `Minimum due: $35.00`, and `Est. payoff: <month year>` without "(minimums)"
  - statement 800, minimum 35: `Planned payment: $800.00 (estimate)`, `Minimum due: $35.00`, and no line starting `Balance after`, `Est. payoff` or `Paid off so far`
  - planned equals minimum, and default method: output unchanged from today
- [ ] **Step 2: Run** the Jest file. Expected: FAIL.
- [ ] **Step 3: Implement.** The planned line comes first. A fixed debt's last, partial payment shows the partial amount as planned.
- [ ] **Step 4: Run** Jest and `calendarShared.test.js`. Expected: PASS, browser and server feeds equal.
- [ ] **Step 5: Commit** `feat: calendar events show the planned payment`

### Task 4: Cash flow, Health, plan and advice

**Files:**
- Modify: `src/loanEngineInput.js`, `src/bills.js`, `src/health.js`, `src/strategy.js`, `src/strategyPlanCalculation.js`, `src/strategyComparison.js`, `src/bonusAdvisor.js`, `src/debtBreakEven.js`, `src/charts.js`, `src/planHistoryCompare.js`, the three locale files
- Test: create `tests/unit/paymentMethodFigures.test.js`; modify `tests/unit/planHistoryCompare.test.js`

**Interfaces (produces), in `src/loanEngineInput.js`:**
- `totalPlannedPayment(app, debts = app.debts): number`
- `engineDebts(app, debts)`: now drops statement debts and gives each fixed debt `minimumPayment: plannedDebtPayment(...)`; inputs are never mutated
- `engineRequiredPayment(app, debts = app.debts): number`, the sum of `minimumPayment` over `engineDebts(app, debts)`
- `statementPaidCount(app): number`, non-archived only

- [ ] **Step 1: Write failing tests** for an app with a minimum debt (50), a fixed debt (minimum 35, pays 150) and a statement card (minimum 25, usually 800): `totalMinimumPayment` 110; `totalPlannedPayment` 1000; `engineDebts` has 2 debts with `minimumPayment` 50 and 150; `engineRequiredPayment` 200; with only the statement card, `engineDebts` is `[]` and `engineRequiredPayment` 0. Fingerprint: unchanged for the default method (compare with the literal string built today); different after changing method or amount.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement the helpers**, then apply this table:

| Place | Uses |
|---|---|
| `bills.js` totals, sub-rows and charts; `charts.js` no-plan payment chart | planned |
| `health.js` `totalOutflow`, `net`, cash-flow row, `budgetCategories` | planned, as new `totalDebtPaid` |
| `health.js` DTI, mortgage panel, per-person DTI, "Monthly debt payments" row in the DTI table | `totalDebtMin` (true minimum) |
| `health.js` fallback `debtTimeline` payment; `bonusAdvisor.js` `getConfiguredMonthlyPayment` | `engineRequiredPayment` |
| `strategy.js` income ratio | true minimum |
| `strategy.js` `suggestMonthlyPayment`, `netAfterAll` and its breakdown | planned |
| `health.js` `highestAprDebt`, `computeMonthsSaved`; `debtBreakEven.js`; what-if and refinance pickers in `strategyComparison.js` | skip statement debts |
| `homePurchase.js`, `people.js`, `debts.js` totals labelled minimum, `strategyScheduleTable.js` overage | no change |

- [ ] **Step 4: Empty-plan handling.** In `calculatePaymentPlanFromInputs`, when `engineDebts` is empty but active debts exist, alert `strategy.alertOnlyStatementDebts`: "Every active debt is paid by statement balance, so there is nothing to plan." `calculateRequiredPayment` already shows `strategy.noInterestDebts`; the advisor shows its existing not-applicable state.
- [ ] **Step 5: Copy.** Change the English values of `cashflow.debtMinimums` and `cashflow.debtMinimumsChart` to "Debt payments", `reports.statDebtMinimums` to "Debt Payments", and "Debt mins" to "Debt payments" in both `strategy.netBreakdown*` keys; translate in es and pl. Add plural `strategy.statementPaidNote`: "{count} card paid by statement balance is not in this plan." / "{count} cards paid by statement balance are not in this plan.", shown beside `includedLoanNote` on the Plan page when the count is above 0.
- [ ] **Step 6: Run** `npm run test:unit` and the i18n tests. Update tests that assert the old labels. Expected: PASS.
- [ ] **Step 7: Commit** `feat: cash flow and the payoff plan use planned payments`

### Task 5: Form, editor, Update Balance and card

**Files:**
- Modify: `index.html`, `src/debts.js`, `src/ui.js` (`updateFormVisibility`), `styles.css`, the three locale files, `tests/features/i18n_render_support.py`
- Test: create `tests/features/test_debt_payment_method.py`; modify `.github/workflows/ci.yml` (the shard holding `test_debts.py`, unless its measured time is near 360 s)

**Interfaces:** Consumes Tasks 1, 2 and 4. Produces these ids: radios `name="debtPaymentMethod"` in `<fieldset id="debtPaymentMethodFieldset" class="credit-card-field" data-loan-hide>`, `#debtPaymentAmount`, inline `inline-payment-method-${id}` (a select) and `inline-payment-amount-${id}`, and modal `#updatePaymentAmountInput` in `#updatePaymentAmountGroup`.

- [ ] **Step 1: Write failing Playwright tests** (`app_page`, `submit_debt_form`, `wait_for_api` before reload):
  - `test_statement_balance_saved_and_projected`: minimum 35, usual 800; after reload the card shows Planned payment $800.00, the Ledger row and Bills "Debt payments" show 800, and Health debt-to-income uses 35
  - `test_fixed_amount_below_minimum_rejected`: amount 20 with minimum 35 shows a field error through `markFieldInvalid`, and nothing is saved
  - `test_update_balance_raises_minimum_above_fixed`: fixed 50, new minimum 60; the card shows Planned payment $60.00 and the below-minimum note
  - `test_switch_back_to_minimum_clears_amount`: through the inline editor, checked by API
  - `test_all_statement_debts_plan_message`: Calculate shows the Task 4 alert; Health renders with no console error
  - `test_payment_method_phone_and_keyboard`: at 375px each radio's label is at least 44px tall, nothing overflows, arrow keys move the choice and the amount field follows
- [ ] **Step 2: Run** `pytest tests/features/test_debt_payment_method.py -v` against a disposable stack. Expected: FAIL.
- [ ] **Step 3: Build the form.** Method choice after the minimum payment row, default Minimum Balance, each option with its description. The amount field is hidden and not required for Minimum Balance; its label is "Fixed monthly amount" or "Usual monthly amount". Statement Balance shows: "If you also enter this card's purchases as bills or expenses paid from the same account, they will be counted twice." Errors: "Enter an amount above 0." and "Enter at least the minimum payment ({amount})." The second applies to Fixed Amount only. Resetting the form restores the default.
- [ ] **Step 4: Inline editor and Update Balance.** Same rules in the editor. `updateDebtBalance(app, debtId, newBalance, newMinPayment, newPaymentAmount)` gains an optional last argument; the modal shows the amount only for the two methods that have one, and accepts a fixed amount below the new minimum.
- [ ] **Step 5: Card.** A "Planned payment" tile when the method is not minimum, "(estimate)" for statement, and "Your fixed amount ({amount}) is below the minimum, so the minimum is used." when `isFixedBelowMinimum`. The payoff tile reads "Est. payoff" for fixed and is absent for statement. `standardDebtViewHtml`'s trap and negative-amortization figures use the planned payment and are hidden for statement, as are the break-even action and payoff-progress bar.
- [ ] **Step 6: Run** the new file, `test_debts.py`, `test_strategy.py`, the i18n tests, `test_css_integrity.py` and `test_ci_shard_coverage.py`. Expected: PASS.
- [ ] **Step 7: Commit** `feat: choose how each debt is paid on the debt form and card`

### Task 6: Docs, What's New and the PR

**Files:** `src/ui.js` (`WHATS_NEW_ENTRIES`, version 8.29.0), `docs/architecture/features.md` (use Edit: mixed line endings), `CLAUDE.md`, `AGENTS.md` if it repeats a changed rule, `tools/mutationFloors.json`

- [ ] **Step 1:** Add the What's New entry, telling owners who typed a higher amount as the minimum to enter the true minimum and choose Fixed Amount, and that statement cards leave the payoff plan.
- [ ] **Step 2:** Update the "Debt payoff projection" rule for the rename. Add a CLAUDE.md money rule: "A projected or cash-flow debt payment is `plannedDebtPayment`; debt-to-income and figures labelled minimum use `debtMinimumPayment`; a statement-paid debt is never in `engineDebts`. [Debt payment method]", with the matching features.md entry.
- [ ] **Step 3:** Run `tools/ci-local.sh --quick`. Expected: all jobs pass.
- [ ] **Step 4:** Commit, push, open a draft PR titled `feat: choose how each debt is paid, so projections match what you really pay`, with the attribution footer. Set the new module's mutation floor (`floor(score) - 3`) from the CI `mutation-report-pr` artifact, then mark the PR ready once CI is green. Do not merge.
