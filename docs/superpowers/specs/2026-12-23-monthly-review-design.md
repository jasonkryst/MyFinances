# Monthly review (#938) — design

## Intent
A monthly habit: one place that says how last month went and what is coming, so
users open the app regularly and keep data fresh. Plus an email on the 2nd with
the headline figures (owner decision 2026-12-23: headline figures + link, no
per-account names or balances; on by default with an opt-out).

## Delivery (two PRs)
1. Core + page: `src/monthlyReviewCore.js` (pure), Reports sub-tab `review`
   (`src/reportsMonthReview.js`, lazy like Year in review), own month stepper
   defaulting to last month, route `reports/review`.
2. Email: notification type `monthlyReview`, a job in `JOBS` (2nd of the month,
   once per user and month), template via `sendTemplatedEmail`, link via
   `linkOriginFor`. A server test checks page and email agree (same core).

## Core (pure; plain input, like yearReviewCore)
- `headline(input)`: net income (computeMonthlyIncomeForMonth), spending (the
  Spending report's classifier: transfer legs skipped, manual outflows are
  expenses, splits via expandManualSplits), savings rate (computeSavingsRate's
  definition), each vs. the 3-month average. Server-computable.
- `netWorthChange(input)`: change from snapshots (start vs. end of month), split
  into debt paid down (debt balance history), savings added (Savings & debt
  group of the spending rule) and the rest (market/value changes). Missing
  snapshots: estimated, say so.
- `debtProgress(input)`: principal paid, interest paid (estimate, as Year in
  review), debt-free date now vs. at the start of the month (plan history).
- `budgetsOver(rows)`: computeCategoryBudgets rows over budget (page only).
- `biggestChanges(input)`: three categories with the largest change vs. their
  3-month average (minimum amount, as Year in review's thresholds).
- `housekeeping(input)`: uncleared rows older than 7 days, accounts with no
  balance update in 30+ days, sinking funds behind schedule; each item carries
  a target (page + record id) for its link.
- `comingUp(input)`: next month's five largest outflows; projected lowest
  balance (Forecast).
- Spending rule card (#940) reused on the page.

## Rules followed
Transfer legs skipped; manual outflows are expenses; splits read through
expandManualSplits; getAmountOn for incomes/templates; withProjectionCache
around the per-month loops; every string through t() (emails English, #516).

## Open (builder's call)
Thresholds for "biggest changes" reuse Year in review's (10%, $100).
