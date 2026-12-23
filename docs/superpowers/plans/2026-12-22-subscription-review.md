# Subscription review (#939) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Recurring > Subscriptions sub-tab listing every subscription's real yearly cost, next charge, price rise and review status, with reminders before renewals, trial ends and cancel-by dates.

**Architecture:** Four new optional fields on recurring templates; one pure core (`src/subscriptionReviewCore.js`) shared by the page, Health and the server notifications job; a sub-tab on the Recurring page routed as `/recurring/subscriptions`; one notification type `subscriptionReminder` with three reasons.

**Tech Stack:** Vanilla ES modules (no build), Node/Express + Postgres (node-pg-migrate), Jest (unit), node:test (server), Playwright/pytest (features).

**Spec:** `docs/superpowers/specs/2026-12-22-subscription-review-design.md`

## Global Constraints

- Membership: `!archived && type === 'subscription' && (subscriptionReview === 'always' || (subscriptionReview !== 'never' && category is Subscription))`, where "is Subscription" means the trimmed, lower-cased category is `subscription` or `subscriptions`; and not ended (`endDate` before today).
- `subscriptionReview` is null, `'always'` or `'never'`; the sanitizer turns anything else, and `'always'` on a non-`subscription` type, into null.
- Occurrences per year: weekly 52, biweekly 26, monthly 12, quarterly 4, yearly 1, biennial 0.5.
- Reminder windows: renewal 14 days (yearly and biennial only), trial end 3 days, cancel-by 3 days. Dedupe keys `subscriptionReminder|{reason}|{id}|{date}`.
- Review is "needed" when `lastReviewedOn` is null or more than 365 days before today. A price rise shows when the latest past change is within 365 days and the amount went up.
- Cancelled sets `endDate` = today, clears `cancelBy` and archives, with Undo.
- Notification default on. Every string in en/es/pl via `t()`. CSS in `styles-pages.css`, no nesting. No `prompt/confirm/alert`. Never read `.amount` of a template directly (`getAmountOn`).
- Migration number: one above the newest on `main` at merge time (today `1755600000075`).
- `sw.js` `PRECACHE_URLS` gains any new statically imported `src/*.js`.

## Review Focus

1. **Category spelling.** A user types "subscription", "Subscriptions " or picks the built-in "Subscription". Expect: all three are in the review. Compare trimmed, case-insensitive, with an optional trailing "s". Test in Task 2.
2. **Ended but not archived.** A template whose `endDate` is before today. Expect: not listed, not totalled, never reminds. Test in Task 2.
3. **No schedule anchor.** A yearly template with no `startDate`, or a monthly one with no `dayOfMonth`. Expect: listed with next charge "—", annual cost still computed, no reminder, no crash. Test in Task 2.
4. **Skipped next occurrence.** The next yearly charge falls in a `skippedMonths` month. Expect: the renewal reminder uses the following real charge, not the skipped one. Test in Task 2.
5. **Cancelling after the cancel-by date passed.** Expect: Cancelled still works and the reminder never fires afterwards. Test in Task 4.

---

### Task 1: Persist the four template fields

**Files:**
- Modify: `src/sanitizers.js` (`sanitizeRecurringTemplate`, ~line 644)
- Create: `server/migrations/1755600000075_add-subscription-review-fields.js`
- Modify: `server/src/routes/recurringTemplates.js` (`columns`)
- Test: `tests/unit/subscriptionReviewSanitizer.test.js`; server `fieldParity.test.js` (existing, must pass)

**Interfaces:**
- Produces: template fields `subscriptionReview: null|'always'|'never'`, `lastReviewedOn: string|null`, `trialEndsOn: string|null`, `cancelBy: string|null` (ISO dates); columns `subscription_review`, `last_reviewed_on`, `trial_ends_on`, `cancel_by`.

