# Retirement Account History Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show each retirement account's balance history, net change and growth rate from its snapshot balances alone.

**Architecture:** Pure helpers in `src/retirementCalculator.js` compute history and pick the last entered contribution. `retirement_snapshots.contribution` becomes nullable so blank differs from 0. `src/retirement.js` renders the chart, summary and table columns.

**Tech Stack:** Vanilla ES modules, Chart.js, Node + PostgreSQL, Jest, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-28-retirement-account-history-design.md`

## Global Constraints

- Label the rate "Balance growth, including contributions". Never annualize it, and never convert it with `forView`.
- Pension cards and the salary form do not change.
- Blank contribution is `null`; a typed 0 stays 0.
- Strings go in `enPages.js`, `es.js` and `pl.js`. No inline styles; new CSS goes in `styles-pages.css`.
- PRs do not bump the version; add a What's New entry for `8.50.0` (recheck the next minor at merge).

## Review Focus

- Two snapshots on one day: stable order by id, both shown (Task 1).
- Earlier balance 0: change shown, growth is a dash, never `Infinity` or `NaN` (Tasks 1, 3).
- One snapshot, or none: a hint, no empty canvas (Task 3).
- Older backup with `contribution: 0`, or with the field missing: imports as 0 and null (Task 2).
- Deleting a snapshot redraws that account's chart without a "Canvas is already in use" error (Task 3).

---

### Task 1: History and contribution helpers

**Files:** Modify `src/retirementCalculator.js`, `tools/strykerScope.mjs`; Test `tests/unit/retirementCalculator.test.js`

**Interfaces (produces):**
- `computeBalanceHistory(snapshots)` → `{ points, overall }`. `points`: `[{ id, date, balance, change, growthPct }]`, oldest first, with `change` and `growthPct` null on the first. `overall`: `{ from, to, change, growthPct }`, or null with fewer than two snapshots.
- `lastEnteredContribution(snapshots)` → number: the newest non-null `contribution` by date then id, else 0.

- [ ] **Step 1: Write failing tests**

```js
const snap = (id, date, balance, contribution = null) => ({ id, date, balance, contribution });
const sample = [snap(4, '2026-12-27', 51250), snap(1, '2026-09-27', 50000, 0),
    snap(3, '2026-11-28', 49000, 400.25), snap(2, '2026-10-26', 50500, 400.25)];

test('history sorts and measures each step and the whole', () => {
    const { points, overall } = computeBalanceHistory(sample);
    expect(points.map(p => p.id)).toEqual([1, 2, 3, 4]);
    expect(points[0]).toMatchObject({ change: null, growthPct: null });
    expect(points[2].change).toBeCloseTo(-1500, 2);
    expect(points[3].growthPct).toBeCloseTo(4.592, 2);
    expect(overall).toMatchObject({ from: '2026-09-27', to: '2026-12-27' });
    expect(overall.change).toBeCloseTo(1250, 2);
    expect(overall.growthPct).toBeCloseTo(2.5, 2);
});
test('a zero earlier balance has a change but no rate', () => {
    const { overall } = computeBalanceHistory([snap(1, '2026-01-01', 0), snap(2, '2026-02-01', 50)]);
    expect(overall.change).toBe(50);
    expect(overall.growthPct).toBeNull();
});
test('same-day snapshots order by id', () => {
    const { points } = computeBalanceHistory([snap(9, '2026-01-01', 2), snap(3, '2026-01-01', 1)]);
    expect(points.map(p => p.id)).toEqual([3, 9]);
});
test('fewer than two snapshots have no overall figure', () => {
    expect(computeBalanceHistory([]).overall).toBeNull();
    expect(computeBalanceHistory([snap(1, '2026-01-01', 5)]).overall).toBeNull();
});
test('last entered contribution skips blanks and keeps a real zero', () => {
    expect(lastEnteredContribution(sample)).toBe(400.25);
    expect(lastEnteredContribution([...sample, snap(5, '2026-12-28', 1, 0)])).toBe(0);
    expect(lastEnteredContribution([snap(1, '2026-01-01', 5)])).toBe(0);
});
```

- [ ] **Step 2:** Run Jest on the file (Docker recipe). Expected: FAIL, functions not defined.
- [ ] **Step 3:** Implement both without mutating the input, and add both names to this file's list in `MUTATE_SCOPE`.
- [ ] **Step 4:** Rerun. Expected: PASS.
- [ ] **Step 5:** Commit `feat: work out balance history for a retirement account`.

### Task 2: A blank contribution is stored as blank

**Files:** Create `server/migrations/1755600000083_nullable-snapshot-contribution.js`; Modify `src/sanitizers.js`, `src/retirement.js`, `index.html`, the three locale files; Test `tests/unit/sanitizers.test.js`, `server/test/retirementSnapshotContribution.test.js` (new), `tests/features/test_retirement.py`

**Interfaces:** Consumes `lastEnteredContribution`. Produces snapshots whose `contribution` is `number | null`.

- [ ] **Step 1: Write failing tests**
  - Jest: `sanitizeRetirementSnapshot` gives `contribution` null for `null`, a missing field and `'abc'`; 0 for 0; 400.25 for 400.25.
  - Server: POST with `contribution: null` returns null from GET; POST with 0 returns 0. Run the migration's SQL on seeded rows: a 401k row with 0 becomes null, a 401k row with 400.25 is unchanged, and a Pension row with 0 stays 0. `down()` succeeds with nulls present and leaves them 0.
  - Playwright: `test_blank_contribution_saves_as_not_entered` opens the form, asserts the contribution field is empty, saves only a balance, then asserts the stored `contribution` is null after `wait_for_api` and reload, and that the row's contribution cell is "—". `test_blank_contribution_keeps_projection` seeds 400.25 then null and asserts that `computeAccountProjection` equals the result with 400.25 on the latest snapshot.
- [ ] **Step 2:** Run the three suites on those tests. Expected: FAIL.
- [ ] **Step 3: Write the migration.** `up`: drop the column's NOT NULL and DEFAULT, then set 0 to NULL where `annual_salary IS NULL` and the account is not subtype `Pension`. Repeating it would erase real zeros, so do the update only if the column is still NOT NULL (check `information_schema.columns` in a `DO` block). `down`: NULL to 0, then restore DEFAULT 0 and NOT NULL. Add a `MIGRATION SAFETY NOTE` saying a rollback loses the blank/zero difference.
- [ ] **Step 4: Sanitizer.** Change the `contribution` fallback from 0 to null, making sure `null` and `''` do not coerce to 0.
- [ ] **Step 5: Form and reads.** Start the contribution field blank and save null when it is blank. Label: "Your contribution this period ($), optional". Hint, linked by `aria-describedby`: "Leave blank if you don't know it." Table cell: "—" for null. Pension reads use `?? 0`. Replace `latest.contribution` with `lastEnteredContribution(snapshots)` in `computeAccountProjection` and `getAccountProjectionInputs`.
- [ ] **Step 6:** Rerun, plus `fieldParity`, `migrations` and all of `test_retirement.py` and `test_retirement_coast_fire.py`. Expected: PASS.
- [ ] **Step 7:** Commit `feat: leave a retirement contribution blank when you don't know it`.

