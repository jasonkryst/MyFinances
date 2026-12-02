# 401(k) Loans and Account Ownership Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give every account an owner, tie a 401(k) to its employer-plan income, and add a 401(k) loan (a new kind of debt repaid per paycheck) that competes with other debts for surplus and bonus money.

**Architecture:** Two pull requests. PR 1 adds account ownership and the 401(k)-income link. PR 2 adds the loan as `debtType: 'retirementLoan'`, reusing the debt engine, People page, import and audit log. Both follow the repo's sanitizer, migration, route `columns`, import remap and i18n rules.

**Tech Stack:** Vanilla ES modules, Node/Express and Postgres (node-pg-migrate), Jest (`tests/unit`), node:test (`server/test`), Playwright/pytest (`tests/features`, `tests/ui`), Stryker.

**Spec:** `docs/superpowers/specs/2026-11-29-401k-loans-and-account-ownership-design.md` (read its "Corrections found while planning" section; it overrides the body where they differ).

## Global Constraints

- A new persisted field needs a sanitizer entry, a migration and a `columns` entry in `server/src/routes/*.js` (`fieldParity.test.js`). Validity rules go in exported `isValidX()` functions used by both `sanitizeParsedState` and the route via `validatedSanitizer` (`server/src/validity.js`).
- A new migration's number must be higher than the newest on `main` at merge time (`check-migration-order.sh`); idempotent (`IF NOT EXISTS`); a `MIGRATION SAFETY NOTE`; `pgm.sql()` only.
- Pure shared modules (`sanitizers.js`, `importCore.js`, the new `retirementLoan.js`) import no DOM, network, `ui.js`, `postgresSync.js`, `settings.js` or `storage.js`.
- Never read income `.amount` directly (`getAmountOn`); paydays only via `getIncomePaydaysInMonth` / `getNextIncomePayDates`; current rates via `getDebtRateOn`. Never convert an export in `ui.js`, `postgresSync.js` or `people.js` to an arrow-function `const`.
- Every person reference is remapped on import (`remapFk`). Account deletes are not undoable.
- Strings through `t()` with keys in `en.js`, `es.js`, `pl.js` (real translations), plus a `TRANSLATED_PAGES` entry where a page or modal is new; accessible names start with visible text; new text colours measured with `tests/ui/contrast_utils.py`; no `prompt()`/`confirm()`/`alert()`.
- No new `wait_for_timeout`; new `tests/features` or `tests/ui` files join a shard in `.github/workflows/ci.yml`; Playwright rules in `CLAUDE.md` apply. A new setting must be in `SETTINGS_EXPORT_SCHEMA`.
- Versioning: `APP_VERSION` (`src/utils.js`), a matching CHANGELOG entry and `sw.js` `CACHE_NAME`; a minor bump also needs a `WHATS_NEW_ENTRIES` entry (`src/ui.js`). A new statically imported `src/*.js` goes in `sw.js` `PRECACHE_URLS`; the first-paint module budget (`tests/unit/firstPaintModules.test.js`) must still pass.
- Ownership rules (spec): Retirement accounts (401k, Traditional IRA, Roth IRA, HSA, Pension) have exactly one owner; every other type has one or more (split control, equal by default). Existing data is never guessed: empty `personIds` means unassigned.
- Pay frequencies supported: weekly 52, biweekly 26, twice monthly 24, monthly 12 paychecks a year. Effective cost = `max(0, account rateOfReturn)`, annual nominal. The loan is excluded from net worth and total debt, included in monthly debt payments, the debt-free date, ranking and the Bonus Advisor.

## Review Focus

1. A retirement account arriving (import, API) with several owners: expected one kept, a `coerced` warning, never a 400 that loses the backup. (Task 2)
2. An income linked to a 401(k) owned by a different person: save rejected with a plain message; on import the link is cleared with a warning. (Tasks 2, 3)
3. Deleting a person who owns accounts or a loan: reassigned or removed from shares, no dangling ids. (Task 4)
4. Biweekly months with three paydays: the loan shows three deductions, while the monthly engine minimum is the annualized average. (Tasks 6, 8)
5. A 0% loan, a one-paycheck term, and a term that outlives the income's end date: exact payments, final installment rounding, and a warning rather than a silent change. (Tasks 6, 8)

---

# PR 1: Account ownership and the 401(k)-income link (minor bump, e.g. 8.11.0)

