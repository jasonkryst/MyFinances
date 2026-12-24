// #957: the shape of a saved scenario and of each change it holds.
const {
    sanitizeAdjustment, sanitizeAdjustments, adjustmentsForJson, sanitizeScenario, isValidScenario, sanitizeParsedState,
    MAX_ADJUSTMENTS, SCENARIO_NAME_MAX
} = require('../../src/sanitizers.js');
const { remapScenarioIds, CRUD_RESOURCES } = require('../../src/importCore.js');
const { mergeKeyFor } = require('../../src/mergeDedupe.js');
const { adjustmentError, compareScenario } = require('../../src/scenarioCore.js');

describe('sanitizeAdjustment', () => {
    test('keeps exactly the fields of each kind', () => {
        expect(sanitizeAdjustment({ kind: 'incomeChange', incomeId: '5', from: '2027-01-01', amount: '3500.456', extra: 1 }))
            .toEqual({ kind: 'incomeChange', incomeId: 5, from: '2027-01-01', amount: 3500.46 });
        expect(sanitizeAdjustment({ kind: 'incomeChange', incomeId: 5, from: '2027-01-01', ends: true, amount: 9 }))
            .toEqual({ kind: 'incomeChange', incomeId: 5, from: '2027-01-01', ends: true });
        expect(sanitizeAdjustment({ kind: 'newRecurring', name: ' Gym ', isIncome: 'yes', amount: 40, frequency: 'monthly', start: '2027-01-01', accountId: 3 }))
            .toEqual({ kind: 'newRecurring', name: 'Gym', isIncome: false, amount: 40, frequency: 'monthly', start: '2027-01-01', end: null, accountId: 3 });
        expect(sanitizeAdjustment({ kind: 'oneOff', name: 'Car', date: '2027-03-01', amount: -900, accountId: 3 }))
            .toEqual({ kind: 'oneOff', name: 'Car', date: '2027-03-01', amount: -900, accountId: 3 });
        expect(sanitizeAdjustment({ kind: 'debtExtra', debtId: 9, amount: 100 })).toEqual({ kind: 'debtExtra', debtId: 9, amount: 100 });
        expect(sanitizeAdjustment({ kind: 'refinance', debtId: 9, from: '2027-01-01', ratePct: 4.5 }))
            .toEqual({ kind: 'refinance', debtId: 9, from: '2027-01-01', ratePct: 4.5 });
    });

    test('an unknown kind, or not an object, is dropped', () => {
        expect(sanitizeAdjustment({ kind: 'deleteEverything' })).toBeNull();
        expect(sanitizeAdjustment(null)).toBeNull();
        expect(sanitizeAdjustment('debtExtra')).toBeNull();
        expect(sanitizeAdjustments([{ kind: 'x' }, { kind: 'debtExtra', debtId: 1, amount: 5 }, 7])).toHaveLength(1);
    });

    test('a bad value stays recognisable so the page can say why the change does not apply', () => {
        const a = sanitizeAdjustment({ kind: 'oneOff', name: 'x', date: '2027-02-30', amount: 'lots', accountId: -4 });
        expect(a.date).toBe('');
        expect(Number.isNaN(a.amount)).toBe(true);
        expect(a.accountId).toBeNull();
        expect(sanitizeAdjustment({ kind: 'debtExtra', debtId: 1.5, amount: 2e9 }).debtId).toBeNull();
        expect(Number.isNaN(sanitizeAdjustment({ kind: 'debtExtra', debtId: 1, amount: 2e9 }).amount)).toBe(true);
        expect(sanitizeAdjustment({ kind: 'newRecurring', frequency: 'hourly', end: 'soon' })).toMatchObject({ frequency: 'monthly', end: null });
    });

    test('a list is cut at the change limit', () => {
        const list = Array.from({ length: MAX_ADJUSTMENTS + 5 }, (_, i) => ({ kind: 'debtExtra', debtId: 1, amount: i + 1 }));
        expect(sanitizeAdjustments(list)).toHaveLength(MAX_ADJUSTMENTS);
        expect(sanitizeAdjustments('nope')).toEqual([]);
    });

    test('JSON keeps a bad amount as null, and reading it back gives NaN again', () => {
        const json = adjustmentsForJson([{ kind: 'debtExtra', debtId: 1, amount: 'x' }]);
        expect(json).toEqual([{ kind: 'debtExtra', debtId: 1, amount: null }]);
        expect(Number.isNaN(sanitizeAdjustments(JSON.parse(JSON.stringify(json)))[0].amount)).toBe(true);
    });
});

