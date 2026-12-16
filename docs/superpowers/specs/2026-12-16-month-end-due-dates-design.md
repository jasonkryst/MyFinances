# Month-end debt due dates: design

Last open item of #876. Approved by the owner on 2026-12-16.

## Why
A debt due on the 29th, 30th or 31st with no weekend rule slips into the next month when the month is shorter: due day 31 puts April's payment on May 1. The debt card, both calendar feeds and debts with a weekend rule all say April 30. The Ledger should agree with them.

## Goals
- A due day past the end of the month is that month's last day, everywhere.
- Everything already entered against a slipped date stays attached to its payment.
- Balances don't change.

## Not included
- Standalone bills. They slip the same way, but no page can add or edit them any more.
- 401(k) loans (dated by payday) and debts with a weekend rule (already correct).
- Tick boxes in an unfinished reconciliation. One on a moved payment has to be ticked again.

## Approaches
1. **Correct the rule and move the saved dates (chosen).** One rule, at the cost of a data migration.
2. **Correct only dates from now on.** No migration, but two date rules for good, and every reader would need both.

## Design
1. **Rule.** `getDebtDueDateInMonth` (`src/weekendRule.js`) clamps with or without a weekend rule. The Plan page's payment calendar and payoff dates use it too.
2. **Which saved dates move.** For a debt with due day D of 29 or more, no weekend rule, and not a 401(k) loan: a date that is day `D - L` of a month, where L is the length of the month before. It moves to the last day of that month before. These are exactly the dates the Ledger matches today.
3. **What moves** (migration `1755600000068`): the key and `date` of an edited amount, the key of a legacy Cleared mark, and a posted row's `occurrence_date`.
4. **Posted dates stay.** A posted row keeps `posted_date`. A Cleared mark without one was posted on its due date, so the old date is written as its posted date.
5. **Collisions.** When the corrected date already has an entry of the same kind, that entry is kept and the old one stays where it is. Nothing is deleted.
6. **Rollback.** `down()` applies the reverse rule. It cannot tell a moved entry from one made after the upgrade, and the old app needs both on the slipped date.
7. **Import.** `runImport` makes the same move on a backup without `monthEndDueDates: true`, which exports now write. Without the marker, a new backup's real May 1 payment could be moved to April if the due day was changed to 31 later.

## Steps
1. The rule, its callers and unit tests.
2. The pure move for imports (`src/ledgerKeyRemap.js`), the marker, and unit and server tests.
3. The migration and its server tests.
4. A browser test for the Ledger, then the docs.
