# Scenarios sandbox (#930): design

## Intent
Answer "what if?" questions that need several records to change at once (a job loss, a new job with a commute, a baby's childcare) without editing real records, which corrupts the Ledger, the change log and the committed plan.

## Decided by the owner (2026-12-23)
- A **Plan sub-tab**: Plan gets two routed sub-tabs, **Payment plan** (everything on the page today, including its Schedule's Tabular | Calendar | Chart views) and **Scenarios**. Address `/plan/scenarios`.
- **Session only** in version 1. Saving scenarios as a server resource is a follow-up issue.

## Goals
- A scenario is a list of adjustments, applied to a copy of the state. Nothing is written: no request, no change to `app`.
- Baseline figures are computed on the real `app`, so they equal what Forecast, Plan and Reports show.
- Output, Baseline beside Scenario: lowest projected balance per cash account (and its date), runway (the first month any cash account goes below zero), debt-free date, total interest, net worth at 12 and 60 months, and a chart of total cash with its data table.

## Non-goals (v1)
- Saving or sharing scenarios; comparing more than one scenario at a time.
- Adjusting assets, people or funds.

## Adjustments
| Kind | Fields | Applied to the copy as |
|------|--------|------------------------|
| Income change | income, from date, new amount or "ends" | an `amountChanges` entry `{ from, amount }` (gross, read through `getAmountOn`), or `endDate` = the day before |
| New recurring | name, cost or income, amount, frequency, start, optional end, account | a recurring template (`subscription` or `income`) through `sanitizeRecurringTemplate` |
| One-off | name, date, signed amount, account | a manual transaction through `sanitizeManualTransaction` |
| Extra debt payment | debt, amount per month | the debt's payment becomes a custom amount (`plannedDebtPayment` + extra). With an active committed plan, the extra is added to the plan's monthly payment instead (the plan decides every payment on its debts) |
| Refinance | debt, from date, new APR | the current rate until the day before (as a promotional rate), then the new rate (`getDebtRateOn` reads it). A debt with an active promotion keeps it until it ends; a refinance before that date replaces it |

## How (my calls)
- `src/scenarioCore.js` (no DOM, no network): `applyScenario(app, adjustments, todayIso)` returns `Object.create(app)` with deep copies (`structuredClone`) of every collection an adjustment touches; untouched fields are read from the app. `scenarioResult(state, todayIso, horizonMonths)` runs the existing functions over a state: `getAccountForecastSeries`/`computeForecastSeries` (cash), `buildDebtSchedules` (debt-free date; interest = payments minus the fall in balance, month by month), `computeNetWorthProjection` (baseline net worth).
- **Net worth for the scenario** is the baseline projection plus the scenario's difference in cash minus its difference in debt. `computeNetWorthProjection` extends this month's income and spending flat, so used on the copy it would miss a change that starts in March.
- Baseline and Scenario run one after the other, each in its own `withProjectionCache` (a nested scope would not cache).
- `src/scenarios.js`: the sub-tab's UI, lazy (`lazyFeature`), session state in `app._scenario` (not persisted, not in `VIEW_STATE_FIELDS`).

## Acceptance (from the issue)
- A browser test proves a run leaves `app` deep-equal to before and sends no `/api/` write.
- Baseline numbers equal Forecast's and Plan's for the same data.
- Each adjustment kind has a unit test against the cores; accessible chart and table; translations; What's New.