Branch `feat/account-ownership-401k-income` from latest `main`.

### Task 1: Migration and routes for account owners and the income link

**Files:**
- Create: `server/migrations/<next>_add-account-owners-and-income-retirement-link.js`
- Modify: `server/src/routes/accounts.js` (columns `personIds: 'person_ids'`, `ownershipSplit: 'ownership_split'`, `foreignKeyArrays: { personIds: 'persons' }`), `server/src/routes/incomes.js` (column `retirementAccountId: 'retirement_account_id'`, `foreignKeys` add `retirementAccountId: 'accounts'`), `server/src/audit.js` (column labels), `src/resourceDeletion.js` (`RESOURCE_PARENTS['/api/accounts'] = ['/api/persons']`)
- Test: `server/test/accountOwners.test.js`, existing `fieldParity.test.js`, `resourceDeletion` tests

**Interfaces:**
- Produces: accounts carry `personIds: number[]` and `ownershipSplit: object|null`; incomes carry `retirementAccountId: number|null`.

- [ ] Write failing server tests: create an account with `personIds:[p1]` round-trips; `personIds` naming another user's person is rejected 400; an income with `retirementAccountId` of another user's account is rejected 400; deleting an account sets `incomes.retirement_account_id` to null; deleting a person removes nothing else.
- [ ] Run them (`cd server && npm test -- test/accountOwners.test.js`); expect FAIL.
- [ ] Migration: `person_ids integer[] NOT NULL DEFAULT '{}'`, `ownership_split jsonb`, `retirement_account_id integer REFERENCES accounts(id) ON DELETE SET NULL`, index on `incomes(retirement_account_id)`, GIN or plain index on `accounts(person_ids)` as the debts migration does. `down()` drops the columns with a safety note.
- [ ] Wire the route entries listed above; run the whole server suite serially; expect PASS.
- [ ] Commit.

### Task 2: Sanitizers and validity for owners and the link

**Files:**
- Modify: `src/sanitizers.js` (`sanitizeAccount`, `sanitizeIncome`, new exports below), `server/src/validity.js` / route `validatedSanitizer` wiring
- Test: `tests/unit/sanitizers.test.js`, `tests/unit/accountOwnership.test.js` (new), server `accountOwners.test.js`

**Interfaces:**
- Produces: `isSingleOwnerAccount(account): boolean` (true when `type === 'Retirement'`), `sanitizeAccount` now returns `personIds`, `ownershipSplit` (reusing `sanitizeOwnershipSplit`; for single-owner accounts keeps only the first id, split `null`); `sanitizeIncome` returns `retirementAccountId` (integer or null); `isValidIncomeAccountLink(income, accounts): boolean` (true when no link, or the linked account is a `401k` Retirement account and either has no owner or its owner equals `income.personId`).

- [ ] Tests (named, with assertions): `retirement account keeps first of two owners and reports coerced`; `non-retirement account keeps all owners and an equal split is null`; `account personIds ignores non-integers`; `income link to a non-401k account is rejected`; `income link with matching owner is valid`; `income link with a different owner is invalid`; `unassigned account never invalidates a link`.
- [ ] Run; FAIL. Implement; PASS. Server route rejects an invalid link with 400 and a plain message.
- [ ] Commit.

### Task 3: Import and backup remap

**Files:**
- Modify: `src/importCore.js` (`replaceAll` and the merge path: create persons, then accounts; remap account `personIds`/`ownershipSplit`; remap `incomes.retirementAccountId` through the account id map; clear an invalid or unresolvable link with a warning), `src/sanitizers.js` (`remapAccountPersonRefs(account, personIdMap)`), `src/mergeDedupe.js` / `server/src/importStore.js` if they key on person or account ids
- Test: `tests/unit/importCore.test.js`, `server/test/import.test.js`

**Interfaces:**
- Consumes: Task 2's sanitizers. Produces: `remapAccountPersonRefs` (same behaviour as `remapDebtPersonRefs`).

- [ ] Tests: replace import restores owners and the 401(k)-income link with new ids; merge import maps owners onto existing persons; a link to a missing account is cleared with a warning and the income still imports; accounts created after persons (order test); a backup without the new fields imports unchanged (negative/compat).
- [ ] Run; FAIL. Implement; run the import and server suites; PASS. Commit.

### Task 4: People page and person deletion

