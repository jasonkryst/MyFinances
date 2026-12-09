// Bank CSV import (#269, #814): the import plan over a user's loaded state.
process.env.TZ = 'UTC';
jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgPatch: jest.fn(), pgDelete: jest.fn(), pgPost: jest.fn(), pgCreate: jest.fn() }));

const { planBankImport, BANK_IMPORT_MAX_SPAN_MONTHS } = require('../../src/bankImportPlan.js');
const { isValidPostedTransaction, sanitizePostedTransaction } = require('../../src/sanitizers.js');

const TODAY = '2026-12-20';
const NOW = '2026-12-20T09:00:00.000Z';

const makeApp = (extra = {}) => ({
    accounts: [
        { id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000, interestRate: 0 },
        { id: 2, name: 'Savings', type: 'Savings', startingBalance: 5000, interestRate: 0 }
    ],
    bills: [{ id: 20, name: 'Rent', amount: 1200, dueDay: 15, accountId: 1, category: 'Housing' }],
    incomes: [{ id: 9, name: 'Pay', amount: 2000, frequency: 'monthly', firstPayDate: '2026-01-05', accountId: 1, category: 'Income', withholdingPercent: 20 }],
    debts: [], bonuses: [], expenses: [], transfers: [], manualTransactions: [],
    recurringTemplates: [], emergencyFunds: [], sinkingFunds: [], reconciliations: [],
    ledgerAmountOverrides: {}, ledgerClearedTransactions: {}, settings: [], postedTransactions: [],
    ...extra
});
const bank = (date, cents, description = 'x') => ({ date, cents, description });
// Distinct fingerprints by default.
const fp = rows => rows.map((_, i) => `fp${i}`);
const plan = (app, rows, opts = {}, known = new Set()) =>
    planBankImport(app, rows, opts.fingerprints || fp(rows), known, { accountId: 1, todayISO: TODAY, nowISO: NOW, ...opts });
const statuses = out => out.results.map(r => r.status);

