# 401(k) loans and account ownership: design

Status: draft for approval. Nothing is built.

## Intent

The owner wants to record a 401(k) loan: money borrowed from their own 401(k), with an interest rate and equal repayments taken from each paycheck of the income stream that funds the plan. When there is a surplus or a bonus, the loan should be weighed against the other debts. To make that coherent, accounts (not only debts and incomes) must belong to people, and a 401(k) must be tied to the income source it is funded from, so the chain **person, income, 401(k) account, loan** is fully connected and checkable.

## Goals

1. Every account has an owner (one or more people, by account type; see Ownership rules).
2. A 401(k) account links to one income source (the employer plan). Its owner and that income's person must match.
3. A 401(k) loan is a debt, linked to its 401(k) account and to the income it is repaid from. The payment is a level (equal) amount per paycheck.
4. The loan competes with other debts for surplus and bonus money, ranked by **effective cost** by default, with a setting to rank by **stated rate**.
5. The People page, imports, backups, the audit log and deletion handle the new links like the existing person links.

## Non-goals

- No plan-rule engine (IRS 50% / $50,000 limit, 5-year term cap, vesting). The app may show a plain informational note, never block entry.
- No loan default or "left the job" modelling in v1 (noted as a follow-up).
- No separate deduction record for other paycheck deductions (health premiums and so on).
- No change to how income is modelled: still gross, with withholding applied for net.

## Anti-goals

- Never guess an owner for existing data. Existing accounts stay unassigned until the user chooses.
- Never present the loan's stated rate as its true cost without saying so.
- A rejected or inconsistent link (owner mismatch) must never silently corrupt data; it is a validation message.

## Constraints (from the codebase)

- Debts are the unit the payoff engine, People page, audit log, import and notifications already understand. The engine (`src/debtCalculator.js`) branches on `debtType === 'fixedAmount'` and treats everything else as interest-bearing; `sanitizeDebt` currently coerces any other type to `creditCard`.
- A new persisted field needs: a sanitizer entry, a migration, and a `columns` entry in the route, or the server silently drops it (`fieldParity.test.js`). A validity rule goes in an exported `isValidX()` used by both `sanitizeParsedState` and the route.
- Every person reference is remapped on import (`remapFk` in `importCore.js`); `deletePerson` must reassign or drop.
- Pure shared modules must not import DOM or network modules. Income and amounts are effective-dated: use `getAmountOn`, `getIncomePaydaysInMonth`, `getNextIncomePayDates`, never read income `.amount` directly.
- All user-visible strings go through `t()` with keys in `en.js`, `es.js`, `pl.js`; new controls need accessible names; the version, CHANGELOG, `WHATS_NEW_ENTRIES` (minor bump) and `sw.js` rules apply.

## Approaches considered

- **A. New record type** (own table, route, page). Cleanest separation, but every shared feature (import, backup, People totals, undo, audit, search, calculators) would be rebuilt. Rejected.
- **B. A new kind of debt (chosen).** `debtType: 'retirementLoan'` plus `retirementAccountId` and `incomeId`. Reuses the engine, People page, import, audit and notifications. Cost: a few nullable columns and a conditional section in the debt form.
- **C. A debt plus a generic paycheck-deduction record.** Most flexible, but adds a concept nothing else needs yet. Rejected.

The owner chose **B**.

## Design

### 1. Account ownership

New account field `personIds` (integer array, default empty) and `ownershipSplit` (same shape and sanitizer as debts: `null` means an equal share). Empty `personIds` means "unassigned".