**Files:**
- Modify: `src/people.js` (attribute account balances by share, add an "Unassigned" bucket, `deletePerson` drops or reassigns the person on accounts and renormalizes splits), `src/debtOwnership.js` (generalize the share helpers to accept an account, without changing debt behaviour)
- Test: `tests/unit/debtOwnership.test.js` (extend), `tests/unit/accountOwnership.test.js`, `tests/features/test_people_accounts.py` (new; add to a shard)

- [ ] Tests: balances split 50/50 for a joint account and 100% for a retirement account; unassigned accounts total in "Unassigned" and per-person plus unassigned equals the account total; deleting a person with a shared account moves their share to the replacement or renormalizes; deleting the sole owner of a retirement account leaves it unassigned.
- [ ] Run; FAIL. Implement; PASS. Commit.

### Task 5: Account form, card prompt and i18n

**Files:**
- Modify: `src/accounts.js` (owner control in the add form and inline editor reusing the Ownership control; one-owner select for Retirement; "Employer plan income" select for the 401k subtype listing the owner's incomes, writing `retirementAccountId` on the income through `pgPatch`; gentle "Choose an owner" prompt on an unassigned retirement account card), `index.html` if the add form is static, `src/locales/en.js`, `es.js`, `pl.js` (new `accounts.owner*` keys), `TRANSLATED_PAGES` untouched (no new page)
- Test: `tests/features/test_account_ownership.py` (new; add to a shard), `tests/ui/test_a11y_account_owner.py` if the a11y suite lists forms

- [ ] Tests: retirement type shows a single-owner select and hides the split; checking account shows the multi-owner control; 401k shows the income select filtered to the owner's incomes; choosing an income persists across reload (`wait_for_api`); selecting an owner mismatching the linked income shows the message; unassigned retirement account shows the prompt, assigned does not; controls have accessible names beginning with their visible text.
- [ ] Run; FAIL. Implement; PASS; run the i18n render guards and phone-width touch-target test. Commit.

### Task 6: PR 1 docs, version and PR

**Files:** `CHANGELOG.md`, `src/utils.js` (minor), `sw.js`, `WHATS_NEW_ENTRIES` in `src/ui.js`, `docs/architecture/features.md`, `docs/architecture/storage.md` (new fields), `README.md` if it lists account fields, CHANGELOG/features cross-references.

- [ ] Update docs and version; run `test_versioning.py`, `test_pwa.py`, `test_whats_new.py`, `test_community_files.py`, `check-migration-order.sh origin/main`, Jest, the server suite and the affected Playwright files on an isolated stack (`-p`, with `API_RATE_LIMIT_PER_MINUTE=1000000`).
- [ ] Open a draft PR (`Closes` its issue), wait for green CI, mark ready.

---

# PR 2: The 401(k) loan (minor bump)

Branch `feat/retirement-loan` from `main` after PR 1 merges.

### Task 7: Pure loan maths

**Files:**
- Create: `src/retirementLoan.js` (import-free), `tests/unit/retirementLoan.test.js`; modify `tools/strykerScope.mjs` (`MUTATE_SCOPE` by function name) and `sw.js` `PRECACHE_URLS` if it is imported statically from an always-loaded module (prefer a lazy path: it is imported only from debt-form and engine code reached after boot)

**Interfaces (produces):**
- `paychecksPerYear(frequency: 'weekly'|'biweekly'|'bi-weekly'|'twice_monthly'|'monthly'): number` (52, 26, 26, 24, 12; throws or returns 0 for anything else)
- `computeInstallment(principal: number, annualRatePct: number, periods: number, perYear: number): number` (level annuity, rounded to cents; 0% divides principal equally)
- `monthlyEquivalent(installment: number, perYear: number): number` (`installment * perYear / 12`)
- `buildLoanSchedule(principal, annualRatePct, periods, perYear): Array<{ n: number, payment: number, interest: number, principal: number, balance: number }>` (last row absorbs rounding so the balance ends at exactly 0)
- `getRankingRate(debt, accounts, mode: 'effective'|'stated'): number`

- [ ] Tests with the spec's values: `computeInstallment(10000, 8, 130, 26)` is within a cent of the annuity formula; `computeInstallment(1200, 0, 12, 12) === 100`; one-period term pays principal plus one period of interest; schedule balance ends at 0 and payments sum to principal plus interest; `paychecksPerYear('quarterly')` is rejected; `getRankingRate` returns `max(0, account.rateOfReturn)` in `effective`, the stated rate in `stated`, falls back to stated when the account is missing or `rateOfReturn` is 0, and clamps a negative return to 0; non-loan debts always return their `getDebtRateOn` rate.
- [ ] Run; FAIL. Implement; PASS. Add the functions to `MUTATE_SCOPE`; leave floors to be set from a CI `mutation-report-pr` artifact in a follow-up commit.
- [ ] Commit.

### Task 8: Debt schema, route and import for `retirementLoan`

**Files:**
- Create: `server/migrations/<next>_add-retirement-loan-to-debts.js` (`retirement_account_id integer REFERENCES accounts ON DELETE NO ACTION`, `income_id integer REFERENCES incomes ON DELETE SET NULL`, `loan_payments integer`, `paycheck_payment numeric`, indexes)
- Modify: `src/sanitizers.js` (`sanitizeDebt` accepts `debtType: 'retirementLoan'`, clears promo and credit limit for it, forces `personIds` to the linked account's owner when known), new `isValidRetirementLoan(debt, accounts, incomes): boolean` (account is a Retirement `401k`; income exists and its person equals the account owner; `loanPayments >= 1`; `paycheckPayment > 0`), `server/src/routes/debts.js` (columns, `foreignKeys` add `retirementAccountId: 'accounts'`, `incomeId: 'incomes'`), `src/resourceDeletion.js` (`'/api/debts': ['/api/accounts', '/api/incomes']`), `src/importCore.js` (move `incomes` ahead of `debts` in `CRUD_RESOURCES`; remap debt `incomeId` through the income id map and `retirementAccountId` through the account id map; an unresolvable account or income imports the record as a plain `creditCard` debt with a `coerced` warning), `server/src/audit.js`, `src/planFingerprint` consumer (include `debtType`, `paycheckPayment`, `loanPayments`)
- Test: `server/test/retirementLoan.test.js`, `tests/unit/sanitizers.test.js`, `tests/unit/importCore.test.js`

- [ ] Tests: a valid loan round-trips; owner mismatch between loan income and account owner is 400; account delete is blocked (409/400 with a plain message) while a loan references it; deleting the income nulls `income_id` and the loan is flagged by the sanitizer as needing an income; import maps both links; unresolvable links produce a plain debt plus a warning; an old backup (no new fields) imports unchanged; `sanitizeDebt` for `creditCard`/`fixedAmount` is byte-for-byte unchanged (regression).
- [ ] Run; FAIL. Implement; run server, import and unit suites; PASS. Commit.

### Task 9: Engine, ranking, setting and totals

**Files:**
- Modify: `src/debtCalculator.js` (`calculatePaymentPlan`: treat `retirementLoan` as interest-bearing with minimum `monthlyEquivalent(paycheckPayment, perYear)`, balance from `accountBalance`; avalanche ordering uses the ranking rate passed in, other strategies the stated rate; keep its promo helpers in step with `promoApr.js`), `src/strategy.js`, `src/bonusAdvisor.js` (candidate filter and ranking use `getRankingRate`; the label "interest paid returns to your own 401(k)" via `t()`), `src/settingsSchema.js` (`RETIREMENT_LOAN_RANKING`, values `effective`|`stated`, default `effective`), `src/settings.js` and the Settings page that holds debt options (control with `change` handler), net worth and Health/People totals (`netWorthCore.js`, `health.js`): exclude `retirementLoan` from net worth and total debt, include in monthly debt payments and debt-free date; places that special-case credit cards (promo, utilization, credit limit, break-even in `debtBreakEven.js`/`breakEven.js`) skip it; locales
- Test: `tests/unit/debtCalculator*.test.js`, `tests/unit/netWorth*.test.js`, `tests/unit/bonusAdvisor.test.js`, `tests/features/test_retirement_loan_strategy.py` (new; add to a shard)

- [ ] Tests: with a 22% card, a 6% loan and a 9% account return, effective mode puts the card first, and with a 4% card and a 9% return the loan goes first; `stated` mode orders by 6%; snowball ignores the ranking mode; the loan receives a bonus in the Bonus Advisor when it ranks first; net worth and total debt are unchanged by adding a loan, monthly debt payments and the debt-free date change; the loan never shows promo, utilization or break-even; setting change persists across reload; an invalid setting value is rejected by the server.
- [ ] Run; FAIL. Implement; PASS; run the debt-calculator mutation scope locally only for a sanity check. Commit.

### Task 10: Per-payday deductions in the Ledger, calendar and notifications

**Files:**
- Modify: the projection/occurrence builders that emit debt payments (`src/recurringOccurrences.js`, `src/ledgerStateCore.js`, `src/projectionCore.js` as they apply) so a `retirementLoan` yields one occurrence per payday of its `incomeId` (via `getIncomePaydaysInMonth`, honouring the income's first pay date, end date and weekend rule) for `paycheckPayment`, until `loanPayments` are used or the balance is 0; `src/notificationsCore.js` (no new notification type; reuse bill-due logic only if debts already notify, otherwise leave); `getRecurringOccurrenceLegs` mirrors the projection builder, so change both
- Test: `tests/unit/recurringOccurrences*.test.js`, `tests/features/test_retirement_loan_ledger.py` (new; add to a shard)

- [ ] Tests: biweekly income yields 3 deductions in a three-payday month and 2 otherwise; twice-monthly yields 2; an income ending mid-term stops the occurrences and the debt shows a warning; weekend rule never leaves the month; Cleared state on a loan row calls `syncRecurringPaidFromLedger`; forecast, Reports and Health agree on the same month (shared data shape check).
- [ ] Run; FAIL. Implement; PASS. Commit.

### Task 11: Debt form, card, income note, guards and i18n

**Files:**
- Modify: `src/debts.js` and `index.html` (a "401(k) loan" option in the debt type control that shows account, income, amount, rate, term in paychecks, computed per-paycheck payment, first and last payoff dates; hides credit limit, promo and due-day), the debt card (owner, per-paycheck amount, remaining paychecks), `src/income.js` (the note "if the pay entered here already excludes the loan repayment, don't also add it here", and the prompt on saving a loan to raise the income by the installment from the loan's start date using an effective-dated amount change), `src/accounts.js` (retype or owner-change handling: block retyping an account with a loan, carry an owner change to the loan; delete blocked message), locales `en/es/pl`, command palette and search `RECORD_TARGETS` if debts already appear there (loans appear as debts)
- Test: `tests/features/test_retirement_loan_form.py` (new; add to a shard), `tests/ui/test_phone_polish.py` extension for new controls

- [ ] Tests: entering a $10,000, 8%, 130-paycheck loan on a biweekly income shows the expected installment and dates; the loan appears on the People page under its owner; choosing an income of another person is blocked with the message; the income prompt raises the income through an effective-dated change and history stays correct; retyping or deleting the 401(k) while a loan exists is blocked; early payoff with a bonus ends the deductions; every new control has an accessible name and 44px touch targets on phones.
- [ ] Run; FAIL. Implement; PASS; run i18n render guards and the contrast helper for any new text colour. Commit.

### Task 12: PR 2 docs, version and PR

**Files:** `CHANGELOG.md`, `src/utils.js` (minor), `sw.js`, `WHATS_NEW_ENTRIES`, `docs/architecture/features.md` (a 401(k) loan entry and the ranking rule), `docs/architecture/storage.md`, `SECURITY.md` only if a new route exists (none), `tools/mutationFloors.json` after a CI mutation report.

- [ ] Docs, version, guard tests as in Task 6; open a draft PR with `Closes`; wait for green CI; mark ready.

---

## Self-review notes

- Spec coverage: ownership by type (Tasks 1 to 5), 401(k)-income link on the income (1 to 3, 5), loan debt fields (8), level payment maths (7), ranking with a setting (7, 9), exclusion from net worth and total debt (9), per-payday deductions (10), income prompt (11), import and People and deletion handling (3, 4, 8, 11), docs and versions (6, 12).
- Types: `paychecksPerYear`, `computeInstallment`, `monthlyEquivalent`, `getRankingRate`, `isSingleOwnerAccount`, `isValidIncomeAccountLink`, `isValidRetirementLoan`, `remapAccountPersonRefs` are each defined once and consumed by name.
- Risk to watch: moving `incomes` ahead of `debts` in `CRUD_RESOURCES` (Task 8) can disturb `debtIds`-dependent steps (`planHistory` remap, ledger id maps); the import tests must cover the ordering.
