// Shared app fixture for the posted-date / late-item slip projection tests.
// projectionPostedDateBaseline.json was recorded from this fixture with the
// code as it was before the effective-date post-pass existed.

function makePostedDateApp(extra = {}) {
    return {
        accounts: [
            { id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000, interestRate: 1.2 },
            { id: 2, name: 'Savings', type: 'Savings', startingBalance: 5000, interestRate: 0 },
            { id: 3, name: '401k', type: 'Retirement', startingBalance: 20000, interestRate: 0 }
        ],
        incomes: [
            { id: 9, name: 'Pay', amount: 2000, frequency: 'monthly', firstPayDate: '2026-01-05', accountId: 1, category: 'Income' },
            { id: 10, name: 'Job', amount: 1500, frequency: 'biweekly', firstPayDate: '2026-11-24', accountId: 1, category: 'Income' }
        ],
        bills: [{ id: 20, name: 'Power', amount: 120, dueDay: 4, accountId: 1, category: 'Utilities' },
            { id: 21, name: 'Water', amount: 40, dueDay: 8, accountId: 1, category: 'Utilities' }],
        recurringTemplates: [{
            id: 30, name: 'To savings', type: 'transfer', amount: 200, frequency: 'monthly', dayOfMonth: 7,
            accountId: 1, targetAccountId: 2, startDate: '2026-01-01', skippedMonths: [], paidMonths: [], category: 'Transfer'
        }],
        debts: [
            { id: 40, name: 'Card', accountBalance: 3000, interestRate: 20, minimumPayment: 75, dueDate: 6, accountId: 1 },
            {
                id: 41, name: '401k loan', debtType: 'retirementLoan', accountBalance: 4000, interestRate: 6,
                minimumPayment: 0, retirementAccountId: 3, incomeId: 10, paycheckPayment: 45, loanPayments: 100,
                debtStartDate: '2026-11-24'
            }
        ],
        transfers: [], bonuses: [], expenses: [], manualTransactions: [], emergencyFunds: [], sinkingFunds: [],
        reconciliations: [{ id: 50, accountId: 1, date: '2026-12-03', previousBalance: 1000, statementBalance: 1000, difference: 0, note: '' }],
        ledgerAmountOverrides: {},
        // Cleared without a postedDate: must keep its scheduled date.
        ledgerClearedTransactions: { 'bill|20|1|2026-12-04': { clearedAt: '2026-12-04T10:00:00.000Z' } },
        settings: [],
        ...extra
    };
}

module.exports = { makePostedDateApp };
