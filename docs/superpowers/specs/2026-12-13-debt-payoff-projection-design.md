# Debt payoff in future months (minimum payments) — design

Date: 2026-12-13 · Follow-up: #853 (drive future months from the Strategy plan)

## Intent

A debt with a balance, an interest rate and a minimum payment should, in every
view that looks at future months, show its payment only until the balance would
reach $0 if nothing changes. The payoff month shows the remaining amount; later
months show nothing. Example: $300 balance, $75 due monthly, 0% APR: four
payments of $75, then nothing. With interest, the balance grows by its interest
each period and the last payment is the partial remainder.

Today `addDebtBillAndExpenseTxs` (`src/projectionCore.js`) adds the full
`minimumPayment` every month forever for ordinary debts, and the `.ics` feed
(`src/calendarCore.js`) does the same. 401(k) loans already stop at payoff
(#851); the Strategy page's payoff calendar already stops (it runs the engine).

## Goals

- Reports calendar, Reports Cash Flow, Forecast, Ledger future months (all fed by
  `buildProjectedAccountTransactions`) and the `.ics` feed stop a debt's payments
  at its projected payoff and show the remainder in the payoff period.
- The debt card shows an "Est. payoff (minimums)" date.
- The balance counts down from the date it was entered ("balance as of").

## Non-goals

- Using the Strategy plan (extra payments, rollover): #853.
- Changing the stored balance automatically (rejected approach B).
- Changing "this month" totals that are not future projections (Bills summary
  `totalDebtMin`, Health DTI): they keep reading `debtMinimumPayment`.
- 401(k) loans: unchanged; they keep their own payroll schedule (#851).

## Anti-goals

- Given its anchor, a payment must never disappear while the walk still shows
  a balance (rounding, off-by-one dates): erring late is acceptable, erring
  early is not. (A stale anchor is the user's to fix by updating the balance;
  the owner chose the `updatedAt` fallback knowing this.)
- The stored balance never changes because time passed.
- No per-month rebuild of the schedule: cost is one walk per debt per projection.

## Approaches considered

- **A. Shared pure payoff schedule, projection-only (chosen).** A pure function
  walks due dates from the balance's as-of date: add the period's interest, then
  subtract `min(minimumPayment, balance)`. Used by `projectionCore.js` (client
  and server) and the debt card. Stored balance untouched; updating it restarts
  the countdown.
- **B. A plus a nightly job lowering the stored balance** (as #851 does for
  401(k) loans). Rejected: for credit cards the stored balance would drift from
  the statement (new charges, different payments) and could double-subtract when
  the user also types the real balance.
- **C. Reuse `debtCalculator.js`.** Rejected: it is a classic browser script the
  server cannot import, so the `.ics` feed would disagree with the app.

## Decided

- **Minimums only.** Payment per due date is `minimumPayment` (fixed amount; no
  percentage-of-balance minimums).
- **Anchor.** The entered balance is true as of `balanceAsOf`. Each due date
  strictly after the anchor deducts one payment. Due dates on or before the
  anchor are unchanged from today's behaviour (full minimum). Due dates after the
  anchor use the schedule whether they are past or future (the countdown is
  continuous); a Cleared or overridden row keeps its stored state as today.
  Stamping reuses `nextBalanceAsOf` (`retirementLoan.js`), generalized to every
  debt type: a changed balance, or the Update Balance modal (`confirmed`),
  stamps today; an edit that leaves the balance alone (rename, note, archive)
  keeps the old date. Debts with no `balanceAsOf` fall back to `updatedAt`
  (owner-approved, no backfill migration); with neither, to today.
  A 401(k) loan coerced to a plain debt on import keeps its `balanceAsOf`
  (same meaning).
- **Interest.** Matches the engine: daily compounding,
  `balance × ((1 + APR/365)^days − 1)` over the days since the previous due date
  (the anchor for the first), using the promo rate for days before
  `promoEndDate` and the regular rate after (`promoApr.js`). Deferred-interest
  promos add the accrued promo interest at `promoEndDate` if a balance remains,
  as the engine does. The first period is partial (anchor → first due date).
  Worked example: $300 as of Dec 10, 12% APR, $75 due the 15th. Dec 15: interest
  300 × ((1+0.12/365)^5 − 1) ≈ $0.49, pay $75 → $225.49; Jan 15 (31 days):
  +$2.31, pay $75 → $152.80; Feb 15: +$1.57 → $79.37; Mar 15 (28 days): +$0.73
  → $5.10; Apr 15: +$0.05, pay $5.15 → $0; nothing after. A missing or null
  rate is 0%.
- **Out of scope as today.** Debts with no `dueDate` or no `minimumPayment` stay
  skipped; archived debts stay excluded from the projection (the `.ics` feed's
  archived setting is unchanged).
- **Never pays off.** If the minimum does not exceed the period's interest, the
  balance never reaches 0 and the full minimum keeps showing (the card's
  existing minimum-payment-trap warning covers it). The card tile shows "Not
  paid off at minimums" instead of a date.
- **Zero balance.** A debt whose balance is 0 as of its anchor shows no payments
  after the anchor.
- **Due dates** come from `getDebtDueDateInMonth` (weekend rule included), so the
  schedule's dates are exactly the projection's dates.
- **Ledger overrides and Cleared marks** keep working per row as today; they do
  not feed back into the countdown (only an entered balance does).

## Shape (builder may refine)

- New pure module `src/debtPayoffSchedule.js` (server-importable: imports only
  `promoApr.js`, `weekendRule.js`): `buildMinimumPayoffSchedule(debt, { today })`
  → `{ anchor, payments: Map<'YYYY-MM-DD', amount>, paidOffOn | null }` plus
  `scheduledDebtPaymentOn(schedule, dueISO, minimum)`. Bounded walk (e.g. 600
  periods) so a never-paid-off debt cannot loop.
- `projectionCore.js`: build each debt's schedule once per
  `buildProjectedAccountTransactions` call; emit the scheduled amount, skip when 0.
- `.ics` (`calendarCore.js`/`server/src/calendarGenerator.js`): same helper;
  `calendarGenerator` already selects `balance_as_of` and `interest_rate`, and
  must also select `promo_rate`, `promo_end_date`, `deferred_interest` and
  `updated_at`.
- Persistence: `balanceAsOf` and `updatedAt` already exist (migration 064;
  `server/src/routes/debts.js` columns). The sanitizer must keep `balanceAsOf`
  for every debt type, not only `retirementLoan`; `asPlainDebt` must stop
  clearing it; `nextBalanceAsOf` drops its loan-only guard. No migration.
- Debt card tile "Est. payoff (minimums)" with `en`/`es`/`pl` strings.
- Tests: Jest for the schedule (the $300/$75 case, interest, partial last
  payment, never-pays-off, zero balance, promo and deferred interest, weekend
  rule, anchor fallbacks, before-anchor rows unchanged); Jest for the projection;
  server test for the `.ics` feed; Playwright for the card tile and a Reports
  calendar month after payoff; Stryker scope and floor for the new module.
- Docs: `features.md` entry, CHANGELOG, What's New (minor bump), CLAUDE.md
  cross-cutting rule (future debt payments come from the payoff schedule).

## Left to the builder

Function names and file split, rounding (cents, half-up as elsewhere), the
period cap, exact tile copy, and test file placement.
