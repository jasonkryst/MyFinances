# Statement Closing Day Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enter a card's closing day once; see when it closes, what extra to pay first, and be reminded only when that is needed.

**Architecture:** One stored field. Pure date helpers in `weekendRule.js` and a pure hint in `debtPayoffSchedule.js` feed the debt card, Health, the notification job and both calendar feeds.

**Tech Stack:** Vanilla ES modules, Node/Postgres, Jest, node:test, Playwright.

**Spec:** docs/superpowers/specs/2026-12-15-statement-closing-day-design.md

## Global Constraints

- No new module in the startup closure (53 is the cap; only the owner raises it). New lazy modules join `sw.js` `PRECACHE_URLS`.
- Strings in en/es/pl; user text through `escapeHtml`; no inline styles; controls labelled and at least 44px tall on phones.
- Dates are worded as approximate; nothing mentions a credit score.
- Payments, projections, the payoff plan and `tests/unit/fixtures/calendar-short.ics` are unchanged.
- Never bump versions. What's New goes under 8.30.0.

## Review Focus

1. The balance is months old: the hint subtracts at most one payment for a Statement Balance card and names the balance date. (Task 2)
2. Closing day 31 in February, and a December close with a January due date. (Task 2)
3. The due day falls just after the closing day: purchases are due the following month. (Task 2)
4. A card whose planned payment covers the gap: no amount and no reminder. (Tasks 2, 3)
5. A closing day on a debt with no limit or no due day: the date shows, nothing breaks. (Tasks 2, 4)

---

### Task 1: Store the closing day

**Files:** `src/sanitizers.js`, `server/src/routes/debts.js`, create `server/migrations/1755600000066_add-debt-statement-day.js`; tests `tests/unit/sanitizers.test.js`, create `server/test/debtStatementDay.test.js`.

**Produces:** `debt.statementDay: number|null`, column `statement_day`.

- [ ] Failing tests: 1, 31 and `'15'` are kept (as 15); 0, 32, 2.5, `''`, `'x'` and null give null; `retirementLoan` and `fixedAmount` give null. Server: POST 9 reads back 9; PATCH null clears it; a PATCH of another field keeps it; import keeps it; `down()` then `up()` works.
- [ ] Run; expected FAIL (`statementDay` undefined).
- [ ] Add the sanitizer field, the route column, and the migration: `ADD COLUMN IF NOT EXISTS statement_day integer`, a guarded CHECK (null or 1 to 31), `down()` and a MIGRATION SAFETY NOTE.
- [ ] Run these plus `fieldParity`, `migrations` and `import`; expected PASS. Commit `feat: store a card's statement closing day`.

### Task 2: Dates and the hint

**Files:** `src/weekendRule.js`, `src/debtPayoffSchedule.js`; tests `tests/unit/statementCycle.test.js` (create).

**Produces:**
- `getStatementCloseInMonth(debt, year, month0): string|null` (ISO)
- `getNextStatementClose(debt, todayISO): string|null`, `getPreviousStatementClose(debt, todayISO): string|null` (strictly before today)
- `getPurchaseDueDate(debt, todayISO): string|null`
- `STATEMENT_UTILIZATION_TARGET = 0.3`
- `computeStatementHint(debt, todayISO): { status: 'pay'|'covered', closeISO, amount, balanceFrom: string|null } | null`

- [ ] Failing date tests: day 9 on 2026-12-15 gives 2027-01-09; on 2027-01-09 gives that day; day 31 gives 2027-02-28 and 2028-02-29; no day gives null. Purchases: close 9, due 5, today 2026-12-15 gives 2027-02-05; close 9, due 12 gives 2027-02-12; close 5, due 28, today 2026-12-15 gives 2027-01-28; a weekend rule shifts the result; no due day gives null.
- [ ] Failing hint tests, limit 5000, close 9, today 2026-12-15, balance as of that day:
  - balance 1920, 0% APR, no due day: `pay`, 420, close 2027-01-09
  - the same with a fixed 600 due on the 5th: `covered`, amount 0
  - fixed 100 due on the 5th: `pay`, 320
  - Statement Balance 1000 due on the 5th: `covered`; due on the 12th: `pay`, 420
  - Statement Balance 100, balance dated 2026-09-01, due on the 5th: `pay`, 320, `balanceFrom` 2026-09-01
  - balance 1500, no limit, archived, or no closing day: null
