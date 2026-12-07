// Posted transactions (#810) through the import algorithm: sourceId follows the
// same per-type id maps as Ledger keys, the account is remapped, the row is
// created after every source collection, transfer groups are regenerated, and a
// merge skips an occurrence that is already posted.
import { runImport, CRUD_RESOURCES } from '../../src/importCore.js';
import { mergeKeyFor } from '../../src/mergeDedupe.js';

function makeStore() {
    const calls = [];
    const created = {};
    let next = 100;
    const store = {
        async deleteAll() { calls.push('deleteAll'); },
        async create(field, record) {
            calls.push(`create:${field}`);
            const row = { ...record, id: next++ };
            (created[field] = created[field] || []).push({ input: record, row });
            return row;
        },
        async putKeyed() {},
        async addMilestone() {},
        async patchPlanSettings() {},
    };
    return { store, calls, created };
}
const rows = (h, field) => (h.created[field] || []).map(c => c.row);
const inputs = (h, field) => (h.created[field] || []).map(c => c.input);

const posted = (overrides = {}) => ({
    id: 50, accountId: 1, sourceType: 'debt', sourceId: 10, occurrenceDate: '2026-01-05',
    postedDate: '2026-01-06', amount: -20, name: 'Visa', category: 'Debt', ...overrides
});

const data = (postedTransactions) => ({
    accounts: [{ id: 1, name: 'Checking' }, { id: 2, name: 'Savings' }],
    debts: [{ id: 10, name: 'Visa', accountId: 1 }],
    incomes: [{ id: 20, name: 'Job', accountId: 1 }],
    emergencyFunds: [{ id: 3, accountId: 1 }],
    sinkingFunds: [{ id: 3, name: 'Car', accountId: 2 }],
    postedTransactions
});

describe('CRUD_RESOURCES', () => {
    test('postedTransactions is registered last, after every source collection', () => {
        const fields = CRUD_RESOURCES.map(r => r.field);
        expect(fields[fields.length - 1]).toBe('postedTransactions');
        expect(CRUD_RESOURCES.find(r => r.field === 'postedTransactions').path).toBe('/api/posted-transactions');
    });
});

describe('replace import', () => {
    test('maps sourceId and accountId to the created ids and creates the row after its sources', async () => {
        const h = makeStore();
        await runImport({
            mode: 'replace', store: h.store,
            data: data([posted(), posted({ id: 51, sourceType: 'income', sourceId: 20, occurrenceDate: '2026-01-10', amount: 500, name: 'Job' })])
        });
        const [debt] = rows(h, 'debts');
        const [income] = rows(h, 'incomes');
        const [checking] = rows(h, 'accounts');
        const [first, second] = inputs(h, 'postedTransactions');
        expect(first.sourceId).toBe(debt.id);
        expect(first.accountId).toBe(checking.id);
        expect(second.sourceId).toBe(income.id);
        expect(h.calls.lastIndexOf('create:manualTransactions')).toBeLessThan(h.calls.indexOf('create:postedTransactions'));
        expect(h.calls.lastIndexOf('create:sinkingFunds')).toBeLessThan(h.calls.indexOf('create:postedTransactions'));
    });

    test('a savings id shared by an emergency and a sinking fund resolves by the row\'s account', async () => {
        const h = makeStore();
        await runImport({
            mode: 'replace', store: h.store,
            data: data([posted({ sourceType: 'savings', sourceId: 3, accountId: 2, name: 'Car' })])
        });
        expect(inputs(h, 'postedTransactions')[0].sourceId).toBe(rows(h, 'sinkingFunds')[0].id);
        const h2 = makeStore();
        await runImport({
            mode: 'replace', store: h2.store,
            data: data([posted({ sourceType: 'savings', sourceId: 3, accountId: 1, name: 'Emergency' })])
        });
        expect(inputs(h2, 'postedTransactions')[0].sourceId).toBe(rows(h2, 'emergencyFunds')[0].id);
    });

    test('a source that is not in the file keeps the row with a null sourceId and one coerced warning', async () => {
        const h = makeStore();
        const { warnings } = await runImport({
            mode: 'replace', store: h.store, data: data([posted({ sourceId: 999 })])
        });
        expect(inputs(h, 'postedTransactions')).toHaveLength(1);
        expect(inputs(h, 'postedTransactions')[0].sourceId).toBeNull();
        const w = warnings.filter(x => x.recordType === 'Posted transaction');
        expect(w).toHaveLength(1);
        expect(w[0]).toMatchObject({ kind: 'coerced', field: 'sourceId', from: 999, to: null });
    });

    test('counterpartAccountId follows the account id map (#811)', async () => {
        const h = makeStore();
        await runImport({
            mode: 'replace', store: h.store,
            data: data([posted({ counterpartAccountId: 2 })])
        });
        const [, savings] = rows(h, 'accounts');
        expect(inputs(h, 'postedTransactions')[0].counterpartAccountId).toBe(savings.id);
    });

    test('a row with no sourceId stays null without a warning', async () => {
        const h = makeStore();
        const { warnings } = await runImport({ mode: 'replace', store: h.store, data: data([posted({ sourceId: null })]) });
        expect(inputs(h, 'postedTransactions')[0].sourceId).toBeNull();
        expect(warnings.filter(x => x.recordType === 'Posted transaction')).toEqual([]);
    });

    test('transfer group ids are regenerated: legs still share one, and it is not the old id', async () => {
        const h = makeStore();
        await runImport({
            mode: 'replace', store: h.store,
            data: data([
                posted({ id: 1, transferGroupId: 'gA', occurrenceDate: '2026-02-01' }),
                posted({ id: 2, transferGroupId: 'gA', accountId: 2, occurrenceDate: '2026-02-01', sourceType: 'income', sourceId: 20 }),
                posted({ id: 3, transferGroupId: 'gB', occurrenceDate: '2026-03-01' }),
                posted({ id: 4, transferGroupId: null, occurrenceDate: '2026-04-01' })
            ])
        });
        const [a1, a2, b, none] = inputs(h, 'postedTransactions');
        expect(a1.transferGroupId).toBe(a2.transferGroupId);
        expect(a1.transferGroupId).not.toBe('gA');
        expect(b.transferGroupId).not.toBe(a1.transferGroupId);
        expect(none.transferGroupId).toBeNull();
    });

    test('a backup with no postedTransactions imports unchanged', async () => {
        const h = makeStore();
        const { warnings } = await runImport({ mode: 'replace', store: h.store, data: data(undefined) });
        expect(h.created.postedTransactions).toBeUndefined();
        expect(warnings.filter(x => x.recordType === 'Posted transaction')).toEqual([]);
    });
});

