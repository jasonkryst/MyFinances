# Statement history (#880): design

Approved by the owner on 2026-12-16. Follows `2026-12-15-statement-balance-design.md` (#874), which keeps only a card's latest statement.

## Why
Entering a new statement replaces the last one, so there is no trend to look at, and a past payment that was never marked Cleared goes back to the usual estimate.

## Goals
- Every statement entered on a card is kept, and can be corrected or deleted.
- A past or overlapping payment keeps its own statement's amount.
- The usual monthly amount can be set from real bills, only when the owner accepts it.

## Not included
- A warning when a statement is much higher than usual.
- Adding statements for closes before the current one. An entry's closing date can be corrected.
- Prefilling from a bank file (#844).

## Approaches
1. **A list on the card (chosen).** Same pattern as `amountChanges` on incomes. Every reader already has the debt, and export, import and undo carry the list. Editing one card on two devices at once gives the usual card conflict.
2. **A separate table.** For about 12 entries a year, every projection would need a second collection.
3. **Balance history entries.** They record what was owed on a day, not a bill with a due date.

## Design
- **Data.** `debts.statements`, `[{ closedOn, balance }]` by closing date, at most the latest 60 (five years). One per closing date. It replaces `statementBalance` and `statementClosedOn`. It is kept when the payment method or a day changes and is only used while the card is paid by statement balance with a closing day and a due day.
- **Upgrade.** Migration `1755600000069` turns the stored statement into the first entry and drops the two old columns. `sanitizeDebt` does the same for a backup without `statements`.
- **Payments.** A month's payment is the statement due in it; other months keep the usual amount. A Ledger edit or posted row still wins.
- **The card.** Shows the next statement still to be paid, so a newer one no longer hides it. It asks for a new one as before.
- **Entering.** The Update Balance field is unchanged. A statement for the same due date replaces the earlier one, as a corrected closing day does not make a second bill.
- **History.** The Balance History window gets a Statements section for a card paid by statement balance: chart (from two entries), then closing date, balance, due date, Edit (both fields) and Delete (press twice).
- **Usual amount.** From three statements: "Your last 3 statements average $842.00" and a Use this amount button. It averages up to the latest six, $0 bills included. The button is hidden when that is already the usual amount.

## Steps
1. Pure functions, sanitizer and unit tests.
2. Migration, route and server tests.
3. Statements section, text in three languages, browser tests.
4. Docs and What's New.