describe('planBankImport', () => {
    test('a row that matches one occurrence is posted at the bank date with bankRef set', () => {
        const out = plan(makeApp(), [bank('2026-11-16', -120000, 'ACME RENT')]);
        expect(statuses(out)).toEqual(['matched']);
        expect(out.results[0].key).toBe('bill|20|1|2026-11-15');
        expect(out.results[0].occurrence).toEqual({ key: 'bill|20|1|2026-11-15', name: 'Rent', date: '2026-11-15', amount: -1200 });
        expect(out.posted).toHaveLength(1);
        expect(out.posted[0]).toEqual(expect.objectContaining({
            accountId: 1, sourceType: 'bill', sourceId: 20, occurrenceDate: '2026-11-15', postedDate: '2026-11-16',
            amount: -1200, name: 'Rent', bankRef: 'fp0', autoPosted: false, clearedAt: NOW
        }));
        expect(isValidPostedTransaction(sanitizePostedTransaction(out.posted[0], 1))).toBe(true);
        expect(out.manual).toEqual([]);
        expect(out.counts).toEqual({ duplicate: 0, excluded: 0, matched: 1, review: 0, new: 0, dismissed: 0 });
    });

    test('income matches on its net amount', () => {
        const out = plan(makeApp(), [bank('2026-11-05', 160000)]);
        expect(out.results[0].key).toBe('income|9|1|2026-11-05');
        expect(out.posted[0].amount).toBe(1600);
    });

    test('a row that fits nothing becomes a new manual transaction carrying no description', () => {
        const out = plan(makeApp(), [bank('2026-11-10', -450, 'COFFEE SHOP')]);
        expect(statuses(out)).toEqual(['new']);
        expect(out.manual).toEqual([{ index: 0, date: '2026-11-10', cents: -450 }]);
        expect(JSON.stringify(out)).not.toContain('COFFEE');
        expect(out.posted).toEqual([]);
    });

    test('a duplicate fingerprint is skipped and counted, even when it would match', () => {
        const out = plan(makeApp(), [bank('2026-11-15', -120000), bank('2026-11-10', -450)], {}, new Set(['fp0']));
        expect(statuses(out)).toEqual(['duplicate', 'new']);
        expect(out.posted).toEqual([]);
        expect(out.counts.duplicate).toBe(1);
    });

    test('the same fingerprint twice in one request imports once', () => {
        const rows = [bank('2026-11-10', -450), bank('2026-11-10', -450)];
        const out = plan(makeApp(), rows, { fingerprints: ['same', 'same'] });
        expect(statuses(out)).toEqual(['new', 'duplicate']);
    });

    test('an unticked row is left out entirely', () => {
        const out = plan(makeApp(), [bank('2026-11-15', -120000), bank('2026-11-10', -450)], { excluded: [0] });
        expect(statuses(out)).toEqual(['excluded', 'new']);
        expect(out.posted).toEqual([]);
        expect(out.manual).toHaveLength(1);
    });

    test('an already-posted occurrence is not offered, so the row is new (negative)', () => {
        const posted = { id: 5, accountId: 1, sourceType: 'bill', sourceId: 20, occurrenceDate: '2026-11-15', postedDate: '2026-11-15',
            amount: -1200, name: 'Rent', category: 'Housing', clearedAt: NOW };
        const out = plan(makeApp({ postedTransactions: [posted] }), [bank('2026-11-16', -120000)]);
        expect(statuses(out)).toEqual(['new']);
        expect(out.posted).toEqual([]);
    });

    test('an occurrence cleared the old way is not offered either (negative)', () => {
        const app = makeApp({ ledgerClearedTransactions: { 'bill|20|1|2026-11-15': { clearedKey: 'bill|20|1|2026-11-15', clearedAt: NOW } } });
        expect(statuses(plan(app, [bank('2026-11-16', -120000)]))).toEqual(['new']);
    });

    test('three days of tolerance match and four do not', () => {
        expect(statuses(plan(makeApp(), [bank('2026-11-18', -120000)]))).toEqual(['matched']);
        expect(statuses(plan(makeApp(), [bank('2026-11-19', -120000)]))).toEqual(['new']);
        expect(statuses(plan(makeApp(), [bank('2026-11-12', -120000)]))).toEqual(['matched']);
        expect(statuses(plan(makeApp(), [bank('2026-11-11', -120000)]))).toEqual(['new']);
    });

    test('an amount one cent off does not match (negative)', () => {
        expect(statuses(plan(makeApp(), [bank('2026-11-15', -120001)]))).toEqual(['new']);
    });

    test('two rows for one occurrence are both held for review', () => {
        const out = plan(makeApp(), [bank('2026-11-15', -120000), bank('2026-11-16', -120000)]);
        expect(statuses(out)).toEqual(['review', 'review']);
        expect(out.results.map(r => r.reason)).toEqual(['ambiguous', 'ambiguous']);
        expect(out.posted).toEqual([]);
        expect(out.manual).toEqual([]);
    });

    test('two occurrences that fit one row hold it for review with both candidates', () => {
        const app = makeApp({ bills: [
            { id: 20, name: 'Rent', amount: 1200, dueDay: 15, accountId: 1, category: 'Housing' },
            { id: 21, name: 'Parking', amount: 1200, dueDay: 16, accountId: 1, category: 'Housing' }
        ] });
        const out = plan(app, [bank('2026-11-15', -120000)]);
        expect(out.results[0].status).toBe('review');
        expect(out.results[0].candidates.map(c => c.key).sort()).toEqual(['bill|20|1|2026-11-15', 'bill|21|1|2026-11-16']);
        expect(out.results[0].candidates.find(c => c.key.startsWith('bill|21'))).toEqual(
            { key: 'bill|21|1|2026-11-16', name: 'Parking', date: '2026-11-16', amount: -1200 });
    });

    test("a review row is imported as new only when the owner decided 'new'", () => {
        const rows = [bank('2026-11-15', -120000), bank('2026-11-16', -120000)];
        const out = plan(makeApp(), rows, { decisions: { 1: 'new', 0: 'skip' } });
        expect(statuses(out)).toEqual(['review', 'review']);
        expect(out.manual).toEqual([{ index: 1, date: '2026-11-16', cents: -120000 }]);
    });

    test('one leg of a transfer is held for review, never posted alone', () => {
        const app = makeApp({ bills: [], incomes: [], transfers: [{ id: 7, fromAccountId: 1, toAccountId: 2, amount: 250, date: '2026-11-10' }] });
        const out = plan(app, [bank('2026-11-10', -25000)]);
        expect(out.results[0]).toEqual(expect.objectContaining({ status: 'review', reason: 'transfer' }));
        expect(out.posted).toEqual([]);
        expect(out.manual).toEqual([]);
    });

    test("another account's occurrences are not offered (negative)", () => {
        const app = makeApp({ bills: [{ id: 22, name: 'Savings fee', amount: 5, dueDay: 15, accountId: 2, category: 'Fees' }], incomes: [] });
        expect(statuses(plan(app, [bank('2026-11-15', -500)]))).toEqual(['new']);
        expect(statuses(plan(app, [bank('2026-11-15', -500)], { accountId: 2 }))).toEqual(['matched']);
    });

    test('an unusable request is refused, not guessed at', () => {
        expect(plan(makeApp(), [bank('2026-11-10', -1)], { accountId: 99 })).toEqual({ error: 'account' });
        expect(plan(makeApp(), [bank('2026-11-10', -1)], { fingerprints: [] })).toEqual({ error: 'fingerprints' });
        expect(plan(makeApp(), [bank('nope', -1)])).toEqual({ error: 'rows' });
        expect(plan(makeApp(), [bank('2026-11-10', -1.5)])).toEqual({ error: 'rows' });
        expect(plan(makeApp(), [bank('2026-11-10', -1)], { todayISO: 'x' })).toEqual({ error: 'today' });
        expect(plan(makeApp(), [null])).toEqual({ error: 'rows' });
    });

    test('a statement spanning more than the limit is refused', () => {
        const wide = [bank('2024-01-10', -1), bank('2026-12-10', -1)];
        expect(plan(makeApp(), wide)).toEqual({ error: 'span' });
        expect(BANK_IMPORT_MAX_SPAN_MONTHS).toBe(24);
        const ok = [bank('2025-01-10', -1), bank('2026-12-10', -1)];
        expect(plan(makeApp(), ok).error).toBeUndefined();
    });

    test('an empty file and all-duplicate files plan nothing', () => {
        expect(plan(makeApp(), [])).toEqual({ results: [], posted: [], manual: [], dismiss: [], counts: { duplicate: 0, excluded: 0, matched: 0, review: 0, new: 0, dismissed: 0 } });
        const out = plan(makeApp(), [bank('2026-11-15', -120000)], {}, new Set(['fp0']));
        expect(out.posted).toEqual([]);
        expect(out.counts.duplicate).toBe(1);
    });

    test('planning is read-only: the app state is not changed', () => {
        const app = makeApp();
        const before = JSON.stringify(app);
        plan(app, [bank('2026-11-16', -120000), bank('2026-11-10', -450)]);
        expect(JSON.stringify(app)).toBe(before);
    });
});