describe('merge import', () => {
    const existing = () => ({
        accounts: [{ id: 5, name: 'checking' }],
        debts: [{ id: 7, name: 'Visa' }],
        postedTransactions: []
    });
    const mergeData = (postedTransactions) => ({
        accounts: [{ id: 1, name: 'Checking' }],
        debts: [{ id: 10, name: 'Visa', accountId: 1 }],
        postedTransactions
    });

    test('a row for a matched debt and account attaches to the existing ids', async () => {
        const h = makeStore();
        await runImport({ mode: 'merge', store: h.store, existing: existing(), data: mergeData([posted()]) });
        const [row] = inputs(h, 'postedTransactions');
        expect(row.sourceId).toBe(7);
        expect(row.accountId).toBe(5);
    });

    test('an occurrence that is already posted is skipped and counted, even with a different date or amount', async () => {
        const h = makeStore();
        const ex = { ...existing(), postedTransactions: [{ id: 1, accountId: 5, sourceType: 'debt', sourceId: 7, occurrenceDate: '2026-01-05', postedDate: '2026-01-05', amount: -1, name: 'Visa' }] };
        const { skipped } = await runImport({
            mode: 'merge', store: h.store, existing: ex,
            data: mergeData([posted({ postedDate: '2026-01-09', amount: -99 }), posted({ id: 51, occurrenceDate: '2026-02-05' })])
        });
        expect(inputs(h, 'postedTransactions').map(r => r.occurrenceDate)).toEqual(['2026-02-05']);
        expect(skipped.postedTransactions).toBe(1);
    });

    test('a second run of the same file posts nothing new', async () => {
        const h = makeStore();
        const ex = existing();
        const file = mergeData([posted()]);
        await runImport({ mode: 'merge', store: h.store, existing: ex, data: file });
        const h2 = makeStore();
        const { skipped } = await runImport({
            mode: 'merge', store: h2.store,
            existing: { ...ex, postedTransactions: rows(h, 'postedTransactions') }, data: file
        });
        expect(h2.created.postedTransactions).toBeUndefined();
        expect(skipped.postedTransactions).toBe(1);
    });
});

describe('mergeKeyFor postedTransactions', () => {
    const key = (o = {}) => mergeKeyFor('postedTransactions', posted(o));

    test('ignores the posted date, amount and name', () => {
        expect(key()).toBe(key({ postedDate: '2026-02-01', amount: -5, name: 'Other' }));
    });

    test('differs by type, source, account and occurrence date', () => {
        const base = key();
        for (const o of [{ sourceType: 'bill' }, { sourceId: 11 }, { accountId: 2 }, { occurrenceDate: '2026-01-06' }]) {
            expect(key(o)).not.toBe(base);
        }
    });

    test('is null (never deduped) when the source id is unknown', () => {
        expect(key({ sourceId: null })).toBeNull();
    });
});
