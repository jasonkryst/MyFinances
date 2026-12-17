// #853: a lump sum belongs to a calendar month, however long the app stays open.
process.env.TZ = 'UTC';
jest.mock('../../src/postgresSync.js', () => ({ pgPut: jest.fn(), pgPatch: jest.fn(), pgDelete: jest.fn(), pgPost: jest.fn(), pgCreate: jest.fn() }));
jest.mock('../../src/ui.js', () => ({ showAlertModal: jest.fn() }));
const { planStimulus, stimulusIndex } = require('../../src/loanEngineInput.js');
const { recalculatePaymentPlan } = require('../../src/strategyPlanCalculation.js');

const at = iso => jest.setSystemTime(new Date(`${iso}T12:00:00Z`));
beforeEach(() => { jest.useFakeTimers(); at('2027-01-05'); global.DebtCalculator = require('../../src/debtCalculator.js'); });
afterEach(() => { jest.useRealTimers(); delete global.DebtCalculator; });

describe('planStimulus', () => {
    test('moves a list from an earlier month up and drops the months that passed', () => {
        const app = { perMonthStimulus: [7, 0, 1000], _stimulusStartMonth: '2026-12' };
        expect(planStimulus(app)).toEqual([0, 1000]);
        expect(app).toEqual({ perMonthStimulus: [0, 1000], _stimulusStartMonth: '2027-01' });
        expect(planStimulus(app)).toEqual([0, 1000]);
    });
    test('a list with no month starts now; an empty one is 0', () => {
        const app = { perMonthStimulus: [5] };
        expect(planStimulus(app)).toEqual([5]);
        expect(app._stimulusStartMonth).toBe('2027-01');
        expect(planStimulus({ perMonthStimulus: [] })).toBe(0);
        expect(planStimulus({})).toBe(0);
    });
    test('a list from a later month (another time zone) is left alone', () => {
        const app = { perMonthStimulus: [5], _stimulusStartMonth: '2027-02' };
        expect(planStimulus(app)).toEqual([5]);
        expect(app._stimulusStartMonth).toBe('2027-02');
    });
});

describe('stimulusIndex', () => {
    test('finds a month by its date, across a year end', () => {
        const app = { _stimulusStartMonth: '2026-12' };
        expect([[2026, 11], [2027, 0], [2027, 1], [2026, 10]].map(([y, m]) => stimulusIndex(app, new Date(y, m, 1)))).toEqual([0, 1, 2, -1]);
        expect(stimulusIndex({}, new Date(2027, 2, 1))).toBe(2);
    });
});

describe('the inputs of the plan on screen', () => {
    const debt = { id: 1, name: 'A', accountBalance: 1000, minimumPayment: 50, interestRate: 0 };
    test('are remembered as a copy, with their month', () => {
        const app = { debts: [debt], incomes: [], accounts: [], settings: [] };
        const stimulus = [0, 20];
        recalculatePaymentPlan(app, { monthlyPayment: 200, strategy: 'snowball', stimulus });
        stimulus[1] = 99;
        expect(app._planInputs).toEqual({ monthlyPayment: 200, strategy: 'snowball', stimulus: [0, 20], month: '2027-01' });
        recalculatePaymentPlan(app, { monthlyPayment: 1, strategy: 'avalanche', stimulus: 0 });
        expect(app._planInputs.monthlyPayment).toBe(200);
    });
});
