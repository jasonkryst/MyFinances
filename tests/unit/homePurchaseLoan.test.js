// Home Purchase back-end DTI counts a 401(k) loan's repayment (derived from its
// income's frequency), like the Health mortgage panel.
jest.mock('../../src/ui.js', () => ({ showAlertModal: jest.fn(), showDeleteConfirmModal: jest.fn() }));
jest.mock('../../src/health.js', () => ({
    mortgageFrontEndStatus: () => ({ cls: 'x' }),
    mortgageBackEndStatus: () => ({ cls: 'x' }),
}));

const { computeMortgageAffordability, computeDebtsToClearForQualifying } = require('../../src/homePurchase.js');

const NOW = new Date();
const incomes = [{ id: 1, name: 'Job', amount: 6000, frequency: 'monthly', firstPayDate: '2020-01-01' }];
const card = { id: 1, name: 'Car', debtType: 'creditCard', accountBalance: 8000, minimumPayment: 200 };
const loan = {
    id: 2, name: '401k loan', debtType: 'retirementLoan', accountBalance: 5000, minimumPayment: 0,
    incomeId: 1, retirementAccountId: 9, paycheckPayment: 300, loanPayments: 20,
};
const app = (debts) => ({ incomes, bonuses: [], debts });

describe('home purchase DTI with a 401(k) loan', () => {
    test('unchanged without a loan', () => {
        const a = computeMortgageAffordability(app([card]), { housingCostEstimate: 1800 });
        expect(a.totalDebtMin).toBe(200);
    });

    test('adds the loan repayment (monthly income frequency: 300 x 12 / 12)', () => {
        const a = computeMortgageAffordability(app([card, loan]), { housingCostEstimate: 1800 });
        expect(a.totalDebtMin).toBe(500);
        const b = computeMortgageAffordability(app([card]), { housingCostEstimate: 1800 });
        expect(a.backEndRatio).toBeGreaterThan(b.backEndRatio);
        expect(a.backEndRatio - b.backEndRatio).toBeCloseTo(300 / a.monthlyIncome, 10);
    });

    test('an archived loan is ignored', () => {
        const a = computeMortgageAffordability(app([card, { ...loan, archived: true }]), { housingCostEstimate: 0 });
        expect(a.totalDebtMin).toBe(200);
    });

    test('the loan is listed among debts to clear', () => {
        const r = computeDebtsToClearForQualifying(app([card, loan]), 5000, 6000);
        expect(r.alreadyQualifies).toBe(false);
        expect(r.steps.map(s => s.debtName)).toContain('401k loan');
    });
});
