# Detailed Calendar Descriptions Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Calendar feed events carry per-type details (balances, rate, payoff, owners, notes, account after the event), behind a `calendarDetailedDescriptions` setting that defaults on.

**Architecture:** A new pure module `src/calendarDetails.js` builds one description per event type from the app-shaped state. `buildIcs` (`src/calendarCore.js`) calls it when `data.detailed` is true and keeps today's `buildDesc` otherwise. The server's feed loads the user with `loadUserState` and passes the same state the browser passes, so both feeds read identical inputs.

**Tech Stack:** Vanilla ES modules (no build), Jest (`tests/unit`), node:test (`server/test`), Playwright/pytest (`tests/features`).

**Spec:** `docs/superpowers/specs/2026-12-14-calendar-detailed-descriptions-design.md`

## Global Constraints

- `src/calendarCore.js` and `src/calendarDetails.js` stay pure: never import `ui.js`, `postgresSync.js`, `settings.js`, `storage.js`, `i18n.js` or any DOM/network module (the server imports them by relative path).
- Feed text is English. Money: one module-level `new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })` → `$1,450.00`, `-$12.34`. No `Intl`/`toLocale*` per item.
- Dates in lines: `YYYY-MM-DD`; payoff month: `Mon YYYY` with a fixed `['Jan',…,'Dec']` array.
- Rate: `${Number(rate.toFixed(3))}% APR` (6.125 → `6.125% APR`, 7 → `7% APR`).
- Rules: rate via `getDebtRateOn(debt, iso)` (`promoApr.js`); loan balance via `getLoanBalanceOn(debt, incomes, iso)` (`recurringOccurrences.js`); income/template amounts via `getAmountOn`; net pay via `computeNetIncomeAmount(income, date)` (`utils.js`); next payday via `getNextIncomePayDates(income, 1, fromDate)`; account projections via `buildProjectedAccountTransactions` + `getEffectiveAmount` inside `withProjectionCache(app, fn)`.
- Each line is `Label: value`; a line whose value is missing, `null`, `NaN` or empty is omitted. `View in MyFinances: <url>` stays last.
- Projected lines (*Balance today*, *Balance after this payment*, *Est. payoff*, *Paid off so far*, *<Account> after this …*) appear only when the event date ≥ today (local date of `now`).
- `buildIcs`'s `detailed` defaults to **false** (existing callers and tests unchanged); the setting's default **true** is applied by the two callers.
- Line labels (exact copy):
  - Debt: `Minimum due`, `Balance today`, `Balance after this payment`, `Interest rate`, `Promo rate` (`0% until 2027-03-31, then 24.99% APR`, `, deferred interest` appended when `deferredInterest`), `Est. payoff (minimums)` (`Aug 2051`, or `never at minimums` when `neverPaysOff` and minimum > 0), `Paid off so far` (`12% of $240,000.00`), `Owner`/`Owners`, `Paid from`, `Category`, `Notes`.
  - 401(k) loan: `Payment`, `Balance today`, `Balance after this payment`, `Interest rate`, `Est. payoff` (month of the last scheduled deduction, from the loan schedule in `recurringOccurrences.js`; export the date helper if needed), `Owner`, `Deducted from` (income name), `Notes`.
  - Bill: `Amount due`, `Due` (`day 15 of each month`), `Paid from`, `Category`, `<Account name> after this bill`.
  - Recurring: `Amount`, `Type`, `Frequency`, `From` + `To` (transfer) or `Account`, `Category`, `Ends`, `Changes to` (`$18.00 from 2027-01-01`), `<Account name> after this`.
  - Income: `Net pay` + `Gross pay` when `withholdingPercent` > 0, else `Amount`; `Frequency`, `Deposited to`, `Owner`, `Next payday`, `<Account name> after this deposit`.
  - Expense: `Budget`, `Date`, `Paid from`, `Category`, `<Account name> after this expense`.
- Owners: one person → `Owner: Alex`; several with no split or an equal split → `Owners: Alex / Sam`; unequal split → `Owners: Alex 60% / Sam 40%`. Person ids with no person are skipped; none left → no line.
- Setting key `calendarDetailedDescriptions`, boolean, absent = on.

## Review Focus

