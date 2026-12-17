// #853: the engine options a committed plan needs. Without them every result
// must stay exactly as it was.
process.env.TZ = 'UTC';
const DebtCalculator = require('../../src/debtCalculator.js');

const NOW = new Date('2026-12-10T12:00:00Z');
beforeAll(() => { jest.useFakeTimers(); jest.setSystemTime(NOW); });
afterAll(() => jest.useRealTimers());

const debt = (o = {}) => ({ id: 1, name: 'A', accountBalance: 1000, minimumPayment: 100, interestRate: 0, priority: 1, ...o });
const paid = (plan, month, index) => plan[month - 1].payments.find(p => p.debtIndex === index)?.payment ?? 0;
const balance = (plan, month, index) => plan[month - 1].payments.find(p => p.debtIndex === index)?.balance;

describe('without options', () => {
    const mixed = () => [
        debt({ interestRate: 22 }),
        debt({ id: 2, name: 'Promo', accountBalance: 1500, interestRate: 25, promoRate: 0, promoEndDate: '2027-02-10', deferredInterest: true, deferredInterestAccrued: 40, priority: 2 }),
        { id: 3, name: 'Rent', debtType: 'fixedAmount', fixedAmount: 50, fixedStartDate: '2026-11-01', fixedEndDate: '2027-03-31', accountBalance: 0 },
        debt({ id: 4, name: 'Loan', debtType: 'retirementLoan', accountBalance: 900, interestRate: 8, rankingRate: 7, priority: 4 }),
    ];
    test.each(['avalanche', 'snowball', 'priority-lowest', 'priority-highest'])('%s gives the same plan', (strategy) => {
        const base = DebtCalculator.calculatePaymentPlan(mixed(), 600, strategy, [0, 200]);
        expect(DebtCalculator.calculatePaymentPlan(mixed(), 600, strategy, [0, 200], {})).toEqual(base);
        expect(DebtCalculator.calculatePaymentPlan(mixed(), 600, strategy, [0, 200], { startMonth: '2026-12', settledMonths: [0, 0, 0, 0] })).toEqual(base);
        expect(base.paymentPlan[0].date).toEqual(new Date(2026, 11, 1));
    });
});

describe('startMonth', () => {
    test('sets the first month and counts on from it', () => {
        const { paymentPlan } = DebtCalculator.calculatePaymentPlan([debt()], 400, 'avalanche', 0, { startMonth: '2027-11' });
        expect(paymentPlan.map(m => m.date)).toEqual([new Date(2027, 10, 1), new Date(2027, 11, 1), new Date(2028, 0, 1)]);
    });
    test('uses the promo rate of the plan month, not of today', () => {
        const d = debt({ interestRate: 24, promoRate: 0, promoEndDate: '2027-01-31' });
        const interest = start => DebtCalculator.calculatePaymentPlan([d], 400, 'avalanche', 0, { startMonth: start }).paymentPlan[0].payments[0].interest;
        expect(interest('2027-01')).toBe(0);
        expect(interest('2027-02')).toBeGreaterThan(15);
    });
});

describe('settledMonths', () => {
    const two = () => [debt(), debt({ id: 2, name: 'B', priority: 2 })];
    test('a settled month takes its share of the money but leaves the balance alone', () => {
        const { paymentPlan, workingDebts } = DebtCalculator.calculatePaymentPlan(two(), 500, 'priority-lowest', 0, { settledMonths: [1, 0] });
        expect([paid(paymentPlan, 1, 0), paid(paymentPlan, 1, 1)]).toEqual([400, 100]);
        expect([balance(paymentPlan, 1, 0), balance(paymentPlan, 1, 1)]).toEqual([1000, 900]);
        expect(paid(paymentPlan, 2, 0)).toBe(400);
        expect(balance(paymentPlan, 2, 0)).toBe(600);
        expect(workingDebts[0].totalPrincipal).toBeCloseTo(1000, 2);
    });
    // The recorded balance can be far below what was owed that month. Its money must not
    // spill to the next debt, which would then look paid off too early.
    test('a nearly cleared debt keeps the whole share it was due', () => {
        const debts = [debt({ accountBalance: 30 }), debt({ id: 2, name: 'B', priority: 2 })];
        const { paymentPlan, workingDebts } = DebtCalculator.calculatePaymentPlan(debts, 500, 'priority-lowest', [50], { settledMonths: [1] });
        expect(paymentPlan[0].payments[0]).toMatchObject({ payment: 450, principal: 450, interest: 0, balance: 30, paidOff: false });
        expect([paid(paymentPlan, 1, 1), balance(paymentPlan, 1, 1)]).toEqual([100, 900]);
        expect(paymentPlan[1].payments[0]).toMatchObject({ payment: 30, balance: 0, paidOff: true });
        expect(paid(paymentPlan, 2, 1)).toBe(470);
        expect(workingDebts[0].paidOffMonth).toBe(2);
    });
    test.each(['priority-lowest', 'snowball'])('a debt already at $0 keeps its share of its settled months only (%s)', (strategy) => {
        const debts = [debt({ accountBalance: 0 }), debt({ id: 2, name: 'B', priority: 2 })];
        const { paymentPlan } = DebtCalculator.calculatePaymentPlan(debts, 500, strategy, 0, { settledMonths: [1, 0] });
        expect([paid(paymentPlan, 1, 0), paid(paymentPlan, 1, 1)]).toEqual([400, 100]);
        expect([paid(paymentPlan, 2, 0), paid(paymentPlan, 2, 1)]).toEqual([0, 500]);
    });
    test('no interest, and no deferred interest, is added in a settled month', () => {
        const d = debt({ interestRate: 24, promoRate: 0, promoEndDate: '2026-12-20', deferredInterest: true, deferredInterestAccrued: 75 });
        const { paymentPlan, workingDebts } = DebtCalculator.calculatePaymentPlan([d], 200, 'avalanche', 0, { settledMonths: [1] });
        expect(balance(paymentPlan, 1, 0)).toBe(1000);
        expect(workingDebts[0].deferredCharged).toBe(0);
        expect(paymentPlan[0].payments[0].deferredInterestCharged).toBeUndefined();
    });
});

describe('noExtra', () => {
    test('the debt gets only its minimum; the extra and the lump sum go to the next one', () => {
        const debts = [debt({ noExtra: true }), debt({ id: 2, name: 'B', priority: 2 })];
        const { paymentPlan } = DebtCalculator.calculatePaymentPlan(debts, 500, 'priority-lowest', [50]);
        expect([paid(paymentPlan, 1, 0), paid(paymentPlan, 1, 1)]).toEqual([100, 450]);
        expect(paymentPlan[0].stimulusApplied).toEqual({ B: 50 });
    });
});
