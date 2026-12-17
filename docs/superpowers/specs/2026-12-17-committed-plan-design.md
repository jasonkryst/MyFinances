# Committed payoff plan in projections: design

Date: 2026-12-17 · Closes #853 and #865 · Parents: #854 (payoff projection), #864 (calendar descriptions)

## Intent

Future months stop at each debt's usual payment today. The owner wants to
**commit** to a payoff plan as a deliberate step, and from then on see that plan's
payments (extra money, rollover, lump sums) in every view of future months and in
the calendar feed. Calculating a plan must never change a projection.

## Goals

- "Commit to this plan" on the Plan page. Until it is pressed, nothing changes,
  including after an upgrade.
- Ledger future months, Reports, Forecast, account balances, overdrawn and
  bill-due alerts, the calendar download and the subscribed feed all show the
  committed plan's payment for a debt.
- Payments are recalculated from current balances, so updating a balance, adding a
  debt or paying one off adjusts future months without committing again.
- Lump sums belong to a calendar month and stay there.

## Non-goals

- Measuring actual progress against the plan. Plan History keeps the original dates.
- A second Forecast line for the usual payments.
- A new notification type.
- "Current month" totals (Bills summary, Health cash flow, the Plan page's income
  widget) keep the usual payments, as they do for statement balances.