Ownership rules by type (general US practice; these are the owner's rules, and the app enforces them in the form and the sanitizer):

| Account | Owners |
|---|---|
| Retirement: 401k, Traditional IRA, Roth IRA, HSA, Pension | exactly one person (individual by law; a spouse is a beneficiary, not an owner) |
| Checking, Savings, Cash, Investment, Credit Card, Loan, Other | one or more; two or more use the split control, equal by default |

Existing accounts migrate with empty `personIds`. A retirement account with no owner shows a gentle prompt on the account card; nothing blocks. The sanitizer drops all but the first person if a retirement account arrives with several (import warning, `coerced`), and clears a split for a single owner.

Consumers: `people.js` attributes account balances by share (as it does for debts); `deletePerson` removes the person from accounts and renormalizes, or moves the share to the replacement person; the importer remaps `personIds`; the audit log records the new columns; the account form and inline editor reuse the Ownership control from `debtOwnership.js`.

### 2. 401(k) tied to an income

New account field `incomeId` (nullable integer, foreign key to incomes, `ON DELETE SET NULL`), meaningful only for the `401k` subtype and ignored (cleared) otherwise. Validity (`isValidAccount`-style rule, shared with the route): when both an owner and an income are set, the income's `personId` must equal the account's owner; otherwise the save is rejected with a plain message (and the import records a warning and clears the link). The account form shows an "Employer plan income" select, filtered to incomes of the owner. Deleting an income clears the link (and a loan's `incomeId`, see below).

### 3. The loan (a debt)

`debtType: 'retirementLoan'`, plus:

- `retirementAccountId`: the 401(k) it is borrowed from (foreign key to accounts, required for this type).
- `incomeId`: the income the repayments are taken from (foreign key to incomes, required; defaults to the account's income, and must belong to the same person as the account).
- Existing fields reused: `originalBalance` and `accountBalance` (principal), `interestRate`, `debtStartDate`, `personIds` (forced to exactly the account owner).
- New: `loanPayments` (integer, the number of paychecks in the term) and `paycheckPayment` (the level installment per paycheck, computed from principal, rate, term and the income's payday frequency; stored so a hand edit is possible, recomputed when the user changes the inputs).

**Payment maths (my call: level amortization).** Per-period rate is the annual rate divided by the income's paychecks per year (weekly 52, biweekly 26, twice monthly 24, monthly 12). Installment is the standard annuity payment over `loanPayments` periods. A 0% loan divides principal equally. The pure function lives in a new import-free module (for example `src/retirementLoan.js`) with unit and mutation-scoped tests.

**Engine fit (my call).** The engine is monthly. The loan's monthly minimum is `paycheckPayment * paychecks per year / 12`. The Ledger, calendar and notifications use the real paydays from `getIncomePaydaysInMonth` (a biweekly month with three paydays shows three deductions). The loan behaves as an interest-bearing debt in the engine: it can receive surplus, stimulus and bonus money and ends when its balance reaches zero. `sanitizeDebt` accepts the new type; every place that treats "not fixedAmount" as interest-bearing keeps working, and the places that special-case credit cards (promo APR, credit utilization, credit limit, break-even) explicitly exclude the new type.

### 4. Competing with other debts

Setting `RETIREMENT_LOAN_RANKING` (in `SETTINGS_EXPORT_SCHEMA`), values `effective` (default) or `stated`, on the Settings page that owns debt and strategy options (control with a `change` handler, locale keys in all three languages).

- `effective`: for ranking only, the loan's cost is the linked account's `rateOfReturn` (the growth given up while the money is out). The strategy ordering and the Bonus Advisor use this rate; displayed interest and payoff schedules still use the stated rate, since the interest is real cash flow. Where `rateOfReturn` is blank or zero, the ranking falls back to the stated rate and says so.
- `stated`: the loan ranks by its interest rate like any debt.
- Wherever the loan appears in a ranking, a short label states which mode is in effect and why ("interest paid returns to your own 401(k)").

The avalanche order and the Bonus Advisor candidate list take a ranking-rate accessor instead of reading `interestRate` directly (one function, `getRankingRate(debt, accounts, mode)`, pure and tested).

### 5. UI

- Debt form: choosing "401(k) loan" shows account, income, amount, rate, term and a computed per-paycheck payment with the first and last payoff dates; hides credit limit, promo and due-day controls.
- Account form: owner(s), and for 401(k) the employer plan income.
- Debt card: shows the owner, the per-paycheck amount and the remaining paychecks.
- No new page and no new route; nothing joins the router table. New labels use `t()` with all three locales; the changelog and a minor version bump and `WHATS_NEW_ENTRIES` entry apply.

### 6. Data and server

One migration (idempotent, higher than the newest): `accounts.person_ids integer[]`, `accounts.ownership_split jsonb`, `accounts.income_id integer references incomes`, `debts.retirement_account_id integer references accounts`, `debts.income_id integer references incomes`, `debts.loan_payments integer`, `debts.paycheck_payment numeric`, with indexes on the new foreign keys. Route `columns`, `foreignKeys` / `foreignKeyArrays`, `RESOURCE_PARENTS` entries, import `remapFk` entries and the audit log's column labels are updated. Tests cover each list.

### 7. Testing

Unit tests for the payment maths (0%, high rate, each frequency, rounding), the ranking function, the ownership rules and the sanitizers; server tests for the route, the foreign keys, the owner-mismatch rejection and migration idempotence; Playwright tests for entering a loan, the 401(k) to income link, the owner rules in the account form, the People page totals, deleting a person and an income, and the strategy ordering in both ranking modes. Positive and negative cases for each.

## Left to the builder

Exact copy, field order in the forms, the visual treatment of the "unassigned" prompt, the rounding rule for the last installment, and whether the ranking-mode setting sits on an existing or a new Settings page.

## Decisions from the owner and the reviewer pass

**Owner decisions**
1. **Pay is entered in full; the loan deducts explicitly.** The repayment is a post-tax payroll deduction. The income keeps its true take-home amount, and the loan is a separate debt payment on each payday, in the Ledger, calendar and cash flow like any other debt payment. When the loan ends (including an early payoff) nothing about the income needs editing. Someone who has already lowered the income to account for the repayment is prompted when entering the loan to raise it by the installment from the loan's start date, using the existing effective-dated amounts so history stays correct. The income card carries a short note: "if the pay entered here already excludes the loan repayment, don't also add it here".
2. **Net worth and debt totals.** The 401(k) balance entered is the plan's statement balance, which excludes the loan. The loan is **excluded from net worth and from total debt** (an asset and a liability that cancel). It is **included** in monthly debt payments, the debt-free date, the strategy ranking and the Bonus Advisor.

**Builder-check answers (owner can overrule)**
- Supported pay frequencies are weekly, biweekly, twice monthly and monthly (as `sanitizeIncome` allows); the loan works with those four. If the income's frequency changes, or it ends before the loan is paid off, the loan shows a warning and the installment is not recomputed silently.
- Deleting or retyping a 401(k) that has a loan is blocked with a message; changing its owner carries the change to the loan. Account deletes stay not undoable.
- Import: a loan whose account or income cannot be resolved is imported as a plain debt with a warning (`coerced`), never dropped.
- People page: an "Unassigned" bucket shows accounts with no owner, so totals reconcile with Net Worth.
- Effective cost is `max(0, account rateOfReturn)`, annual and nominal. Snowball, target-date back-calculation and stimulus use the stated rate; only the avalanche order and the Bonus Advisor use the ranking rate. Plan fingerprints include the new loan fields.

## Corrections found while planning (2026-11-29)

- **The 401(k) to income link lives on the income, not the account.** Incomes already reference accounts (`account_id`), so a second reference from accounts back to incomes would be circular, and `deletionLayers` (`resourceDeletion.js`) cannot order a cycle. The link is `incomes.retirementAccountId` (nullable, foreign key to accounts, `ON DELETE SET NULL`), set on the employer-plan income. The account form still shows an "Employer plan income" select; it writes the chosen income's `retirementAccountId` (and clears it on the previous one). One income links to at most one account; an account may be linked from several incomes (a second job's plan is its own account). Everything else in section 2 (owner match, validation, import warning) is unchanged, with the roles reversed.
- **Import order.** Persons are created after accounts today, and debts before incomes. Account `personIds` need persons first, and a loan's `incomeId` needs incomes first. The import creates persons, then accounts, and moves incomes ahead of debts in `CRUD_RESOURCES`; `remapFk` gains the new references.

## Open items

Early payoff by lump sum is allowed (a normal debt can receive extra money). There is no default term: the user must enter it.
