# Retirement account history, net change and growth

Approved in conversation by the owner on 2026-12-28.

## Intent

See, for each retirement account, how its balance has moved, by how much and at what rate, from nothing but the balance typed in at each snapshot. Splitting a contribution from the employer match is a chore, so people skip it and the feature must not depend on it.

## Goals

- **Account card** (Retirement page): a line chart of that account's snapshot balances, then overall net change ($) and growth (%) from the first snapshot to the latest, with both dates. Label: "Balance growth, including contributions".
- **Snapshot table**: Change and Growth columns, each against the previous snapshot. The first row shows a dash.
- **Snapshot form**: only the balance is needed. Contribution is optional, starts blank, and blank means "not entered". A typed 0 is a real zero.
- **Projection**: uses the newest contribution actually entered, in the single projection, the scenario band, the combined chart and Coast FIRE. No contribution ever entered means 0.

## Non-goals

- Market-only return, an employer contribution field, or editing snapshots.
- Pensions: they have no balance, so their cards and salary form do not change.
- The Accounts page, which ignores snapshots today.
- The existing "contribution vs growth" chart: a blank contribution counts as 0 there, as now.

**Anti-goal:** presenting balance growth as investment return, or beside the account's estimated return as if comparable. The rate is never annualized.

## Rules

- Growth is `(latest - earlier) / earlier`. An earlier balance of 0 gives no rate (dash), but still a change.
- Snapshots sort by date, then id, so two on one day have a stable order.
- Fewer than two snapshots: no chart or summary, and a line saying a second snapshot is needed. The starting balance is not used as a point, because it has no date.
- Figures are history: never converted to today's money.

## Storage

`contribution` becomes nullable. A migration turns existing 0 values into NULL for non-pension accounts, as approved. Its `down()` turns NULL back into 0, which loses the difference between blank and zero. The sanitizer keeps null, and maps a missing or invalid value to null. A backup made before this change still imports its 0 values as real zeros, because the file cannot say which was meant.

## Approaches

1. **Balance only (picked).** Everything comes from data already logged. It cannot separate deposits from market movement, so the label says so.
2. **Total added, with an optional split.** Gives a market return, but needs another figure per snapshot. Can be added later.
3. **Estimate the match from a plan rule.** Still needs the owner's contribution, and the result is only an estimate.

For blank contributions, reusing 0 would avoid a migration, but someone who really stopped contributing could not say so.

## Left to the builder

Chart styling within the page's existing look, phone layout of the wider table (scrolls in its wrapper), and wording in English, Spanish and Polish. All repository rules in `CLAUDE.md` apply.
