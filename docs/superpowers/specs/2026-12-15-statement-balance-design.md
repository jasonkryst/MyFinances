# Statement balance (#874): design

Date: 2026-12-15 · Last of three: how each debt is paid (#875), the statement closing day (#878), this

## Intent

A card paid by Statement Balance uses a usual monthly amount everywhere, because
the real bill isn't known. Once a statement arrives it is. The owner pays these
cards automatically, in one payment on the due date, so what they need is how
much will leave the account and when, in the Ledger and on the card.

## Goals

- Enter a statement balance in the monthly Update Balance visit.
- Use it for that one payment; every other month keeps the usual amount.
- Never show an old statement as still due.

## Non-goals

- A history of statements (#880), or prefilling from a bank file (#844).
- Statements on cards paid by Minimum or Fixed Amount: paying one statement
  doesn't reliably avoid interest there.
- Tracking early part-payments. The owner can lower the statement balance.
- A notification or email asking for the new statement.

## Anti-goals

- Promising that a payment avoids interest.
- Showing last month's bill as this month's.
- Nagging about cards where no statement was ever entered.

## Approaches

1. **Save the latest statement on the card (picked by the owner).** Every view
   agrees; earlier statements aren't kept.
2. **Edit that month's Ledger amount.** Less to build, but the card and the
   calendar wouldn't know it, and changing the due day could lose it.
3. **Keep every statement.** Much more to build; filed as #880.

## Data

On a debt: `statementBalance` (0 or more, to the cent, or null) and
`statementClosedOn` (the closing date it belongs to, or null). Both or neither.
Null unless the debt is paid by Statement Balance and has a closing day.
Sanitizer, idempotent migration, route `columns`.

0 is a real answer: nothing is due, so that month has no payment.

## Which statement, and when it is paid

- **Due date:** the first due day at least 14 days after the close, the rule
  #873 uses for today's purchases.
- **Which close:** an entered balance belongs to the latest closing date, today
  included. If that statement's due date has already passed, it belongs to the
  next close, because banks can close a day or so early.
- The window says which one it is, so a wrong guess is visible before saving.

- **A corrected closing day** doesn't move a statement already entered: its due
  date is counted from the closing date it was saved with.

## What uses it

| Place | Behavior |
|---|---|
| Ledger, Forecast, account projections, both calendar feeds | The statement balance is that due month's payment, even if it is below the minimum or the usual amount |
| A payment the owner edited in the Ledger, or marked Cleared | Keeps its own amount, as today |
| The 30% hint and reminder (#873) | Counts the statement balance as the planned payment, when that due date falls before the close |
| Monthly totals: Cash Flow summary, Health, the plan's suggested payment | Keep the usual amount: they describe a typical month |
| Debt-to-income, payoff plan | No change |

## Where it shows

- **Update Balance:** a "Statement Balance (optional)" field, for Statement
  Balance cards with a closing day and a due day. Under it: "Statement from
  around Dec 9, paid Jan 5". Filled in if that statement is already saved,
  otherwise empty. Empty means use the usual amount.
- **Debt card, until the due date:** the Planned Payment tile shows the real
  amount without "(estimate)", and a line reads "Statement: $812.40 will be paid
  Jan 5", or "Statement: nothing to pay on Jan 5" for 0.
- **After the due date:** the tile goes back to the usual amount and the line
  goes away.
- **After the next close:** "Enter your new statement balance", only on cards
  where one was entered before, until it is entered.

Archived debts show none of this.

## Known limit

Entering a new statement replaces the last one. If last month's payment was
neither Cleared nor edited, its Ledger row goes back to the usual amount. On a
card due 1 to 13 days after its closing day, the replaced payment can still be
ahead. #880 fixes this.

## Left to the builder

- **Placement:** the startup budget is full (53 modules), so dates go in
  `weekendRule.js`, the amount in `debtPayoffSchedule.js` (`amountForMonth`), and
  the display in the lazy `debtStatementDay.js`.

## Acceptance

Replaces issue #874's list where they differ:

- A statement saves, reloads, exports and imports.
- The Ledger, calendar and card show the same amount for that due date, and the
  usual amount for the months after it.
- After the due date the statement is no longer shown as due.
- Without a recorded statement, the card looks as it does after #873.
- Strings in en/es/pl; a What's New entry.