- [ ] **Step 1: Write failing Jest tests.** `sanitizeRecurringTemplate({name:'N', type:'subscription', subscriptionReview:'always', lastReviewedOn:'2026-01-05', trialEndsOn:'2026-02-30', cancelBy:'x'})` gives `subscriptionReview: 'always'`, `lastReviewedOn: '2026-01-05'`, `trialEndsOn: null`, `cancelBy: null`. `subscriptionReview: 'maybe'` gives null. `{type:'income', subscriptionReview:'always'}` gives null. `'never'` on income is kept.
- [ ] **Step 2: Run** `npm run test:unit -- subscriptionReviewSanitizer`. Expected: FAIL (fields undefined).
- [ ] **Step 3: Add the four fields** to the sanitizer (dates via `sanitizeDateISO`, validated with the file's existing ISO-date check).
- [ ] **Step 4: Migration.** `ALTER TABLE recurring_templates ADD COLUMN IF NOT EXISTS` for `subscription_review text` (with `CHECK (subscription_review IN ('always','never'))`), `last_reviewed_on date`, `trial_ends_on date`, `cancel_by date`. `down()` drops them. Add the MIGRATION SAFETY NOTE from the spec. Add the four `columns` entries to the route.
- [ ] **Step 5: Run** the unit tests (PASS), then the server suite against the test Postgres (`npm run migrate up && npm test` in `server/`). Expected: `fieldParity.test.js` passes.
- [ ] **Step 6: Commit** `feat: store subscription review fields on recurring templates`.

### Task 2: Pure core `subscriptionReviewCore.js`

**Files:**
- Create: `src/subscriptionReviewCore.js`
- Test: `tests/unit/subscriptionReviewCore.test.js`
- Modify: `tools/strykerScope.mjs` (scope every export), `tools/mutationFloors.json` (floor added in Task 6 from the CI artifact)

**Interfaces:**
- Consumes: Task 1 fields; `getAmountOn`, `getAmountChangeSummary` (`amountSchedule.js`); `getRecurringOccurrencesInMonth`, `isEffectivelyPaused` (`recurringOccurrences.js`).
- Produces:
  - `isInSubscriptionReview(t, todayIso) -> boolean` (false when archived or `endDate < todayIso`)
  - `annualCost(t, todayIso) -> number` (rounded to cents)
  - `nextCharge(t, todayIso) -> { date, amount } | null`
  - `priceChange(t, todayIso) -> { from, to, pct, on } | null`
  - `reviewStatus(t, todayIso) -> 'cancelPlanned'|'trial'|'paused'|'active'`
  - `needsReview(t, todayIso) -> boolean`
  - `subscriptionReviewRows(templates, todayIso) -> { rows: [{ template, annual, monthly, next, change, status, needsReview }], count, annualTotal, monthlyTotal, needsReviewCount }` (rows by annual cost, descending; paused rows listed but not in totals)
  - `subscriptionReminderEvents(templates, todayIso) -> [{ type:'subscriptionReminder', dedupeKey, episodeKey:null, params:{ reason, templateId, name, date, amount, daysUntil } }]`

- [ ] **Step 1: Write failing tests**, with today `2026-12-22`:
  - membership: category `Subscription`, `subscription`, `Subscriptions ` in; `Utilities` out; `Utilities` + `always` in; `Subscription` + `never` out; type `income` out; archived out; `endDate: '2026-12-01'` out.
  - `annualCost`: $15.99 monthly gives 191.88; $10 weekly 520; $100 biennial 50; amountChanges `[{from:'2026-09-01', amount:17.99}]` on base 15.49 monthly gives 215.88.
  - `nextCharge`: monthly day 9 gives `2027-01-09`; yearly with startDate `2025-03-04` gives `2027-03-04`; biennial started `2025-06-01` gives `2027-06-01`; yearly with `skippedMonths:['2027-03']` gives `2028-03-04`; no startDate/dayOfMonth gives null; paused until `2027-02-01` skips January.
  - `priceChange`: the 15.49 to 17.99 change gives `{ from:15.49, to:17.99, pct:16.1, on:'2026-09-01' }` (pct to one decimal); a decrease gives null; a change on `2025-11-01` gives null.
  - `needsReview`: null true; `2026-01-05` false; `2025-12-21` true.
  - `reviewStatus`: cancelBy set gives cancelPlanned (even with a trial); trialEndsOn `2026-12-29` gives trial; `2026-12-01` gives active.
  - rows: sorted by annual; paused excluded from `annualTotal`; `needsReviewCount` counts.
  - reminders: yearly next charge in 14 days gives one `renewal` with key `subscriptionReminder|renewal|{id}|{date}`; 15 days gives none; monthly never renews; trial in 3 days gives `trialEnd`; cancelBy today (0 days) gives `cancelBy`; cancelBy yesterday gives none; paused or archived gives none.
- [ ] **Step 2: Run** `npm run test:unit -- subscriptionReviewCore`. Expected: FAIL (module not found).
- [ ] **Step 3: Implement** the module. It is pure, imports only the two modules above plus `utils.js` date helpers, and uses hoisted `function` exports. `nextCharge` scans `getRecurringOccurrencesInMonth` from today's month for up to 25 months, skipping `skippedMonths` and dates before today, `endDate` and paused-until dates.
- [ ] **Step 4: Run** the tests (PASS). Add every export to `MUTATE_SCOPE`; `npm run test:unit -- strykerScope` passes.
- [ ] **Step 5: Commit** `feat: subscription review calculations`.

### Task 3: Subscriptions sub-tab (read-only view)

**Files:**
- Modify: `index.html` (Recurring section: tab bar, `#recurringTemplatesPanel` wrapping today's content, empty `#subscriptionsPanel`)
- Modify: `src/router.js` (`ROUTE_SUB_TABS.recurring = ['templates','subscriptions']`, `DEFAULT_SUB_TAB.recurring = 'templates'`)
- Modify: `src/ui.js` (`switchRecurringSubTab(app, subTab)` mirroring `switchLiabilitiesSubTab`; `renderPageData` recurring branch honours `subTab`; `currentSubTab` knows recurring)
- Create: `src/subscriptionReview.js` (`renderSubscriptionsPanel(app)`)
- Modify: `src/app.js` (one-line wrappers), `src/commandPalette.js` (a "Subscriptions" nav entry), `sw.js` (`PRECACHE_URLS`), `styles-pages.css`, `src/locales/{en,es,pl}.js`, `src/i18n.js` (`TRANSLATED_PAGES` if needed)
- Test: `tests/unit/router.test.js` (existing file; add cases), `tests/features/test_subscription_review.py` (new), `.github/workflows/ci.yml` (add the file to a shard)

**Interfaces:**
- Consumes: `subscriptionReviewRows` (Task 2).
- Produces: `app.recurringSubTab`; `app.switchRecurringSubTab(subTab)`; `renderSubscriptionsPanel(app)`; DOM ids `#subscriptionsPanel`, `#subscriptionsSummary`, rows `.subscription-row[data-template-id]`.

- [ ] **Step 1: Write failing router tests.** `buildPath({page:'recurring', subTab:'subscriptions'})` is `/recurring/subscriptions`; `parseLocation('/recurring/subscriptions')` gives that sub-tab; `/recurring` gives `templates`.
- [ ] **Step 2: Run** `npm run test:unit -- router`. Expected: FAIL. Then implement the router entries; expect PASS.
- [ ] **Step 3: Write the failing Playwright test** `test_subscriptions_tab_lists_members_and_totals`. Pin the clock to `2026-12-22`. Seed: Netflix (Subscription, monthly, 15.49 then 17.99 from 2026-09-01), Electric (Utilities, monthly, 120), Domain (Utilities, yearly, 20, `subscriptionReview:'always'`), Gym (Subscription, monthly 40, paused). Open `/recurring/subscriptions`. Assert: 3 rows (Netflix, Domain, Gym; no Electric); the summary reads 2 counted with `$235.88/yr`; Netflix shows a rise from `$15.49`; Gym shows Paused. Then Back goes to `/recurring` with Templates active.
- [ ] **Step 4: Run** `pytest tests/features/test_subscription_review.py -v` against the local build stack. Expected: FAIL.
- [ ] **Step 5: Implement** the tab bar (`aria-pressed`, 44px targets on phones), the panel (a `.table-wrapper` table, restacked below 768px; rows link to the template via `navigateToRecordCard`), the empty state copy from the spec, the palette entry, the translations and the CSS. Rendering uses the cached `utils.js` formatters.
- [ ] **Step 6: Run** the Playwright file, `npm run test:unit` and `pytest tests/security tests/ui/test_css_integrity.py tests/ui/test_css_load.py -v`. Expected: PASS.
- [ ] **Step 7: Commit** `feat: Subscriptions tab on the Recurring page`.

### Task 4: Review actions and edit-form fields

**Files:**
- Modify: `src/subscriptionReview.js` (actions), `src/recurring.js` (`_buildEditCard` and its save: the review select plus the two dates, only for `type === 'subscription'`)
- Modify: locales, `styles-pages.css`
- Test: `tests/features/test_subscription_review.py`

**Interfaces:**
- Consumes: Task 3 panel; `pgPatch`, `withBusy`, `offerUndo`/the archive undo path in `setRecurringArchived`, the app's modal helpers, `makeBackgroundInert`.
- Produces: `markSubscriptionReviewed(app, id)`, `openSubscriptionDatesModal(app, id)`, `cancelSubscription(app, id)` (async, return after the PATCH).

- [ ] **Step 1: Write failing Playwright tests:**
  - `test_reviewed_keep_it_persists`: click "Reviewed, keep it" on Netflix; `wait_for_api` until the template has `lastReviewedOn == '2026-12-22'`; reload; the row reads "Reviewed Dec 2026" and the not-reviewed count dropped by one.
  - `test_cancelled_archives_with_end_date`: set cancelBy `2026-12-20` (already past) through the dates dialog; click Cancelled and confirm; the template has `endDate '2026-12-22'`, `archived true`, `cancelBy null`; it is gone from the tab; Undo restores it.
  - `test_edit_form_review_switch`: on Electric's edit form choose "Always include", save; it appears on the Subscriptions tab. The switch is absent on an income template's edit form.
  - `test_dates_dialog_escape`: the dialog closes on Escape and the URL is unchanged.
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement** the three actions (each wrapped in `withBusy`; accessible names include `escapeHtml(name)`) and the edit-form fields.
- [ ] **Step 4: Run** the file plus `tests/ui/test_phone_polish.py`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: review, trial and cancel actions for subscriptions`.

### Task 5: Notification type `subscriptionReminder`

**Files:**
- Modify: `src/settingsSchema.js` (`NOTIFY_SUBSCRIPTION_REMINDER`, default on), `src/notificationsCore.js` (`NOTIFICATION_TYPES`, prefs, call `subscriptionReminderEvents`), `src/notificationSettings.js` (toggle row), `src/notificationsFilter.js` (`CATEGORY_BY_TYPE: subscription`, `FILTER_CATEGORIES`, target `{ page:'recurring', subTab:'subscriptions' }`), `src/notificationsCenter.js` and `src/notificationsPage.js` (icon 📦, message by `reason`), `server/src/email/templates/notificationEmail.js` (English line and subject per reason), `index.html` (Settings toggle), locales
- Test: `tests/unit/notificationsCore.test.js` (existing), server `notifications` job test, the render-guard fixtures

**Interfaces:**
- Consumes: `subscriptionReminderEvents` (Task 2).
- Produces: notification type `subscriptionReminder`, params `{ reason, templateId, name, date, amount, daysUntil }`.

- [ ] **Step 1: Write failing tests.** `computeNotificationEvents` for a state with a yearly subscription due in 10 days returns one `subscriptionReminder` with reason `renewal`, and none when the pref is false. `describeNotification('subscriptionReminder', { reason:'trialEnd', name:'Adobe', date:'2026-12-29', amount:59.99, daysUntil:3 })` gives `Your Adobe trial ends in 3 days, on Dec 29, 2026; then 59.99 a month is charged.`, with matching lines for `renewal` and `cancelBy`. Server: running the job twice sends one email.
- [ ] **Step 2: Run** them (FAIL), implement the checklist above, run them again (PASS), plus `pytest tests/features/test_notifications*.py -v`.
- [ ] **Step 3: Commit** `feat: reminders before subscription renewals, trial ends and cancel-by dates`.

### Task 6: Health insight, docs and release notes

**Files:**
- Modify: `src/health.js` (`buildRecommendations` candidate, lowest severity, strings via `t()`, action opens `/recurring/subscriptions`), locales
- Modify: `src/whatsNew.js` (top entry, next minor), `docs/architecture/features.md` (a "Subscription review (#939)" entry; edit with the Edit tool, since the file has mixed line endings), `CLAUDE.md` only if a new rule emerged
- Test: `tests/features/test_subscription_review.py`

- [ ] **Step 1: Write the failing Playwright test** `test_health_subscription_insight`: with two unreviewed subscriptions, Health shows "Subscriptions: $X/yr; 2 not reviewed in 12 months", and its action lands on `/recurring/subscriptions`. With all reviewed, there is no insight.
- [ ] **Step 2: Implement it and run it** (PASS); then run `pytest tests/features/test_whats_new.py tests/features/test_community_files.py -v`.
- [ ] **Step 3: Commit** `feat: Health points out unreviewed subscriptions`, then open a draft PR (`Closes #939`), let CI run, and add the `mutationFloors.json` floor for `src/subscriptionReviewCore.js` from the PR's `mutation-report-pr` artifact (`floor(score) - 3`).
