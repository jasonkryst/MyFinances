# Summary endpoint for dashboards (#942)

**Why.** People who host MyFinances often run Home Assistant, Homepage or Glance beside it. A tile
such as "days to payday" means calling several endpoints and redoing the app's projections. One small
document, computed by the server with the app's own functions, gives a figure to glance at and trust.

**Goals.** `GET /api/summary`, readable with a read-only token; `fields=` to limit it; a setup page with
working examples for the three dashboards.
**Non-goals.** A new screen, settings, push updates, writing anything.
**Anti-goal.** A figure that disagrees with the app without the docs saying why.

## Approaches

1. **One endpoint, computed on request, cached for 60 seconds per user (picked).** Always current, no
   storage, reuses `loadUserState` and the shared pure modules.
2. A background job storing the summary. Hourly at best, plus a table and a migration for data that can be recomputed.
3. Documentation only, over the existing endpoints. Every dashboard would redo the projections, which is the problem.

## The figures (approved 2026-12-29)

| Field | Meaning | Source |
|---|---|---|
| `asOf` | today, in the server's `TZ` | server clock |
| `netWorth` | same as the Net Worth report (month-end balances) | `computeSnapshotMetrics` |
| `liquid` | today's total of accounts that are not a credit card, loan, retirement or investment | `computeBalanceToday` |
| `totalDebt` | Health's total: archived debts and 401(k) loans left out | same rule |
| `debtFreeDate` | `YYYY-MM`, same as Scenarios' baseline; null with no debt or one that never pays off | `debtFreeDate.js` |
| `nextBill` | the next bill due today or later that is not Cleared | `isBillTransaction` |
| `nextPayday` | the next pay date; take-home pay of every income paid that day | `getNextIncomePayDates` |
| `projectedLowBalance` | the lowest balance of one liquid account, today to 30 days ahead | projection rows |
| `unreadNotifications` | the bell's count | notifications route |
| `accounts` | id, name, type and today's balance; archived accounts left out | `computeBalanceToday` |

- Health's payoff date follows the Plan page's strategy and payment, so it can differ from `debtFreeDate`. The docs say so.
- Net worth uses month-end balances, so it is not today's balances minus debt. The docs say so.
- "Reconciliation adjusts balance" is not applied to today's balance, as for the balance alerts.
- My calls while building: an account with no activity in the 30 days is left out of
  `projectedLowBalance` (one sitting at $0 would always win), and a $0 bill is never `nextBill`.

## Interface

`?fields=netWorth,nextBill` returns exactly those keys. An empty list, a repeated parameter or an unknown name is a
400 `VALIDATION_FAILED` naming the allowed fields. Figures with nothing to show are `null`.

## Build

1. `src/debtFreeDate.js` (pure): the debt-free rule moved out of `scenarioCore.js`, which now calls it.
2. `src/summaryCore.js` (pure): `SUMMARY_FIELDS`, `parseSummaryFields`, `buildSummary`.
3. `server/src/routes/summary.js`: a factory with a per-app cache (user and day, 60 seconds; a failure is not cached), mounted at `/summary`, described in `CUSTOM_OPERATIONS`.
4. `docs/integrations.md`, linked from the README and link-checked; What's New 8.51.0; feature reference.
5. Tests: Jest for both modules, server tests for the route, and a browser test comparing the summary with what the pages show.
