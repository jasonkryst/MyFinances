# Calendar feed: detailed event descriptions (#864)

## Intent

A calendar reminder should carry enough to act on without opening the app. Today a debt event says only *Amount Due, Category, Account* and a link, because every event type goes through one generic `buildDesc(amount, category, account, appUrl)` in `src/calendarCore.js` that knows nothing about the record behind it. The owner looks at these on a phone (Google Calendar subscribed to the webcal feed), so the subscribed feed is the one that matters.

## Goals

- Each event type gets a description built for it, with the details that matter for that kind of event.
- Debt events show the minimum due, **both** today's balance and the projected balance after this payment, the rate, promo end, estimated payoff date, percent paid off, owner(s), the account it is paid from, category and notes.
- A **Detailed calendar descriptions** setting, **on by default**; off gives today's descriptions byte for byte.
- The browser download and the server's subscribed feed stay identical for the same data.

## Non-goals

- **Planned payment** (the strategy's payment when above the minimum). It needs the strategy engine fed by inputs that today live in a browser form (`strategyPlanCalculation.js`). Deferred to a follow-up issue (owner chose this, option B).
- Localized labels or currency in the feed (see Constraints).
- New event types (bonuses, transfers as their own events), or changes to which events appear, their titles, UIDs or dates.

## Anti-goals

- The two feeds drifting apart.
- Turning the setting off changing anything else.
- Blank or `undefined`/`NaN` lines: a detail with no value is left out.

## Constraints

- **Language and currency are per-device preferences** (browser storage allowlist), so the server cannot know them. The feed stays English with `$`, as today. Amounts gain thousands separators (`$1,450.00`, a fixed `en-US` formatter in `calendarCore.js`, not the app's `formatCurrency`). Labels are plain English strings in `calendarCore.js` like today's "Amount Due"; this is the existing precedent for the feed and the reason it is exempt from `t()`. The Settings control itself goes through `t()` with `en`/`es`/`pl` keys.
- `calendarCore.js` stays pure (no DOM, network, `ui.js`, `settings.js`, `storage.js`): the server imports it by relative path.
- Project rules that apply: rates via `getDebtRateOn(debt, date)`, never `debt.interestRate`; a 401(k) loan's payment via `debtMinimumPayment(d, incomes)` / its deduction amount, never the stored `minimumPayment`; income and template amounts via `getAmountOn`; paydays via `getIncomePaydaysInMonth`/`getNextIncomePayDates`; future debt amounts from `buildMinimumPayoffSchedule`; any per-account balance loop inside `withProjectionCache`; new setting in `settingsSchema.js`.
- Text goes through the existing `icsEscape` and `icsFold`; notes are free text (500 chars max) and may contain commas, semicolons and newlines.

## Approaches considered

1. **Server feed loads the full app state with `loadUserState` (chosen).** `server/src/jobs/loadUserState.js` already builds the same app-shaped object the browser gets, from each route's own `listForUser()`; the background jobs use it. The generator passes that state to `buildIcs`, so both feeds read identical inputs and parity is structural, not a hand-maintained column list. It also gives the server persons, settings and everything the projection needs.
2. Keep hand-picked `SELECT`s and add columns. Every new detail means a new column in two places, the exact drift the shared module (#526) was built to stop. Rejected.
3. Build descriptions in the browser only. The phone uses the subscribed feed, so it would not see them. Rejected.

For planned payment, owner chose **B: ship everything else, follow-up issue** over building it now (A) or browser-only (C).

## Design

### Shape

`buildIcs(data)` gains `detailed` (boolean, default `true`) and the extra inputs it needs (`persons`, and whatever the balance projection needs; simplest is to pass the whole app-shaped state). When `detailed` is false, every event uses today's `buildDesc` exactly. When true, each event type calls its own builder, `describeDebt`, `describeBill`, `describeRecurring`, `describeIncome`, `describeExpense`, each returning an array of `Label: value` lines; the app link stays the last line. Lines whose value is missing are dropped.

Past events (dated before today) get only the static lines (amount, rate as of that date, account, category, owner, notes); projected lines (balances after, payoff progress) appear only on today's and future events. *(Builder call: projections from a past date would be guesses.)*

### Debt (regular)

```
Minimum due: $1,450.00
Balance today: $212,340.15
Balance after this payment: $211,798.62
Interest rate: 6.125% APR
Promo rate: 0% until 2027-03-31, then 24.99% APR     (promo debts only)
Est. payoff (minimums): Aug 2051
Paid off so far: 12% of $240,000.00
Owners: Alex 60% / Sam 40%                             (when people are set)
Paid from: Checking
Category: Mortgage
Notes: <debt notes>
View in MyFinances: https://…
```

- **Minimum due**: the schedule's amount for that month (what the event uses today).
- **Balance after this payment**: `buildMinimumPayoffSchedule` already walks the balance per month; it also records the balance after each month's payment and exposes `balanceAfterMonth(year, month0)`. Same walk, no second loop.
- **Balance today**: the balance after the last scheduled payment dated on or before today, else the stored balance (the anchor). Exposed from the schedule as well (`balanceOn(todayISO)` or equivalent).
- **Interest rate**: `getDebtRateOn(debt, <event date>)`; an event after a promo ends shows the regular rate.
- **Promo**: shown while the promo is in effect on the event date; deferred-interest promos add "deferred interest" to the line.
- **Est. payoff (minimums)**: `paidOffOn` from the schedule, formatted `Mon YYYY`; "never at minimums" when `neverPaysOff`.
- **Paid off so far**: `(originalBalance − balance today) / originalBalance`, whole percent; left out when `originalBalance` is missing, zero, or not above today's balance.
- **Owners**: person names from `personIds`; with an unequal `ownershipSplit`, percentages; one owner → `Owner: Alex`.

### Debt (401(k) loan)

One event per payday deduction as today. Lines: *Payment* (the deduction amount), *Balance today*, *Balance after this payment* (from the loan's own balance rules: fixed installment each paycheck, `balanceAsOf` anchoring; reuse `retirementLoan.js`, don't re-derive), *Interest rate*, *Est. payoff*, *Owner* (follows its 401(k) account), *Deducted from: <income name>*, *Notes*. No percent paid unless `originalBalance` is set.

### Bill

*Amount due*, *Due: day N of each month*, *Paid from*, *Category*, *<Account> after this bill: $X* (projected balance of the paying account at the end of that day, the same figure the Ledger's running balance shows; today and future only; left out with no account).

### Recurring

*Amount* (`getAmountOn` for that date), *Type* (subscription, income, reimbursement, transfer), *Frequency*, *From/To account* (transfer: both), *Category*, *Ends: date* when an end date is set, *Changes to $X from date* when the next scheduled amount change is after this occurrence, *<Account> after this: $X* as for bills.

### Income (payday)

*Net pay* (amount on that date after withholding) and *Gross pay* when `withholdingPercent` > 0, else just *Amount*; *Frequency*; *Deposited to*; *Owner* (`personId`); *Next payday* (`getNextIncomePayDates` after this date); *<Account> after this deposit: $X*.

### Budgeted expense

*Budget*, *Date*, *Paid from*, *Category*, *<Account> after this expense: $X*. *(Builder call: the issue's "spent so far" is dropped: an expense is a dated one-off budget line with no transactions linked to it, so there is nothing to sum.)*

### Setting

- Key `calendarDetailedDescriptions`, boolean, default `true`, in `SETTINGS_EXPORT_SCHEMA` with `isBool`. Absent = on.
- Control: a toggle on **Settings → Advanced**, beside "Show archived debts" (which already governs the feed), save on change. Help text: *"Adds balances, rates, owners and notes to calendar feed events. They are copied to any calendar service that subscribes to your feed."* (`en`/`es`/`pl`). *(Builder call: Advanced, because the feed's only other setting lives there.)*
- Browser: `generateIcs` passes `getSetting(app, 'calendarDetailedDescriptions', true)`. Server: read from the loaded state's settings, defaulting to `true`.

### Server

`generateIcsFromDbRows` loads the user with `loadUserState(userId)` and hands `buildIcs` the same inputs `generateIcs` builds in the browser (accounts, bills, debts, recurring templates, incomes, expenses, persons, settings-derived flags, the state for projections). The per-collection `SELECT`s go away. The feed is fetched by calendar services every few hours; one state load plus one projection per request is acceptable.

## Testing

- **Server (`node:test`)**: per type, a description with every line present, and with optional values absent (no promo, no owner, no notes, no `originalBalance`) showing no blank lines; past vs future event lines; `detailed: false` equals today's output byte for byte (snapshot of the current builder before changing it); notes with `,` `;` and newlines escape and fold correctly; the subscribed feed equals `buildIcs` over the same state (extend `calendarShared.test.js`); a 401(k) loan uses the deduction amount and loan balance rules.
- **Payoff schedule (Jest, mutation-scoped)**: `balanceAfterMonth` and balance-today agree with the walk; `tools/mutationFloors.json` floor for `debtPayoffSchedule.js` re-derived from the CI mutation report if it moves.
- **Playwright**: the Advanced toggle saves on change and survives a reload; turning it off changes the downloaded feed's descriptions; new file added to a CI shard.
- Existing guards: `amountReadGuard`, render guards, settings schema tests.

## Release

One `feat:` PR → minor release (8.28.0 if nothing else releases first) with a What's New entry. A follow-up issue for **planned payment** is filed when work starts.

## Left to the builder

The exact helper for "account balance after" (Ledger running balance vs. a projection helper), as long as it runs inside `withProjectionCache` and matches what the Ledger shows; date formatting of `Mon YYYY` and `YYYY-MM-DD` lines (plain English, fixed format); module layout (description builders may move to their own pure module imported by `calendarCore.js`, added to `sw.js` `PRECACHE_URLS` if statically imported).
