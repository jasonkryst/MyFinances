// How each debt is paid decides which figure each page uses: the true minimum
// (debt-to-income), the planned payment (cash flow) or the engine's input (plan).
const {
    engineDebts, engineRequiredPayment, totalMinimumPayment, totalPlannedPayment, statementPaidCount, statementPaidNote, planBudget,
} = require('../../src/loanEngineInput.js');
const { currentPlannedPayment, plannedDebtPayment, buildPayoffSchedule } = require('../../src/debtPayoffSchedule.js');
const { computeDebtFingerprint } = require('../../src/planHistoryCompare.js');

const base = { debtType: 'creditCard', accountBalance: 1000, interestRate: 10, dueDate: 15 };
const minimum = { ...base, id: 1, name: 'Min', minimumPayment: 50, paymentMethod: 'minimum', paymentAmount: null };
const fixed = { ...base, id: 2, name: 'Fixed', minimumPayment: 35, paymentMethod: 'fixed', paymentAmount: 150 };
const statement = { ...base, id: 3, name: 'Full', minimumPayment: 25, paymentMethod: 'statement', paymentAmount: 800 };
const app = (debts) => ({ debts, incomes: [], accounts: [], settings: [] });

describe('totals by payment method', () => {
    const all = app([minimum, fixed, statement]);

    test('the true minimum and the planned payment are separate totals', () => {
        expect(totalMinimumPayment(all)).toBe(110);
        expect(totalPlannedPayment(all)).toBe(1000);
        expect(totalPlannedPayment(all, [fixed])).toBe(150);
    });

    test('the engine gets the planned payment and no statement-paid debt', () => {
        const before = JSON.stringify(all.debts);
        expect(engineDebts(all).map(d => [d.name, d.minimumPayment])).toEqual([['Min', 50], ['Fixed', 150]]);
        expect(engineRequiredPayment(all)).toBe(200);
        expect(JSON.stringify(all.debts)).toBe(before);
    });

    test('a debt paid the minimum reaches the engine untouched', () => {
        expect(engineDebts(app([minimum]))[0]).toBe(minimum);
    });

    test('only statement-paid debts: nothing for the engine', () => {
        expect(engineDebts(app([statement]))).toEqual([]);
        expect(engineRequiredPayment(app([statement]))).toBe(0);
    });

    test('the plan on screen decides the note: a card it still includes is not called missing', () => {
        const switched = { ...app([minimum, statement, { ...statement, id: 4 }]), lastWorkingDebts: [{ id: 1 }, { id: 3 }] };
        expect(statementPaidNote(switched)).toBe('1 card paid by statement balance is not in this plan.');
        expect(statementPaidNote({ ...switched, lastWorkingDebts: [{ id: 3 }, { id: 4 }] })).toBe('');
        expect(statementPaidCount(switched)).toBe(2);
    });

    test('the plan budget is what is left after everything the plan does not pay', () => {
        // 3000 - 500 - 200 - the statement card's 800; the plan itself pays the 50 and the 150.
        const a = { ...all, bills: [{ amount: 500 }], expenses: [{ budgetAmount: 200 }] };
        expect(planBudget(a, 3000)).toBe(1500);
        expect(planBudget(app([minimum, { ...statement, archived: true }]), 3000)).toBe(3000);
        expect(planBudget(a, 1000)).toBe(0);
    });

    test('the note counts active statement-paid debts', () => {
        expect(statementPaidCount(app([minimum, fixed]))).toBe(0);
        expect(statementPaidCount(app([statement, { ...statement, id: 4 }, { ...statement, id: 5, archived: true }]))).toBe(2);
        expect(statementPaidNote(app([minimum]))).toBe('');
        expect(statementPaidNote(app([statement]))).toBe('1 card paid by statement balance is not in this plan.');
        expect(statementPaidNote(app([statement, { ...statement, id: 4 }]))).toBe('2 cards paid by statement balance are not in this plan.');
    });
});

describe('a debt that costs nothing more', () => {
    const paidOff = { ...fixed, accountBalance: 0, minimumPayment: 0 };

    test('a paid-off fixed debt costs its minimum, as in the Ledger, and the engine asks nothing for it', () => {
        const a = app([minimum, paidOff]);
        expect(currentPlannedPayment(paidOff, [])).toBe(0);
        expect(buildPayoffSchedule({ ...paidOff, balanceAsOf: '2026-01-10' }, '2026-01-10').amountForMonth(2026, 1)).toBe(0);
        expect(totalPlannedPayment(a)).toBe(50);
        expect(engineRequiredPayment(a)).toBe(50);
        expect(currentPlannedPayment({ ...paidOff, minimumPayment: 35 }, [])).toBe(35);
    });

    test('past months keep the fixed amount, and a statement card repeats at a $0 balance', () => {
        expect(plannedDebtPayment(paidOff, [])).toBe(150);
        expect(currentPlannedPayment({ ...statement, accountBalance: 0 }, [])).toBe(800);
        expect(currentPlannedPayment(fixed, [])).toBe(150);
    });

    test('an archived debt is in neither monthly total', () => {
        const a = app([minimum, { ...statement, archived: true }]);
        expect(totalPlannedPayment(a)).toBe(50);
        expect(totalMinimumPayment(a)).toBe(50);
    });
});

describe('computeDebtFingerprint', () => {
    test('is unchanged for the minimum method, so saved plans do not turn stale', () => {
        const old = { ...base, id: 1, name: 'Min', minimumPayment: 50 };
        expect(computeDebtFingerprint([minimum])).toBe('1|1000|10|50|||false|0');
        expect(computeDebtFingerprint([old])).toBe('1|1000|10|50|||false|0');
    });

    test('changes with the method and the amount', () => {
        const prints = [
            { ...fixed, paymentMethod: 'minimum', paymentAmount: null }, fixed,
            { ...fixed, paymentAmount: 160 }, { ...fixed, paymentMethod: 'statement' },
        ].map(d => computeDebtFingerprint([d]));
        expect(new Set(prints).size).toBe(4);
    });
});
