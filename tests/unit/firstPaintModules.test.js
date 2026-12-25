// First-paint module budget (#713). The landing page (Health) paints after
// app.js's static import graph has downloaded; over HTTP/1.1 on simulated
// slow 4G every extra module queues, and the signed-in Lighthouse score
// tracks the count. Page renderers, forms and modals sit behind
// src/appFeatures.js (loaded by boot after Health paints), so none of them
// may creep back into the static closure.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { staticClosure, measure, summaryMarkdown, budget } = require('../../tools/firstPaintClosure.cjs');

const SRC = path.resolve(__dirname, '../../src');

// Measured at 46 modules / 747 KB raw when the split landed (#713).
// How to raise a cap: ask the owner, and record the approval here (date, size,
// the change that needs it), as below. Lower a cap after each saving, so the
// room is not silently refilled (#965). CI prints the current size in the
// test-unit job summary (tools/firstPaintClosure.cjs).
// History: raised to 53 for the debt payoff schedule (#854) and 54 for the
// committed plan (#853); lowered to 53 on 2026-12-24 when the command palette,
// the confirm dialogs and the record sanitizers left the closure (#965: 51).
const MAX_MODULES = 53;
// Bytes with LF line endings (a CRLF checkout measures the same, #965).
// History: 800, raised to 850 on 2026-11-29 (401(k) loans) and 1000 on
// 2026-12-01 (posted dates) by the owner; 950 on 2026-12-16 (#881); 1000 again
// on 2026-12-23 by the owner (#932, #928, #929). Lowered to 780 on 2026-12-24:
// #965 moved 1700 strings to enPages.js and the palette, dialogs and record
// sanitizers off the first page (730 KB measured).
const MAX_RAW_KB = 780;

// Modules only a page other than Health (or a form/modal) needs.
const MUST_BE_LAZY = [
    'ledger.js', 'accounts.js', 'recurring.js', 'recurringPaid.js', 'debts.js', 'income.js',
    'savings.js', 'bills.js', 'strategy.js', 'reports.js', 'reportsNetWorth.js', 'people.js',
    'charts.js', 'forecast.js', 'spending.js', 'notificationsCenter.js', 'liveRefresh.js',
    'setupWizard.js', 'dataExport.js', 'dataTransferModal.js', 'calendarFeed.js',
    'balanceHistory.js', 'keyboardShortcuts.js', 'retirement.js', 'reconciliation.js', 'whatsNew.js',
    // #965: every record sanitizer (the first page needs only the ownership split) and the palette.
    'sanitizers.js', 'commandPalette.js'
];

describe('first-paint static import graph', () => {
    const closure = staticClosure('app.js');

    test('app.js stays under the module and size budget', () => {
        const { modules, totalBytes } = measure();
        expect(modules.length).toBe(closure.length);
        expect(modules.length).toBeLessThanOrEqual(MAX_MODULES);
        expect(totalBytes / 1024).toBeLessThanOrEqual(MAX_RAW_KB);
    });

    test.each(MUST_BE_LAZY)('%s is not in the static closure', (name) => {
        expect(closure).not.toContain(name);
        expect(closure).not.toContain('appFeatures.js');
    });

    test('Health and its own dependencies are in the closure', () => {
        for (const name of ['health.js', 'recurringCashFlow.js', 'projectionCore.js', 'storage.js', 'ui.js']) {
            expect(closure).toContain(name);
        }
    });

    test('health.js does not reach the page modules on its own', () => {
        const own = staticClosure('health.js');
        for (const name of ['recurring.js', 'accounts.js', 'ledger.js']) expect(own).not.toContain(name);
    });
});

describe('appFeatures.js exports', () => {
    const exported = new Set();
    const featuresSource = fs.readFileSync(path.join(SRC, 'appFeatures.js'), 'utf8');
    for (const m of featuresSource.matchAll(/export\s*\{([^}]*)\}/g)) {
        for (const part of m[1].split(',')) {
            const name = part.trim().split(/\s+as\s+/).pop();
            if (name) exported.add(name);
        }
    }

    test.each(['app.js', 'ui.js'])('every lazyFeature() name used by %s is exported', (file) => {
        const source = fs.readFileSync(path.join(SRC, file), 'utf8');
        const used = [...source.matchAll(/lazyFeature\('(\w+)'\)/g)].map(m => m[1]);
        expect(used.length).toBeGreaterThan(0);
        expect(used.filter(n => !exported.has(n))).toEqual([]);
    });
});

describe('measuring the closure (tools/firstPaintClosure.cjs)', () => {
    let dir;
    beforeAll(() => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fpc-'));
        fs.writeFileSync(path.join(dir, 'lf.js'), "import { b } from './b.js';\nexport const a = b;\n");
        fs.writeFileSync(path.join(dir, 'crlf.js'), "import { b } from './b.js';\r\nexport const a = b;\r\n");
        fs.writeFileSync(path.join(dir, 'b.js'), 'export const b = 1;\r\n');
    });
    afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

    test('a CRLF checkout measures the same as LF', () => {
        const lf = measure('lf.js', dir);
        const crlf = measure('crlf.js', dir);
        expect(crlf.totalBytes).toBe(lf.totalBytes);
        expect(lf.modules.map(m => m.name).sort()).toEqual(['b.js', 'lf.js']);
        expect(lf.modules.find(m => m.name === 'b.js').bytes).toBe('export const b = 1;\n'.length);
    });

    test('the CI summary names the size, the budget and the largest modules', () => {
        const md = summaryMarkdown(measure('lf.js', dir), { maxModules: 5, maxKb: 1 }, 1);
        expect(md).toContain('in **2 modules** (budget 1 KB, 5 modules;');
        expect(md).toMatch(/\| `(lf|b)\.js` \| 0\.0 \|/);
        expect(md).toContain('| 1 more |');
    });

    test('the summary reads the budget from this file', () => {
        expect(budget()).toEqual({ maxModules: MAX_MODULES, maxKb: MAX_RAW_KB });
    });
});
