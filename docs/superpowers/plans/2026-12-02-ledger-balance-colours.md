# Ledger Balance Colours Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In the Ledger, a row's running balance turns orange below the account's low balance threshold and red below 0, with a visible marker so colour is not the only signal.

**Architecture:** A pure `ledgerBalanceState(balance, threshold)` helper in the already-precached `src/ledgerStateCore.js` decides `'negative' | 'low' | 'ok'`. `src/ledger.js` builds an account-id → threshold map once per render and decorates the balance cell. Two CSS classes plus locale keys. No setting, migration or sanitizer change.

**Tech Stack:** Vanilla ES modules, Jest (`tests/unit`), Playwright/pytest (`tests/features`).

**Spec:** `docs/superpowers/specs/2026-12-02-ledger-balance-colours-design.md`

## Global Constraints

- No new setting, migration, sanitizer or `sw.js` entry (the helper goes in the already-precached `ledgerStateCore.js`, which is a pure module: no DOM, `ui.js`, `settings.js` or network imports).
- No inline styles, no CSS nesting; red text uses `var(--danger-text)`, never `var(--danger-color)`; no dimming with `opacity`.
- Every user-visible string goes through `t()` with keys in `en.js`, `es.js` and `pl.js` (real translations).
- Rule (verbatim from the spec): balance < 0 → `negative` (red wins); else threshold set and balance < threshold → `low`; else `ok`. No threshold means no orange. Equal to the threshold is `ok`; exactly 0 is `low` when a threshold is set.
- First-paint budget (1000 KB, `tests/unit/firstPaintModules.test.js`) must still pass.
- CHANGELOG line goes under the existing `## [8.11.0]` entry; no version bump.

## Review Focus

- Threshold stored as a string or `''`/`null`/`0` (the form stores `a.lowBalanceThreshold ?? ''`): `''`, `null`, `undefined`, non-numeric, and `0` all mean "no threshold" → never orange. A threshold of 0 is pointless and treated as unset.
- Balance of `-0.004` or float dust (`-1e-12`): must not render red; compare on cents (round to 2 decimals first).
- Row for a deleted or unknown account (`accountId` not in `app.accounts`, e.g. reconciliation/rollover rows): no threshold → only red can apply.
- Ledger filtered to one account vs all accounts: each row uses its own account's threshold, not the selected filter's.
- Dark mode and high contrast: orange and red text meet 4.5:1 on the cell background.

---

### Task 1: Pure helper `ledgerBalanceState`

**Files:**
- Modify: `src/ledgerStateCore.js` (add export)
- Test: `tests/unit/ledgerBalanceState.test.js` (create)

**Interfaces:**
- Produces: `export function ledgerBalanceState(balance: number, threshold: number|string|null|undefined): 'negative' | 'low' | 'ok'`

- [ ] **Step 1: Write the failing test** in `tests/unit/ledgerBalanceState.test.js` (import path like the neighbouring `ledgerCleared.test.js`). Cases: `(-0.01, 500)` → `negative`; `(-0.01, undefined)` → `negative`; `(-0.004, 500)` → `low` (rounds to -0.00, so not negative, still below 500); `(0, 500)` → `low`; `(0, undefined)` → `ok`; `(499.99, 500)` → `low`; `(500, 500)` → `ok`; `(499.99, '500')` → `low` (string threshold); `(50, '')`, `(50, null)`, `(50, 0)`, `(50, 'abc')` → `ok`; `(-1e-12, undefined)` → `ok`.
- [ ] **Step 2: Run** `npm run test:unit -- ledgerBalanceState` → FAIL (`ledgerBalanceState is not a function`).
- [ ] **Step 3: Implement** `ledgerBalanceState` in `src/ledgerStateCore.js`: round balance to cents (`Math.round(b * 100) / 100`), coerce threshold with `Number`, treat non-finite or `<= 0` as no threshold; then apply the rule above.
- [ ] **Step 4: Run** the same command → PASS. Also run `node --check src/ledgerStateCore.js`.
- [ ] **Step 5: Commit** `feat: ledgerBalanceState helper` (test + source).

### Task 2: Render the marker and colours in the Ledger

**Files:**
- Modify: `src/ledger.js` (balance cell at the `data-col="balance"` line ~571; build the threshold map before the row loop; import the helper)
- Modify: `styles.css` (after the `.ledger-overdue-badge` block ~line 9328, before the next rule; check the end-of-file merge seam is untouched)
- Modify: `src/locales/en.js`, `src/locales/es.js`, `src/locales/pl.js` (add next to `ledger.overdueBadge`)
- Test: `tests/features/test_ledger_balance_colours.py` (create)