- The statement-closing hint (#873) keeps using the usual payment.

## Anti-goals

- Changing a row that was Cleared, edited or posted.
- Changing any payment due before the plan starts.
- A debt disappearing early: if unsure, keep showing a payment (the #854 rule).
- The browser and the server feed disagreeing.

## Approaches

- **A. Save the plan's inputs and recalculate (chosen by the owner).** Follows real
  balances. The debt-free date can move, and the plan can stop working.
- **B. Save the month-by-month schedule.** A fixed promise to measure against, but out
  of date after any balance change.
- **C. A switch over the last calculated plan.** Least work, but every Calculate saves
  its inputs, so trying a number would change projections. Rejected: the owner wants
  an explicit commitment.

## Behaviour

**Committing.** The button commits the inputs of the plan on screen, not whatever is
typed in the form since. A dialog shows the strategy, monthly amount, lump sums, start
month and debt-free date, then asks to confirm. A card on the Plan page then shows:

```
Committed plan                                       since Dec 17, 2026
Avalanche · $1,200.00 a month · starts January 2027 · debt-free March 2029
Your future months use this plan.                [ Stop using this plan ]
```

With a different plan on screen the button reads "Replace committed plan", and the
dialog shows both. Stopping also asks first. The projections then return to the usual payments.

**Start month.** The current month, unless a debt in the plan already had a due date
this month on or before today; then next month. This keeps rows already past as they
were. A lump sum entered for a month before the start moves to the start month, and
the dialog shows it there.

**Each month from the start.** The payoff engine runs once from the start month. Each
debt pays what the engine gives it, on its own due date; a paid-off debt has no row.

- *Balance entered before the start:* it is first carried to the start with its usual
  payments (the existing #854 schedule).
- *Balance entered after the start:* months whose due date is on or before that date are
  already in the balance. The engine still gives the debt its share of those months'
  money, so it does not spill to another debt, but leaves the balance alone. Such a row,
  if never cleared, shows the larger of that share and the usual payment.
- *Balances never updated:* the plan is assumed to have been followed, as #854 does.

**What the plan does not change.**

- 401(k) loans keep their payroll deductions. They use their share of the monthly
  amount but get no extra, because payroll would not pay it; the extra goes to the next
  debt. The debt-free date can therefore differ from the Plan page's, so the dialog and
  card show the committed figure.
- Cards paid by statement balance and fixed-amount debts keep their own payment.
- A debt with no due date has no row, as today. The card says how many are left out.

**When the plan stops working** (required payments exceed the amount, or it would take
over 50 years), projections use the usual payments, and the card says why and asks for a
new plan. If the problem goes away, the plan applies again. With no debt left to pay,
the card says the plan is finished.

**Where else it shows.** The debt card's payoff tile reads "Est. payoff (your plan)".
Net worth projection uses the committed plan when there is one, else the plan on screen.

**Calendar (#865).** For a debt in the plan: `Planned payment: $X` when it is above the
minimum, followed by `Minimum due`, the balance after the payment, and
`Est. payoff (your plan): Mar 2029`. The short description's amount follows the plan
too. Without a committed plan the feed text is unchanged.

**Lump sums on the Plan page.** The saved list gets a start month. On load it is shifted
by the months that have passed, so March stays March and past ones drop off. Existing
lists have no month recorded; the upgrade assumes they start in the month it runs.

## Shape

- **`src/committedPlan.js`** (new, pure, no DOM or network): `planStartMonth`,
  `buildDebtSchedules(app, todayISO)` and `committedPlanStatus(app, todayISO)`
  (`none | active | finished | broken`, with the reason and debt-free month).
  `buildDebtSchedules` returns one schedule per debt with the interface of
  `buildPayoffSchedule`, so `projectionCore.js`, `calendarCore.js`,
  `calendarDetails.js` and `debts.js` change where they get a schedule, not how they
  read one. One engine run per projection build.
- **`debtCalculator.js`**: an optional fifth argument `{ startMonth, settledMonths }`
  and a per-debt `noExtra` flag. Without them every result is identical, which a test proves.
- **Loading the engine:** the module uses the engine it was given, else the browser's
  global. `server/src` registers it through `createRequire` where user state is loaded.
  A missing engine throws; it never silently falls back.
- The pure half of `engineDebts` moves out of `loanEngineInput.js`, so the Plan page and
  the projections prepare debts with the same code.
- **Storage:** migration `1755600000071` (renumbered at merge if needed) adds
  `plan_settings.committed_plan jsonb` and `stimulus_start_month text`.
  `committed_plan` is `{ strategy, monthlyPayment, lumpSums: [{ month, amount }],
  startMonth, committedOn }`. `down()` drops both and discards the commitment.
- **Wiring:** sanitizers (known strategy, amount above 0, real `YYYY-MM` months, at most
  600 lump sums, else null), the plan-settings route, patch fields and defaults,
  `loadFromPostgres`, `loadUserState`, backup export, replace and merge import, Clear All
  Data, the change log, live refresh and the test harness reset. The settings-only export
  leaves it out. An older client that sends lump sums without a month gets the server's
  current month.

## Security

No new endpoint. Writes use the existing signed-in, CSRF-checked route and are scoped to
the user. The server sanitizes every field again. All text goes through `escapeHtml` and
`t()`. The 600 caps bound the work one saved plan can cause in the public feed.

## Tests

- **Unit:** extra and rollover amounts, lump sum months, start month on either side of a
  due date, both balance-date cases, 401(k), statement, fixed-amount and no-due-date
  debts, broken and finished plans, year boundaries, sanitizer rejections, the list shift,
  and engine results unchanged without the new options. Mutation scope and floor.
- **Server:** round trip, invalid bodies, user isolation, import and export, old clients,
  migration up and down, and browser and server feeds equal with a plan.
- **Browser:** commit, replace and stop; calculating changes nothing; reload keeps the plan;
  cleared and edited rows keep their amounts; the broken-plan notice; phone layout,
  keyboard and contrast; English, Spanish and Polish.

## Delivery

One branch and one PR, "Closes #853" and "Closes #865": they share one calculation, and
shipping one alone would make the feed disagree with the app. A `feat:` title, a What's
New entry, `features.md`, `CLAUDE.md`, `AGENTS.md` and the calendar docs. No version bump:
release-please does that. Local CI passes first, then a draft PR, marked ready when CI is green.

## Left to the builder

Function names, exact copy and placement within the Plan page, and test file layout.