describe('planBankImport: the owner\'s decisions on held rows', () => {
    const twoFit = () => makeApp({ bills: [
        { id: 20, name: 'Rent', amount: 1200, dueDay: 15, accountId: 1, category: 'Housing' },
        { id: 21, name: 'Parking', amount: 1200, dueDay: 16, accountId: 1, category: 'Housing' }
    ] });
    const held = [bank('2026-11-15', -120000)];
    const RENT = 'bill|20|1|2026-11-15';
    const PARKING = 'bill|21|1|2026-11-16';

    test('linking posts the chosen occurrence at the bank date with bankRef, like an automatic match', () => {
        const out = plan(twoFit(), held, { decisions: { 0: { link: PARKING } } });
        expect(out.results[0]).toEqual(expect.objectContaining({ status: 'matched', key: PARKING, linked: true }));
        expect(out.results[0].occurrence).toEqual({ key: PARKING, name: 'Parking', date: '2026-11-16', amount: -1200 });
        expect(out.posted).toHaveLength(1);
        expect(out.posted[0]).toEqual(expect.objectContaining({
            sourceId: 21, occurrenceDate: '2026-11-16', postedDate: '2026-11-15', bankRef: 'fp0', amount: -1200, autoPosted: false
        }));
        expect(isValidPostedTransaction(sanitizePostedTransaction(out.posted[0], 1))).toBe(true);
        expect(out.manual).toEqual([]);
        expect(out.counts).toEqual({ duplicate: 0, excluded: 0, matched: 1, review: 0, new: 0, dismissed: 0 });
    });

    test('a link must be one of the row\'s own candidates (negative)', () => {
        expect(plan(twoFit(), held, { decisions: { 0: { link: 'bill|99|1|2026-11-15' } } })).toEqual({ error: 'link', index: 0 });
        expect(plan(twoFit(), held, { decisions: { 0: { link: '' } } })).toEqual({ error: 'link', index: 0 });
        expect(plan(twoFit(), held, { decisions: { 0: {} } })).toEqual({ error: 'link', index: 0 });
    });

    test('a transfer leg can never be linked (negative)', () => {
        const app = makeApp({ bills: [], incomes: [], transfers: [{ id: 7, fromAccountId: 1, toAccountId: 2, amount: 250, date: '2026-11-10' }] });
        const row = [bank('2026-11-10', -25000)];
        const key = plan(app, row).results[0].candidates[0].key;
        expect(plan(app, row, { decisions: { 0: { link: key } } })).toEqual({ error: 'link', index: 0 });
    });

    test('two rows cannot link the same occurrence (negative)', () => {
        const rows = [bank('2026-11-15', -120000, 'a'), bank('2026-11-15', -120000, 'b')];
        const app = twoFit();
        const out = plan(app, rows, { decisions: { 0: { link: RENT }, 1: { link: RENT } } });
        expect(out).toEqual({ error: 'link', index: 1 });
        const ok = plan(app, rows, { decisions: { 0: { link: RENT }, 1: { link: PARKING } } });
        expect(ok.posted.map(p => p.sourceId).sort()).toEqual([20, 21]);
    });

    test('dismiss marks the row and lists it for storing; nothing is posted or added', () => {
        const out = plan(twoFit(), held, { decisions: { 0: 'dismiss' } });
        expect(out.results[0].status).toBe('dismissed');
        expect(out.dismiss).toEqual([0]);
        expect(out.posted).toEqual([]);
        expect(out.manual).toEqual([]);
        expect(out.counts.dismissed).toBe(1);
        expect(out.counts.review).toBe(0);
    });

    test("'new' and 'skip' behave as before, and a decision on a row that needs none is ignored", () => {
        expect(plan(twoFit(), held, { decisions: { 0: 'new' } }).manual).toHaveLength(1);
        const skipped = plan(twoFit(), held, { decisions: { 0: 'skip' } });
        expect(skipped.results[0].status).toBe('review');
        expect(skipped.manual).toEqual([]);
        expect(skipped.dismiss).toEqual([]);
        // A row that matches on its own, or fits nothing, is not a held row.
        const simple = plan(makeApp(), [bank('2026-11-15', -120000), bank('2026-11-10', -450, 'b')],
            { decisions: { 0: 'dismiss', 1: { link: RENT } } });
        expect(simple.results.map(r => r.status)).toEqual(['matched', 'new']);
        expect(simple.dismiss).toEqual([]);
    });

    test('a row stored earlier as dismissed is a duplicate that says so', () => {
        const known = new Map([['fp0', 'dismissed'], ['fp1', 'manual']]);
        const out = plan(twoFit(), [bank('2026-11-15', -120000, 'a'), bank('2026-11-10', -450, 'b')], {}, known);
        expect(out.results[0]).toEqual({ index: 0, status: 'duplicate', outcome: 'dismissed' });
        expect(out.results[1]).toEqual({ index: 1, status: 'duplicate', outcome: 'manual' });
        // A plain Set has no outcomes and still works.
        expect(plan(twoFit(), held, {}, new Set(['fp0'])).results[0]).toEqual({ index: 0, status: 'duplicate' });
    });
});
