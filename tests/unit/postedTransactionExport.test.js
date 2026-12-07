// Posted transactions (#810) travel in the full JSON backup.
import { exportAllJSON } from '../../src/dataExport.js';

function exportPayload(app) {
    let captured = null;
    const RealBlob = global.Blob;
    global.Blob = class { constructor(parts) { captured = parts.join(''); } };
    const create = URL.createObjectURL;
    const revoke = URL.revokeObjectURL;
    const realDocument = global.document;
    URL.createObjectURL = () => 'blob:test';
    URL.revokeObjectURL = () => {};
    // The plain node environment has no DOM: stub the few calls the export makes.
    global.document = {
        getElementById: () => null,
        createElement: () => ({ click() {} }),
        body: { appendChild() {}, removeChild() {} }
    };
    try {
        exportAllJSON(app);
    } finally {
        global.document = realDocument;
        global.Blob = RealBlob;
        URL.createObjectURL = create;
        URL.revokeObjectURL = revoke;
    }
    return JSON.parse(captured);
}

const row = { id: 1, accountId: 2, sourceType: 'bill', sourceId: 7, occurrenceDate: '2026-03-31', postedDate: '2026-04-02', amount: -45.5, name: 'Rent' };

describe('exportAllJSON', () => {
    test('includes the posted transactions', () => {
        const payload = exportPayload({ debts: [], postedTransactions: [row] });
        expect(payload.postedTransactions).toEqual([row]);
    });

    test('an app with none exports an empty list, not a missing field', () => {
        expect(exportPayload({ debts: [] }).postedTransactions).toEqual([]);
        expect(exportPayload({ debts: [], postedTransactions: null }).postedTransactions).toEqual([]);
    });
});
