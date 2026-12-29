// What's New (#881): the release highlights and their markup, loaded the first
// time the window opens (openWhatsNewModal in ui.js). The list grows with every
// release, so it must stay out of the first page load.

import { APP_VERSION, escapeHtml } from './utils.js';

// The last few versions' highlights.
// Update this list every minor version bump alongside CHANGELOG.md —
// tests/features/test_whats_new.py fails if the newest entry's major.minor
// doesn't match APP_VERSION.
export const WHATS_NEW_ENTRIES = [
    {
        version: '8.51.0 — 2026-12-29',
        items: [
            '<strong>Your figures on your own dashboard.</strong> Home Assistant, Homepage and Glance can now show your balances, next bill, next payday, debt-free month and more, with a read-only token from Settings → Security. The setup page (docs/integrations.md on GitHub) has examples to copy, and shows how to share only the figures you want.'
        ]
    },
    {
        version: '8.50.0 — 2026-12-28',
        items: [
            '<strong>History for each retirement account.</strong> Every account on the Retirement page now charts its own balances, with the net change and growth over the whole period. Each snapshot shows how much changed since the one before. It only needs the balances you log, and the growth includes money paid in.',
            'A snapshot\'s contribution is now optional: leave it blank when you don\'t know it, and the projection keeps using the last one you entered. Contributions saved as $0.00 before this version now count as blank.'
        ]
    },
    {
        version: '8.49.0 — 2026-12-28',
        items: [
            '<strong>Planned payment against the minimum.</strong> When you plan to pay more than the minimum on a debt, its Payoff Analysis now draws both lines and says how much interest and time the planned payment saves, without calculating a plan first.'
        ]
    },
    {
        version: '8.48.0 — 2026-12-25',
        items: [
            '<strong>Plan by age.</strong> Give a family member a birth month (just the month and year) on Family Members, and their age shows on their card.',
            'On Retirement, set the retirement date as an age ("or at age 60"), and pick whose age when more than one person has a birth month. Income streams take an age for their start too ("claim at 67"), and ages show beside the dates. The dates are still what is saved.'
        ]
    },
    {
        version: '8.47.0 — 2026-12-24',
        items: [
            '<strong>Attachments.</strong> Keep a receipt, a statement or a photo with a debt, an account, a Ledger transaction or a reconciliation: use its new Files button. PDF, JPEG, PNG, WebP and HEIC files are accepted (up to 10 MB each to start), images show a preview, and location data is removed from photos before they are stored.',
            'Settings > Backup & Restore can export your backup as a zip with the files in it, and import that zip back. The server\'s nightly backup copies the files too.'
        ]
    },
    {
        version: '8.46.0 — 2026-12-24',
        items: [
            '<strong>Retirement income streams.</strong> On Retirement, add Social Security, a pension, an annuity or other income that does not come from your savings. The projection now shows guaranteed income, what your savings give, the total and what is still short of today\'s spending at your retirement date.',
            'Social Security can hold up to three claiming options from your statement, side by side with the date a later one pays more in total. Choose the one your plan uses.',
            'The FIRE number on Health subtracts the guaranteed income that starts by your retirement date, and says which streams start too late to count.'
        ]
    },
    {
        version: '8.45.0 — 2026-12-24',
        items: [
            '<strong>Today\'s money.</strong> Retirement and the Net Worth projection now show what future amounts will buy at today\'s prices, at an inflation rate you can set (2.5% a year to start). Switch to face value to see the amount on each date. The monthly income your savings can support is worked out in today\'s money too, and Coast FIRE compares your target at the prices of your retirement date.'
        ]
    },
    {
        version: '8.44.0 — 2026-12-24',
        items: [
            '<strong>Tags.</strong> Give a one-off transaction, a recurring item or a debt up to 10 tags, such as "Denver trip", "tax deductible" or "dog", to follow costs that cross categories. The Ledger shows each row\'s tags and can filter by one (the filter is saved with the others), and the CSV export has a Tags column. Reports > Spending can group by tag, the Year in review totals a tag over the year, a cleared Ledger row can take its own tags, and Settings > Advanced renames a tag everywhere (or merges two).'
        ]
    },
    {
        version: '8.43.0 — 2026-12-24',
        items: [
            '<strong>Save a scenario.</strong> On Payment Plan, Scenarios, name your changes and save them to compare again later. A saved scenario keeps only the changes: each time you open it, it is worked out again from your accounts, income and debts as they are then.',
            'Saved scenarios are in your backups.'
        ]
    },
    {
        version: '8.42.0 — 2026-12-23',
        items: [
            '<strong>Scenarios.</strong> Payment Plan has a new Scenarios tab for trying a change before you make it: an income that changes or stops, a new recurring cost or income, a one-off, an extra debt payment or a refinance. See your plan as it is beside the plan with the changes: each account\'s lowest balance, the first month cash would go below zero, your debt-free date, the interest still to pay and your net worth in 12 months and 5 years, with a chart of your cash.',
            'A scenario changes nothing: your accounts, plan and transactions stay as they are.'
        ]
    },
    {
        version: '8.41.0 — 2026-12-23',
        items: [
            '<strong>Monthly review notification.</strong> Early each month a notification (and an email, if your server sends email) gives last month\'s headline figures (income, spending, savings rate and net worth change) with a link to the full review. It never includes account names or balances. Turn it off in Settings → Notifications.'
        ]
    },
    {
        version: '8.40.0 — 2026-12-23',
        items: [
            '<strong>Monthly review.</strong> Reports → Monthly review looks back at last month: income, spending, what was left and your savings rate against your 3-month average; how your net worth changed (debt paid down, savings added, market and value changes); debt progress; budgets you went over; your spending rule; the categories that moved most; and what is coming up next month. A housekeeping list shows rows still to clear, balances that need updating and sinking funds behind schedule, each with a button to fix it.'
        ]
    },
    {
        version: '8.39.0 — 2026-12-23',
        items: [
            '<strong>Spending rule.</strong> Liabilities → Expenses now compares your month with a rule like 50/30/20: how much of your net income went to needs, wants, and savings and debt, against the target, with how far over or under you are. Pick 50/30/20, 70/20/10, 60/20/20 or your own split, and choose the group of each category. Extra debt payments and money moved into savings count as saving. Health tells you when needs take more than 60% of your income two months running.'
        ]
    },
    {
        version: '8.38.0 — 2026-12-23',
        items: [
            '<strong>Undo a property sale.</strong> A sold home or vehicle now has Undo sale: it moves back to your property, and you can tick each loan the sale settled to put it back exactly as it was. Edit can also correct the sale date.',
            'Fixes: a fixed-amount loan paid off at a sale no longer counts as a debt, editing a property keeps its link to an archived loan, and Change history can re-create a property whose loan was deleted since.'
        ]
    },
    {
        version: '8.37.0 — 2026-12-23',
        items: [
            '<strong>Your home and car in net worth.</strong> Accounts has a new Property section: add a home, vehicle, land or valuables with what it is worth, and link the mortgage or car loan it secures to see your equity and loan-to-value.',
            'Between your updates a home can grow and a car can lose value by a yearly rate you choose, or stay as you entered it. Update value keeps the earlier values in a history chart. Property never counts as cash: the Ledger, Forecast and Surplus leave it out, and so does FIRE progress.',
            'Net worth on Reports, its history and its projection now include property; months saved before this release are shown with it too. Health shows it on the debt-to-asset card and points out a home loan above 80% of the home\'s value. Mark a property sold to archive its paid-off loans.'
        ]
    },
    {
        version: '8.36.0 — 2026-12-22',
        items: [
            '<strong>Subscription review.</strong> Recurring now has a Subscriptions tab: every item in the Subscription category, with what it costs a year, when it next charges and whether its price went up in the last year. Any other item can be switched in from its edit form.',
            'Mark one "Reviewed, keep it", note when a free trial ends or when you plan to cancel, and press Cancelled to stop it from today. Health points out subscriptions you have not reviewed in a year.',
            'New reminders (on unless you turn them off in Settings > Notifications): 14 days before a yearly renewal, and 3 days before a trial ends or a cancel-by date.'
        ]
    },
    {
        version: '8.35.0 — 2026-12-21',
        items: [
            '<strong>API documentation.</strong> If you script against MyFinances with a read-only API token, the full list of endpoints, fields and error codes is now at /api/openapi.json, in the standard OpenAPI format. DEPLOYMENT.md shows how to fetch it.'
        ]
    },
    {
        version: '8.34.0 — 2026-12-17',
        items: [
            '<strong>Commit to a payoff plan.</strong> Calculate a plan on the Plan page and choose "Commit to this plan". Your Ledger, Reports, Forecast, balances and alerts then use its payments, with extra payments, rollovers and lump sums. Nothing changes until you commit, and you can stop at any time.',
            'The payments follow your real balances, so they are worked out again each time you update one. If the plan no longer covers what your debts need, the Plan page tells you.',
            'Debt events in your calendar show the planned payment and the payoff date under your plan.',
            '<strong>Check your lump sums:</strong> each one now belongs to a month. Before, they moved forward as months passed.'
        ]
    },
    {
        version: '8.33.0 — 2026-12-17',
        items: [
            '<strong>Your data is backed up before every update.</strong> The server takes a backup before a new version changes the database, and keeps the last five of these. If the backup fails, the update stops.',
            'Server backups now carry the version that made them, in the file name and in Settings, Backup &amp; Restore.',
            'You can now go back to an older version by restoring a backup, even if the newer version added something to the database. DEPLOYMENT.md has the steps.'
        ]
    },
    {
        version: '8.32.0 — 2026-12-16',
        items: [
            '<strong>Every statement you enter is now kept.</strong> Open Balance History on a card you pay by statement balance to see its statements, correct one or delete it. The last one you entered is already there.',
            'Past payments keep the amount of their own statement in the Ledger and calendar, even if you never marked them Cleared.',
            'After three statements, you see their average and can make it your usual monthly amount with one button. Nothing changes unless you press it.'
        ]
    },
    {
        version: '8.31.0 — 2026-12-15',
        items: [
            '<strong>Enter the real bill for a card you pay in full.</strong> When a statement arrives, put its balance in Update Balance. The Ledger, forecast and calendar use it for that one payment, and your usual amount for every other month.',
            'The card shows how much will be paid and when. After the next closing date, it asks for the new statement.',
            'This is for cards paid by Statement Balance that have a closing day and a due day.'
        ]
    },
    {
        version: '8.30.0 — 2026-12-15',
        items: [
            '<strong>See when a card\'s statement closes, and what to pay first.</strong> Enter the closing day on a credit card and its card shows the next closing date and when a purchase made today is due. If the card also has a credit limit and would report more than 30% of it, you see about how much more to pay before then. Payments you already plan are counted first.',
            '<strong>A reminder only when there is something to do.</strong> Up to five days before a statement closes, you are told about a card that needs an extra payment. Turn it off under Settings → Notifications.',
            'Closing dates are in your calendar download and live feed. Banks can move them by a day or so, so they are marked approximate.'
        ]
    },
    {
        version: '8.29.0 — 2026-12-15',
        items: [
            '<strong>Say how you pay each debt.</strong> A debt now has a "How you pay it" choice: Minimum Balance (the minimum), Fixed Amount (the same amount every month, at or above the minimum) or Statement Balance (a card you pay in full, with the amount it is usually about). The Ledger, Forecast, Reports, Budget cash flow, Health, low-balance alerts and your calendar feed then use what you will really pay, while debt-to-income keeps using the true minimum. Existing debts stay on the minimum until you change them.',
            '<strong>If you typed a higher amount as the minimum,</strong> edit the debt, enter the real minimum, choose Fixed Amount and type what you pay. You can correct that amount in Update Balance, too.',
            '<strong>Cards paid by statement balance are left out of the payoff plan</strong> and its debt-free date, because they are a monthly expense rather than a debt being cleared. They still count in total debt, net worth and credit utilization. If your plan\'s monthly payment covered such a card, you may want to lower it.'
        ]
    },
    {
        version: '8.28.0 — 2026-12-14',
        items: [
            '<strong>Calendar reminders now carry the details.</strong> Events in your calendar feed used to show only the amount, category and account. Now a debt payment also shows today\'s balance and the balance after the payment, the interest rate (and when a promo rate ends), the estimated payoff date, how much is paid off, who owns it and its notes. Bills, recurring items, paydays and budgeted expenses show what matters for each, including the account\'s balance after the event. Your calendar app picks this up at its next refresh. The details are copied to whatever calendar service subscribes to your feed, so you can turn them off in <em>Settings &rsaquo; Advanced &rsaquo; Detailed calendar descriptions</em>.'
        ]
    },
    {
        version: '8.27.0 — 2026-12-13',
        items: [
            '<strong>Debts stop showing up once they would be paid off.</strong> Reports, Forecast, the Ledger and your calendar feed used to show a debt\'s minimum payment every month forever. Now they count the balance down from the last time you updated it, interest included, and stop when it would reach $0; the last month shows just what\'s left. Each debt card also shows <em>Est. payoff (minimums)</em>, the date minimum payments alone would clear it. Paying extra? Use <em>Update Balance</em> and the dates move earlier.'
        ]
    },
    {
        version: '8.26.0 — 2026-12-13',
        items: [
            '<strong>401(k) loans now pay down on their own.</strong> A 401(k) loan\'s balance used to stay where you entered it. Now it drops after each payday by the scheduled deduction, its payoff progress and history fill in, and your plan and totals use the current figure. If you pay extra, use <em>Update Balance</em>: each later paycheck keeps taking the same amount from the lower balance, so <em>Last payment</em> and <em>Paychecks left</em> move earlier. The card\'s <em>Payoff Date</em> now shows the last scheduled payday, with your plan\'s payoff date under it once you run a plan.'
        ]
    },
    {
        version: '8.25.0 — 2026-12-10',
        items: [
            '<strong>See your server backups, and get told when they stop.</strong> <em>Settings &rsaquo; Backup &amp; Restore</em> now shows the server\'s nightly backups: when the newest one was taken, its size and how many are kept, marked OK, Stale or Missing. If backups stop, a <em>Backups have stopped</em> alert tells you (in the app or by email, as you set in <em>Settings &rsaquo; Notifications</em>, where you can also turn it off). DEPLOYMENT.md now explains how to copy backups to another machine and how to test a restore.'
        ]
    },
    {
        version: '8.24.0 — 2026-12-09',
        items: [
            '<strong>Optional two-factor sign-in.</strong> In <em>Settings &rsaquo; Security</em> you can now ask for a 6-digit code from an authenticator app after your password, so a stolen password alone is no longer enough. Scan a QR code, save the ten recovery codes it gives you, and you are set; if you lose your phone, a recovery code signs you in. It is off until you turn it on. The server needs a one-time <code>TOTP_ENCRYPTION_KEY</code> (the setup script creates it; existing installs add it once, see DEPLOYMENT.md).'
        ]
    },
    {
        version: '8.23.0 — 2026-12-09',
        items: [
            '<strong>Bank import: choose what happens to a row the app can\'t match by itself.</strong> When a bank row could be more than one of your scheduled items, the preview now lets you match it to the right one (it posts that item at the bank\'s date), add it as a new transaction, skip it for now, or <em>Dismiss for good</em> so it is never offered again. A transfer is never matched from one side only.'
        ]
    },
    {
        version: '8.22.0 — 2026-12-09',
        items: [
            '<strong>Import your bank statement.</strong> On the Ledger, <em>Import bank CSV</em> reads a CSV from your bank in your browser (the file is never uploaded). Rows that match one of your scheduled bills or income post it at the bank\'s date, and everything else is added as a new transaction. You see a preview first, can untick any row, and importing the same statement twice skips what it already has. Your column choices are remembered per account. New servers get the needed <code>BANK_IMPORT_KEY</code> from the setup script; existing ones add it once (see DEPLOYMENT.md).'
        ]
    },
    {
        version: '8.21.0 — 2026-12-09',
        items: [
            '<strong>Undo a past change from Settings &rsaquo; Change history.</strong> A <em>Changed</em> row now has <em>Restore previous values</em>, and a <em>Deleted</em> row has <em>Re-create</em>. Restoring puts back just what that edit changed and shows up in the history as a new change; if you edited the record again since, you are asked before it is overwritten. A re-created record keeps its Ledger amounts and Cleared marks.'
        ]
    },
    {
        version: '8.20.0 — 2026-12-09',
        items: [
            '<strong>Optional: auto-post closed months.</strong> If you never tick <em>Cleared</em>, turn on <em>Auto-post closed months</em> in Settings &rsaquo; Advanced. Fifteen days after a month ends, every item in it that you never marked Cleared is posted at its scheduled date and amount, marked <em>Auto-posted</em> in the Ledger, so the month stops changing when you edit a bill later. Press <em>Confirm</em> to accept an item, or untick it to remove it. It is off by default, only ever touches the one month that just closed, and does nothing while <em>Count overdue items from today</em> is on.'
        ]
    },
    {
        version: '8.19.0 — 2026-12-08',
        items: [
            '<strong>Past Ledger entries no longer change when you edit a bill, income or recurring item.</strong> Once you mark a row <em>Cleared</em>, the Ledger remembers it exactly as it was (amount, name, category and the day it posted), so changing the bill\'s amount or due day, renaming it or deleting it only affects what comes next. Un-clearing a row puts the projected entry back. Your existing cleared history is converted automatically the first time the server starts after this update, and balances and reports are unchanged by it.'
        ]
    },
    {
        version: '8.18.0 — 2026-12-06',
        items: [
            '<strong>Surplus Analysis now matches your Ledger.</strong> Its <em>Current balance</em> is now your Ledger balance at the start of today, and the upcoming items use the Ledger\'s real amounts (including ones you overrode), so the chart and the lowest-balance line agree with the Ledger instead of drifting. The in-app guide explains how it works.'
        ]
    },
    {
        version: '8.17.0 — 2026-12-06',
        items: [
            '<strong>Archive an income when a job ends.</strong> Each income on the Income page now has an <em>Archive</em> button: pick the date of the last paycheck and the income stops there. Your past paychecks stay in your history, the income moves behind <em>Show ended</em>, and a <em>Restore</em> button (or Undo) brings it back.'
        ]
    },
    {
        version: '8.16.0 — 2026-12-03',
        items: [
            '<strong>See your lowest balance coming.</strong> Under the <em>Surplus Analysis</em> chart on the Health page, a line now says how low your projected balance gets and on what date, and whether that stays above your minimum reserve, dips below it, or goes below zero. The low point is marked on the chart.'
        ]
    },
    {
        version: '8.15.0 — 2026-12-03',
        items: [
            '<strong>See how your pay has changed.</strong> An income that has had a raise (or a cut) now has a <em>Pay history</em> chart on its card on the Income page: open it to see your pay as steps over time, with how much it has changed since the start.'
        ]
    },
    {
        version: '8.14.0 — 2026-12-03',
        items: [
            '<strong>Jump from the calendar to a debt.</strong> On the Reports calendar, a debt payment in a day\'s popup now has a <em>↗</em> button that takes you to that debt on the Debts page.'
        ]
    },
    {
        version: '8.13.0 — 2026-12-03',
        items: [
            '<strong>Recurring items every other year.</strong> The <em>Frequency</em> list on Recurring now has <em>Every other year</em>, for things like a registration or a membership that renews every second year. It counts from the item\'s start date.'
        ]
    },
    {
        version: '8.12.0 — 2026-12-03',
        items: [
            '<strong>See how your balances change over time.</strong> Checking, Cash, Investment and Other accounts now keep a <em>History</em> like Savings does: each time you change a balance, or save a reconciliation, a dated entry is added, and the Net Worth trend uses it. Existing accounts get a first entry automatically.',
            '<strong>History without the minimum payment.</strong> The history window only shows <em>Min. payment</em> for credit cards and loans, where it applies.'
        ]
    },
    {
        version: '8.11.0 — 2026-12-01',
        items: [
            '<strong>Say when a Ledger item really posted.</strong> Ticking <em>Cleared</em> on a Ledger row now asks for the date it posted (the due date is the default). The row moves to that date in your running balance, the Forecast and the overdrawn alerts, and you can change the date later. Marking a recurring item paid has the same <em>Posted on</em> date.',
            '<strong>Count late items from today.</strong> Turn on <em>Count overdue items from today</em> in <em>Settings → Advanced</em> and an uncleared item that is up to 14 days late is counted from today instead of its due date, with an <em>overdue</em> badge. It is off by default.'
        ]
    },
    {
        version: '8.10.0 — 2026-11-30',
        items: [
            '<strong>Track a 401(k) loan.</strong> Add a <em>401(k) loan</em> from the Add Debt form: pick the 401(k) and the income it is deducted from, enter the number of paychecks, and the payment is worked out for you. Each payday shows the deduction in the Ledger, the calendar and your cash flow, and the loan stays out of your net worth.',
            '<strong>Choose how a 401(k) loan is ranked.</strong> In <em>Settings → Advanced</em> the Avalanche strategy can rank the loan by what it really costs you (the growth your 401(k) gives up, the default) or by its stated rate. The Plan total notes when a 401(k) loan is included.'
        ]
    },
    {
        version: '8.9.0 — 2026-11-29',
        items: [
            '<strong>Accounts have owners.</strong> Choose who an account belongs to when you add or edit it, and split a shared account by percentage. A retirement account has one owner. The <em>People</em> page now shows the share of account balances for each person, with an <em>Unassigned</em> card for accounts nobody owns yet.',
            '<strong>Link a 401(k) to the income that funds it.</strong> Edit a 401(k) account and pick its <em>Employer plan income</em> from the incomes of its owner. Deleting a person now lets you hand their accounts to someone else, too.'
        ]
    },
    {
        version: '8.8.0 — 2026-11-26',
        items: [
            '<strong>A tab bar for phones.</strong> On a phone the menu is now a bar along the bottom with <em>Health, Ledger, Plan, Reports</em> and <em>More</em>, where <em>More</em> opens the rest of the pages. It steps aside while you type so it never sits above the keyboard.',
            '<strong>Back closes what is open.</strong> With a dialog or an edit open, the Back button (or swipe) now closes it instead of leaving the page, and a dialog opened over Settings closes without closing Settings.'
        ]
    },
    {
        version: '8.7.0 — 2026-11-25',
        items: [
            '<strong>Every page has its own address.</strong> The Back and Forward buttons now move between the pages you visited, refreshing keeps you where you were, and you can bookmark or share a link to any page, tab or open Settings page, such as <em>Liabilities → Expenses</em> or <em>Reports → Net Worth</em>. Links you already saved keep working, and a page address loads offline the same way the home page does.'
        ]
    },
    {
        version: '8.6.0 — 2026-11-24',
        items: [
            '<strong>More room on a big monitor.</strong> On a large screen the app now uses about 80% of the window instead of stopping at a fixed width, and dialogs with lists or longer text (Add Transaction, the Spending breakdowns, Keyboard Shortcuts, Balance History, Settings) are wider too. Laptops and phones look the same as before.'
        ]
    },
    {
        version: '8.5.0 — 2026-11-24',
        items: [
            '<strong>Roll a category budget over to next month.</strong> In <em>Liabilities → Expenses → Category Budgets</em>, choose a rollover for any category: <em>both ways</em> carries unspent money forward and subtracts overspending, <em>overspending only</em> carries just the overspend. The row shows what was carried and what is available this month, and Budget vs. Actual on the Variance report uses the available amount. Leave it off and nothing changes.'
        ]
    },
    {
        version: '8.4.0 — 2026-11-24',
        items: [
            '<strong>Restoring or merging a backup is much faster, and all-or-nothing.</strong> An import used to send your data to the server one record at a time, so a large backup took many seconds and a failure part-way could leave things half done. It now goes up in one step: either everything is imported or nothing changes.'
        ]
    },
    {
        version: '8.3.0 — 2026-11-24',
        items: [
            '<strong>Split one transaction across several categories.</strong> A store receipt that mixes groceries, household items and a gift, or a deposit made of parts, can now be a single Ledger transaction. In <em>Add Transaction</em>, choose <em>Split across categories</em> and divide the total; it saves once the remaining amount reaches zero. The Ledger keeps one row with a <em>Split</em> badge, while Spending and Budget vs. Actual count each part under its own category.'
        ]
    },
    {
        version: '8.2.0 — 2026-11-24',
        items: [
            '<strong>Finish a reconciliation on any device.</strong> When you save your progress in the middle of reconciling a statement, it is now kept on your server, so you can pick it up on your phone or another computer. The Ledger columns you choose to hide follow you the same way.'
        ]
    },
    {
        version: '8.1.0 — 2026-11-24',
        items: [
            '<strong>Find any record from the command palette.</strong> Press <kbd>Ctrl/Cmd+K</kbd> and type part of a name: matching accounts, debts, incomes, recurring items, savings funds and people appear, grouped by type with their amount. Press <kbd>Enter</kbd> to jump straight to that card, ready to edit. The palette is now translated into Spanish and Polish too.'
        ]
    },
    {
        version: '8.0.0 — 2026-11-24',
        items: [
            '<strong>For self-hosters: passwords are now settings, not files.</strong> The database and email passwords are the <code>POSTGRES_PASSWORD</code> and <code>SMTP_PASSWORD</code> settings (in <code>.env</code> or your stack variables) instead of files in <code>secrets/</code>. Before restarting, set <code>POSTGRES_PASSWORD</code> to your current database password, then delete the old files; the upgrade steps are in the changelog and DEPLOYMENT.md. Nothing changes in the app itself.'
        ]
    },
    {
        version: '7.32.0 — 2026-11-23',
        items: [
            '<strong>Sinking fund alerts:</strong> you get a notification when a target-date sinking fund falls 10% or more behind the monthly pace you planned, or passes its date with money still to save. The alert clears once the fund catches up or is funded. Turn it off under <em>Settings → Notifications → Sinking fund behind</em>.'
        ]
    },
    {
        version: '7.31.0 — 2026-11-23',
        items: [
            '<strong>Long lists are paged:</strong> with more than 25 debts on <em>Liabilities</em> or 25 templates on <em>Recurring</em>, the list now shows 25 at a time with Previous and Next buttons. Sorting and filtering still cover everything, and changing them takes you back to page 1.'
        ]
    },
    {
        version: '7.30.0 — 2026-11-23',
        items: [
            '<strong>Sinking funds keep their target date:</strong> a goal set with a target date now remembers the date and recalculates what you need each month as time passes and you contribute. Each card shows the deadline, the amount needed per month and whether you are on track, behind, ahead or past due. Edit a goal to change its date or amount.'
        ]
    },
    {
        version: '7.29.0 — 2026-11-23',
        items: [
            '<strong>Read-only API tokens:</strong> under <em>Settings → Security → API tokens</em>, create a token for your own scripts or a home dashboard. It reads your data with GET requests to <code>/api/...</code> and can\'t change anything or manage your sign-in. Each token shows when it was last used, you can revoke it at any time, and changing your password revokes them all.'
        ]
    },
    {
        version: '7.28.0 — 2026-11-23',
        items: [
            '<strong>See where you are signed in:</strong> <em>Settings → Security → Active sessions</em> lists every browser signed in to your account, with its browser and system, when it was last active and its network. Sign out one you don\'t recognise, or all the others at once, without changing your password. A signed-out browser goes to the sign-in screen on its next request.',
            '<strong>New sign-in emails:</strong> when your account is signed in to from a browser or device it hasn\'t used before, you get an email (if the server has email set up). Turn it off under <em>Settings → Notifications</em>.'
        ]
    },
    {
        version: '7.27.0 — 2026-11-23',
        items: [
            '<strong>Compare saved plans debt by debt:</strong> open <em>Plan History</em> on the Plan page and pick any two saved plans. A table shows when each debt is paid off and the interest it costs in both, with arrows marking what got better or worse. Plans saved from now on record their per-debt results; older ones say they have none.'
        ]
    },
    {
        version: '7.26.0 — 2026-11-23',
        items: [
            '<strong>Promotional rates:</strong> give a card or loan a promo rate and the date it ends, for example 0% until June. The plan charges the promo rate until then and the regular rate after, and the debt card shows <em>0% until Jun 2027 (then 24.99%)</em> with the monthly payment that clears it in time. Tick <em>Deferred interest</em> for store cards that charge back interest if a balance remains. You get a notification 60 days before a promo ends, and the refinancing what-if on the Plan page can model a balance-transfer intro rate.'
        ]
    },
    {
        version: '7.25.0 — 2026-11-23',
        items: [
            '<strong>Income can end:</strong> give an income source an <em>End date</em> when a job, contract or rental stops, instead of deleting it. Past paydays stay in the Ledger, your balances and Reports; nothing is paid after the end date. Ended incomes are hidden on the Income page behind <em>Show ended</em>, and a future end date shows as <em>Ends &lt;date&gt;</em> on the card.'
        ]
    },
    {
        version: '7.24.0 — 2026-11-22',
        items: [
            '<strong>Year in review:</strong> Reports has a new <em>Year in review</em> tab that sums up a year in a few sentences: what happened (net worth, debt paid down, estimated interest, price changes and raises, goals reached) and what your plan says (subscriptions, biggest categories, best and toughest months). Step back through earlier years with the arrows.'
        ]
    },
    {
        version: '7.23.0 — 2026-11-22',
        items: [
            '<strong>Price changes and raises keep your history:</strong> when you change the amount of an income or a recurring item, choose the date it applies from. Earlier months keep the old amount everywhere, and you can schedule a change ahead of time. Tick <em>All occurrences</em> to correct a mistake instead. The card shows what the amount was and lists its changes.'
        ]
    },
    {
        version: '7.22.0 — 2026-11-22',
        items: [
            '<strong>Change history:</strong> Settings has a new <em>Change history</em> page listing what you created, changed or deleted in the last 90 days, newest first, with the old and new value of each changed field. Filter it by record type to find out when something changed. Clear All Data also erases the history.'
        ]
    },
    {
        version: '7.21.0 — 2026-11-22',
        items: [
            '<strong>Better with a keyboard and screen reader:</strong> the sign-in screen, the <em>Can\'t reach your server</em> screen and the old-browser-data prompt now keep Tab inside themselves, and after signing in again mid-session you are returned to the control you were using. Error messages are linked to the field they are about, a repeated save failure is announced again, and dialogs read out their explanation as well as their title.',
            '<strong>Smaller fixes:</strong> the save-error banner\'s close button is bigger, and dismissing it no longer leaves focus on a hidden button. Some buttons\' spoken names now start with the words you see, so voice control can find them.'
        ]
    },
    {
        version: '7.20.0 — 2026-11-20',
        items: [
            '<strong>A tidier Settings:</strong> Settings is now a grouped list with the current value on each row, in two panes on a wide screen and one page at a time on a phone. Backup &amp; Restore moved in as a page, there is a new About page, and changes save as you make them, so there is no Done button.'
        ]
    },
    {
        version: '7.19.0 — 2026-11-20',
        items: [
            '<strong>Reconciliation reports:</strong> after you save a reconciliation, a small panel offers <em>Export CSV</em> and <em>Print</em>, and every entry in the Reconcile history has the same two buttons. The report lists the statement summary, the transactions you cleared in that period and the account\'s reconciliation history.',
            '<strong>Emergency fund history:</strong> the Emergency Fund tab now charts the linked account\'s month-end balance over the last 12 months. Savings accounts now keep a balance history like credit cards and loans do (see the History button on the account card), and the chart draws from it.'
        ]
    },
    {
        version: '7.18.0 — 2026-11-18',
        items: [
            '<strong>The bell follows your filters:</strong> the Type, Status and Account you pick on the Notifications page are now remembered, and the bell and its unread badge use them too. The bell shows a <em>Filtered</em> line with a Clear button when they are not the defaults.',
            '<strong>Smaller fixes:</strong> keyboard shortcuts on the Notifications page work with Caps Lock on, and the Notifications page group heading formerly called <em>Earlier this week</em> now reads <em>Last 7 days</em>.'
        ]
    },
    {
        version: '7.17.0 — 2026-11-17',
        items: [
            '<strong>Notifications page:</strong> the bell now has a <em>View all</em> link to a full page that lists every alert, not just the newest. Filter by type and status, and alerts are grouped by day.',
            '<strong>Triage in bulk:</strong> mark alerts read or unread one at a time or for the whole filtered list, and undo a bulk change from the notice. Click an alert to jump to the Ledger or Accounts.',
            '<strong>Keyboard friendly:</strong> press j and k to move, x to select, e to mark read, and Enter to open.'
        ]
    },
    {
        version: '7.16.0 — 2026-11-16',
        items: [
            '<strong>Fewer false alarms:</strong> an account sitting at exactly $0 no longer raises an alert. The overdrawn alert now fires only when a balance goes below zero, and the "projected" alert only when it is expected to go below zero (or below the alert amount you set).',
            "<strong>Don't notify:</strong> each account now has a <em>Don't notify me about this account's balance</em> checkbox. Ticking it closes that account's open alerts and cancels any alert email not yet sent; bill reminders keep working."
        ]
    },
    {
        version: '7.15.0 — 2026-11-15',
        items: [
            '<strong>Undo:</strong> deleting a debt, income, bonus or recurring item, or archiving or unarchiving a debt, recurring item, account or sinking fund, now shows an <em>Undo</em> notice for 10 seconds. Undo brings it back with its Ledger history (Cleared marks and amount overrides) and, for a debt, its balance history.',
            '<strong>Keyboard friendly:</strong> press Ctrl+Z (⌘Z on a Mac) while the notice shows. The countdown pauses while you hover over or focus the notice.',
            '<strong>Contributions:</strong> Savings <em>Contribute</em> now opens an in-app dialog instead of the browser\'s prompt box, so it matches dark mode, your language and screen readers, and tells you right away if the amount isn\'t valid.'
        ]
    },
    {
        version: '7.14.0 — 2026-11-15',
        items: [
            '<strong>Notifications:</strong> the new bell in the toolbar lists alerts for bills and debt payments due soon or today, and for accounts that run low. Click an alert to jump to the Ledger or Accounts.',
            '<strong>Low-balance alerts per account:</strong> set <em>Low-balance alert at</em> on any checking, savings or cash account. You are also alerted when an account reaches $0 or is projected to run low within the next few days.',
            '<strong>Your choice of delivery:</strong> in Settings → Notifications pick which alerts you get, how many days ahead, and whether they arrive by email, in the app or both, as one email each or a summary. Alerts are checked every hour, and an alert is never sent twice.'
        ]
    },
    {
        version: '7.13.0 — 2026-11-15',
        items: [
            '<strong>Monthly snapshots without opening the app:</strong> the server now records your net worth early each month, even if you never open MyFinances that month.',
            '<strong>Same numbers as the app:</strong> the server uses exactly the same calculation as the app, and it never replaces a snapshot you already have for that month.',
            '<strong>Tidier sign-ins:</strong> expired sign-in sessions are now cleaned up automatically every hour.'
        ]
    },
    {
        version: '7.12.0 — 2026-11-15',
        items: [
            '<strong>Net Worth from day one:</strong> Reports → Net Worth no longer waits for a snapshot. With accounts or debts it shows your live net worth and the forward projection straight away.',
            '<strong>Estimated history:</strong> months without a snapshot are filled in from your recorded debt and loan balances, drawn dashed and labelled <em>estimated</em> (also in the screen-reader table). A real snapshot always replaces an estimate.',
            '<strong>Snapshots on for new users:</strong> new installs now capture a monthly net-worth snapshot automatically. If you already use the app, nothing changes; you can toggle it in Settings.'
        ]
    },
    {
        version: '7.11.0 — 2026-11-12',
        items: [
            '<strong>Annual bonuses:</strong> on the Income page, a bonus can now <em>Repeat every year</em>. Enter it once and it lands on the same month and day every year, instead of needing a new entry each December.',
            '<strong>It shows up in the future:</strong> repeating bonuses count in your monthly income, the Ledger, account projections, Forecast and the reports for every coming year. A bonus dated Feb 29 lands on Feb 28 in other years.',
            '<strong>Optional end date:</strong> set an <em>Until</em> date if the bonus will stop. Repeating bonuses carry an <em>Every year</em> badge and show their next date. Your existing one-time bonuses are unchanged.'
        ]
    },
    {
        version: '7.10.0 — 2026-11-12',
        items: [
            '<strong>Find any transaction fast:</strong> the Ledger has a new Search box. Type part of a name, category or memo and only the matching rows stay. It counts as an active filter, and Clear Filters empties it.',
            '<strong>Know your edits are saved:</strong> a small <em>Saving…</em> / <em>All changes saved</em> indicator now sits in the top bar. If a save fails it says <em>Not saved</em> instead.',
            '<strong>No lost edits on close:</strong> if you close or reload the tab while something is still saving, your browser now asks before leaving.'
        ]
    },
    {
        version: '7.9.0 — 2026-11-12',
        items: [
            '<strong>Weekend due dates:</strong> recurring items and debts have a new <em>If due on a weekend</em> setting. Keep the date, or move it to the Friday before or the Monday after.',
            '<strong>It applies everywhere:</strong> the Ledger, paid and overdue tracking, the Plan calendar and your calendar feeds all use the moved date.',
            '<strong>Always the same month:</strong> a date never moves into another month. Saturday the 1st with Friday before goes to Monday the 3rd instead.'
        ]
    },
    {
        version: '7.6.0 — 2026-11-11',
        items: [
            '<strong>Record what actually happened:</strong> a new <em>Add Transaction</em> button in the Ledger lets you enter a one-off purchase, refund or cash withdrawal on any account and date, as money out or money in.',
            '<strong>It counts everywhere:</strong> these transactions move your account balances and show up in Spending, Cash Flow, the Calendar, Forecast and the other reports. They are marked Cleared, since they already happened.',
            '<strong>Unplanned spending stays visible:</strong> they count toward what you spent in a category, not toward its budget, so an unplanned purchase shows as over budget instead of quietly raising it.',
            '<strong>Easy to fix:</strong> use Edit or Delete on the transaction’s Ledger row. They are included in backups and imports.'
        ]
    },
    {
        version: '7.5.0 — 2026-11-09',
        items: [
            '<strong>Your tabs stay up to date:</strong> a change saved in one tab now shows up in your other tabs of the same browser within about a second.',
            '<strong>Changes from your other devices appear when you come back:</strong> a tab you return to after a minute or more re-reads your data, without interrupting anything you are typing or editing.',
            '<strong>A clear message for items deleted elsewhere:</strong> if you edit or delete something that was already deleted in another tab or device, MyFinances says so and offers a Reload, instead of blaming your connection.'
        ]
    },
    {
        version: '7.4.0 — 2026-11-09',
        items: [
            '<strong>Edits from two tabs or devices no longer undo each other:</strong> saving a change now sends only what you changed. If you rename a debt on your laptop and update its balance on your phone, both changes are kept.',
            '<strong>You choose when both sides changed the same thing:</strong> if another tab or device changed the same detail while you were editing, MyFinances asks whether to keep your changes or use the other version, instead of silently overwriting one of them.'
        ]
    },
    {
        version: '7.3.0 — 2026-11-08',
        items: [
            '<strong>Large backups import reliably:</strong> restoring a backup, or moving old browser data, with years of Ledger amount changes and cleared marks no longer fails part-way. MyFinances now sends a few requests at a time instead of thousands at once, and if an import does fail, putting your previous data back works the same way.',
            '<strong>Clear filters on the Ledger</strong> now also resets the number of rows per page.'
        ]
    },
    {
        version: '7.2.0 — 2026-11-08',
        items: [
            '<strong>Easier-to-read text in dark mode:</strong> error messages, the “Forgot password?” link and the focus outline on the sign-in fields now stand out clearly against the dark background.',
            '<strong>Clearer amounts and labels:</strong> positive balances, income and bonus amounts use slightly darker colours in light mode, and the Reports tab groups are no longer faded; the group you are in is shown as a filled label.',
            '<strong>Better screen reader support:</strong> the page now tells screen readers which language it is shown in, so Spanish and Polish are read with the right pronunciation, and keyboard focus stays in place after a failed import of old browser data.'
        ]
    },
    {
        version: '7.1.0 — 2026-11-08',
        items: [
            '<strong>Several tabs or devices no longer undo each other’s settings</strong> (issues #564, #521): saving a change now sends only that setting. A tab left open from earlier can no longer quietly revert your category budgets, home purchase plan, retirement target date or payoff strategy.',
            '<strong>Fewer requests per edit:</strong> adding, editing or deleting a record no longer re-saves all your plan settings as well.',
            '<strong>Two settings that were never saved now are:</strong> one-off stimulus amounts typed into the Plan payment schedule, and net worth milestones you have reached.'
        ]
    },
    {
        version: '7.0.0 — 2026-11-03',
        items: [
            '<strong>MyFinances now runs only against your own MyFinances server.</strong> Browser-only storage is gone, so your data always lives on the server and syncs across devices. If the server cannot be reached, you see a clear screen with a “Try again” button.',
            '<strong>One-time prompt to move browser-only data:</strong> after you sign in, MyFinances offers to import any data left in this browser from an earlier version. If the server already has data, you can download the data in this browser as a backup, or remove it.',
            '<strong>Save problems are never silent:</strong> if a change fails to save, a banner tells you right away.'
        ]
    },
    {
        version: '6.67.0 — 2026-11-03',
        items: [
            '<strong>Stronger passwords</strong> (issue #456): on the self-hosted server, new passwords need at least 15 characters and are checked against common and repetitive passwords, with an optional check against known data breaches. A strength meter shows how strong your new password is, in words as well as colour.',
            '<strong>Settings → Security</strong>: change your password while signed in. Your other devices are signed out afterwards.'
        ]
    },
    {
        version: '6.66.0 — 2026-11-02',
        items: [
            '<strong>Settings backup</strong> (issue #326): export just your preferences (theme, language, currency and option toggles) to a small file and import them on another device. Your financial data is never included or changed. Find it in Settings → Data &amp; Storage.'
        ]
    },
    {
        version: '6.65.0 — 2026-11-02',
        items: [
            '<strong>Account notes</strong> (issue #286): keep a phone number, a reminder or the story behind an odd starting balance right on the account. Cards show the first line; expand to read the rest.'
        ]
    },
    {
        version: '6.64.0 — 2026-11-02',
        items: [
            '<strong>MyFinances now speaks Spanish and Polish everywhere</strong> (issue #317): Reports, the Ledger, People and every Settings tab are translated, including the transaction names the Ledger generates. Pick your language in Settings.'
        ]
    },
    {
        version: '6.63.0 — 2026-11-02',
        items: [
            '<strong>The Plan page now speaks Spanish and Polish</strong> (issue #317): payoff results, tables, charts, the calendar and the What-If and Refinance tools follow the language you pick in Settings.'
        ]
    },
    {
        version: '6.62.0 — 2026-11-02',
        items: [
            '<strong>Debts, Budget and Recurring now speak Spanish and Polish</strong> (issue #317): debt cards, expense lists, category budgets, recurring templates and their pop-ups follow the language you pick in Settings.'
        ]
    },
    {
        version: '6.61.0 — 2026-11-02',
        items: [
            '<strong>Accounts, Income and Savings now speak Spanish and Polish</strong> (issue #317): every card, form, chart and pop-up on these pages follows the language you pick in Settings, including the Bonus Advisor and the Home Purchase planner.'
        ]
    },
    {
        version: '6.60.0 — 2026-11-01',
        items: [
            '<strong>More of the app speaks Spanish and Polish</strong> (issue #317): the Retirement and Reconcile pages, and the newer Health cards, are now fully translated. More pages will follow.',
            'Changing the language in Settings now updates the page you\'re on right away.'
        ]
    },
    {
        version: '6.59.0 — 2026-11-01',
        items: [
            '<strong>Coast FIRE date</strong> (issue #346): the Retirement page now shows the earliest month you could stop contributing and let investment growth alone reach your target, for conservative, moderate and aggressive returns.',
            'Enter your own target balance, or leave it blank to use your FIRE number from the Health page. If you\'re already there, you\'ll see "You\'ve reached Coast FIRE!".'
        ]
    },
    {
        version: '6.58.0 — 2026-11-01',
        items: [
            '<strong>"What affects your credit?"</strong> (issue #337): open this section on the Health page\'s Credit Utilization card for a short guide to the five common credit factors. Where the app has your data it adds a note, such as how your utilization compares with 30%. It also links to AnnualCreditReport.com for your free reports. It never shows a credit score.',
            '<strong>Recurring transfers are marked ⇄ in the Ledger</strong> (issue #399), just like one-off transfers, so both kinds are easy to spot.'
        ]
    },
    {
        version: '6.57.0 — 2026-11-01',
        items: [
            '<strong>"Mark as paid" now updates your Ledger</strong> (issue #434): marking a recurring item paid marks the matching Ledger transaction Cleared. If you enter a different amount, that becomes the Ledger amount, so your balances, reports and forecast use what you actually paid.',
            '<strong>It works the other way too</strong>: checking Cleared on a recurring transaction in the Ledger marks it paid on the Recurring page. Weekly and biweekly items list each payment date separately, and a partly paid month shows "Paid 1 of 4".'
        ]
    },
    {
        version: '6.56.0 — 2026-10-28',
        items: [
            '<strong>A cleaner, more consistent look</strong> (issue #429): page titles now match across every page. The header is slimmer, the phone menu button has been redesigned, and dark mode has better contrast.',
            '<strong>"Clear All Data" has moved</strong> to Settings → Data & Storage, away from the Calculate button, so it\'s harder to hit by accident.'
        ]
    },
    {
        version: '6.55.0 — 2026-10-28',
        items: [
            '<strong>Roomier on your phone</strong> (issue #428): filters now tuck behind a "Filters" button. The Accounts and Income add forms open only when you need them. Each Ledger transaction fits on two lines with its amount and balance in view.',
            '<strong>Easier to tap</strong>: buttons, dropdowns and tabs are at least 40px tall. The Reports tabs now scroll in a single row, and Reconcile opens one account at a time.'
        ]
    },
    {
        version: '6.54.0 — 2026-10-28',
        items: [
            '<strong>Clearer numbers</strong> (issue #427): Health and Savings now always show the same savings rate. Net worth figures say whether they\'re a snapshot or live. Forecast shows how much of your balance sits in retirement accounts. The debt-free date is a readable date.',
            '<strong>Plain-language what-ifs</strong>: the Plan page\'s What-If slider now tells you how much interest and how many months you\'d save. Recurring\'s Overdue count is now a one-tap filter.'
        ]
    },
    {
        version: '6.53.0 — 2026-10-28',
        items: [
            '<strong>Cleaner debt cards</strong>: each debt\'s key numbers now sit in a tidy grid with balance and minimum payment up front. The Edit, Update Balance, History and Delete buttons live together at the bottom of the card. A balance that has grown since you added the debt is now explained in words instead of showing a negative percentage.'
        ]
    },
    {
        version: '6.52.0 — 2026-10-28',
        items: [
            '<strong>Recurring income</strong> (issue #252): recurring templates can now be set to <strong>Income</strong>, for side income like freelance retainers or dividends. The Health page\'s cash-flow and savings figures now also count your recurring subscriptions and recurring income when working out your monthly surplus.'
        ]
    },
    {
        version: '6.51.0 — 2026-10-28',
        items: [
            '<strong>Split shared debts</strong> (issue #272): when a debt belongs to two or more people, choose "Custom split" (for example 60/40 on a mortgage). Debt cards show the split, and each person\'s summary on the People page now counts only their share.'
        ]
    },
    {
        version: '6.50.0 — 2026-10-28',
        items: [
            '<strong>Adjustable FIRE target</strong> (issue #361): on the Health page\'s FIRE card you can now change "Years of expenses" or "Withdrawal rate %" to match your own plan. The two stay in step, and your choice is remembered.',
            '<strong>Refinancing what-if</strong> (issue #320): in the Plan page\'s What-If Simulator, try a new APR on any one debt. You\'ll see how much interest and time a refinance or balance transfer would save, and your actual debts aren\'t changed.'
        ]
    },
    {
        version: '6.49.0 — 2026-10-28',
        items: [
            '<strong>Category budgets</strong> (issue #255): you can now give any spending category a monthly budget, under Liabilities → Expenses → Category Budgets. Reports → Variance then shows Budget vs. Actual and highlights categories that are over budget. A category left on "Derived" keeps using your scheduled bills and recurring items as its budget.'
        ]
    },
    {
        version: '6.48.0 — 2026-10-27',
        items: [
            '<strong>Ledger: $0 amount setting</strong> (issue #412) — a new Settings → Advanced option, "$0 ledger amounts" (Allow / Warn / Block, default Allow), controls whether $0 can be saved in the Ledger override modal and on recurring templates. $0 entries are handy for tracking transactions that happen on a credit card or elsewhere without moving a balance. A blank amount field is now always rejected instead of silently saving $0.'
        ]
    },
    {
        version: '6.47.0 — 2026-10-27',
        items: [
            '<strong>Accessibility: clearer screen-reader labels</strong> (issue #331) — buttons like Edit, Delete, Pause and Save now say which item they act on ("Edit Visa card"), toggle chips announce whether they\'re on, and Ledger/Plan sort headers are keyboard-operable and announce their sort direction.'
        ]
    },
    {
        version: '6.46.0 — 2026-10-27',
        items: [
            '<strong>Home Purchase plan syncs to the server</strong> (issue #405) — on the optional self-hosted PostgreSQL backend, your Home Purchase plan is now saved server-side like everything else, so it follows you across devices and browsers.'
        ]
    },
    {
        version: '6.45.0 — 2026-10-27',
        items: [
            '<strong>Reports: custom date range</strong> (issue #329) — Spending Analysis and Budget Variance gain a Range selector (Single Month / Quarter / Half Year / Year), comparing the selected period against the equivalent period before it.'
        ]
    },
    {
        version: '6.44.0 — 2026-10-27',
        items: [
            '<strong>Export charts as PNG</strong> (issue #271) — a new "Export Charts as PNG" button in Backup &amp; Restore saves every chart currently on screen as an image.'
        ]
    },
    {
        version: '6.43.0 — 2026-10-27',
        items: [
            '<strong>Recurring: pause with auto-resume</strong> (issue #299) — pausing a recurring item now lets you pick an optional "Resume on" date, so it switches itself back on and your forecasts stay accurate.'
        ]
    },
    {
        version: '6.42.0 — 2026-10-27',
        items: [
            '<strong>Savings: savings rate summary</strong> (issue #303) — a new panel at the top of the Savings page shows your savings rate at a glance.'
        ]
    },
    {
        version: '6.41.0 — 2026-10-26',
        items: [
            '<strong>Accounts: transfer tracking between accounts</strong> (issue #248) — move money between two of your own accounts with a proper zero-sum transfer record instead of unexplained outflows/inflows. Reachable via a "⇄ Transfer" action on any Accounts card or the Ledger toolbar.'
        ]
    },
    {
        version: '6.40.0 — 2026-10-26',
        items: [
            '<strong>Reconciliation: partial/in-progress state</strong> (issue #343) — closing the Reconcile modal mid-review now offers Save Progress / Discard / Keep Editing instead of silently losing your work.'
        ]
    },
    {
        version: '6.39.0 — 2026-10-26',
        items: [
            '<strong>Retirement: multi-scenario projections</strong> (issue #264) — the projection panel now shows conservative/moderate/aggressive bands instead of a single projected value.'
        ]
    },
    {
        version: '6.38.0 — 2026-10-25',
        items: [
            '<strong>Performance improvements</strong> (issue #278) — several less-visited pages (Retirement, Reconciliation, Plan Calendar, and most Reports sub-tabs) now load their code on first visit instead of at startup, speeding up initial load.'
        ]
    },
    {
        version: '6.37.0 — 2026-10-25',
        items: [
            '<strong>Income: gross vs. net modeling</strong> (issue #251) — income sources gain an optional tax withholding percentage, and cash-flow figures across Health, Reports, and the Plan page now reflect take-home pay.'
        ]
    },
    {
        version: '6.36.0 — 2026-10-25',
        items: [
            '<strong>Home purchase planning</strong> (issue #249) — a new Home Purchase sub-tab under Savings adds a down payment goal tracker, mortgage affordability calculator, PMI threshold tracker, and a "debts to clear before qualifying" panel.'
        ]
    },
    {
        version: '6.35.0 — 2026-10-25',
        items: [
            '<strong>Plan: visual payoff Gantt chart</strong> (issue #314) — the Plan page\'s Chart View tab adds a "Debt Elimination Timeline" chart showing each debt\'s payoff span at a glance.'
        ]
    },
    {
        version: '6.34.0 — 2026-10-25',
        items: [
            '<strong>Accounts: balance breakdown drill-down</strong> (issue #257) — click "See breakdown" on any account\'s projected balance to see exactly which transactions make it up, with a running balance after each one.'
        ]
    },
    {
        version: '6.33.0 — 2026-10-23',
        items: [
            '<strong>Health: per-card credit utilization breakdown</strong> (issue #281) — see which individual credit card is driving your utilization number, not just the total.',
            '<strong>Reports: Spending → Ledger cross-navigation</strong> (issue #315) — jump straight from a spending category to its transactions in the Ledger.',
            '<strong>Settings: tabbed layout</strong> (issue #322) — reorganized into Appearance, Data & Storage, Notifications, and Advanced tabs so it\'s easier to find what you need.'
        ]
    },
    {
        version: '6.32.0 — 2026-10-23',
        items: [
            '<strong>Health: multi-model DTI view</strong> (issue #253) — the Debt-to-Income card now shows Mortgage Front-End and Back-End ratios alongside the existing Consumer DTI, with an editable "Est. monthly housing cost" field.',
            '<strong>Health: customizable budget category thresholds</strong> (issue #250) — a gear button on the Budget Allocation card opens a modal to set your own healthy/warning % thresholds per category, with a one-click reset to defaults.'
        ]
    },
    {
        version: '6.31.0 — 2026-10-22',
        items: [
            '<strong>Year-over-year spending comparison</strong> (issue #332) — the Spending Analysis report adds a "Compare:" toggle to switch each category\'s change badge between "vs. last month" and "vs. same month last year".',
            '<strong>Income Trend chart</strong> (issue #262) — the Income page adds a stacked bar chart of Regular Income vs. Bonuses over a trailing 12/24-month range, with an optional year-over-year overlay line.',
            '<strong>Net worth trajectory projection</strong> (issue #335) — the Net Worth report\'s trend chart now extends forward 1/3/5 years as a dashed projection, with year-end milestone cards below the chart.'
        ]
    },
    {
        version: '6.30.0 — 2026-10-22',
        items: [
            '<strong>Retirement: monthly income in retirement</strong> (issue #345) — the Retirement page\'s projection panel now shows an estimated monthly income in retirement, based on a configurable 2%–8% safe withdrawal rate slider.'
        ]
    },
    {
        version: '6.29.0 — 2026-10-22',
        items: [
            '<strong>JSON import error surface</strong> (issue #291) — importing a backup now reports exactly what happened to every record (coerced fields, dropped records) in a collapsible list, instead of a generic success/failure message.',
            '<strong>Modal focus-trap coverage</strong> (issue #310) — confirmed and extended Tab-trap/focus-restore test coverage across the Ledger Export, Ledger Mark-All-Cleared, and Reports Calendar day-detail modals.'
        ]
    },
    {
        version: '6.28.0 — 2026-10-22',
        items: [
            '<strong>Health "Top recommendations" panel</strong> (issue #254) — the Health page now surfaces up to 3 ranked, actionable recommendations drawn from your DTI, savings rate, emergency fund, payoff timeline, cash flow, and credit utilization.',
            '<strong>Liabilities "Group by" (Person / Institution)</strong> (issue #288) — group the Debts list by linked person or by institution (derived from the debt name), each with a count/total header.'
        ]
    },
    {
        version: '6.27.0 — 2026-10-22',
        items: [
            '<strong>Debt payoff celebration flow</strong> (issue #294) — paying off a debt now opens a congratulations modal with Archive Debt / Keep Active options, instead of a plain Archive button.',
            '<strong>Upcoming-due urgency badge on recurring cards</strong> (issue #382) — recurring template cards show a red/yellow badge when the next occurrence is due within 3 or 7 days.',
            '<strong>Health page stale-plan nudge</strong> (issue #383) — a banner appears on the Health page when you haven\'t updated any debt or income record in 30+ days.'
        ]
    },
    {
        version: '6.26.0 — 2026-10-20',
        items: [
            '<strong>Sinking fund priority ordering + completion flow</strong> (issues #304, #308) — sinking funds can now be ordered, and a fully funded fund shows a "Complete this goal" button (Archive / Delete / Keep Active).',
            '<strong>Empty state CTAs across pages</strong> (issue #276) — Debts, Accounts, Income, Health, and Ledger now show a styled empty state with a call-to-action button when there\'s nothing to show yet.',
            '<strong>Recurring actual-amount override + Ledger cross-navigation</strong> (issues #293, #285) — "Mark as paid" lets you enter the actual amount paid; Ledger rows gain a ↗ button that jumps to the matching source page.',
            '<strong>Minimum payment trap warning + bulk debt actions</strong> (issues #259, #282) — a warning badge appears when a debt would take 36+ months to pay off at the minimum; debt cards gain multi-select Archive/Export/Delete actions.'
        ]
    },
    {
        version: '6.25.0 — 2026-10-19',
        items: [
            '<strong>Bonus Advisor discoverability + next payment due date</strong> (issues #267, #277) — the command palette and Health page surplus section now surface the Bonus Advisor; debts gain an optional "Next Payment Due" date field.',
            '<strong>Category autocomplete + Strategy plan stale warning</strong> (issues #298, #325) — Recurring/Expenses category fields are now autocomplete inputs; the Plan page warns when your debt data has changed since the last calculation.',
            '<strong>Ledger filter persistence</strong> (issue #338) — Ledger account/date-range/cleared/page-size filters are now remembered across visits.'
        ]
    },
    {
        version: '6.24.0 — 2026-10-19',
        items: [
            '<strong>S-01 — Emergency fund auto-sync</strong> (issue #313) — Emergency fund records can now link to an account and automatically reflect the account\'s projected balance. Enable "Auto-sync balance from linked account" on any emergency fund. The current-amount field disables when auto-sync is on, and the card shows a ⟳ synced indicator. The manual + Contribute button is hidden when auto-sync is active.',
            '<strong>U-01 — What\'s New notification</strong> (issue #289) — A notification dot on the account menu button now appears after each version upgrade. Clicking "What\'s New" in the account menu opens this panel showing recent changes. The dot is cleared when you dismiss the panel. New installs skip the notification.'
        ]
    },
    {
        version: '6.23.0 — 2026-10-19',
        items: [
            '<strong>L-02 — Ledger bulk clear/unclear</strong> (issue #266) — Select one or more ledger rows via checkboxes and use the Bulk Actions bar to mark them cleared or unclear in one click.',
            '<strong>P-01 — Per-person financial summary card</strong> (issue #284) — People page cards now show Annual Income, Total Debt, Monthly Net, and Credit Utilization KPI tiles with color-coded health badges.'
        ]
    }
];

export function buildWhatsNewHtml() {
    return `<div class="wn-version">v${escapeHtml(APP_VERSION)}</div>` + WHATS_NEW_ENTRIES.map(entry => `
        <div class="wn-section">
            <h4 class="wn-version-heading">${escapeHtml(entry.version)}</h4>
            <ul class="wn-list">
                ${entry.items.map(item => `<li>${item}</li>`).join('')}
            </ul>
        </div>`).join('');
}
