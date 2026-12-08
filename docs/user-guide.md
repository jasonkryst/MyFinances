# User guide

A short walkthrough of the main pages, and how the payoff strategies work. Click **❓ Help** in the app's toolbar for the full in-app guide (`guide.html`).

Click **❓ Help** in the toolbar to open the full usage guide (`guide.html`) in a new tab.

### 1 — Add your debts
Navigate to **Liabilities**. The page shows the add form and the debt list side by side.

| Field | Notes |
|-------|-------|
| Debt Name | Any label (e.g. "Visa", "Car Loan") |
| Debt Type | Credit Card (revolving) or Fixed Amount (recurring) |
| Balance / Amount | Current balance or fixed monthly cost |
| APR | Annual interest rate, e.g. `18.9` |
| Minimum Payment | The minimum you must pay each month |
| Due Date | Day of month the payment is due (used in Calendar view) |
| Priority | 1–100, used by Priority strategies |
| Opened Date | Optional — enables the Interest Paid to Date estimate |
| Category | Optional label for filtering |

### 2 — Set up your accounts (optional)
Navigate to **Accounts**. Define the bank accounts, wallets, or credit cards your money flows through. Each account card shows a **projected end-of-month balance** factoring in all linked income, debts, and expenses.

### 3 — Set your strategy and view results
Navigate to **Plan**.
1. Enter your **Total Monthly Payment**.
2. Choose a **Payment Strategy**.
3. Optionally use **Back-calculate from target payoff date**.
4. Click **Calculate Payment Plan**.

Results appear in three tabs:

| Tab | Contents |
|-----|----------|
| **📊 Overview** | Strategy comparison panel; What-If extra-payment simulator |
| **📋 Debt Summary** | Sortable per-debt table with payoff dates and progress bars; amortization modal |
| **📅 Schedule** | Tabular (monthly schedule with editable stimulus), Calendar, Chart |

Reloading the app later automatically shows your last-calculated plan's results again — no need to re-enter your payment and re-click Calculate. Every submission is also logged to the collapsible **📜 Plan History** panel (date, payment, strategy, total interest, payoff date), capped at the 20 most recent runs, so you can compare past plans at a glance. With two or more entries, *Compare two plans* shows each debt's payoff month and interest in both plans and the change.

### 4 — Track your income
Navigate to **Income**. Add one row per income source. Use the one-time entry section for bonuses, tax refunds, and irregular deposits.

### 5 — Track your budget
Navigate to **Liabilities** (Budget sub-tab). Add bills (fixed monthly costs) and expense budgets (variable spending targets with category and date). The Cash Flow Summary panel shows net remaining after all outflows.

### 6 — Export / Import
Backup & Restore is a page in Settings (gear icon, or the account menu).

- **Export (JSON)** — complete backup of all data as a single `.json` file
- **Import (JSON)** — choose Replace (full restore) or Merge (append debts)
- **Export CSV** — payment schedule or Ledger with custom columns
- **Export Charts as PNG** — downloads every currently-visible chart as a PNG image
- **Print / Save as PDF** — 🖨️ Print button on every page

| Strategy | Order | Best for |
|----------|-------|----------|
| **Avalanche** | Highest APR first | Minimising total interest paid |
| **Snowball** | Lowest balance first | Psychological momentum |
| **Priority – Low first** | Lowest priority number first | Custom ordering (deprioritise debts manually) |
| **Priority – High first** | Highest priority number first | Tackling the most important debt first |

The **Strategy Comparison** panel on the Plan page always shows all four strategies simultaneously.