1. **Emoji or other astral characters in notes** — `icsFold` slices by UTF-16 units and can split a surrogate pair, producing invalid text in the calendar. Expect folding never to split a pair. Test in Task 4.
2. **A debt with no minimum (0) or no due date** — expect no `Minimum due` line, no `Est. payoff` line, no `never at minimums`, and no crash. Test in Task 2.
3. **An event whose account was deleted** (`accountId` with no account) — expect no `Paid from`/`Account` line and no balance-after line. Test in Task 3.
4. **A person deleted but still referenced** in `personIds`/`personId` — expect the missing name skipped, no `undefined`. Test in Task 2.
5. **A promo that ends before the event date** — expect the regular rate and no `Promo rate` line on that event, the promo line on events before. Test in Task 2.

---

### Task 1: Payoff schedule exposes balances

**Files:**
- Modify: `src/debtPayoffSchedule.js` (`buildMinimumPayoffSchedule`)
- Test: `tests/unit/debtPayoffSchedule.test.js`

**Interfaces:**
- Produces: `buildMinimumPayoffSchedule(debt, todayISO)` additionally returns `balanceAfterMonth(year, month0) → number|null` (balance after that month's scheduled payment; `null` for a month at or before the anchor or with no walk) and `balanceOn(iso) → number` (balance after the last scheduled payment dated ≤ `iso`; the stored `accountBalance` rounded to cents when none).

- [ ] **Step 1: Write failing tests** in a new `describe('balances')`, using the file's `debt()` helper and `TODAY = '2026-12-13'`:

```js
test('balanceAfterMonth follows the walk at 0%', () => {
    const s = buildMinimumPayoffSchedule(debt(), TODAY); // 300 at 75/mo, due 15th, anchor 2026-12-10
    expect(s.balanceAfterMonth(2026, 11)).toBe(225);
    expect(s.balanceAfterMonth(2027, 2)).toBe(0);
    expect(s.balanceAfterMonth(2027, 3)).toBe(0);
    expect(s.balanceAfterMonth(2026, 10)).toBeNull();   // before the anchor
});
test('balanceOn uses payments dated on or before the day', () => {
    const s = buildMinimumPayoffSchedule(debt(), TODAY);
    expect(s.balanceOn('2026-12-14')).toBe(300);
    expect(s.balanceOn('2026-12-15')).toBe(225);
    expect(s.balanceOn('2027-01-20')).toBe(150);
});
test('no walk: balanceOn is the stored balance, balanceAfterMonth is null', () => {
    const s = buildMinimumPayoffSchedule(debt({ minimumPayment: 0 }), TODAY);
    expect(s.balanceOn(TODAY)).toBe(300);
    expect(s.balanceAfterMonth(2027, 0)).toBeNull();
});
```

- [ ] **Step 2: Run, expect FAIL** — `npm run test:unit -- debtPayoffSchedule` → `s.balanceAfterMonth is not a function`.
- [ ] **Step 3: Implement.** In the existing walk, record `balances.set(monthKey(year, month0), balance)` and push `[dueISO, balance]` beside `amounts.set(...)`; after payoff, later months return `0`. `balanceOn` scans the recorded `[dueISO, balance]` pairs. No second walk.
- [ ] **Step 4: Run, expect PASS** — same command, plus `npm run test:unit -- projectionDebtPayoff calendarCore` still green.
- [ ] **Step 5: Commit** — `git commit -m "feat: payoff schedule reports the balance after each payment (#864)"`. Mutation floor for `src/debtPayoffSchedule.js` is re-derived later from the CI `mutation-report-pr` artifact only if it drops.

### Task 2: `calendarDetails.js` — formatting helpers and debt descriptions

**Files:**
- Create: `src/calendarDetails.js`
- Modify: `sw.js` (`PRECACHE_URLS` gains `/src/calendarDetails.js`)
- Test: `tests/unit/calendarDetails.test.js`

**Interfaces:**
- Consumes: Task 1's `balanceAfterMonth`, `balanceOn`, `paidOffOn`, `neverPaysOff`.
- Produces (all exported):
  - `formatUsd(n) → string`
  - `formatMonthYear(iso) → string` (`'2051-08-15'` → `'Aug 2051'`)
  - `formatRate(rate) → string`
  - `ownerLine(personIds, ownershipSplit, persons) → string|null` (the full `Owner: …`/`Owners: …` line)
  - `describeDebt(debt, ctx) → string[]` where `ctx = { eventISO, todayISO, payment, schedule, accountName, persons, incomes, appUrl }`; returns lines without the app link.
  - `describeRetirementLoan(debt, ctx) → string[]`, `ctx = { eventISO, todayISO, payment, accountName, persons, incomes }`.

- [ ] **Step 1: Write failing tests.** Fixture: `persons = [{id:1,name:'Alex'},{id:2,name:'Sam'}]`; a debt `{ id:5, name:'Mortgage', accountBalance:240000, originalBalance:240000, minimumPayment:1450, dueDate:15, interestRate:6.125, balanceAsOf:'2026-12-01', personIds:[1,2], ownershipSplit:{1:60,2:40}, category:'Mortgage', notes:'Escrow, taxes; insurance' }`, `todayISO = '2026-12-14'`, `schedule = buildMinimumPayoffSchedule(debt, todayISO)`.

```js
test('future debt event lists every line in order', () => {
    const lines = describeDebt(debt, { eventISO:'2027-01-15', todayISO, payment:1450, schedule, accountName:'Checking', persons });
    expect(lines.map(l => l.split(':')[0])).toEqual(['Minimum due','Balance today','Balance after this payment','Interest rate','Est. payoff (minimums)','Paid off so far','Owners','Paid from','Category','Notes']);
    expect(lines[0]).toBe('Minimum due: $1,450.00');
    expect(lines[2]).toBe(`Balance after this payment: ${formatUsd(schedule.balanceAfterMonth(2027, 0))}`);
    expect(lines[3]).toBe('Interest rate: 6.125% APR');
    expect(lines).toContain('Owners: Alex 60% / Sam 40%');
    expect(lines).toContain('Notes: Escrow, taxes; insurance');
});
test('past event keeps only static lines', () => {
    const lines = describeDebt(debt, { eventISO:'2026-11-15', todayISO, payment:1450, schedule, accountName:'Checking', persons });
    expect(lines.some(l => /^(Balance|Est\. payoff|Paid off)/.test(l))).toBe(false);
});
test('no minimum, no due date: no minimum, no payoff line, no crash', () => {
    const d = { ...debt, minimumPayment:0, dueDate:null };
    const lines = describeDebt(d, { eventISO:'2027-01-15', todayISO, payment:0, schedule: buildMinimumPayoffSchedule(d, todayISO), accountName:null, persons });
    expect(lines.join('\n')).not.toMatch(/Minimum due|Est\. payoff|never|undefined|NaN/);
});
test('missing person is skipped; equal split shows names only', () => {
    expect(ownerLine([1, 99], null, persons)).toBe('Owner: Alex');
    expect(ownerLine([1, 2], { 1:50, 2:50 }, persons)).toBe('Owners: Alex / Sam');
    expect(ownerLine([99], null, persons)).toBeNull();
});
test('promo shows before it ends, regular rate after', () => {
    const p = { ...debt, debtType:'creditCard', interestRate:24.99, promoRate:0, promoEndDate:'2027-03-31' };
    const s = buildMinimumPayoffSchedule(p, todayISO);
    const before = describeDebt(p, { eventISO:'2027-02-15', todayISO, payment:1450, schedule:s, persons });
    const after = describeDebt(p, { eventISO:'2027-04-15', todayISO, payment:1450, schedule:s, persons });
    expect(before).toContain('Interest rate: 0% APR');
    expect(before).toContain('Promo rate: 0% until 2027-03-31, then 24.99% APR');
    expect(after).toContain('Interest rate: 24.99% APR');
    expect(after.some(l => l.startsWith('Promo rate'))).toBe(false);
});
test('paid off so far is left out without a usable original balance', () => {
    const lines = describeDebt({ ...debt, originalBalance:0 }, { eventISO:'2027-01-15', todayISO, payment:1450, schedule, persons });
    expect(lines.some(l => l.startsWith('Paid off so far'))).toBe(false);
});
test('401(k) loan uses the deduction and the loan balance', () => { /* fixture: a retirementLoan with incomeId, paycheckPayment 100, a biweekly income named "Salary"; expect 'Payment: $100.00', 'Deducted from: Salary', and 'Balance after this payment: ' + formatUsd(getLoanBalanceOn(loan, incomes, eventISO)) */ });
```

The last test's body is written with the loan fixture from `tests/unit/` loan tests (`grep -l retirementLoan tests/unit`); its three assertions are fixed above.

- [ ] **Step 2: Run, expect FAIL** — `npm run test:unit -- calendarDetails` → cannot find module.
- [ ] **Step 3: Implement** the exports in `src/calendarDetails.js` (CommonJS-free ES module like `calendarCore.js`; Jest loads ES modules through the repo's Babel config). Percent paid = `Math.round((original − balanceToday) / original * 100)`, shown only when `original > balanceToday`. Add the file to `sw.js` `PRECACHE_URLS`.
- [ ] **Step 4: Run, expect PASS** — `npm run test:unit -- calendarDetails`; `npm run test:unit -- amountReadGuard` stays green (use `// amount-read-ok:` only on amount-change entries).
- [ ] **Step 5: Commit** — `git commit -m "feat: debt details for calendar events (#864)"`.

### Task 3: Bill, recurring, income and expense descriptions with account balance after

**Files:**
- Modify: `src/calendarDetails.js`
- Test: `tests/unit/calendarDetails.test.js`

**Interfaces:**
- Consumes: Task 2's formatters.
- Produces:
  - `buildAccountDayBalances(app, now) → Map<accountId, Array<[iso, balance]>>`: end-of-day projected balance per account from today through `WINDOW_MONTHS` (12) months ahead, using `buildProjectedAccountTransactions(app, now.getFullYear(), now.getMonth(), 13, now)` and `getEffectiveAmount`, starting from `startingBalance` exactly like `computeBalanceToday` in `notificationsCore.js`. Called by Task 4 inside `withProjectionCache`.
  - `balanceAfterDay(dayBalances, accountId, iso) → number|null` (last entry ≤ `iso`; `null` for an unknown account or a date before today).
  - `describeBill(bill, ctx)`, `describeRecurring(template, ctx)`, `describeIncome(income, ctx)`, `describeExpense(expense, ctx)` → `string[]`, with `ctx = { eventISO, todayISO, amount, accountsById, persons, dayBalances }`.

- [ ] **Step 1: Write failing tests** with `accounts = [{id:9,name:'Checking',startingBalance:1000}]`:

```js
test('bill lines and balance after', () => {
    const lines = describeBill({ id:1, name:'Power', amount:80, dueDay:15, category:'Utilities', accountId:9 },
        { eventISO:'2027-01-15', todayISO, amount:80, accountsById, dayBalances: new Map([[9, [['2027-01-15', 920]]]]) });
    expect(lines).toEqual(['Amount due: $80.00', 'Due: day 15 of each month', 'Paid from: Checking', 'Category: Utilities', 'Checking after this bill: $920.00']);
});
test('deleted account: no account or balance lines', () => {
    const lines = describeBill({ id:1, name:'Power', amount:80, dueDay:15, accountId:404 }, { eventISO:'2027-01-15', todayISO, amount:80, accountsById, dayBalances:new Map() });
    expect(lines.join('\n')).not.toMatch(/Paid from|after this|undefined/);
});
test('recurring transfer names both accounts and the next change', () => { /* template type 'transfer', accountId 9, targetAccountId 10 (Savings), amountChanges [{from:'2027-03-01', amount:18}], event 2027-01-05: expect 'From: Checking', 'To: Savings', 'Changes to: $18.00 from 2027-03-01' */ });
test('income shows net and gross with withholding, and the next payday', () => { /* withholdingPercent 20, amount 1000 monthly: expect 'Net pay: $800.00', 'Gross pay: $1,000.00', 'Next payday: <next ISO>' */ });
test('expense lines', () => { /* expect 'Budget: $250.00', 'Date: 2027-02-10', 'Paid from: Checking', 'Category: Gifts' */ });
test('buildAccountDayBalances matches computeBalanceToday for today', () => {
    // seed a state with one account and one recurring outflow today; expect the today entry === computeBalanceToday(...)
});
```

Comments inside test bodies give the fixture and the exact assertions; write them as `expect(...)` lines.

- [ ] **Step 2: Run, expect FAIL** — `npm run test:unit -- calendarDetails`.
- [ ] **Step 3: Implement.** Frequency text: a map of the stored values allowed by `sanitizeRecurringTemplate`/`sanitizeIncome` (`weekly` → `Weekly`, `biweekly` → `Every 2 weeks`, `semimonthly` → `Twice a month`, `monthly` → `Monthly`, `quarterly` → `Quarterly`, `annually` → `Yearly`, others → the stored value). Type text reuses `recurringTypeLabel`. Next change: the first `amountChanges` entry with `from > eventISO`.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** — `git commit -m "feat: bill, recurring, income and expense details for calendar events (#864)"`.

### Task 4: Wire into `buildIcs`, safe folding

**Files:**
- Modify: `src/calendarCore.js`
- Create: `tests/unit/fixtures/calendar-short.ics`
- Test: `tests/unit/calendarCore.test.js`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces: `buildIcs(data)` accepts `detailed` (default `false`) and `state` (the app-shaped object; required for detail; `persons` read from `state.persons`). With `detailed: true` each event's description is `[...describeX(...), appUrl && 'View in MyFinances: ' + appUrl].filter(Boolean).join('\n')`; with `false`, unchanged.

- [ ] **Step 1: Before touching `calendarCore.js`, capture the golden file**: a short Node script (scratchpad, not committed) writes `buildIcs(FIXTURE)` for the test file's existing richest fixture with `now = NOW` to `tests/unit/fixtures/calendar-short.ics`.
- [ ] **Step 2: Write failing tests:**

```js
test('detailed:false is byte-identical to before', () => {
    expect(buildIcs({ ...FIXTURE, now: NOW, detailed: false })).toBe(readFileSync(GOLDEN, 'utf8'));
});
test('detailed:true uses the per-type lines and keeps the link last', () => {
    const ics = unfold(buildIcs({ ...FIXTURE, state: FIXTURE_STATE, now: NOW, detailed: true, appUrl: 'https://x' }));
    expect(ics).toMatch(/DESCRIPTION:Minimum due: \$[\d,]+\.\d\d\\n/);
    expect(ics).toMatch(/\\nView in MyFinances: https:\/\/x\r\n/);
    expect(ics).not.toMatch(/undefined|NaN/);
});
test('icsFold never splits a surrogate pair', () => {
    const line = 'DESCRIPTION:' + 'a'.repeat(62) + '😀'.repeat(10);
    for (const part of icsFold(line).split('\r\n')) expect(part).not.toMatch(/[\uD800-\uDBFF]$|^ ?[\uDC00-\uDFFF]/);
});
```

- [ ] **Step 3: Run, expect FAIL.**
- [ ] **Step 4: Implement.** In `buildIcs`, when `detailed`, run the event loop inside `withProjectionCache(state, () => …)` and compute `buildAccountDayBalances(state, now)` once. Pass each event's existing amount (schedule payment, deduction, `getAmountOn`, `budgetAmount`) as `payment`/`amount`. In `icsFold`, shorten a chunk by one when it would end on a high surrogate.
- [ ] **Step 5: Run, expect PASS** — `npm run test:unit -- calendar amountSchedule firstPaintModules` (the first-paint budget must hold; `calendarDetails.js` is reached only through the lazy `calendarFeed.js` and the server).
- [ ] **Step 6: Commit** — `git commit -m "feat: calendar feed builds detailed descriptions when asked (#864)"`.

### Task 5: Server feed loads the user's state

**Files:**
- Modify: `server/src/calendarGenerator.js`
- Test: `server/test/calendarShared.test.js`, `server/test/calendarCore.test.js`

**Interfaces:**
- Consumes: `loadUserState(userId)` (`server/src/jobs/loadUserState.js`), Task 4's `buildIcs({ …, state, detailed })`.
- Produces: `generateIcsFromDbRows(userId, baseUrl, now)` (same signature) returns `buildIcs({ accounts, bills, debts, recurringTemplates, incomes, expenses` from the state`, state, showArchived, detailed, appUrl: baseUrl, now })`; `showArchived` = setting `showArchivedDebts === true`; `detailed` = setting `calendarDetailedDescriptions !== false`.

- [ ] **Step 1: Write failing server tests** (`calendarShared.test.js`, using its existing user/account setup):
  - with no setting row, the feed has `Minimum due:` for a seeded debt and `Paid from: <account>`;
  - after `PUT` of `calendarDetailedDescriptions: false`, the feed has `Amount Due:` and no `Minimum due:`;
  - `generateIcsFromDbRows(userId, base, NOW) === buildIcs({ ...collections, state: await loadUserState(userId), detailed: true, showArchived: false, appUrl: base, now: NOW })`.
- [ ] **Step 2: Run, expect FAIL** — `cd server && npm test -- --test-name-pattern calendar` (stack per CLAUDE.md, `DATABASE_URL` on :5433).
- [ ] **Step 3: Implement**: replace the seven `SELECT`s with `loadUserState(userId)`; read both settings from `state.settings` (`[{key, value}]`).
- [ ] **Step 4: Run, expect PASS**, plus the full server suite (`npm test`) for `fieldParity`/route tests.
- [ ] **Step 5: Commit** — `git commit -m "feat: webcal feed reads the same state as the app (#864)"`.

### Task 6: The setting, browser download, docs and release note

**Files:**
- Modify: `src/settingsSchema.js` (export `CALENDAR_DETAILED_DESCRIPTIONS = 'calendarDetailedDescriptions'`, `[…]: isBool` in the export schema), `src/settings.js` (re-export like `SHOW_ARCHIVED_DEBTS`), `index.html` (toggle after `settingShowArchivedDebts`'s group: `id="settingCalendarDetailed"`, `data-i18n="settings.calendarDetailed"`, help `settings.calendarDetailedHelp`), `src/setupWizard.js` (change handler like the archived-debts one), `src/settingsBackup.js` (`syncOpenSettingsControls`: this control defaults **checked**), `src/calendarFeed.js` (`generateIcs` passes `state: app`, `detailed: getSetting(app, CALENDAR_DETAILED_DESCRIPTIONS, true) !== false`), `src/locales/en.js`/`es.js`/`pl.js`, `src/ui.js` (`WHATS_NEW_ENTRIES` top entry for 8.28.0, following the current top entry's shape), `docs/architecture/features.md` (calendar feed entry).
- Test: `tests/features/test_calendar_feed.py` (already in a CI shard)

Copy (en): label **"Detailed calendar descriptions"**; help **"Adds balances, rates, owners and notes to calendar feed events. They are copied to any calendar service that subscribes to your feed."** Real `es`/`pl` translations.

- [ ] **Step 1: Write failing Playwright tests:**
  - `test_detailed_descriptions_toggle_defaults_on_and_saves`: open Settings → Advanced; `#settingCalendarDetailed` is checked with no stored setting; uncheck; `wait_for_api(page, "/api/settings", lambda rows: any(r["key"] == "calendarDetailedDescriptions" and r["value"] is False for r in rows))`; reload; still unchecked.
  - `test_download_uses_detailed_setting`: `seed_state` with one account and one debt (minimum 100, due day 15); `generateIcs(app)` via `page.evaluate(import('/src/calendarFeed.js'))` contains `Minimum due: $100.00`; after setting it off, contains `Amount Due: $100.00`.
- [ ] **Step 2: Run, expect FAIL** — `pytest tests/features/test_calendar_feed.py -v -k detailed`.
- [ ] **Step 3: Implement** the files above.
- [ ] **Step 4: Run, expect PASS**, then `pytest tests/features/test_calendar_feed.py tests/features/test_whats_new.py tests/features/test_i18n.py -v` and `npm run test:unit`.
- [ ] **Step 5: File the follow-up**: `gh issue create` "Calendar feed: show the plan's planned payment on debt events" (labels `enhancement`, `ux`), body: needs the strategy plan computed from saved plan settings in a pure shared module so the server can run it; link #864.
- [ ] **Step 6: Commit** — `git commit -m "feat: detailed calendar descriptions setting, on by default (#864)"`.

### Task 7: Ship

- [ ] Run `tools/ci-local.sh --quick` (or rely on CI) and open a draft PR titled `feat: calendar events show balances, rates, payoff, owners and notes` (closes #864); mark ready when CI is green. Do not merge.
