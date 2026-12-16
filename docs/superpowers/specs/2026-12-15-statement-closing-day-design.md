# Statement closing day (#873): design

Date: 2026-12-15 · Second of three: how each debt is paid (#875, done), this, then the statement balance (#874)

## Intent

Card issuers usually report the balance to the credit bureaus around the day a
statement closes, not the day a payment is due. The app knows only the due day,
so it can show utilization but not when a payment must land to change the
reported figure, nor which due date today's purchases fall under.

The owner enters the closing day once and updates balances about monthly, so
everything here is worked out from the day, with no monthly entry.

## Goals

- Show the next closing date, and how much more to pay before it.
- Remind the owner only when there is something extra to do.
- Cards without a closing day look and behave as before.

## Non-goals

- The statement balance and the amount that avoids interest (#874).
- Any change to payments, projections, the payoff plan or interest.
- Changing how total utilization is worked out.

## Anti-goals

- Asking for a payment that is already planned.
- Monthly reminders about cards that need nothing.
- Stating an approximate date as exact, or showing or predicting a credit score.

## Approaches

1. **One closing day, everything derived (picked by the owner).** Entered once;
   dates can be off by a day or so.
2. **Record each statement's date.** Exact, but a monthly chore. #874 may add it.
3. **Show the date only.** Smallest, but doesn't say what to do.

## Data

`statementDay` on a debt: whole number 1 to 31, or null. Sanitizer, idempotent
migration `1755600000066` (`statement_day`), route `columns`. Null for a 401(k)
loan, a `fixedAmount` debt, or a value out of range (not clamped).

The app cannot tell a card from an ordinary loan (both are `creditCard`), so the
optional field is offered on both, labelled for credit cards. The utilization
hint and the reminder also need a credit limit above 0.

## Dates

- **Closing date:** that day of the month, or the month's last day if shorter.
  No weekend shift. On the closing day itself, the next close is today.
- **Today's purchases:** they belong to the next close (today included). Their
  due date is the first due day at least 14 days after that close, with the
  debt's weekend rule applied. Fourteen days skips a due day that belongs to the
  previous statement; real grace periods are about 21 days or more. The gap is
  counted over a 30-day month, so February follows the same pattern, and a due
  day past the end of a month is its last day.

## The hint

Balance expected at the close, against 30% of the limit:

- **Minimum or Fixed Amount:** the payoff schedule's balance on the closing date,
  which already includes planned payments and interest.
- **Statement Balance:** the stored balance less one planned payment, if a due
  date falls after the balance date and the previous close, and on or before
  the next close. Never below 0.

| Case | Text |
|---|---|
| Expected balance is over 30% | Pay about $420 more by around Jan 9 to report 30% or less |
| Stored balance is over, expected is not | Your planned payment brings this card to 30% or less before it closes |
| Stored balance is 30% or less, and so is the expected one | nothing |

The amount is rounded up to the cent. If the balance date is before the previous
close, add "Based on your balance from Dec 1".

## Where it shows

- **Debt card:** a "Statement closes" tile ("~Jan 9"), the hint under the
  utilization bar, and "Purchases made today are due around Feb 5" when the debt
  has a due day.
- **Health:** the hint on that card's row in the per-card breakdown.
- **Form and inline editor:** "Statement closing day (credit cards, optional)",
  beside the credit limit. Anything but a whole number 1 to 31 is refused.
- **Reminder:** `statementClosing`, when a close is 0 to 5 days away and the hint
  asks for a payment. Once per closing date, in the notification center and
  email, on by default, with its own switch and filter.
- **Calendar:** an all-day "Statement closes (approx.) - Visa" event per month in
  both feeds, with no amounts. Archived debts follow the feeds' existing rule.

Archived debts get no hint and no reminder.

## Left to the builder

- **Module placement:** the startup budget is full (53 modules). Dates go in
  `weekendRule.js`, which holds the due-date helper, and the hint in
  `debtPayoffSchedule.js`; both are pure, loaded and mutation-scoped.

## Acceptance

Issue #873's list, plus: a planned payment is never asked for twice, and no
reminder fires when nothing extra is needed.
