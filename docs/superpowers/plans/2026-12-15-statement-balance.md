# Statement Balance Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enter a card's statement balance in Update Balance and have the Ledger, calendar and card use it for that one payment.

**Architecture:** Two stored fields name the latest statement. Pure helpers in `weekendRule.js` work out which statement is open and when it is paid; `debtPayoffSchedule.js` returns its amount from `amountForMonth`, which every projection and both calendar feeds already read. The lazy `debtStatementDay.js` renders it.

**Tech Stack:** Vanilla ES modules, Node/Postgres, Jest, node:test, Playwright.

**Spec:** docs/superpowers/specs/2026-12-15-statement-balance-design.md

## Global Constraints

- No new module in the startup closure (53 is the cap; only the owner raises it).
- Strings in en/es/pl; user text through `escapeHtml`; no inline styles; controls labelled and at least 44px tall on phones.
- No text promises that a payment avoids interest. No new notification or email.
- `currentPlannedPayment` and `plannedDebtPayment` keep returning the usual amount: monthly totals, debt-to-income and the plan don't change.
- A card with no recorded statement renders and projects exactly as before; `tests/unit/fixtures/calendar-short.ics` is unchanged.
- Migration `1755600000067`; renumber if `main` has passed it at merge time.
- Never bump versions. What's New goes under 8.31.0, so the PR opens only after 8.30.0 is released and merged in.

## Review Focus

1. The payment method or closing day is changed or cleared after a statement was entered: the old amount stops counting everywhere, even if the server still holds it. (Tasks 1, 2)
2. A $0 statement: no payment that month, and it is not mistaken for "not entered". (Tasks 2, 3, 4)
3. The window is opened on the due date, the day after it, and on the closing day: the amount goes to the right statement. (Task 2)
4. Update Balance is saved without touching a filled-in statement, and by callers that pass no statement: it stays as it was. (Task 4)
5. A December close paid in January, and a due day moved by the weekend rule: the right month gets the amount. (Tasks 2, 3)

---

### Task 1: Store the statement

**Files:** `src/sanitizers.js`, `server/src/routes/debts.js`, create `server/migrations/1755600000067_add-debt-statement-balance.js`; tests `tests/unit/sanitizers.test.js`, create `server/test/debtStatementBalance.test.js`.

**Produces:** `debt.statementBalance: number|null`, `debt.statementClosedOn: 'YYYY-MM-DD'|null`; columns `statement_balance numeric`, `statement_closed_on date`.

- [ ] Failing tests. Kept: 812.4 and `'0'` (as 0), with `'2026-12-09'`; 812.405 is rounded to the cent. Both become null when: either is missing or invalid, the balance is negative, the method isn't `statement`, `statementDay` is null, or the debt is a `retirementLoan` or `fixedAmount`. Server: POST and GET round-trip (the date as plain text); PATCH of another field keeps both; PATCH of both to null clears them; import keeps them; `down()` then `up()` works.
- [ ] Run; expected FAIL (fields undefined).
- [ ] Add the sanitizer fields, the route columns and an idempotent migration with a guarded CHECK (null or at least 0), a `down()` and a MIGRATION SAFETY NOTE.
- [ ] Run these plus `fieldParity`, `migrations` and `import`; expected PASS. Commit `feat: store a card's latest statement balance`.

### Task 2: Which statement, when it is paid, and what it changes

**Files:** `src/weekendRule.js`, `src/debtPayoffSchedule.js`; test `tests/unit/statementBalance.test.js` (create).

**Produces:**
- `getStatementDueDate(debt, closeISO): string|null` in `weekendRule.js`: the loop now inside `getPurchaseDueDate`, which calls it with the next close. Null without a due day.
- `getStatementToEnter(debt, todayISO): {closeISO, dueISO}|null` in `weekendRule.js`: the latest close, today included; the next one if that statement's due date is before today.
- `getRecordedStatement(debt): {closeISO, dueISO, amount}|null` in `debtPayoffSchedule.js`: null unless `isStatementPaid`, with a closing day, a due day and both stored fields.
- `getStatementStatus(debt, todayISO): {status: 'due', closeISO, dueISO, amount} | {status: 'enter', closeISO, dueISO} | null` in `debtPayoffSchedule.js`. `due` while the due date is today or later. `enter` once it has passed and a later close is today or earlier. Null otherwise and for an archived debt.

Base case: closes the 9th, due the 5th, usual amount 1000, statement 812.40 closed 2026-12-09.

- [ ] Failing tests:
  - `getStatementToEnter`: Dec 15 gives Dec 9 / Jan 5; Jan 5 gives Dec 9 / Jan 5; Jan 6 and Jan 9 give Jan 9 / Feb 5.
  - `getStatementStatus`: `due` on Dec 15 and Jan 5; null on Jan 6 to 8; `enter` (Jan 9 / Feb 5) on Jan 9; null with nothing recorded, or archived.
  - `buildPayoffSchedule(...).amountForMonth`: Jan 2027 is 812.40; Dec 2026 and Feb 2027 are 1000. A statement of 0 gives 0. One of 20 with a minimum of 35 gives 20. Method `fixed`, or no closing day, with the fields still set: as if nothing was recorded.
  - A due day on a Saturday with weekend rule `after` keeps the amount in the same month.
  - `plannedDebtPayment` and `currentPlannedPayment` stay 1000.
  - `computeStatementHint`, balance 1920, limit 5000, today Dec 15: statement 812.40 gives `covered`; 200 gives `pay` 220; 0 gives `pay` 420.
