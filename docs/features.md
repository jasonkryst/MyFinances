# Features

The complete feature list, by area. The [README](../README.md) has the short overview; the per-feature internals (data shapes, rules, tests) are in [docs/architecture/features.md](architecture/features.md).

### Navigation & Accessibility
- **Grouped main navigation** — Three labeled groups: **Overview** (Health, Accounts, Income, People), **Manage** (Liabilities, Recurring, Savings, Plan), **Analyze** (Reports, Ledger, Reconcile, Retirement); active-group highlighting, `aria-current`, hamburger menu on ≤768px
- **Command palette** — Ctrl/Cmd+K or the 🔍 toolbar button opens a search across every page, common actions and your records by name (accounts, debts, incomes, recurring items, savings funds, people; Enter jumps to the card); Arrow-key navigation, Enter to activate, Escape restores focus; full `role="dialog"` / `role="listbox"` ARIA semantics
- **Theme selector (Light / Dark / High Contrast)** — 3-way selector in the Settings modal (gear icon); preference saved on this device. High Contrast targets WCAG AA/AAA with pure black surfaces, bright accent colors, and a bold focus outline on every interactive element; command palette includes a "Cycle theme" action
- **Print / Save as PDF** — 🖨️ Print button on every page; `@media print` hides forms/controls so only read-only data content prints; browser print-to-PDF doubles as a PDF export
- **Keyboard navigation** — all interactive elements reachable by keyboard; modals trap focus and Escape-to-close; calendar day-cells keyboard-activatable
- **Accessible control names** — every button/tab has an accessible name; per-item Edit/Delete/Save/Cancel buttons name the item (e.g. `Delete Visa card`), toggle chips expose `aria-pressed`, and sortable column headers expose `aria-sort` plus a direction-aware label (#331); enforced by `tests/ui/test_aria_labels.py`
- **Reduced motion** — `prefers-reduced-motion: reduce` collapses all CSS transitions/animations; `Chart.defaults.animation` disabled app-wide when the OS preference is set
- **Screen-reader chart tables** — every Chart.js canvas has a paired visually-hidden `.sr-only` `<table>` with the same data, rebuilt on every chart re-render via `renderChartDataTable()` in `utils.js`
- **Save-failure banner** — if a change can't be saved to the server, a persistent banner says so (no silent data loss); if the server can't be reached at startup, a full-page screen offers "Try again"
- **In-app guide** — the ❓ Help button opens `guide.html` in a new tab; theme (including High Contrast) follows the main app preference
- **$0 ledger amount policy** — Settings → Advanced lets you Allow, Warn about, or Block $0 amounts in ledger overrides and recurring templates (transfers always need more than $0)
- **Language support (English / Español / Polski)** — pick a language and a currency under Settings → Language & Region (gear icon). Number and date formatting follow the selected language, and changing it re-renders the page you're on. Most of the app is translated, including Ledger-generated transaction names; a few areas, such as parts of the Health page and the Keyboard Shortcuts panel, are still English (tracked in [ROADMAP.md](../ROADMAP.md)). Only the English dictionary loads up front; Spanish and Polish load on demand.
- **Settings** — a grouped list in the style of a phone's settings app: Appearance, Language & Region, Notifications, Backup & Restore, Advanced, Change history, Security and About, plus a Danger zone row for Clear All Data. Every control saves as soon as you change it, so there is no Done button.
- **Save status chip** — a small indicator in the header shows Saving, Saved or Not saved, and the browser warns before you close the tab while a save is still pending
- **Undo** — deleting a debt, income, bonus or recurring template, and archiving a debt, recurring template, account or sinking fund, shows a notice with Undo for 10 seconds (Ctrl/Cmd+Z also works outside text fields)
- **Live refresh** — changes made in another tab or on another device appear when you return to the tab or when another tab in the same browser saves; a refresh waits while you are editing so it never overwrites what you are typing
- **Change history** — Settings → Change history lists every create, update and delete made through the app, with the field names and values that changed; entries older than 90 days are removed
- **Lists are paged** — the Liabilities debt list and the Recurring template list show 25 items per page, with Previous/Next controls once a list is longer than that

---

### Financial Health Dashboard
The app's default landing page — six at-a-glance metric cards:

| Card | What it shows |
|------|---------------|
| **Debt-to-Income Ratio** | Monthly debt payments ÷ income; Healthy / Moderate / High Risk badge |
| **Savings Rate** | Emergency + sinking fund contributions as % of income; Strong / Moderate / Low badge |
| **Emergency Fund Runway** | Months of expenses covered per fund; Critical → Excellent badge |
| **Debt Payoff Timeline** | Years to debt-free at minimum payments (avalanche); % progress bar |
| **Monthly Cash Flow** | Income minus all outflows; Surplus / Break Even / Deficit badge with breakdown |
| **Credit Utilization** | Card balances ÷ credit limits, per person and per card; an expandable **"What affects your credit?"** explainer covers the five common credit factors, with a status line where the app has data and a link to AnnualCreditReport.com — education only, never a score |
| **Budget Allocation** | Bill + expense categories as % of income with colour-coded bars; debt payments row included |

Internal links on each card navigate directly to the relevant page (Savings, Liabilities, Plan).

---

### Account Management
- **Account types** — Checking, Savings, Cash, Investment, Credit Card, Loan, or Other; name, starting balance, and optional interest rate (% APY)
- **Interest income** — optional per-account interest rate (% APY); auto-generates a monthly Interest deposit in the Ledger (last day of month, APY ÷ 12 on projected end-of-month balance, compounding), overridable with the true posted amount
- **Account linking** — income sources, one-time entries (bonuses/deposits), debts, recurring templates, and expense budgets can all be linked to an account
- **Account notes** — optional free-text notes (up to 500 characters, multi-line) on each account, e.g. an institution phone number or why a starting balance is unusual. Cards show the first line; expand to read the whole note.
- **Projected monthly balance** — each account card shows a projected end-of-month balance: starting balance ± all linked income, debt payments, recurring transactions, and expenses for the current month, including any ledger amount overrides
- **Net worth widget** — current net worth and change from the prior snapshot shown on the Accounts page
- **Export / Import** — accounts are included in the JSON backup

---

### Debt Management
- **Unlimited debts** — credit cards (revolving balance + APR) or fixed-amount recurring payments (subscriptions, rent, instalments)
- **Single-page add & manage** — add form and debt list side by side; no page switching
- **Inline editing** — Edit button populates the form for editing; list updates immediately on save
- **Update Balance** — record a new balance for any credit card while preserving the original for progress tracking
- **Category labels** — tag debts and filter the list by category
- **Priority levels** — assign 1–100 priority for custom strategy ordering
- **Payoff Date display** — every debt card shows a 📅 Payoff Date sourced from the plan calculation; shows "Run a plan to see" hint until a plan exists
- **Interest Paid to Date** — estimate shown on each debt card, based on original balance and opened date
- **Payoff Analysis badge** — each credit-card debt card shows a break-even comparison: your plan payment vs. minimum-only, with months saved and interest saved; with no plan calculated, a planned payment above the minimum is compared with it the same way, and otherwise only the minimum-only estimate shows, with a clear banner; toggle between Fixed and % of Balance minimum-payment mode
- **Accelerate modal** — "Accelerate this debt →" button opens a live-preview modal: type an extra monthly payment and instantly see updated payoff date and interest saved; "Apply to Plan" wires the total into the Strategy page
- **Promotional APR** — a debt can have an intro rate and an inclusive end date. The payoff plan uses the promo rate until that date and the regular rate after it, and the card shows "0% until Jun 2027 (then 24.99%)". An optional deferred-interest amount adds the interest that accrued during the promo if a balance remains when it ends. A notification fires within 60 days of the end date
- **How you pay it** — each debt is paid its minimum, a fixed amount, or (a card paid in full) its statement balance with a usual monthly amount. Projections and cash flow use what you will really pay; debt-to-income uses the minimum, and cards paid by statement balance stay out of the payoff plan
- **Statement closing day** — an optional day on a credit card. The card shows the next closing date, when a purchase made today is due, and, with a credit limit, about how much more to pay before the close to report 30% of the limit or less. Planned payments count first, and the dates are approximate
- **Statement balance** — for a card paid by its statement balance, enter the real bill in Update Balance. The Ledger, forecast and calendar use it for that one payment and the usual amount for other months; the card says how much will be paid and when, and asks for the new statement after the next closing date. Every statement is kept: Balance History shows them in a chart and a table, where you can correct or delete one, and after three it offers their average as your usual amount
- **Shared debts** — a debt can belong to more than one person (see People) with an ownership split; the default is an equal share
- **Weekend due-date shift** — debts and recurring templates can keep a weekend due date, or move it to the Friday before or the Monday after (never out of the month)
- **Refinancing what-if** — a collapsible panel on the Plan page re-runs the plan with a new APR (and optional intro rate) on one debt and shows the interest and months saved or added

---

### Income Tracking
- **Income sources** — name, amount per paycheck, first pay date, and frequency (bi-weekly or monthly); automatic pay-schedule projection for the current month
- **One-time entries** — bonus, tax refund, cash deposit, check deposit, or other; linkable to an account
- **Monthly summary** — expected income this month, regular pay, one-time entries, estimated annual total
- **Debt-to-income ratio** — Plan page shows monthly debt payment as a % of income with a warning above 40%
- **Gross and net pay** — an optional tax withholding percentage turns the entered amount into take-home pay; cash flow, the Ledger and the Forecast use the net amount
- **Amount changes that apply from a date** — raising or cutting an income's amount (or a recurring item's) can take effect on a chosen date, so earlier months keep the old amount
- **End dates** — an income can have an inclusive end date, so a job or contract that stops keeps its history; ended incomes hide behind a *Show ended* toggle
- **Recurring annual bonuses** — a bonus can repeat every year, optionally until a date; each year has its own Ledger entry

