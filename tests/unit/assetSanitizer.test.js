// #936: physical assets (home, vehicle, ...) and the snapshot property field.
const { sanitizeAsset, isValidAsset, sanitizeNetWorthSnapshot, sanitizeParsedState } = require('../../src/sanitizers.js');

const base = { name: 'Car', subtype: 'vehicle', value: 20000, valueAsOf: '2026-01-01' };

describe('sanitizeAsset', () => {
    test('a vehicle defaults to depreciating 15% a year', () => {
        expect(sanitizeAsset(base, 1)).toEqual({
            id: 1, name: 'Car', subtype: 'vehicle', value: 20000, valueAsOf: '2026-01-01',
            valueModel: 'depreciate', annualRatePct: 15, salvageValue: null,
            purchasePrice: null, purchaseDate: null, linkedDebtIds: [], valueHistory: [], soldOn: null, settledLoans: []
        });
    });

    test('a home defaults to appreciating 3%; an unknown subtype is a manual Other', () => {
        expect(sanitizeAsset({ ...base, subtype: 'home' }, 1)).toMatchObject({ subtype: 'home', valueModel: 'appreciate', annualRatePct: 3 });
        expect(sanitizeAsset({ ...base, subtype: 'yacht' }, 1)).toMatchObject({ subtype: 'other', valueModel: 'manual', annualRatePct: 0 });
    });

    test('an explicit model and rate win over the subtype defaults', () => {
        expect(sanitizeAsset({ ...base, subtype: 'home', valueModel: 'manual', annualRatePct: 0 }, 1))
            .toMatchObject({ valueModel: 'manual', annualRatePct: 0 });
    });

    test('clamps the rate to 0-50 and the value to >= 0', () => {
        expect(sanitizeAsset({ ...base, annualRatePct: 80 }, 1).annualRatePct).toBe(50);
        expect(sanitizeAsset({ ...base, annualRatePct: -2 }, 1).annualRatePct).toBe(0);
        expect(sanitizeAsset({ ...base, value: -5 }, 1).value).toBe(0);
    });

    test('valueHistory is sorted, deduped by date (last wins), capped at the newest 120, invalid entries dropped', () => {
        const history = [];
        for (let i = 0; i < 130; i++) {
            const d = new Date(Date.UTC(2010, 0, 1 + i * 20)).toISOString().slice(0, 10);
            history.push({ date: d, value: i });
        }
        history.reverse();
        history.push({ date: history[0].date, value: 999 }); // same date as the newest: last wins
        history.push({ date: 'nope', value: 5 });
        history.push({ date: '2015-01-01', value: 'abc' });
        const out = sanitizeAsset({ ...base, valueHistory: history }, 1).valueHistory;
        expect(out).toHaveLength(120);
        const dates = out.map(e => e.date);
        expect([...dates].sort()).toEqual(dates);
        expect(new Set(dates).size).toBe(120);
        expect(out[out.length - 1]).toEqual({ date: history[0].date, value: 999 });
        expect(out[0].date).toBe(new Date(Date.UTC(2010, 0, 1 + 10 * 20)).toISOString().slice(0, 10));
    });

    test('linkedDebtIds are deduped integers', () => {
        expect(sanitizeAsset({ ...base, linkedDebtIds: ['3', 3, 'x', 4] }, 1).linkedDebtIds).toEqual([3, 4]);
        expect(sanitizeAsset({ ...base, linkedDebtIds: 'nope' }, 1).linkedDebtIds).toEqual([]);
    });

    test('keeps the optional numbers and dates', () => {
        const out = sanitizeAsset({ ...base, salvageValue: 3000, purchasePrice: 25000, purchaseDate: '2024-05-01', soldOn: '2027-02-01' }, 1);
        expect(out).toMatchObject({ salvageValue: 3000, purchasePrice: 25000, purchaseDate: '2024-05-01', soldOn: '2027-02-01' });
    });
});

describe('isValidAsset', () => {
    test('needs a name and an as-of date', () => {
        expect(isValidAsset(sanitizeAsset(base, 1))).toBe(true);
        expect(isValidAsset(sanitizeAsset({ ...base, name: '  ' }, 1))).toBe(false);
        expect(isValidAsset(sanitizeAsset({ ...base, valueAsOf: null }, 1))).toBe(false);
        expect(isValidAsset(null)).toBe(false);
    });
});

describe('sanitizeNetWorthSnapshot propertyAssets', () => {
    test('absent stays null (saved before assets existed); a number is kept', () => {
        expect(sanitizeNetWorthSnapshot({ date: '2026-09-30', totalAssets: 1 }).propertyAssets).toBeNull();
        expect(sanitizeNetWorthSnapshot({ date: '2026-09-30', totalAssets: 1, propertyAssets: 1234.5 }).propertyAssets).toBe(1234.5);
        expect(sanitizeNetWorthSnapshot({ date: '2026-09-30', totalAssets: 1, propertyAssets: 0 }).propertyAssets).toBe(0);
    });
});

describe('sanitizeParsedState assets', () => {
    test('keeps valid assets and drops invalid ones with a warning', () => {
        const warnings = [];
        const out = sanitizeParsedState({ assets: [base, { name: '', valueAsOf: '2026-01-01' }] }, warnings);
        expect(out.assets).toHaveLength(1);
        expect(out.assets[0].name).toBe('Car');
        expect(warnings.some(w => w.kind === 'rejected' && w.recordType === 'Asset')).toBe(true);
    });
});

// #946: what a sale settled, so Undo sale can put each loan back exactly.
describe('sanitizeAsset settledLoans', () => {
    const loan = { debtId: 7, accountBalance: 250000, fixedAmount: null, fixedEndDate: null, balanceAsOf: '2026-11-01', archivedOn: null };

    test('keeps each loan\'s values before the sale', () => {
        expect(sanitizeAsset({ ...base, settledLoans: [loan] }, 1).settledLoans).toEqual([loan]);
    });

    test('a fixed-amount loan keeps its amount and end date', () => {
        const fixed = { debtId: 8, accountBalance: null, fixedAmount: 450, fixedEndDate: '2028-05-01', balanceAsOf: null, archivedOn: null };
        expect(sanitizeAsset({ ...base, settledLoans: [fixed] }, 1).settledLoans).toEqual([fixed]);
    });

    test('drops entries without a usable debt id, and duplicates of one debt (the first wins)', () => {
        const out = sanitizeAsset({ ...base, settledLoans: [null, 'x', { debtId: 'abc' }, loan, { ...loan, accountBalance: 1 }] }, 1).settledLoans;
        expect(out).toEqual([loan]);
    });

    test('bad numbers and dates become null; a negative balance clamps to 0', () => {
        const out = sanitizeAsset({ ...base, settledLoans: [{ debtId: '9', accountBalance: -5, fixedAmount: 'x', fixedEndDate: '2026-13-40', balanceAsOf: 'soon', archivedOn: 7 }] }, 1).settledLoans;
        expect(out).toEqual([{ debtId: 9, accountBalance: 0, fixedAmount: null, fixedEndDate: null, balanceAsOf: null, archivedOn: null }]);
    });

    test('not an array, or missing, is an empty list; at most 50 loans are kept', () => {
        expect(sanitizeAsset({ ...base, settledLoans: 'nope' }, 1).settledLoans).toEqual([]);
        const many = Array.from({ length: 60 }, (_, i) => ({ ...loan, debtId: i + 1 }));
        expect(sanitizeAsset({ ...base, settledLoans: many }, 1).settledLoans).toHaveLength(50);
    });
});
