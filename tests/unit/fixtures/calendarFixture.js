// #864: one app-shaped state with every calendar event type, shared by the
// golden-file test (tests/unit/fixtures/calendar-short.ics) and the detailed
// description tests. `now` is fixed so the output is byte-stable.
const NOW = new Date(2026, 10, 24, 12);

const STATE = {
    persons: [{ id: 1, name: 'Alex' }, { id: 2, name: 'Sam' }],
    accounts: [
        { id: 9, name: 'Checking; main, joint', type: 'Checking', startingBalance: 3000 },
        { id: 10, name: 'Savings', type: 'Savings', startingBalance: 500 },
    ],
    bills: [{ id: 11, name: 'Power', amount: 80, dueDay: 15, category: 'Utilities', accountId: 9 }],
    debts: [
        { id: 21, name: 'Card', dueDate: 12, minimumPayment: 35, accountBalance: 900, originalBalance: 1200,
            interestRate: 24.99, promoRate: 0, promoEndDate: '2027-03-31', debtType: 'creditCard',
            balanceAsOf: '2026-11-01', category: 'Credit Card', accountId: 9, personIds: [1, 2],
            ownershipSplit: { 1: 0.7, 2: 0.3 }, notes: 'Autopay on, 2nd card 😀' },
        { id: 22, name: 'Loan', debtType: 'retirementLoan', accountBalance: 2600, originalBalance: 2600,
            interestRate: 4, incomeId: 31, retirementAccountId: 10, loanPayments: 26, paycheckPayment: 100,
            debtStartDate: '2026-01-01', minimumPayment: 0, personIds: [1] },
    ],
    recurringTemplates: [
        { id: 41, name: 'Stream', type: 'subscription', amount: 15, frequency: 'monthly', dayOfMonth: 5,
            category: 'Subscriptions', accountId: 9, startDate: '2026-01-01',
            amountChanges: [{ from: '2027-01-01', amount: 18 }] },
        { id: 42, name: 'Save', type: 'transfer', amount: 200, frequency: 'monthly', dayOfMonth: 20,
            accountId: 9, targetAccountId: 10, startDate: '2026-01-01' },
    ],
    incomes: [{ id: 31, name: 'Salary', amount: 2000, frequency: 'biweekly', firstPayDate: '2026-01-02',
        accountId: 9, personId: 1, withholdingPercent: 20 }],
    expenses: [{ id: 51, name: 'Gift', budgetAmount: 250, date: '2026-12-10', category: 'Gifts', accountId: 9 }],
    bonuses: [], transfers: [], manualTransactions: [], postedTransactions: [], settings: [],
    ledgerAmountOverrides: {}, ledgerClearedTransactions: {},
};

// The buildIcs input both feeds build from the state.
function icsData(extra = {}) {
    return {
        accounts: STATE.accounts, bills: STATE.bills, debts: STATE.debts,
        recurringTemplates: STATE.recurringTemplates, incomes: STATE.incomes, expenses: STATE.expenses,
        appUrl: 'https://finances.example', now: NOW, ...extra,
    };
}

module.exports = { NOW, STATE, icsData };