---

### People
- **Family members** — add the people in your household on the People page and link debts and income to them
- **Debt ownership split** — a debt linked to two or more people gets an equal share each, or a split you set by percentage
- **Per-person totals** — the page shows each person's income, debt balance, minimum payments and credit utilization, attributed by share; ended incomes are left out

---

### Budget Tracking (Expenses)
- **Expense budgets** — variable monthly spending targets with date tracking (for calendar and ledger); inline editing in the list
- **Bills** — fixed monthly costs with due day and category (data model; no standalone add UI — use Recurring Templates for new fixed costs)
- **Cash Flow Summary** — live panel: Income − Debt minimums − Bills − Budgeted expenses = Net remaining
- **Category budgets** — on Liabilities → Expenses, set a fixed monthly amount per category or let it derive from the month's scheduled transactions; optionally roll unspent or overspent money into next month; the Variance report adds a Budget vs. Actual table
- **Persisted to the server** — expenses and bills are saved to PostgreSQL and included in JSON export/import

---

### Recurring Transaction Templates
- **Four types** — Subscription (outflow), Income (inflow), Reimbursement (inflow), Transfer (debit one account, credit another; both Ledger legs are marked ⇄, like one-off transfers)
- **Flexible frequency** — Weekly, bi-weekly, monthly, quarterly, yearly
- **Start and end dates** — constrain to a specific date range
- **Pause & skip controls** — temporarily pause a template or skip individual months without deleting
- **Mark as Paid** — confirm each of the month's payments and its actual amount; this marks the matching Ledger transaction Cleared and a different amount becomes its Ledger amount. Checking Cleared in the Ledger marks it paid here too (issue #434). Distinct from Skip; resets each calendar month
- **Integrated** — recurring templates generate projected transactions in the ledger and appear in all Reports views