### Task 3: Chart, summary and table columns

**Files:** Modify `src/retirement.js`, `styles-pages.css`, the three locale files, `src/whatsNew.js`, `docs/architecture/features.md`; Test `tests/features/test_retirement.py`, `tests/ui/test_mobile_no_card_clipping.py`

**Interfaces:** Consumes `computeBalanceHistory`. Produces `renderAccountHistoryCharts(app, accounts)`, called after the page HTML is set; charts are kept in `app._retireHistoryCharts` (a Map by account id) and all destroyed before each redraw. Canvas id: `retireHistoryChart-<accountId>`. Summary: `.retire-history-summary[data-retire-account-id]`.

- [ ] **Step 1: Write failing Playwright tests** using the four sample snapshots from Task 1
  - `test_account_card_shows_history`: the summary contains `$1,250.00`, `2.5%` and "Balance growth, including contributions"; the chart has 4 points; its data table exists.
  - `test_snapshot_table_shows_change_and_growth`: the Nov 28 row contains `$1,500.00` and `3.0%` with a minus sign; the oldest row shows "—" in both new columns.
  - `test_single_snapshot_shows_hint_not_chart`: no canvas for that account; the hint is "Add a second snapshot to see how this account has changed."
  - `test_zero_start_balance_has_no_rate`: the card contains neither `Infinity` nor `NaN`.
  - `test_delete_snapshot_redraws_history`: after a delete the chart has 3 points, with no page errors.
  - `test_pension_card_has_no_history`: no summary or history canvas.
  - Extend the clipping test with an account holding four snapshots at phone width.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3: Implement.** Order in the card: header, chart, summary, table. Match `renderBalanceChart`'s line options, without a legend, and call `renderChartDataTable` right after construction. The canvas gets an accessible name containing the escaped account name. Show signs (+ / −) as well as colour, using existing contrast-safe text variables. Table columns: Date, Balance, Change, Growth, Contribution, action. Rates have one decimal. Update the empty row's `colspan` to 6.
- [ ] **Step 4: Release text and docs.** Add the What's New entry, and update the "Retirement accounts dashboard" entry in `features.md` with the Edit tool (mixed line endings).
- [ ] **Step 5:** Run `test_retirement.py`, the i18n guards, `test_whats_new.py`, `test_css_load.py`, `test_css_integrity.py`, the aria-label and clipping tests, and the full Jest suite. Expected: PASS. Take phone and desktop screenshots, in light and dark, and look at them.
- [ ] **Step 6:** Commit `feat: chart each retirement account's balance, net change and growth`.

### Finish

- [ ] Open a draft PR. If the mutation score moves, set the floor from the CI artifact only. Check that migration `083` is still the highest number on `main` before merging.