**Interfaces:**
- Consumes: `ledgerBalanceState(balance, threshold)` from Task 1.
- Produces: balance cell gets class `ledger-balance--low` or `ledger-balance--negative` on the `<td>`, plus a `<span class="ledger-balance-flag">` containing the marker glyph and visible word. Locale keys: `ledger.balanceLow` ("Low"), `ledger.balanceNegative` ("Overdrawn"), `ledger.balanceLowAria` ("Low balance, below {threshold}"), `ledger.balanceNegativeAria` ("Overdrawn, balance is below zero"). ES and PL are real translations.

- [ ] **Step 1: Write the failing feature test** `test_ledger_balance_colours.py` (copy the imports and `seed_state`/`pin_clock` pattern from `test_ledger_posted_date.py`; helper `_open_ledger` from that file). Seed one account `lowBalanceThreshold: 500`, startingBalance 600, with a manual one-off expense of 200 (balance 400 → low) and another of 500 (balance -100 → negative), and a second account with no threshold and balance 100 (stays plain). Assertions: the 400 row's balance `td` has class `ledger-balance--low` and contains text "Low"; the -100 row has `ledger-balance--negative` and "Overdrawn" (and not `--low`); the no-threshold account's 100 row has neither class; with a no-threshold account whose balance goes negative, only red appears. Assert computed colour of the two cells differs, and measure `text_contrast(...)` ≥ 4.5 for both in light and dark (`set_theme(page, dark=True)` from `tests.ui.contrast_utils`). Scope locators to `#ledgerTableContainer`.
- [ ] **Step 2: Run** `pytest tests/features/test_ledger_balance_colours.py -v` against the local stack (see AGENTS.md; never two pytest processes on one stack) → FAIL.
- [ ] **Step 3: Implement.** In `ledger.js`: before the row loop build `const lowByAccount = new Map((app.accounts || []).map(a => [String(a.id), a.lowBalanceThreshold]))`; in the row, `const state = ledgerBalanceState(tx.balance, lowByAccount.get(String(tx.accountId)))`; when not `ok`, add the class to the `<td>` and put `<span class="ledger-balance-flag" aria-label="…">⚠ Low</span>` (⛔ for negative) before the amount, with the visible word `escapeHtml(t(...))`. Only the balance cell changes. CSS: `.ledger-balance--low { color: <orange that measures ≥ 4.5:1 on the cell background in light and dark> }`, `.ledger-balance--negative { color: var(--danger-text) }`, `font-weight: 600`, flag `display:inline-block; margin-right:4px; font-size:0.74rem`; give `body.dark-mode` its own orange if needed. Pick the orange by measuring, not by eye.
- [ ] **Step 4: Run** the new feature test, then `pytest tests/features/test_ledger.py tests/features/test_ledger_posted_date.py -v`, `pytest tests/ui/test_css_integrity.py tests/ui/test_phone_polish.py -v`, `npm run test:unit` → all PASS.
- [ ] **Step 5: Commit** `feat: colour Ledger balances below the low threshold or below zero`.

### Task 3: CI shard, docs, changelog

**Files:**
- Modify: `.github/workflows/ci.yml` (add the new test file to the shard that already runs `test_ledger_posted_date.py`, ~line 177)
- Modify: `CHANGELOG.md` (one bullet under `## [8.11.0]` → `### Added`)
- Modify: `docs/architecture/features.md` (extend the Ledger entry by two sentences naming `ledgerBalanceState` and the rule)

- [ ] **Step 1:** Add the test path to that shard's `pytest` line; run `pytest tests/features/test_ci_shard_coverage.py -v` → PASS.
- [ ] **Step 2:** Write the CHANGELOG bullet and the features.md sentences; run `pytest tests/features/test_community_files.py tests/features/test_versioning.py -v` → PASS.
- [ ] **Step 3:** `node --check` every edited `.js`; run `npm run test:unit` once more. Commit `docs: changelog, feature reference and CI shard for Ledger balance colours`.
- [ ] **Step 4:** Push the branch (PR #789 is a draft on it) only if the owner says so; otherwise stop after the commit and report.

---

**Self-review notes:** spec coverage — rule and edge cases (Task 1), marker + colours + per-account lookup + locales (Task 2), tests, CI shard and CHANGELOG (Task 3); no setting/migration as specified. Names consistent: `ledgerBalanceState`, `ledger-balance--low|--negative`, `ledger-balance-flag`.