describe('sanitizeScenario / isValidScenario', () => {
    test('trims and caps the name, bounds the horizon', () => {
        const s = sanitizeScenario({ id: '4', name: `  ${'n'.repeat(200)}  `, horizon: '60', adjustments: [] }, 1);
        expect(s.id).toBe(4);
        expect(s.name).toHaveLength(SCENARIO_NAME_MAX);
        expect(s.horizon).toBe(60);
        expect(sanitizeScenario({ name: 'a', horizon: 13 }, 2)).toEqual({ id: 2, name: 'a', adjustments: [], horizon: 12 });
    });

    test('a scenario needs a name', () => {
        expect(isValidScenario(sanitizeScenario({ name: 'Raise' }, 1))).toBe(true);
        expect(isValidScenario(sanitizeScenario({ name: '   ' }, 1))).toBe(false);
        expect(isValidScenario(null)).toBe(false);
    });

    test('a backup keeps its scenarios and warns about a nameless one', () => {
        const warnings = [];
        const data = sanitizeParsedState({ scenarios: [{ id: 1, name: 'Keep', adjustments: [] }, { id: 2, adjustments: [] }] }, warnings);
        expect(data.scenarios.map(s => s.name)).toEqual(['Keep']);
        expect(JSON.stringify(warnings)).toMatch(/Scenario/);
    });
});

describe('a saved change, reopened, is checked against the data as it is now', () => {
    const app = {
        debts: [{ id: 9, name: 'Card', accountBalance: 1000, interestRate: 20, minimumPayment: 40, debtType: 'creditCard' }],
        incomes: [], accounts: []
    };
    test('a change whose debt still exists applies; one whose debt is gone does not', () => {
        const [kept, gone] = sanitizeAdjustments(JSON.parse(JSON.stringify(adjustmentsForJson([
            { kind: 'debtExtra', debtId: '9', amount: 50 }, { kind: 'debtExtra', debtId: 10, amount: 50 }
        ]))));
        expect(adjustmentError(app, kept)).toBeNull();
        expect(adjustmentError(app, gone)).toBe('debt');
    });
    test('the comparison skips a change that no longer applies', () => {
        const r = compareScenario(app, [{ kind: 'debtExtra', debtId: 10, amount: 50 }], { horizon: 12, now: new Date(2027, 0, 15) });
        expect(r.skipped.map(s => s.index)).toEqual([0]);
    });
});

describe('import and merge', () => {
    test('ids move to the imported records; one not imported becomes null', () => {
        const maps = { accounts: new Map([['1', 101]]), incomes: new Map([['2', 202]]), debts: new Map([['3', 303]]) };
        const out = remapScenarioIds({ name: 'x', adjustments: [
            { kind: 'incomeChange', incomeId: 2, from: '2027-01-01', amount: 1 },
            { kind: 'oneOff', accountId: 1, date: '2027-01-01', amount: 1, name: 'a' },
            { kind: 'debtExtra', debtId: 3, amount: 1 },
            { kind: 'refinance', debtId: 4, from: '2027-01-01', ratePct: 1 },
            { kind: 'newRecurring', accountId: null }
        ] }, maps);
        expect(out.adjustments.map(a => a.incomeId ?? a.accountId ?? a.debtId ?? null)).toEqual([202, 101, 303, null, null]);
        expect(remapScenarioIds(null, maps)).toBeNull();
        expect(remapScenarioIds({ name: 'x' }, maps)).toEqual({ name: 'x' });
    });

    test('scenarios are imported after the records they name', () => {
        const order = CRUD_RESOURCES.map(r => r.field);
        for (const before of ['incomes', 'debts']) expect(order.indexOf(before)).toBeLessThan(order.indexOf('scenarios'));
    });

    test('merge treats a scenario with the same name as a duplicate', () => {
        expect(mergeKeyFor('scenarios', { name: ' Plan B ' })).toBe(mergeKeyFor('scenarios', { name: 'plan b' }));
        expect(mergeKeyFor('scenarios', { name: 'A' })).not.toBe(mergeKeyFor('scenarios', { name: 'B' }));
    });
});
