# How each debt is paid (payment method): design

Date: 2026-12-15 · First of three: this, then #873 (statement closing day), then #874 (statement balance)

## Intent

The owner pays debts in three ways: some cards are on autopay for the whole
statement, at a roughly known monthly amount; some debts get a fixed amount
above the minimum; the rest get the minimum. The app knows only the minimum and
projects that everywhere. The owner's workaround is to type the higher amount
as the minimum, which fixes the Ledger but hides the real minimum and inflates
debt-to-income. Balances and minimums are updated by hand about monthly.

Goal: projections use what will really be paid, and the minimum is the minimum.

## Goals

- Each ordinary debt records how it is paid, and every projection uses it.
- Debt-to-income uses the true minimum.
- Existing debts behave exactly as before until edited.

## Non-goals

- Closing day, utilization hint, reminder (#873); entering a real statement
  balance (#874); the plan's extra payments on the calendar (#865, #853).
- Estimating the usual amount from history.
- 401(k) loans and `fixedAmount` debts: they keep their own payment rules.

## Anti-goals

- Two screens showing different payments for the same debt and month.
- A card paid in full appearing to be "paid off", or its payments stopping.
- Changing anyone's minimum for them.

## Approaches

1. **A payment method per debt (picked).** One shared function turns it into the
   planned payment. Touches many readers of the minimum.
2. **An "extra per month" number.** Smaller, but an autopay card's extra would
   need correcting whenever its minimum changes, and the card would still be
   treated as being paid off.
3. **Autopay as a recurring transaction.** Little code, but the minimum would be
   counted twice.

## The owner's decisions

- Approach 1; the statement balance drives the projected payment (#874).
- The choices and their wording:

| Choice | Description |
|---|---|
| Statement Balance | Paid statement balance |
| Fixed Amount | A fixed amount at or above minimum |
| Minimum Balance | Minimum monthly payment amount |

## Data

Two fields on a debt (sanitizer, idempotent migration, route `columns`):

- `paymentMethod`: `'minimum'` (default), `'fixed'` or `'statement'`.
- `paymentAmount`: the fixed amount, or the usual monthly statement amount;
  null for `'minimum'`.

A method other than `'minimum'` without an amount above 0 is stored as
`'minimum'`, and so is any method on a 401(k) loan or `fixedAmount` debt.

## The rule

A pure shared module (`src/plannedPayment.js`) exports
`plannedDebtPayment(debt, incomes)`:

- minimum: the minimum payment;
- fixed or statement: the larger of `paymentAmount` and the minimum;
- 401(k) loan: its derived payment, as today.

The larger-of rule matters when a monthly update raises the minimum past the
fixed amount. Forms reject a fixed amount below the minimum; Update Balance
accepts the new minimum and the card says the fixed amount is now below it.

## Where each figure is used

| Uses the planned payment | Keeps the true minimum |
|---|---|
| Ledger, Forecast, Reports, low-balance alerts, both calendar feeds | Debt-to-income (Health, People, Home Purchase, Plan page) |
| Bills cash flow; Health cash flow, outflow and net | "Minimum payment" tile, balance history, totals labelled "minimum" |
| Payoff schedule and est. payoff; minimum-payment warnings on the card | Break-even's minimum-only comparison; "above minimum" in the schedule |
| Plan page's suggested extra and net after payments; payment chart | |

Health's single `totalDebtMin` therefore splits in two. Rows labelled "debt
minimums" that now show planned payments are relabelled "debt payments".

## Behaviour by method

**Fixed Amount.** The payoff schedule walks down with the planned payment, so it
ends sooner and the last payment is the remainder. The tile reads "Est. payoff"
for this method and keeps "Est. payoff (minimums)" for Minimum Balance. The
strategy engine receives the planned payment as the debt's required payment,
which is what the workaround gives it today.

**Statement Balance.** New purchases replace what was paid, so the usual amount
repeats every month with no payoff date, even when the stored balance is 0. It
stops only when the debt is archived. Never-pays-off, minimum-trap, break-even
and extra-payment advice are hidden for it. It is left out of the payoff plan
and its debt-free date, because it is a monthly expense and not a debt being
cleared; the Plan page says "N cards paid by statement balance are not in this
plan". Its stored balance still counts in total debt, net worth and utilization.
With no other debts, the plan shows its existing "no debts" message.

The Plan page's monthly payment therefore covers only the debts in the plan. A
saved amount is never changed; the note tells the owner why the total moved.

**Minimum Balance.** Unchanged.

## Screens

```
Minimum payment    [ 35.00 ]
How you pay it
  ( ) Minimum Balance    Minimum monthly payment amount
  ( ) Fixed Amount       A fixed amount at or above minimum
  (•) Statement Balance  Paid statement balance
Usual monthly amount  [ 800.00 ]
```

The choice is on the add form and the inline editor; the amount field shows only
for the last two, labelled "Fixed monthly amount" or "Usual monthly amount". The
debt card gets a "Planned payment" tile when the method is not Minimum Balance.
Update Balance also shows the amount for those debts, so the monthly routine can
correct it. Calendar descriptions show "Planned payment" as well as
"Minimum due" when they differ, and add "(estimate)" for Statement Balance.

Help text under Statement Balance: "If you also enter this card's purchases as
bills or expenses paid from the same account, they will be counted twice."

## Edge cases

- Past months: uncleared past rows show the new planned payment, as they do
  today when the minimum is edited. Cleared rows keep their recorded amount.
- A Ledger amount override still wins over the planned payment.
- Plan fingerprints include the method and amount only when the method is not
  `'minimum'`, so existing saved plans do not turn stale.
- Import of an older backup gives every debt `'minimum'`.

## Testing

- Jest: the rule, the schedule per method, and engine input; mutation scope and
  floor for the new module.
- Server: field parity, sanitizing of bad methods and amounts, migration, and
  browser and server calendar feeds equal.
- Playwright: set each method, reload, and check the Ledger, Bills cash flow and
  Health agree while debt-to-income uses the minimum; phone layout, labels and
  keyboard use of the choice.
- A test that the default method leaves today's projections unchanged.

## Left to the builder

Exact tile placement, locale keys (en/es/pl), helper names, and the Playwright
shard. Ship with a What's New entry and updates to `docs/architecture/features.md`
and the CLAUDE.md money rules.
