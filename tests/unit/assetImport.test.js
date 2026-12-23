// #936: assets in backups. linkedDebtIds follow the debts to their new ids,
// a merge dedupes an asset by name and subtype, and the full reset deletes
// assets (linkedDebtIds is an array with no database foreign key, so no order).
import { runImport, CRUD_RESOURCES } from '../../src/importCore.js';
import { mergeKeyFor } from '../../src/mergeDedupe.js';
import { deletionLayers, RESOURCE_PARENTS, RESOURCE_TABLES } from '../../src/resourceDeletion.js';
import { exportAllJSON } from '../../src/dataExport.js';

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
        async putKeyed(kind, key, value) { return value; },
        async addMilestone() {},
        async patchPlanSettings() {},
    };
    return { store, calls, created };
}

const data = () => ({
    accounts: [{ id: 1, name: 'Checking' }],
    debts: [{ id: 10, name: 'Mortgage', accountBalance: 300000 }, { id: 11, name: 'Car loan', accountBalance: 9000 }],
    assets: [{ id: 50, name: 'Home', subtype: 'home', value: 400000, valueAsOf: '2026-01-01', linkedDebtIds: [10, 99] }],
});

describe('assets in the import', () => {
    test('assets are created after debts', () => {
        const fields = CRUD_RESOURCES.map(r => r.field);
        expect(fields).toContain('assets');
        expect(fields.indexOf('assets')).toBeGreaterThan(fields.indexOf('debts'));
    });

    test('replace: linkedDebtIds point at the new debt ids, unknown ids dropped', async () => {
        const h = makeStore();
        await runImport({ mode: 'replace', data: data(), store: h.store });
        const mortgage = h.created.debts.find(d => d.input.name === 'Mortgage').row.id;
        expect(h.created.assets[0].input.linkedDebtIds).toEqual([mortgage]);
        expect(h.calls.lastIndexOf('create:debts')).toBeLessThan(h.calls.indexOf('create:assets'));
    });

    test('merge: an asset with the same name and subtype is skipped; a new one links the matched debt', async () => {
        const h = makeStore();
        const existing = {
            accounts: [{ id: 5, name: 'Checking' }],
            debts: [{ id: 7, name: 'Mortgage' }],
            assets: [{ id: 3, name: 'home', subtype: 'home' }],
        };
        const incoming = data();
        incoming.assets.push({ id: 51, name: 'Truck', subtype: 'vehicle', value: 20000, valueAsOf: '2026-01-01', linkedDebtIds: [10] });
        const { skipped } = await runImport({ mode: 'merge', data: incoming, existing, store: h.store });
        expect(skipped.assets).toBe(1);
        expect(h.created.assets.map(a => a.input.name)).toEqual(['Truck']);
        expect(h.created.assets[0].input.linkedDebtIds).toEqual([7]);
    });
});

describe('settled loans in the import (#946)', () => {
    test('replace: settledLoans follow their debts to the new ids; unknown ones are dropped', async () => {
        const h = makeStore();
        const d = data();
        d.assets[0].soldOn = '2026-06-01';
        d.assets[0].settledLoans = [
            { debtId: 11, accountBalance: 9000, fixedAmount: null, fixedEndDate: null, balanceAsOf: null, archivedOn: null },
            { debtId: 99, accountBalance: 5, fixedAmount: null, fixedEndDate: null, balanceAsOf: null, archivedOn: null },
        ];
        await runImport({ mode: 'replace', data: d, store: h.store });
        const car = h.created.debts.find(x => x.input.name === 'Car loan').row.id;
        expect(h.created.assets[0].input.settledLoans).toEqual([
            { debtId: car, accountBalance: 9000, fixedAmount: null, fixedEndDate: null, balanceAsOf: null, archivedOn: null },
        ]);
    });
});

describe('assets merge key', () => {
    test('name (case-insensitive) and subtype', () => {
        expect(mergeKeyFor('assets', { name: ' Home ', subtype: 'home' })).toBe(mergeKeyFor('assets', { name: 'home', subtype: 'home' }));
        expect(mergeKeyFor('assets', { name: 'Home', subtype: 'land' })).not.toBe(mergeKeyFor('assets', { name: 'Home', subtype: 'home' }));
        expect(mergeKeyFor('assets', { name: '', subtype: 'home' })).toBeNull();
    });
});

describe('assets in the data reset', () => {
    test('assets are a collection the reset deletes', () => {
        expect(RESOURCE_TABLES['/api/assets']).toBe('assets');
        expect(RESOURCE_PARENTS['/api/assets']).toBeUndefined();
        expect(deletionLayers().flat()).toContain('/api/assets');
    });
});

describe('assets in the export', () => {
    function exportPayload(app) {
        let captured = null;
        const RealBlob = global.Blob;
        global.Blob = class { constructor(parts) { captured = parts.join(''); } };
        const create = URL.createObjectURL;
        const revoke = URL.revokeObjectURL;
        const realDocument = global.document;
        URL.createObjectURL = () => 'blob:test';
        URL.revokeObjectURL = () => {};
        global.document = { getElementById: () => null, createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} } };
        try { exportAllJSON(app); } finally {
            global.document = realDocument; global.Blob = RealBlob;
            URL.createObjectURL = create; URL.revokeObjectURL = revoke;
        }
        return JSON.parse(captured);
    }

    test('the backup carries app.assets, and an empty list when there are none', () => {
        const home = data().assets[0];
        expect(exportPayload({ debts: [], assets: [home] }).assets).toEqual([home]);
        expect(exportPayload({ debts: [] }).assets).toEqual([]);
    });
});
