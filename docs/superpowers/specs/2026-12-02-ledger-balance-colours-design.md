# Ledger balance colours (design)

Status: approved by the owner 2026-12-02. Size: small change.

## Intent
In the Ledger, show at a glance where an account runs short: a running balance
below the account's low balance threshold is orange, below 0 is red.

## Rule
Per row, using that row's own account (`tx.accountId`) and its running balance:
1. balance < 0 → red ("overdrawn"). Red wins over orange.
2. else the account has a `lowBalanceThreshold` and balance < threshold → orange ("low").
3. else normal.
No threshold means no orange (owner decision). Equal to the threshold stays
normal; exactly 0 is orange (if a threshold is set), not red.

## Not colour alone
A small marker with visible text and an accessible name beside the balance
(⚠ Low / ⛔ Overdrawn), for colour-blind and screen-reader users.

## Goals / non-goals
- Goal: colour only the running-balance cell on each row.
- Non-goals: no new setting, migration or sanitizer change; no change to the
  forecast, notifications, summaries or the month's lowest-balance figure.

## Approaches
Reuse the per-account `lowBalanceThreshold` (chosen) vs a new global threshold
setting (rejected: the owner wants no orange without a per-account threshold).

## Build notes
- `src/ledger.js` balance cell (`data-col="balance"`): look up accounts in a map
  built once per render; a pure `ledgerBalanceState(balance, threshold)` helper
  in a pure module for unit testing.
- CSS classes in `styles.css` (no inline styles, no nesting); red uses
  `var(--danger-text)`; measure the orange with `tests/ui/contrast_utils.py`.
- Locale keys in `en.js`, `es.js`, `pl.js`.
- Playwright feature test added to an existing CI shard; unit test for the helper.
- CHANGELOG line under the unreleased 8.11.0 entry (this branch), no version bump.