- [ ] Run; expected FAIL. Implement, run the whole Jest suite (first-paint budget included); expected PASS. Commit `feat: work out closing dates and what to pay before them`.

### Task 3: Reminder and calendar

**Files:** `src/notificationsCore.js`, `notificationsFilter.js`, `notificationsCenter.js`, `notificationsPage.js`, `notificationSettings.js`, `settingsSchema.js`, `calendarCore.js`, `server/src/email/templates/notificationEmail.js`, `index.html`, `src/locales/*.js`; their existing unit and server tests, and `tests/features/i18n_render_support.py`.

**Consumes:** Task 2. **Produces:** type `statementClosing`, setting `notifyStatementClosing`, filter category `statement`, `STATEMENT_ALERT_DAYS = 5`.

- [ ] Failing tests:
  - an event at 5 days and 0 days before the close, none at 6; none when `covered`, archived or switched off; on when the setting is absent
  - dedupe key `statementClosing|<debtId>|<closeISO>`; params `name, debtId, closeDate, daysUntil, amount`
  - the server job stores one alert over two runs; the email says "Visa's statement closes around January 9, 2027. Pay about $420.00 more by then to report 30% or less of its limit."
  - both feeds contain UID `statement-<id>-<date>@myfinances` and summary `Statement closes (approx.) - Visa`; none without a closing day; the golden file is unchanged
- [ ] Run; expected FAIL. Implement with the settings switch "A card needs an extra payment before its statement closes", an icon and translated messages. The alert opens the Liabilities page.
- [ ] Run Jest and the server notification and calendar tests; expected PASS. Commit `feat: remind when a card needs a payment before its statement closes`.

### Task 4: Screens

**Files:** create `src/debtStatementDay.js` (lazy, beside `debtPaymentMethod.js`), `src/debts.js`, `src/health.js`, `index.html`, `styles.css`, `sw.js`, `src/locales/*.js`, `.github/workflows/ci.yml`; create `tests/features/test_statement_closing_day.py`.

**Produces:** `statementHintText(hint): string` exported from `health.js` and used by the debt card, so both screens say the same thing.

- [ ] Failing Playwright tests with the clock pinned to 2026-12-15:
  - saving day 9 in the form shows "~Jan 9", the `pay` text with $420.00, and the purchase line
  - 32 and 2.5 are refused inline with the field marked invalid
  - the inline editor changes and clears the day; a bad day changes nothing else
  - a covered card shows the planned-payment text and no amount
  - an old balance shows "Based on your balance from"
  - a card without a limit shows only the dates; a card without a day looks as before
  - Health's breakdown row shows the same hint
  - on a 375px phone there is no sideways scroll and the field is at least 44px tall; the form hides the field for 401(k) loans and fixed-amount debts
- [ ] Run; expected FAIL. Implement; add the file to a CI shard and a closing day to the i18n fixtures.
- [ ] Run the file, the i18n suites, `test_debts.py`, `test_debt_payment_method.py` and the notification and Health tests; expected PASS. Commit `feat: show when a card's statement closes and what to pay first`.

### Task 5: Documentation and pull request

- [ ] What's New 8.30.0; `features.md` entry "[Statement closing day]"; one CLAUDE.md rule (closing dates come from `getNextStatementClose`, the hint from `computeStatementHint`).
- [ ] Full Jest and server suites and the affected Playwright files pass.
- [ ] Push and open a draft PR: `feat: see when a card's statement closes and what to pay before it`, closing #873. Mark it ready once CI is green. Do not merge.