- [ ] Run; expected FAIL (functions not defined).
- [ ] Implement. `amountForMonth` and `expectedBalanceAt` both take the recorded amount when the recorded due date falls in that month.
- [ ] Run the new file plus `statementCycle` and `debtPayoffSchedule`; expected PASS. Commit `feat: use the real statement balance for the payment it covers`.

### Task 3: Ledger and calendar

**Files:** `src/calendarDetails.js`; tests `tests/unit/calendarDetails.test.js`, `tests/unit/calendarCore.test.js`, the projection test that covers debt payments, `server/test/debtStatementBalance.test.js`.

**Consumes:** `getRecordedStatement`, `amountForMonth`.

- [ ] Failing tests: the event for the recorded due month says `Statement balance: $812.40`, and later months keep `Planned payment: $1,000.00 (estimate)`. Also pin, without expecting them to fail first: the projection has -812.40 in January and -1000 in February; a Ledger amount override on the January row still wins; a $0 statement gives no January row or event; the server feed matches the browser's.
- [ ] Run; expected FAIL on the description only. A failure in a pinned case is a finding about Task 2.
- [ ] Change `describeDebt` to name the statement when the event's month is the recorded due month.
- [ ] Run these plus the server calendar and notification tests; expected PASS. Commit `feat: name the statement balance in calendar events`.

### Task 4: Update Balance and the debt card

**Files:** `index.html`, `src/debts.js`, `src/debtStatementDay.js`, `src/debtPaymentMethod.js`, `src/locales/{en,es,pl}.js`, `tests/features/i18n_render_support.py`, `.github/workflows/ci.yml` (shard entry after `test_statement_closing_day.py`); test `tests/features/test_statement_balance.py` (create).

**Consumes:** `getStatementToEnter`, `getStatementStatus`.

**Produces:** `updateDebtBalance(app, debtId, newBalance, newMinPayment, newPaymentAmount, statement)`, where `statement` is `{statementBalance, statementClosedOn}`, both null to clear, or undefined to leave them alone.

**Copy (en):**
- Label: `Statement Balance ($, optional)`
- Under it: `Statement from around {close}, paid {due}. Leave empty to use your usual amount.`
- Error: `Enter a statement balance of 0 or more, or leave it empty.`
- Card: `Statement: {amount} will be paid {due}` · `Statement: nothing to pay on {due}` · `Enter your new statement balance`

- [ ] Failing browser tests, clock pinned to 2026-12-15:
  - Entering 812.40 saves it with 2026-12-09, and after a reload the tile shows $812.40 without "(estimate)" and the card shows the line.
  - The Ledger shows $812.40 on Jan 5 and the usual amount on Feb 5.
  - Reopening the window shows 812.40; saving it untouched keeps it; emptying it clears both fields.
  - 0 shows "nothing to pay"; -1 is refused and nothing is saved.
  - At Jan 10: the usual amount with "(estimate)", the "Enter your new statement balance" line, and an empty field naming Jan 9 and Feb 5.
  - The field is hidden for a Fixed Amount card, a Statement Balance card with no closing day or no due day, and a loan. A card with no recorded statement shows no statement line.
- [ ] Run; expected FAIL (no field).
- [ ] Implement. The field is filled in only when the recorded close equals `getStatementToEnter(...).closeISO`. An untouched empty field passes `undefined`, so an older recorded statement stays until it is replaced.
- [ ] Look at the window and the card at desktop width and 375px.
- [ ] Run the new file, the i18n suites, `test_debts.py`, `test_debt_payment_method.py`, `test_statement_closing_day.py`, `test_balance_history.py`, `test_phone_polish.py`, `test_css_integrity.py` and `test_ci_shard_coverage.py`; expected PASS. Commit `feat: enter a card's statement balance in Update Balance`.

### Task 5: Docs and the pull request

**Files:** `src/ui.js` (What's New 8.31.0), `docs/architecture/features.md` (entry "Statement balance"; mixed line endings, so splice bytes), `docs/features.md`, `CLAUDE.md` (one rule: the month's payment comes from `amountForMonth`, and what a card shows from `getStatementStatus`).

- [ ] Write them; commit `docs: the statement balance, and What's New`.
- [ ] Run the full Jest and server suites; expected PASS.
- [ ] Once 8.30.0 is released, merge `main` and check the migration number. Push and open a draft PR `feat: enter a card's statement balance and see the real payment`, "Closes #874". After the final review and green CI, mark it ready. Do not merge it.