---

### Savings (Emergency Fund & Sinking Funds)
- **Emergency Fund** — target amount, current savings, monthly contribution, auto-contribution toggle; progress bar + % badge
- **Sinking Funds** — named savings goals with three allocation methods: Fixed Monthly Amount, Annual Cost ÷ 12, or Target Date Planning (app calculates required monthly amount). A target-date fund keeps its date: the card shows the deadline, the amount needed per month now and a status of On track, Behind, Ahead, Past due or Funded
- **Home Purchase** — a sub-tab with a mortgage affordability calculator, a list of debts to clear before qualifying and a PMI threshold tracker
- **Auto-contribute** — auto-contributions appear as dedicated outflows in the Ledger, Reports, and Account projections
- **Integrated with Reports** — contributions appear in Income vs. Expenses, Money Flow chart, Variance Dashboard, and account projections

---

### Notifications
- **Bell and page** — the bell in the header lists alerts with an unread count; *View all* opens the Notifications page, which filters by type, status, account and date range and groups alerts by day. The bell follows the page's saved Type, Status and Account filters
- **Alert types** — bill due soon or today (debts and recurring outflows that aren't Cleared), low balance (a threshold you set per account), overdrawn account, projected low balance, promotional rate ending, a card that needs an extra payment before its statement closes, and sinking fund behind or past due
- **Delivery** — in-app, email, or both, as one email per alert or a digest; email needs SMTP settings on the server (see [DEPLOYMENT.md](../DEPLOYMENT.md)). Each alert type and the *days ahead* window are set under Settings → Notifications, and an account can be muted for balance alerts
- **Keyboard** — j/k/x/e/Enter work on the Notifications page and are listed in the keyboard shortcuts panel

---

### Retirement
- **Retirement accounts** — a Retirement account type (401k, Traditional IRA, Roth IRA, HSA, Other) with an assumed rate of return and an optional employer match; you log balance snapshots per period, with your contribution if you know it
- **Account history** — each account charts its own balances with the net change and growth, and every snapshot shows the change since the one before (growth includes money paid in)
- **Charts and projection** — balance over time, contributions versus growth, a balance breakdown, and a projection to a target date with conservative, moderate and aggressive scenarios
- **Monthly income in retirement** — a withdrawal-rate slider (2% to 8%) turns each projected balance into a monthly estimate
- **Coast FIRE** — shows the earliest month you could stop contributing and still reach your target, using your own target or the FIRE number from Health

---

### Account Reconciliation
- **Reconcile page** — per-account statement balance entry with a live colour-coded difference vs. tracked balance; explicit statement start/end dates (defaulting to the day after the last reconciliation → today, validated so the end can't precede the start) drive an "Expected transactions" listing that helps identify discrepancies; history rows show the statement period
- **Two modes** — **Adjust Balance** (reconciliation updates `startingBalance` going forward) or **Visible Only** (recorded and shown on Ledger but does not mutate the tracked balance); changeable any time via the Settings modal (⚙ gear icon or command palette)
- **Ledger integration** — every reconciliation appears as a marker row on the unified Ledger with previous → statement balance and difference; an inline ℹ icon shows whether the current mode is active (blue) or informational (muted)
- **History log** — each reconciliation records previous balance, statement balance, difference, and an optional note; per-entry delete does not revert the balance
- **Quick-reconcile modal** — "🔄 Reconcile this account" button on the Ledger page (when a single account is selected)
- **Export/Import** — `app.reconciliations` and `app.settings` round-trip through JSON backup

---

### Ledger
- **Unified transaction list** — income, one-time entries, debts, bills, expenses, recurring templates, savings contributions, and reconciliation markers in one scrollable view
- **Account + date range filters** — filter by account and by range (All, Past & Today, Next 30/60/90 Days, Through Next Month)
- **Manual transactions** — an Add Transaction button records a one-off purchase, refund or withdrawal (Expense or Income, amount, date, description, category, memo) on any account; it moves balances and every report, counts as spending but not toward a category's budget, starts out Cleared, and is edited or deleted from its own row (no override); a receipt or deposit made of parts can be split across several categories, which must add up to the total, and each part counts toward its own category in Spending and Budget vs. Actual
- **Search and saved filters** — a Search box matches name, category or memo; account, date range, sort, status, category and page size are saved on the server, so another browser or device sees the same filters
- **Transfers** — a one-off transfer between two accounts shows as two ⇄ legs that net to zero; start one from an account card or the Ledger toolbar
- **Amount overrides** — modal-based Override / Edit override / Reset per transaction; overrides are keyed by type+id+account+date so they survive ledger re-sorts; changing an override immediately recalculates running balances, Reports, and account projections
- **Cleared tracking** — a Cleared checkbox per transaction records whether it has actually posted to the account, plus the timestamp it was marked cleared (shown as the checkbox's tooltip); keyed the same way as amount overrides, so it's independent of ledger re-sorts. Purely informational — it does not affect running balances — useful for spotting scheduled transactions (bills, recurring items) that haven't posted on the day they were expected to
- **Running balance** — continuous balance column; snaps to the statement balance at each reconciliation marker when "Adjust Balance" mode is active
- **CSV export** — column-picker modal (date, account, name, amount, category, running balance, type, cleared, cleared at); exports respect the current filter and sort; selected columns persist between sessions

---

### Calendar & Reports
- **Month-by-month calendar** — income paydays, recurring occurrences, expenses, debt payments, and bonuses pinned to their dates; compact dot-count cells open a full event modal on click/Enter
- **Income vs. Expenses** — chart with income, recurring costs, and debt minimums for the current month
- **Money Flow** — cumulative income/outflow/net tracked day-by-day through the month; per-account balance table
- **Variance Dashboard (What Changed)** — current vs. previous period deltas for income, expenses, recurring costs, debt minimums, and net available; a Range selector (Single Month/Quarter/Half Year/Year) aggregates across multiple months instead of just one, compared against the equivalent-length prior period
- **Year in review** — a Reports tab that sums up a calendar year in short sentences: what happened first, then what your plan says; the current year is compared with the same months last year, and estimates are tagged
- **Net Worth** — historical trend chart (3/6/12 month; before your first snapshot it is estimated from balance history, and the current month shows live), Net Worth vs. Liabilities, Asset Growth vs. Debt Reduction, snapshot history audit table, manual snapshot capture; milestone celebrations at +$5K increments
- **Spending Analysis** — doughnut pie of all outflows for the selected period; 6-month stacked bar trend; ranked category list with change % badges (vs. prior period or vs. same period last year); drill-down modal per category; the same Range selector as the Variance Dashboard aggregates multiple months (e.g. a quarter) into one view
- **Cash Flow Forecast** — project balances 1/2/3/6/12 months ahead for total cash position or a single account; notable-month driver flags; negative-balance and intra-month dip warnings
- **Summary Report** — Monthly/Yearly toggle with cash flow, per-account balance changes, and net worth for the selected period
- **Calendar Feed** — toolbar 📅 button exports bills, debts, recurring items, expenses, and income paydays (`Payday - Name`) as all-day iCal events over a ±12-month window; download a `.ics` file (any backend) or subscribe via a live `webcal://` link (PostgreSQL backend). Archived debts follow Settings → Show archived debts and are titled `Debt (Archived) - Name` when shown

---

### Calculation Engine
- **Daily compounding interest** — `monthlyInterest = balance × ((1 + APR/365)^daysInMonth − 1)`
- **Four strategies** — Avalanche (highest APR first), Snowball (lowest balance first), Priority-Low, Priority-High
- **Per-month stimulus** — add a one-time extra payment for any month; plan recalculates instantly
- **Negative-amortisation warning** — badge flags any debt where the minimum payment is below the monthly interest
- **Strategy comparison panel** — runs all four strategies and shows interest/time saved vs. your current choice
- **What-If simulator** — drag a slider to add extra monthly payment and instantly see months saved / interest saved
- **Break-Even Analysis** — per-debt module (`src/breakEven.js`) runs two single-debt simulations (plan vs. minimum-only) to compute months saved, interest saved, and balance-over-time series for mini charts; supports both fixed-minimum and percent-of-balance modes
- **Target Payoff Date** — enter a desired payoff date; binary-search back-calculator (up to 60 iterations) finds the required monthly payment

### Charts (Chart.js)
- Payoff Timeline — one line per debt declining to zero
- Cumulative Progress — Total Paid, Principal Paid, Interest Paid running totals
- Principal vs. Interest doughnut
- Debt Balance Distribution pie
- Monthly Debt-to-Income pie (requires income sources)

---

### Data Management
- **Server storage** — every change is saved to your PostgreSQL server as you make it; sign in from any device to see the same data. Data left in a browser by a pre-7.0 version is offered for a one-time import (or download/removal) after sign-in
- **JSON export** — one-click full backup including accounts, debts, income, bills, expenses, recurring templates, snapshots, overrides, reconciliations, and settings
- **Dashboard summary** — `GET /api/summary` gives Home Assistant, Homepage or Glance your main figures (net worth, today's balances, next bill, next payday, debt-free month and more) in one small document, with a read-only token; `?fields=` limits it to what you show ([setup](integrations.md))
- **Settings-only backup** — a small separate file for just your preferences (theme, language, currency and option toggles), never your financial data
- **JSON import** — Replace (full restore) or Merge (append debts; restore income, bills, expenses, overrides); legacy v1.0 files accepted; 2 MB max; full re-sanitization after import; a collapsible warning list reports any coerced fields or rejected records, and a malformed file shows the specific parse error inline
- **CSV export** — debt payment schedule + per-debt summary; Ledger CSV with custom column picker
- **Clear All Data** — wipe everything and start fresh

---

### Installable (PWA)
- **Add to Home Screen / Install** — `manifest.json` plus a generated icon set (`icons/`) make the app installable as a standalone app on desktop and mobile
- **Cached app shell** — a service worker (`sw.js`) precaches the app shell, so the page itself loads quickly; your data always comes from the server (`/api`, `/auth` and `/calendar.ics` are never cached), and with no connection the app shows a "can't reach your server" screen instead of stale data
- **Current releases** — while online, stable app-shell URLs revalidate before use so Chrome receives newly deployed HTML, JavaScript, and styles instead of retaining an older cached release
- **Update prompt** — when a new version is deployed, a dismissible banner offers to reload rather than silently swapping assets mid-session
