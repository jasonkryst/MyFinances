# Subscription review (#939) — design

Date: 2026-12-22. Issue: #939. Status: approved approach (sub-tab), design for review.

## Intent

Small recurring charges go unnoticed: $15.99/month reads small, $191.88/year does not; annual renewals arrive unannounced; free trials turn into charges; price increases are recorded (effective-dated amounts, #678) but nothing points them out. The goal is one screen that shows what the user's subscriptions really cost and which ones they have not looked at in a year, plus reminders before the charges that people forget (annual renewals, trial ends, cancel-by dates).

Success: a user opens Recurring > Subscriptions, sees the yearly total, spots a price rise and a forgotten annual renewal, and acts on them (keeps, or plans a cancellation) without opening each template.

## Goals

- A Subscriptions sub-tab on the Recurring page with a compact list: annual and monthly cost, next charge, price change in the last 12 months, review status, trial and cancel-by dates; a total.
- "Reviewed, keep it" sets a reviewed date.
- Trial and cancel-planned states with dates, and a "Cancelled" action that ends the template.
- One new notification type with three triggers (renewal, trial end, cancel-by).
- A Health recommendation when subscriptions are unreviewed.

## Non-goals

- Detecting subscriptions from bank imports or the Ledger.
- Price comparisons, cancellation links or any third-party lookup.
- Changing how recurring templates project (beyond setting an end date on Cancelled).

## Anti-goals

- Rent, utilities, insurance and other bills showing up as "subscriptions" by default (the reason for the membership rule below).
- A trial or cancel-planned flag silently changing the Forecast. Only the explicit "Cancelled" action changes future months, and it does so through the template's ordinary end date.

## Decisions (owner)

- **Membership (option a):** a template is in the review when its category is `Subscription`, or when the user switches it in. Owner picked category-only plus a per-item switch over "all expense templates with an exclude switch" and "suggested defaults by category".
- **Placement (approach 3):** a Recurring sub-tab `Templates | Subscriptions`, with its own address `/recurring/subscriptions`.
- **Played back and accepted:** the list layout sketch, the trial and cancel semantics, the three reminder timings, the notification on by default, the Health insight.

## Approaches considered

1. **Filter toggle on the existing Recurring list.** Least code (reuses cards, filters, pagination), but the cards are tall, so a list of subscriptions is several screens, and links (reminders, Health, the Monthly review #938) can only land on the Recurring page.
2. **Compact panel above the list**, like "Upcoming this month". Dense and always visible, but it lengthens an already long page, and links still land at the top.
3. **Recurring sub-tab with its own route (chosen).** The compact table gets its own screen and address, so every reminder, the Health insight and the later Monthly review link straight to it; Back/Forward and the command palette work. Costs a route entry and a tab bar, about a day more than (2).

## Data model

Three new optional fields on recurring templates, plus one membership field:

| field (JS) | column | type | meaning |
|---|---|---|---|
| `subscriptionReview` | `subscription_review` | `text` null, CHECK in (`always`,`never`) | null = follow the category; `always` = in the review whatever the category; `never` = out of it |
| `lastReviewedOn` | `last_reviewed_on` | `date` null | set by "Reviewed, keep it" (today) |
| `trialEndsOn` | `trial_ends_on` | `date` null | reminder date only |
| `cancelBy` | `cancel_by` | `date` null | reminder date; its presence means status "Cancel planned" |

- Membership, one function used everywhere: `isInSubscriptionReview(t) = !t.archived && t.type === 'subscription' && (t.subscriptionReview === 'always' || (t.subscriptionReview !== 'never' && t.category === 'Subscription'))`. Income, reimbursement and transfer templates are never in (the switch is hidden for them; the sanitizer drops `always` on them to null). Paused templates stay in, marked Paused.
- Status, derived (not stored): `cancelPlanned` if `cancelBy` is set; else `trial` if `trialEndsOn >= today`; else `paused` if `isEffectivelyPaused`; else `active`. A `trialEndsOn` in the past is shown as nothing (the trial is over) and is kept.
- `needsReview`: `lastReviewedOn` is null or more than 365 days before today.
- Wiring per CLAUDE.md "a new persisted field": `sanitizeRecurringTemplate` entries (dates through `sanitizeDateISO`, the enum through a whitelist), a migration, the `columns` entries in `server/src/routes/recurringTemplates.js`, `fieldParity.test.js` passing. No new resource, so no `KEY_FNS`/`CRUD_RESOURCES` changes. Import and export carry the fields automatically through the template record.
- Migration: the next number after the newest on `main` at merge time (today `1755600000075`), `ADD COLUMN IF NOT EXISTS` for each, `down()` drops them, with a `MIGRATION SAFETY NOTE` (rollback discards review dates, trial and cancel-by dates, and membership overrides).

## Pure core: `src/subscriptionReviewCore.js`

DOM-free, imported by the server job, like `notificationsCore.js`. It imports only `amountSchedule.js`, `recurringOccurrences.js` and `utils.js`.

- `isInSubscriptionReview(template)` (above).
- `annualCost(template, todayIso)`: `getAmountOn(template, todayIso)` times occurrences per year: weekly 52, biweekly 26, monthly 12, quarterly 4, yearly 1, biennial 0.5. Monthly equivalent = annual / 12. It uses the current amount, not a 12-month sum, so a price rise shows its full yearly effect immediately.
- `nextCharge(template, todayIso)`: the first occurrence on or after today, scanning `getRecurringOccurrencesInMonth` month by month for up to 25 months (covers biennial), skipping `skippedMonths`, honouring `endDate`, `pauseUntil` and the weekend rule exactly as the projection does. It returns `{ date, amount }` (amount via `getAmountOn` on that date), or null.
- `priceChange(template, todayIso)`: from `getAmountChangeSummary`; reported when the latest past change is within the last 365 days and the amount went up: `{ from: previous, to: current, pct, on }`. Decreases are not shown.
- `subscriptionReviewRows(app, todayIso)`: rows for the table, sorted by annual cost descending, plus `{ count, annualTotal, monthlyTotal, needsReviewCount }`. Paused templates are listed but excluded from the totals.
- `subscriptionReminderEvents(templates, todayIso)`: the notification events (below).

Jest unit tests cover every function, and the module joins `MUTATE_SCOPE` with a floor from the CI mutation report.

## UI

**Sub-tab.** Recurring gains a tab bar `🔁 Templates | 📦 Subscriptions`, copying the Liabilities markup and behaviour (`switchLiabilitiesSubTab` pattern: `aria-pressed`, `recordView(..., 'push')`). Router: `ROUTE_SUB_TABS.recurring = ['templates', 'subscriptions']`, `DEFAULT_SUB_TAB.recurring = 'templates'`, so `/recurring` is unchanged and `/recurring/subscriptions` opens the new tab. `renderPageData` handles the `subTab` for recurring the way it does for Liabilities. The command palette gets a "Subscriptions" entry that opens the sub-tab.

**Subscriptions panel.**

```
Subscriptions · 9 · $1,284/yr ($107/mo) · 3 not reviewed
┌─────────────────────────────────────────────────────────────────────┐
│ Name            Cost             Next charge   Status      Review    │
│ Amazon Prime    $139.00/yr       Mar 4         Active      Reviewed Jan 2026 │
│ Netflix ↑+16%   $17.99/mo        Jan 9         Active      [Reviewed, keep it] │
│                 $215.88/yr  was $15.49 until Sep 2026                │
│ Adobe           $59.99/mo        Dec 29        Trial ends Dec 29  [Reviewed…] │
│ Gym             $40.00/mo        Jan 1         Cancel by Jan 15  [Cancelled] │
└─────────────────────────────────────────────────────────────────────┘
```

- A `.table-wrapper` table on desktop; below the mobile breakpoint each row restacks into a card (`Responsive tables` rule). Rows link to the template (`navigateToRecordCard(app, 'recurring', id)` switches back to Templates and opens it).
- Per row actions: **Reviewed, keep it** (sets `lastReviewedOn` to today; the cell then reads "Reviewed {month year}"), **Edit dates** (a small dialog for trial end and cancel-by, which closes on Escape, adds no history entry and is inert-backed), and, only when `cancelBy` is set, **Cancelled**. Each action's accessible name includes the item name (`escapeHtml`), and touch targets are at least 44px on phones.
- **Cancelled**: a confirm dialog ("Stop {name}? It ends today and moves to Archived; future months stop counting it."). Confirm sets `endDate` to today (inclusive, so a charge dated today still counts; builder's call), clears `cancelBy`, archives the template, and offers Undo (the existing archive undo). The Forecast then stops counting it through the ordinary end date.
- **Empty state**: "No subscriptions yet. Recurring items in the Subscription category appear here, or switch any item in from its edit form." with a link to Templates.
- **Edit form** (Templates tab): for `subscription`-type templates, a select "Subscription review: Follow category / Always include / Never include", and the two date fields (trial ends, cancel by), saved through the existing edit save (`pgPatch`).
- Rendering stays inside the page's `withProjectionCache`; no per-item `toLocaleDateString` (use the cached `utils.js` formatters). CSS goes in `styles-pages.css` (not first-paint), with no nesting.

## Notifications: type `subscriptionReminder`

One type with a `reason` param (`renewal`, `trialEnd`, `cancelBy`), so one preference toggle controls all three.

| reason | when | dedupe key |
|---|---|---|
| `renewal` | a `yearly` or `biennial` template in the review whose next charge is within 14 days | `subscriptionReminder|renewal|{id}|{chargeDate}` |
| `trialEnd` | `trialEndsOn` within 3 days (and not past) | `subscriptionReminder|trialEnd|{id}|{trialEndsOn}` |
| `cancelBy` | `cancelBy` within 3 days (and not past) | `subscriptionReminder|cancelBy|{id}|{cancelBy}` |

- Computed in `computeNotificationEvents` (`notificationsCore.js`) by calling `subscriptionReminderEvents`, guarded by `prefs.subscriptionReminder`. Paused or archived templates never remind.
- Checklist (CLAUDE.md "a new notification type needs"): `NOTIFICATION_TYPES`; a `NOTIFY_SUBSCRIPTION_REMINDER` setting in `settingsSchema.js` (default on, information-first); `getNotificationPrefs`; the Settings toggle in `notificationSettings.js`; `describeNotification` and the subject in `server/src/email/templates/notificationEmail.js`; `CATEGORY_BY_TYPE` with a new filter category `subscription` in `FILTER_CATEGORIES`; icons (📦) in `notificationsCenter.js` and `notificationsPage.js`; the click target (`page: 'recurring', subTab: 'subscriptions'`) in `notificationsFilter.js`; `notify.msg.subscriptionReminder.*` and `settings.notify.subscriptionReminder` keys in en/es/pl; the render-guard fixtures.

## Health recommendation

In `buildRecommendations` (`health.js`): when `needsReviewCount > 0`, a candidate "Subscriptions: {annual total}/yr; {n} not reviewed in 12 months", action "Review subscriptions" opening `/recurring/subscriptions`, at the lowest severity, so it never displaces a debt or cash-flow warning. Its strings go through `t()` (the existing recommendations are still English, #504, and this one should not add to that). It needs no Chart.js (Health's first view stays chart-free).

## Testing

- Jest: the core (membership incl. overrides and non-subscription types, annual cost per frequency, next charge across year/biennial boundaries, end dates, pauses and skipped months, price-change window and decreases, reminder events and their dedupe keys).
- Server: `fieldParity.test.js` for the four columns; a notifications-job test that a renewal alerts once and not again on a second run; `openapi.test.js` unchanged (factory route).
- Playwright (a new file `tests/features/test_subscription_review.py`, added to a CI shard): pin the clock, seed templates (one Subscription, one Utilities, one Utilities switched to Always, one yearly), and assert membership, totals, the price-change line, "Reviewed, keep it" persisting after `wait_for_api` and reload, and Cancelled archiving with an end date. Router: `/recurring/subscriptions` opens the tab, and Back returns to Templates.
- i18n render guard: the Subscriptions panel is in `TRANSLATED_PAGES` coverage.

## Release

`feat:` PR, with a What's New entry under the next minor version.

## Left to the builder

- Exact column widths, copy and the empty-state illustration.
- Whether the Edit-dates dialog is its own modal or reuses the recurring pause modal's structure.
- Sorting by other columns (not required).
