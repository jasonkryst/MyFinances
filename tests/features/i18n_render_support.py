#!/usr/bin/env python3
"""
Shared data and helpers for the i18n pseudo-locale render guard (issue #317).
Not a test module (no test_ prefix), so pytest never collects it.

es.js is replaced by en.js with every value wrapped in ⟦…⟧, the app is loaded in
'es' with seeded data (names wrapped too), and every text node/aria-label/title/
placeholder under a translated page's roots must be fully bracketed. Any leftover
word means a string that never went through t() or data-i18n. Grow TRANSLATED_PAGES
as pages convert.

The guard runs in two CI shards (issue #527): test_i18n_render_guard.py
(seeded state, plus the control tests, test-features-l) and
test_i18n_render_guard_empty.py (empty state, test-features-m).
"""

import datetime

import pytest

from tests.conftest import BASE_URL, ensure_session, seed_state, wait_for_app_ready

LOCALES_URL = BASE_URL.rstrip('/') + '/src/locales/'


PSEUDO_ES_MODULE = """
import en from './en.js';
import enPages from './enPages.js';
const out = {};
// #962: the English table is en.js plus the page strings in enPages.js.
for (const [k, v] of Object.entries({ ...en, ...enPages })) out[k] = '⟦' + v + '⟧';
export default out;
"""

# Proper nouns/acronyms rendered as-is in every locale. Keep this short — a
# word belongs here only if no locale would ever translate it.
NON_TRANSLATABLE = {'ira', 'roth', 'hsa', 'fire', 'us', 'usd',
                    # language names in the Settings language picker are shown in their own language
                    'english', 'español', 'polski'}

_SEED_ACCOUNTS = [
    {'id': 1, 'name': '⟦Checking⟧', 'type': 'Checking', 'startingBalance': 2500, 'lowBalanceThreshold': 100,
     'notes': '⟦Branch phone 555-0100⟧\n⟦Ask about the waived fee⟧'},
    {'id': 2, 'name': '⟦Roth⟧', 'type': 'Retirement', 'retirementSubtype': 'Roth IRA', 'muteBalanceAlerts': True,
     'startingBalance': 40000, 'rateOfReturn': 7},
    {'id': 3, 'name': '⟦Work Plan⟧', 'type': 'Retirement', 'retirementSubtype': '401k',
     'startingBalance': 90000, 'rateOfReturn': 6, 'employerMatchPercent': 4, 'catchUpEligible': True},
    {'id': 4, 'name': '⟦Pension⟧', 'type': 'Retirement', 'retirementSubtype': 'Pension',
     'pensionAnnualSalary': 80000, 'pensionContributionRatePct': 6, 'pensionVestingYears': 5,
     'pensionEstimatedMonthlyBenefit': 1800, 'pensionYearsOfService': 3},
    {'id': 5, 'name': '⟦Health⟧', 'type': 'Retirement', 'retirementSubtype': 'HSA',
     'startingBalance': 3000, 'rateOfReturn': 5},
    {'id': 6, 'name': '⟦Visa⟧', 'type': 'Credit Card', 'startingBalance': -800, 'minimumPayment': 35},
    {'id': 7, 'name': '⟦Rainy Day⟧', 'type': 'Savings', 'startingBalance': 5000, 'interestRate': 2.5,
     'notes': '⟦Short note⟧'},
    {'id': 8, 'name': '⟦Old Account⟧', 'type': 'Other', 'startingBalance': 10, 'archived': True},
]

_TODAY = datetime.date.today().isoformat()

SEEDED_STATE = {
    'accounts': _SEED_ACCOUNTS,
    'settings': [],
    'incomes': [
        {'id': 1, 'name': '⟦Salary⟧', 'amount': 3000, 'frequency': 'biweekly',
         'firstPayDate': '2026-01-02', 'accountId': 7},
        {'id': 2, 'name': '⟦Side Gig⟧', 'amount': 5000, 'frequency': 'monthly', 'firstPayDate': '2026-01-15',
         'accountId': 7, 'category': 'Freelance', 'isVariable': True, 'withholdingPercent': 20},
    ],
    'debts': [{'id': 1, 'name': '⟦Car Loan⟧', 'debtType': 'creditCard', 'accountBalance': 9000,
               'minimumPayment': 3000, 'interestRate': 6}],
    'bonuses': [
        {'id': 1, 'name': '⟦Refund⟧', 'amount': 2000, 'date': _TODAY, 'category': 'Tax Refund',
         'accountId': 1, 'purpose': 'cashFlow'},
        {'id': 2, 'name': '⟦Gift⟧', 'amount': 100, 'date': '2025-06-01', 'category': '⟦Gift⟧', 'purpose': 'savings'},
        # #290: an annual bonus with an end date renders the badge, "until" and next date.
        {'id': 3, 'name': '⟦Year-end⟧', 'amount': 4000, 'date': '2025-12-15', 'category': 'Bonus',
         'recurringAnnually': True, 'recurUntil': '2030-12-15'},
    ],
    'emergencyFunds': [
        {'id': 1, 'accountId': 7, 'targetAmount': 15000, 'currentAmount': 5000, 'monthlyContribution': 250,
         'autoContribute': True, 'notes': '⟦Three months⟧'},
        {'id': 2, 'accountId': 1, 'targetAmount': 3000, 'currentAmount': 0, 'monthlyContribution': 50,
         'autoSyncBalance': True},
    ],
    'sinkingFunds': [
        {'id': 1, 'name': '⟦Vacation⟧', 'allocationMethod': 'fixed', 'monthlyAllocation': 100,
         'targetAmount': 1200, 'currentAmount': 300, 'autoContribute': True, 'accountId': 7,
         'notes': '⟦Beach⟧', 'order': 1},
        {'id': 2, 'name': '⟦Car Repairs⟧', 'allocationMethod': 'annual', 'monthlyAllocation': 50,
         'targetAmount': 600, 'currentAmount': 600, 'accountId': 7},
        {'id': 3, 'name': '⟦Old Goal⟧', 'allocationMethod': 'fixed', 'monthlyAllocation': 10,
         'targetAmount': 100, 'currentAmount': 100, 'accountId': 7, 'archived': True,
         'completedDate': '2026-01-15'},
        # #680: target-date goals, one on pace and one past due, so the deadline row,
        # the status badge and the past-due note are scanned.
        {'id': 4, 'name': '⟦House Fund⟧', 'allocationMethod': 'target_date', 'monthlyAllocation': 200,
         'targetAmount': 2400, 'currentAmount': 0, 'accountId': 7, 'targetDate': '2099-01-01'},
        {'id': 5, 'name': '⟦Late Goal⟧', 'allocationMethod': 'target_date', 'monthlyAllocation': 50,
         'targetAmount': 600, 'currentAmount': 100, 'accountId': 7, 'targetDate': '2020-01-01'},
    ],
    'homePurchasePlan': {'targetHomePrice': 400000, 'targetDownPaymentPct': 10, 'currentSavings': 15000,
                         'monthlyContribution': 500, 'housingCostEstimate': 2500, 'notes': '⟦Dream house⟧'},
    'transfers': [{'id': 1, 'fromAccountId': 7, 'toAccountId': 6, 'amount': 200, 'date': _TODAY,
                   'memo': '⟦Savings top-up⟧'}],
    'manualTransactions': [{'id': 1, 'accountId': 6, 'amount': -12.5, 'date': _TODAY,
                            'name': '⟦Coffee beans⟧', 'category': '⟦Groceries⟧', 'memo': '⟦Farmers market⟧',
                            'tags': ['⟦Weekend⟧']}],
    'balanceHistory': [
        {'id': 1, 'accountId': 6, 'date': '2026-01-31', 'balance': -900, 'minimumPayment': 30},
        {'id': 2, 'accountId': 6, 'date': '2026-02-28', 'balance': -800, 'minimumPayment': 35},
    ],
    'monthlySnapshots': [
        {'date': '2026-01-31', 'totalAssets': 50000, 'totalLiabilities': 10000, 'netWorth': 40000},
        {'date': '2026-02-28', 'totalAssets': 52000, 'totalLiabilities': 9000, 'netWorth': 43000},
    ],
    'retirementSnapshots': [
        {'id': 1, 'accountId': 2, 'date': '2026-01-31', 'balance': 41000, 'contribution': 500},
        {'id': 2, 'accountId': 2, 'date': '2026-02-28', 'balance': 42100, 'contribution': 500},
        {'id': 3, 'accountId': 3, 'date': '2026-02-28', 'balance': 91000, 'contribution': 800},
        {'id': 4, 'accountId': 4, 'date': '2026-02-28', 'balance': 0, 'contribution': 400,
         'annualSalary': 80000},
    ],
    'retirementTargetDate': '2050-01-01',
    # #929: one Social Security stream with two claiming options (the comparison table) and an archived pension.
    'retirementIncomes': [
        {'id': 1, 'name': '⟦Social Security⟧', 'kind': 'socialSecurity', 'personId': None, 'basis': 'today', 'colaPct': 2.5,
         'survivorPct': None, 'archived': False, 'chosenOption': 1,
         'options': [{'startDate': '2045-01-01', 'monthlyAmount': 1500}, {'startDate': '2050-01-01', 'monthlyAmount': 2200}]},
        {'id': 2, 'name': '⟦City pension⟧', 'kind': 'pension', 'personId': None, 'basis': 'start', 'colaPct': 0,
         'survivorPct': 50, 'archived': True, 'chosenOption': 0, 'options': [{'startDate': '2050-01-01', 'monthlyAmount': 900}]},
    ],
    'reconciliations': [
        {'id': 1, 'accountId': 1, 'date': '2026-02-28', 'statementStartDate': '2026-02-01',
         'statementEndDate': '2026-02-28', 'previousBalance': 2400, 'statementBalance': 2500,
         'difference': 100, 'note': '⟦Bank fee⟧', 'createdAt': '2026-03-01T00:00:00.000Z'},
    ],
}

# Liabilities (Debts + Expenses sub-tabs) and Recurring. Names/categories/notes wrapped in the pseudo-locale
# brackets are user data; built-in categories ('Food', 'Utilities', 'Income', ...) are deliberately left
# bare so the render guard proves they go through categoryLabel().
_MONTH_KEY = _TODAY[:7]
LIABILITIES_STATE = dict(SEEDED_STATE)
LIABILITIES_STATE.update({
    'persons': [{'id': 1, 'name': '⟦Alex⟧'}, {'id': 2, 'name': '⟦Sam⟧'}],
    'debts': [
        {'id': 1, 'name': '⟦Visa Card⟧', 'debtType': 'creditCard', 'accountBalance': 4000, 'originalBalance': 5000,
         'minimumPayment': 80, 'originalMinimumPayment': 100, 'interestRate': 24, 'dueDate': 15,
         'creditLimit': 5000, 'category': '⟦Cards⟧', 'accountId': 1, 'personIds': [1, 2],
         'ownershipSplit': {'1': 0.7, '2': 0.3}, 'debtStartDate': '2024-01-01', 'nextPaymentDue': _TODAY,
         'notes': '⟦Pay early⟧', 'priority': 5,
         # #681: an active deferred-interest promo (card notice, badge, payoff hint).
         'promoRate': 0, 'promoEndDate': '2099-12-31', 'deferredInterest': True, 'deferredInterestAccrued': 12},
        {'id': 2, 'name': '⟦Min Trap⟧', 'debtType': 'creditCard', 'accountBalance': 20000, 'originalBalance': 20000,
         'minimumPayment': 400, 'interestRate': 19, 'dueDate': 1, 'category': '⟦Loans⟧', 'personIds': [1]},
        {'id': 3, 'name': '⟦Neg Amort⟧', 'debtType': 'creditCard', 'accountBalance': 9000, 'originalBalance': 1000,
         'minimumPayment': 50, 'interestRate': 20, 'dueDate': 22, 'creditLimit': 9000,
         # #681: a plain promo (above the regular rate, so the negative-amortization badge stays).
         'promoRate': 25, 'promoEndDate': '2099-12-31'},
        {'id': 4, 'name': '⟦Daycare⟧', 'debtType': 'fixedAmount', 'fixedAmount': 800,
         'fixedStartDate': '2025-01-01', 'fixedEndDate': '2099-12-31', 'priority': 2, 'category': '⟦Kids⟧'},
        {'id': 5, 'name': '⟦Old Loan⟧', 'debtType': 'creditCard', 'accountBalance': 0, 'originalBalance': 500,
         'minimumPayment': 0, 'interestRate': 5, 'dueDate': 3, 'archived': True},
        {'id': 6, 'name': '⟦Paid Card⟧', 'debtType': 'creditCard', 'accountBalance': 0, 'originalBalance': 300,
         'minimumPayment': 0, 'interestRate': 5, 'dueDate': 9},
        # How each debt is paid: a fixed amount below the minimum (note) and above it, and a statement balance.
        {'id': 7, 'name': '⟦Low Fixed⟧', 'debtType': 'creditCard', 'accountBalance': 700, 'originalBalance': 900,
         'minimumPayment': 50, 'interestRate': 10, 'dueDate': 9, 'paymentMethod': 'fixed', 'paymentAmount': 20},
        {'id': 8, 'name': '⟦High Fixed⟧', 'debtType': 'creditCard', 'accountBalance': 700, 'originalBalance': 900,
         'minimumPayment': 50, 'interestRate': 10, 'dueDate': 9, 'paymentMethod': 'fixed', 'paymentAmount': 90,
         # #873: over 30% of its limit at the next close.
         'creditLimit': 1000, 'statementDay': 9},
        {'id': 9, 'name': '⟦Full Card⟧', 'debtType': 'creditCard', 'accountBalance': 700, 'originalBalance': 900,
         'minimumPayment': 50, 'interestRate': 10, 'dueDate': 9, 'paymentMethod': 'statement', 'paymentAmount': 600,
         # #873: a planned payment covers it, from an old balance.
         'creditLimit': 1000, 'statementDay': 9, 'balanceAsOf': '2020-01-01',
         # #874: an old statement, so the card asks for the new one; the next two are still to be paid.
         'statements': [{'balance': 500, 'closedOn': '2020-01-09'}]},
        {'id': 10, 'name': '⟦Billed Card⟧', 'debtType': 'creditCard', 'accountBalance': 700, 'originalBalance': 900,
         'minimumPayment': 50, 'interestRate': 10, 'dueDate': 9, 'paymentMethod': 'statement', 'paymentAmount': 600,
         'statementDay': 9, 'statements': [{'balance': 500, 'closedOn': f'2099-0{m}-09'} for m in (1, 2, 3)]},
        {'id': 11, 'name': '⟦Nothing Billed⟧', 'debtType': 'creditCard', 'accountBalance': 700, 'originalBalance': 900,
         'minimumPayment': 50, 'interestRate': 10, 'dueDate': 9, 'paymentMethod': 'statement', 'paymentAmount': 600,
         'statementDay': 9, 'statements': [{'balance': 0, 'closedOn': '2099-01-09'}]},
    ],
    'expenses': [
        {'id': 1, 'name': '⟦Groceries⟧', 'budgetAmount': 250, 'date': _TODAY, 'category': 'Food', 'accountId': 1},
        {'id': 2, 'name': '⟦Gym⟧', 'budgetAmount': 40, 'date': _TODAY, 'category': '⟦Fitness⟧', 'accountId': 1},
        {'id': 3, 'name': '⟦Power⟧', 'budgetAmount': 90, 'date': _TODAY, 'category': 'Utilities'},
    ],
    'budgetCategories': {'Food': {'mode': 'fixed', 'amount': 500}, '⟦Fitness⟧': {'mode': 'derived', 'amount': 0}},
    'recurringTemplates': [
        {'id': 1, 'name': '⟦Streaming⟧', 'type': 'subscription', 'amount': 15, 'frequency': 'monthly',
         'dayOfMonth': 1, 'category': 'Entertainment', 'accountId': 1, 'startDate': '2025-01-01',
         'paidMonths': [_MONTH_KEY]},
        {'id': 2, 'name': '⟦Side Pay⟧', 'type': 'income', 'amount': 200, 'frequency': 'monthly',
         'dayOfMonth': 1, 'category': 'Income', 'accountId': 1, 'startDate': '2025-01-01'},
        {'id': 3, 'name': '⟦Gym Refund⟧', 'type': 'reimbursement', 'amount': 30, 'frequency': 'weekly',
         'category': 'Health', 'accountId': 1, 'startDate': '2025-01-01', 'endDate': '2099-01-01'},
        {'id': 4, 'name': '⟦Savings Move⟧', 'type': 'transfer', 'amount': 100, 'frequency': 'biweekly',
         'category': 'Transfer', 'accountId': 1, 'targetAccountId': 7, 'startDate': '2025-01-01'},
        {'id': 5, 'name': '⟦Paused One⟧', 'type': 'subscription', 'amount': 9, 'frequency': 'monthly',
         'dayOfMonth': 5, 'category': 'Utilities', 'accountId': 1, 'startDate': '2025-01-01',
         'paused': True, 'pauseUntil': '2099-01-01'},
        {'id': 6, 'name': '⟦Skipped One⟧', 'type': 'subscription', 'amount': 12, 'frequency': 'monthly',
         'dayOfMonth': 20, 'category': '⟦Misc⟧', 'accountId': 1, 'startDate': '2025-01-01',
         'skippedMonths': [_MONTH_KEY]},
        {'id': 7, 'name': '⟦Archived One⟧', 'type': 'subscription', 'amount': 5, 'frequency': 'yearly',
         'dayOfMonth': 2, 'category': 'Other', 'accountId': 1, 'startDate': '2024-01-01', 'archived': True},
        {'id': 8, 'name': '⟦Quarterly One⟧', 'type': 'subscription', 'amount': 20, 'frequency': 'quarterly',
         'dayOfMonth': 1, 'category': 'Insurance', 'accountId': 1, 'startDate': _TODAY[:7] + '-01'},
        {'id': 9, 'name': '⟦Overdue Monthly⟧', 'type': 'subscription', 'amount': 20, 'frequency': 'monthly',
         'dayOfMonth': 1, 'category': 'Insurance', 'accountId': 1, 'startDate': '2025-01-01'},
    ],
})
_LIABILITIES_PREFIXES = ('liabilities-', 'recurring')

_DEBT_NEEDED = """
            if (!window.app.debts.length) {
                window.app.debts.push({ id: 901, name: '⟦Seed Debt⟧', debtType: 'creditCard', accountBalance: 500,
                    originalBalance: 500, minimumPayment: 25, interestRate: 18, dueDate: 5, creditLimit: 1000 });
            }
"""

_RECURRING_NEEDED = """
            if (!window.app.recurringTemplates.length) {
                window.app.recurringTemplates.push({ id: 901, name: '⟦Seed Template⟧', type: 'subscription',
                    amount: 10, frequency: 'monthly', dayOfMonth: 1, category: 'Other', accountId: null,
                    startDate: '2025-01-01', skippedMonths: [], paidMonths: [], paidAmounts: {} });
            }
"""

# Plan (strategy) page: two interest-bearing debts (one without a start date), a fixed-amount debt that ends
# soon, a bill/expense/bonus so the calendar legend shows every event type, and prior plan history.
_PLAN_FIXED_END = (datetime.date.today() + datetime.timedelta(days=400)).isoformat()
PLAN_STATE = dict(SEEDED_STATE)
PLAN_STATE.update({
    'persons': [{'id': 1, 'name': '⟦Alex⟧'}],
    'debts': [
        {'id': 1, 'name': '⟦Visa Card⟧', 'debtType': 'creditCard', 'accountBalance': 4000, 'originalBalance': 5000,
         'minimumPayment': 80, 'interestRate': 24, 'dueDate': 15, 'creditLimit': 5000, 'personIds': [1],
         'debtStartDate': '2024-01-01'},
        {'id': 2, 'name': '⟦Car Loan⟧', 'debtType': 'creditCard', 'accountBalance': 9000, 'originalBalance': 9000,
         'minimumPayment': 200, 'interestRate': 8, 'dueDate': 3},
        {'id': 4, 'name': '⟦Full Card⟧', 'debtType': 'creditCard', 'accountBalance': 700, 'originalBalance': 900,
         'minimumPayment': 50, 'interestRate': 10, 'dueDate': 9, 'paymentMethod': 'statement', 'paymentAmount': 600},
        {'id': 3, 'name': '⟦Daycare⟧', 'debtType': 'fixedAmount', 'fixedAmount': 300,
         'fixedStartDate': '2025-01-01', 'fixedEndDate': _PLAN_FIXED_END},
    ],
    'bills': [{'id': 1, 'name': '⟦Rent⟧', 'amount': 900, 'dueDay': 1, 'category': 'Housing', 'accountId': 1}],
    'expenses': [{'id': 1, 'name': '⟦Groceries⟧', 'budgetAmount': 250, 'date': _TODAY, 'category': 'Food',
                  'accountId': 1}],
    'planHistory': [
        {'id': 1, 'monthlyPayment': 600, 'strategy': 'avalanche', 'totalInterest': 1500, 'monthsToPayOff': 1,
         'payoffDate': '2027-01-15T00:00:00.000Z', 'totalDebt': 13000, 'createdAt': '2026-01-01T00:00:00.000Z'},
        {'id': 2, 'monthlyPayment': 650, 'strategy': 'priority-highest', 'totalInterest': 1400, 'monthsToPayOff': 24,
         'payoffDate': '2028-01-15T00:00:00.000Z', 'totalDebt': 13000, 'createdAt': '2026-02-01T00:00:00.000Z'},
    ],
})

_PLAN_CALC = """
            window.app.switchPage('strategy');
            document.getElementById('monthlyPayment').value = '700';
            document.getElementById('paymentStrategy').value = 'snowball';
            // not awaited: with no debts this opens the alert modal, which only resolves on OK
            window.app.calculatePaymentPlanFromInputs();
            await new Promise(r => setTimeout(r, 500));
"""

_PLAN_ROOTS = ['#strategySection', '#alertModal']


def _plan_refi(apr):
    return _PLAN_CALC + """
            const rd = document.getElementById('refiDetails'); if (rd) rd.open = true;
            const sel = document.getElementById('refiDebtSelect');
            if (sel && sel.options.length > 1) sel.value = sel.options[1].value;
            if (sel) sel.dispatchEvent(new Event('change'));
            const apr = document.getElementById('refiAprInput');
            if (apr) { apr.value = '%s'; apr.dispatchEvent(new Event('input')); }
""" % apr

_REFI_PROMO = """
            const pr = document.getElementById('refiPromoRateInput');
            const pe = document.getElementById('refiPromoEndInput');
            if (pe) { pe.value = '%s'; }
            if (pr) { pr.value = '%s'; pr.dispatchEvent(new Event('input')); }
"""

# #312: Plan History with per-debt results (and one older entry without),
# opened on the comparison. `extra` picks the pair to compare.
def _plan_compare(extra=''):
    return """async () => {
            window.app.switchPage('strategy');
            const e = (id, day, debts) => ({ id, monthlyPayment: 300 + id, strategy: 'avalanche', totalInterest: 1000,
                monthsToPayOff: 20, payoffDate: null, totalDebt: 9000, createdAt: `2026-0${day}-05T12:00:00.000Z`, debts });
            window.app.planHistory = [
                e(1, 1, []),
                e(2, 2, [
                    { debtId: 1, name: '⟦Visa⟧', payoffDate: '2027-06-01', totalInterest: 900 },
                    { debtId: 2, name: '⟦Loan⟧', payoffDate: '2027-09-01', totalInterest: 300 },
                    { debtId: 4, name: '⟦Same⟧', payoffDate: '2027-02-01', totalInterest: 50 },
                    { debtId: 5, name: '⟦Gone⟧', payoffDate: null, totalInterest: 10 },
                ]),
                e(3, 3, [
                    { debtId: 1, name: '⟦Visa⟧', payoffDate: '2027-03-01', totalInterest: 700 },
                    { debtId: 2, name: '⟦Loan⟧', payoffDate: '2027-10-01', totalInterest: 350 },
                    { debtId: 4, name: '⟦Same⟧', payoffDate: '2027-02-01', totalInterest: 50 },
                    { debtId: 3, name: '⟦New⟧', payoffDate: '2027-01-01', totalInterest: 0 },
                ]),
            ];
            window.app._planCompareA = null;
            window.app._planCompareB = null;
            """ + extra + """
            window.app.renderPlanHistory();
            document.getElementById('planHistoryBodyWrap').hidden = false;
        }"""


EMPTY_STATE = {'accounts': [], 'debts': [], 'settings': []}

# page name -> (DOM roots to scan, async JS run after load to render/open everything)
_ACCOUNT_OVERLAYS = """
            window.app.showAccountBalanceBreakdown(1, null);
            window.app.showBalanceHistoryModal({ kind: 'account', id: 6 });
            await window.app.openTransferModal({ fromAccountId: 1 });
"""

_ADVICE = """
            document.getElementById('bonusFormToggle').click();
            document.getElementById('bonusAmount').value = '500';
            document.getElementById('bonusAccount').value = '7';
            document.getElementById('bonusAdviceBtn').click();
            await new Promise(r => setTimeout(r, 200));
"""

_SAVINGS_ROOTS = ['#savingsSection']


def _savings_setup(sub_tab, extra=''):
    return """async () => {
            window.app.savingsSubTab = '%s';
            %s
            window.app.switchPage('savings');
            window.app.renderSavingsPage();
            window.app.attachSavingsEventListeners();
            %s
        }""" % (sub_tab, '', extra)


# Reports (every sub-tab). Uses the full seed, so ledger-generated names (transfers, interest, fund
# contributions, reconciliations) flow through every report.
def _months_ago(n):
    today = datetime.date.today()
    y, m = today.year, today.month - n
    while m < 1:
        m += 12
        y -= 1
    return datetime.date(y, m, min(today.day, 28)).isoformat()


REPORTS_STATE = dict(SEEDED_STATE)
REPORTS_STATE.update({
    'reconciliations': [{'id': 1, 'accountId': 1, 'date': _TODAY, 'statementStartDate': _months_ago(1),
                         'statementEndDate': _TODAY, 'previousBalance': 2400, 'statementBalance': 2500,
                         'difference': 100, 'note': '⟦Bank fee⟧', 'createdAt': '2026-03-01T00:00:00.000Z'}],
    'bonuses': [{'id': 1, 'name': '⟦Refund⟧', 'amount': 2000, 'date': _TODAY, 'category': 'Tax Refund',
                 'accountId': 1, 'purpose': 'cashFlow'}],
    'bills': [{'id': 1, 'name': '⟦Rent⟧', 'amount': 900, 'dueDay': 1, 'category': 'Rent / Mortgage', 'accountId': 1}],
    'expenses': [
        {'id': 1, 'name': '⟦Groceries⟧', 'budgetAmount': 250, 'date': _TODAY, 'category': 'Food', 'accountId': 1},
        {'id': 2, 'name': '⟦Gym⟧', 'budgetAmount': 40, 'date': _TODAY, 'category': '⟦Fitness⟧', 'accountId': 1},
        {'id': 3, 'name': '⟦Power⟧', 'budgetAmount': 90, 'date': _TODAY, 'category': 'Utilities', 'accountId': 1},
        {'id': 4, 'name': '⟦Old Groceries⟧', 'budgetAmount': 200, 'date': _months_ago(1), 'category': 'Food',
         'accountId': 1},
        {'id': 5, 'name': '⟦Last Year Food⟧', 'budgetAmount': 180, 'date': _months_ago(12), 'category': 'Food',
         'accountId': 1},
    ],
    'budgetCategories': {'Food': {'mode': 'fixed', 'amount': 150}, '⟦Fitness⟧': {'mode': 'derived', 'amount': 0}},
    'recurringTemplates': [
        {'id': 1, 'name': '⟦Streaming⟧', 'type': 'subscription', 'amount': 15, 'frequency': 'monthly',
         'dayOfMonth': 1, 'category': 'Entertainment', 'accountId': 1, 'startDate': '2025-01-01'},
        {'id': 2, 'name': '⟦Side Pay⟧', 'type': 'income', 'amount': 200, 'frequency': 'monthly',
         'dayOfMonth': 2, 'category': 'Income', 'accountId': 1, 'startDate': '2025-01-01'},
    ],
    'monthlySnapshots': [
        {'date': _months_ago(2)[:8] + '28', 'totalAssets': 50000, 'totalLiabilities': 10000, 'netWorth': 40000,
         'incomeReceived': 6000, 'debtPaymentMade': 500},
        {'date': _months_ago(1)[:8] + '28', 'totalAssets': 52000, 'totalLiabilities': 9000, 'netWorth': 43000,
         'incomeReceived': 6100, 'debtPaymentMade': 520},
        {'date': _TODAY, 'totalAssets': 54000, 'totalLiabilities': 8000, 'netWorth': 46000,
         'incomeReceived': 6200, 'debtPaymentMade': 540},
    ],
})
_REPORTS_ROOTS = ['#reportsSection']
_REPORTS_OPEN = """
            window.app.switchPage('reports');
            const tab = document.getElementById('rptTab-%s');
            if (tab) tab.click();
            await window.app.renderReportsPage();
            await new Promise(r => setTimeout(r, 300));
"""


def _reports_setup(tab, extra=''):
    return "async () => {" + (_REPORTS_OPEN % tab) + extra + "}"


# Ledger, People, Settings and (now that generated names are translated) Reconcile. Every transaction
# source is present: income (one variable), a bonus, debts, a bill, an expense, a one-off transfer, recurring
# subscription/income/reimbursement/transfer templates, emergency + sinking fund contributions, interest on a
# savings account and a reconciliation. People are linked to debts and incomes.
LEDGER_STATE = dict(SEEDED_STATE)
LEDGER_STATE.update({
    'persons': [{'id': 1, 'name': '⟦Alex⟧'}, {'id': 2, 'name': '⟦Sam⟧'}],
    'incomes': [
        {'id': 1, 'name': '⟦Salary⟧', 'amount': 3000, 'frequency': 'biweekly', 'firstPayDate': '2026-01-02',
         'accountId': 1, 'personId': 1},
        {'id': 2, 'name': '⟦Side Gig⟧', 'amount': 500, 'frequency': 'monthly', 'firstPayDate': '2026-01-15',
         'accountId': 7, 'category': 'Freelance', 'isVariable': True, 'personId': 2},
        {'id': 3, 'name': '⟦Rental⟧', 'amount': 700, 'frequency': 'monthly', 'firstPayDate': '2026-01-20',
         'accountId': 1, 'category': 'Rental'},
    ],
    'debts': [
        {'id': 1, 'name': '⟦Visa Card⟧', 'debtType': 'creditCard', 'accountBalance': 4000, 'originalBalance': 5000,
         'minimumPayment': 80, 'interestRate': 24, 'dueDate': 15, 'creditLimit': 5000, 'accountId': 1,
         'personIds': [1, 2], 'ownershipSplit': {'1': 0.7, '2': 0.3}},
        {'id': 2, 'name': '⟦Car Loan⟧', 'debtType': 'creditCard', 'accountBalance': 9000, 'originalBalance': 9000,
         'minimumPayment': 200, 'interestRate': 8, 'dueDate': 3, 'accountId': 1, 'personIds': [1]},
        {'id': 3, 'name': '⟦Maxed Card⟧', 'debtType': 'creditCard', 'accountBalance': 5200, 'originalBalance': 5000,
         'minimumPayment': 120, 'interestRate': 22, 'dueDate': 9, 'creditLimit': 5000, 'accountId': 1,
         'personIds': [2]},
        {'id': 4, 'name': '⟦Daycare⟧', 'debtType': 'fixedAmount', 'fixedAmount': 300,
         'fixedStartDate': '2025-01-01', 'fixedEndDate': '2099-12-31', 'dueDate': 5, 'minimumPayment': 300,
         'personIds': [2]},
    ],
    'bills': [{'id': 1, 'name': '⟦Rent⟧', 'amount': 900, 'dueDay': 1, 'category': 'Rent / Mortgage',
               'accountId': 1}],
    'expenses': [{'id': 1, 'name': '⟦Groceries⟧', 'budgetAmount': 250, 'date': _TODAY, 'category': 'Food',
                  'accountId': 1}],
    'recurringTemplates': [
        {'id': 1, 'name': '⟦Streaming⟧', 'type': 'subscription', 'amount': 15, 'frequency': 'monthly',
         'dayOfMonth': 1, 'category': 'Entertainment', 'accountId': 1, 'startDate': '2025-01-01'},
        {'id': 2, 'name': '⟦Side Pay⟧', 'type': 'income', 'amount': 200, 'frequency': 'monthly',
         'dayOfMonth': 2, 'category': 'Income', 'accountId': 1, 'startDate': '2025-01-01'},
        {'id': 3, 'name': '⟦Gym Refund⟧', 'type': 'reimbursement', 'amount': 30, 'frequency': 'monthly',
         'dayOfMonth': 3, 'category': 'Health', 'accountId': 1, 'startDate': '2025-01-01'},
        {'id': 4, 'name': '⟦Savings Move⟧', 'type': 'transfer', 'amount': 100, 'frequency': 'monthly',
         'dayOfMonth': 4, 'category': 'Transfer', 'accountId': 1, 'targetAccountId': 7, 'startDate': '2025-01-01'},
    ],
    'reconciliations': [
        {'id': 1, 'accountId': 1, 'date': _TODAY, 'statementStartDate': _months_ago(1), 'statementEndDate': _TODAY,
         'previousBalance': 2400, 'statementBalance': 2500, 'difference': 100, 'note': '⟦Bank fee⟧',
         'createdAt': '2026-03-01T00:00:00.000Z'},
    ],
})
_LEDGER_PREFIXES = ('ledger', 'people', 'settings', 'reconcile')

_LEDGER_SEED = """
            const lt = await import('/src/ledgerTransactions.js');
            const ov = await import('/src/ledgerOverrides.js');
            const cl = await import('/src/ledgerCleared.js');
            const app = window.app;
            app._ledgerDateRange = 'all';
            app._ledgerPageSize = 100;
            app._ledgerPage = 1;
            app._ledgerFiltersRestored = true;
            const txs = lt.getLedgerTransactions(app).filter(tx => tx.transactionId);
            const pickAll = (type, id) => txs.filter(tx => tx.type === type && (id === undefined || tx.sourceId === id));
            const debt = pickAll('debt', 1)[0];
            if (debt) ov.setLedgerAmountOverride(app, debt.transactionId, debt.originalAmount - 5,
                { originalAmount: debt.originalAmount, transactionName: debt.name, accountId: debt.accountId,
                  date: debt.date, memo: '⟦Late fee⟧' });
            const gig = pickAll('income', 2);
            if (gig[0]) ov.setLedgerAmountOverride(app, gig[0].transactionId, 480,
                { originalAmount: gig[0].originalAmount, transactionName: gig[0].name, accountId: gig[0].accountId,
                  date: gig[0].date });
            const bill = pickAll('bill')[0];
            if (bill) ov.setLedgerAmountOverride(app, bill.transactionId, bill.originalAmount - 1,
                { originalAmount: bill.originalAmount, transactionName: bill.name, accountId: bill.accountId,
                  date: bill.date });
            for (const tx of [...pickAll('income', 1).slice(0, 2), ...pickAll('recurring', 1).slice(0, 1)]) {
                cl.setLedgerCleared(app, tx.transactionId, true);
            }
            app.switchPage('ledger');
            const select = document.querySelector('.ledger-row-select');
            if (select) { select.checked = true; select.dispatchEvent(new Event('change')); }
"""

_LEDGER_ROOTS = ['#ledgerSection']
_LEDGER_MODAL_ROOTS = ['#ledgerOverrideModal', '#ledgerExportModal', '#ledgerMarkAllClearedModal', '#manualTxModal']

# #682: the two-factor routes answered by stubs, so each state of the sign-in step and the
# Settings panel renders the same on every run. `status` is what /auth/totp/status says.
_TOTP_STUB = """
            const orig = window.fetch;
            const json = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
            window.fetch = (u, o) => {
                const url = String(u);
                if (url.includes('/auth/setup-status')) return json({ needsSetup: false });
                if (url.endsWith('/auth/login')) return json({ ok: true, totpRequired: true });
                if (url.includes('/auth/login/totp')) return json({ error: { code: 'INVALID_CODE', message: 'x', attemptsLeft: 3 } }, 401);
                if (url.includes('/auth/totp/status')) return json(window.__tfStatus);
                if (url.includes('/auth/totp/setup')) return json({ secret: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567',
                    otpauthUri: 'otpauth://totp/MyFinances:me%40example.com?secret=ABCDEFGHIJKLMNOPQRSTUVWXYZ234567&issuer=MyFinances&algorithm=SHA1&digits=6&period=30' });
                if (url.includes('/auth/totp/confirm')) return json({ ok: true, recoveryCodes: ['ABCDE-FGHJK', 'MNPQR-STUVW', 'XYZ23-45678', 'ABCDF-GHJKM', 'NPQRS-TUVWX', 'YZ234-56789', 'BCDEF-GHJKM', 'NPQRT-UVWXY', 'Z2345-6789A', 'CDEFG-HJKMN'] });
                return orig(u, o);
            };
            const wait = ms => new Promise(r => setTimeout(r, ms));
"""
_TOTP_OPEN_SECURITY = """
            window.app.openSettings({ page: 'security' });
            await wait(600);
"""

TRANSLATED_PAGES = {
    'ledger': (
        _LEDGER_ROOTS + _LEDGER_MODAL_ROOTS,
        "async () => {" + _LEDGER_SEED + "}",
    ),
    'ledger-filters-crossnav': (
        _LEDGER_ROOTS,
        "async () => {" + _LEDGER_SEED + """
            document.getElementById('ledgerFiltersBody')?.classList.add('is-open');
            document.getElementById('ledgerFiltersToggle')?.classList.add('is-open');
            app._ledgerPreCrossNavAccount = 'all';
            app._ledgerPreCrossNavDateRange = 'around7';
            app._ledgerCrossNavLabel = '⟦Food⟧';
            app._ledgerCategoryFilter = 'Food';
            app._ledgerClearedFilter = 'uncleared';
            app._ledgerAccountFilter = '1';
            app._ledgerPageSize = 10;
            app.switchPage('ledger');
            app.refreshCurrentPageData();
        }""",
    ),
    'ledger-override-modal': (
        _LEDGER_ROOTS + _LEDGER_MODAL_ROOTS,
        "async () => {" + _LEDGER_SEED + """
            const tx = lt.getFilteredSortedLedgerTransactions(app).find(t => t.transactionId && t.type === 'debt');
            if (tx) ov.openLedgerOverrideModal(app, tx, () => {});
        }""",
    ),
    'ledger-manual-tx-modal': (
        _LEDGER_ROOTS + _LEDGER_MODAL_ROOTS,
        "async () => {" + _LEDGER_SEED + """
            await app.openManualTransactionModal({});
            document.getElementById('manualTxConfirmBtn').click();
            await new Promise(r => setTimeout(r, 100));
        }""",
    ),
    'ledger-manual-tx-edit-modal': (
        _LEDGER_ROOTS + _LEDGER_MODAL_ROOTS,
        "async () => {" + _LEDGER_SEED + """
            const mt = app.manualTransactions[0];
            if (mt) await app.openManualTransactionModal({ editId: mt.id });
        }""",
    ),
    'ledger-bank-import-map': (
        _LEDGER_ROOTS + ['#bankImportModal'],
        "async () => {" + _LEDGER_SEED + """
            await app.openBankImportModal({ accountId: (app.accounts[0] || {}).id,
                csvText: 'Date,Description,Amount\\n2026-01-05,⟦Coffee⟧,-4.50\\nnot a date,⟦Bad⟧,1' });
            await new Promise(r => setTimeout(r, 300));
        }""",
    ),
    'ledger-bank-import-preview': (
        _LEDGER_ROOTS + ['#bankImportModal'],
        "async () => {" + _LEDGER_SEED + """
            await app.openBankImportModal({ accountId: (app.accounts[0] || {}).id,
                csvText: 'Date,Description,Amount\\n2026-01-05,⟦Coffee⟧,-4.50' });
            await new Promise(r => setTimeout(r, 300));
            document.getElementById('bankImportNextBtn').click();
            await new Promise(r => setTimeout(r, 1500));
        }""",
    ),
    'ledger-export-modal': (
        _LEDGER_ROOTS + _LEDGER_MODAL_ROOTS,
        "async () => {" + _LEDGER_SEED + """
            document.getElementById('ledgerExportCsvBtn')?.click();
        }""",
    ),
    'ledger-export-empty': (
        _LEDGER_ROOTS + _LEDGER_MODAL_ROOTS,
        "async () => {" + _LEDGER_SEED + """
            app._ledgerCategoryFilter = 'No Such Category';
            app.refreshCurrentPageData();
            document.getElementById('ledgerExportCsvBtn')?.click();
        }""",
    ),
    'ledger-mark-all-cleared': (
        _LEDGER_ROOTS + _LEDGER_MODAL_ROOTS,
        "async () => {" + _LEDGER_SEED + """
            document.getElementById('ledgerMarkAllClearedBtn')?.click();
        }""",
    ),
    # The prompt is built on demand, so only this state lists it as a root.
    'ledger-posted-date-modal': (
        _LEDGER_ROOTS + ['#ledgerPostedDateModal'],
        "async () => {" + _LEDGER_SEED + """
            // A row posted the day before it was due (its "posted ... (due ...)" note and
            // edit-date button), overdue rows shown on today, and the "posted on" prompt.
            const settings = await import('/src/settings.js');
            settings.setSetting(app, 'ledgerSlipLateItems', true);
            const dayBefore = iso => new Date(Date.parse(iso + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
            const posted = pickAll('income', 1)[0];
            if (posted) cl.setLedgerCleared(app, posted.transactionId, true, dayBefore(posted.dueDate));
            app.refreshCurrentPageData();
            const row = posted && lt.getFilteredSortedLedgerTransactions(app).find(t => t.transactionId === posted.transactionId);
            // With no rows (the empty state) the prompt opens for an unnamed transaction.
            const { todayISO } = await import('/src/utils.js');
            (await import('/src/ledgerPostedDateModal.js')).openPostedDateModal(app,
                row || { transactionId: 'income|1|1|' + todayISO(), name: '', dueDate: todayISO() }, {});
        }""",
    ),
    'ledger-recon-info': (
        _LEDGER_ROOTS,
        "async () => {" + _LEDGER_SEED + """
            const settings = await import('/src/settings.js');
            settings.setSetting(window.app, settings.RECONCILIATION_ADJUSTS_BALANCE, true);
            window.app.refreshCurrentPageData();
        }""",
    ),
    'people': (
        ['#peopleSection', '#personReplacementModal'],
        """async () => {
            window.app.switchPage('people');
            window.app.renderPeopleList();
            // not awaited: resolves only when the modal is dismissed
            window.app.deletePerson(1);
            await new Promise(r => setTimeout(r, 200));
        }""",
    ),
    'people-edit': (
        ['#peopleSection'],
        """async () => {
            window.app.switchPage('people');
            window.app.editingPersonId = 1;
            window.app.renderPeopleList();
        }""",
    ),
    'settings-appearance': (
        ['#settingsModal'],
        """async () => {
            window.app.openSettings({ page: 'appearance' });
        }""",
    ),
    'settings-language': (
        ['#settingsModal'],
        """async () => {
            window.app.openSettings({ page: 'language' });
        }""",
    ),
    # #580: Change history, with an update's field list (field names and
    # values are translate="no" data) and the paging button showing.
    'settings-history': (
        ['#settingsModal'],
        """async () => {
            // Start from an empty log: earlier tests' unwrapped names would show.
            const csrf = document.cookie.match(/csrf=([^;]+)/)[1];
            await fetch('/api/audit-log', { method: 'DELETE', credentials: 'same-origin', headers: { 'X-CSRF-Token': csrf } });
            const res = await fetch('/api/accounts', { credentials: 'same-origin' });
            const accounts = await res.json();
            if (accounts.length) {
                await fetch('/api/accounts/' + accounts[0].id, {
                    method: 'PATCH', credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrf },
                    body: JSON.stringify({ startingBalance: 4321 })
                });
            }
            window.app.openSettings({ page: 'history' });
            await new Promise(r => setTimeout(r, 300));
            const mod = await import('/src/changeHistory.js');
            await mod.loadChangeHistory();
            document.getElementById('changeHistoryMoreBtn').classList.remove('hidden');
        }""",
    ),
    'settings-about': (
        ['#settingsModal'],
        """async () => {
            window.app.openSettings({ page: 'about' });
        }""",
    ),
    'settings-backup': (
        ['#settingsModal'],
        """async () => {
            window.app.openSettings({ page: 'backup' });
            // #326: render the settings-backup result state (success + skipped item)
            const sb = await import('/src/settingsBackup.js');
            sb.importSettingsText(window.app, JSON.stringify({
                type: 'settings', version: '1.0', preferences: {},
                settings: { showArchivedDebts: true, mystery: 1 }
            }));
        }""",
    ),
    'settings-notifications': (
        ['#settingsModal'],
        """async () => {
            window.app.openSettings({ page: 'notifications' });
            document.getElementById('settingsEmailTestGroup')?.classList.remove('hidden');
            // #211: the SMTP note and the days-ahead error, plus a real Check now result.
            document.getElementById('settingNotifyEmailOff').classList.remove('hidden');
            document.getElementById('settingNotifyDaysAheadError').classList.remove('hidden');
            const status = document.getElementById('settingNotifyCheckStatus');
            document.getElementById('settingNotifyCheckNowBtn').click();
            for (let i = 0; i < 50 && (!status.textContent || status.textContent.includes('…')); i++) {
                await new Promise(r => setTimeout(r, 100));
            }
        }""",
    ),
    # #577: the Undo notice (delete, archive, unarchive) and its failure text.
    'undo-toast': (
        ['#undoToastRegion'],
        """async () => {
            const { t } = await import('/src/i18n.js');
            const u = await import('/src/undo.js');
            u.offerUndo(t('undo.deleted', { name: '⟦Visa⟧' }), async () => false);
            await u.runUndo();
        }""",
    ),
    'undo-toast-archived': (
        ['#undoToastRegion'],
        """async () => {
            const { t } = await import('/src/i18n.js');
            const u = await import('/src/undo.js');
            u.offerUndo(t('undo.unnamed') + ' ' + t('undo.archived', { name: '⟦Visa⟧' }), async () => true);
        }""",
    ),
    # #546: the Savings Contribute dialog with its inline error.
    'savings-contribute-modal': (
        ['#contributeModal'],
        """async () => {
            const { t } = await import('/src/i18n.js');
            const s = await import('/src/savings.js');
            s.openContributeModal(t('savings.contributeSinkingDesc', { name: '⟦Vacation⟧' }));
            await new Promise(r => setTimeout(r, 50));
            document.getElementById('contributeConfirmBtn').click();
        }""",
    ),
    # #498: the header toolbar with the account menu open (Sign Out shown).
    # The signed-in email is data, marked translate="no".
    'header-account-menu': (
        ['.header-toolbar'],
        """async () => {
            document.getElementById('accountMenuBtn').click();
            document.getElementById('accountMenuLogoutBtn').classList.remove('hidden');
        }""",
    ),
    # #720: the Calendar Feed dialog, open (the subscription section is shown
    # and its link row is revealed so the Copy/Regenerate buttons are scanned).
    'calendar-feed-modal': (
        ['#calendarFeedModal'],
        """async () => {
            document.getElementById('calendarFeedBtn').click();
            await new Promise(r => setTimeout(r, 200));
            document.getElementById('calendarTokenUrlRow').classList.remove('hidden');
        }""",
    ),
    # #686: the command palette with a query that matches commands and
    # seeded records (names are bracketed, type hints and group headings not).
    'command-palette': (
        ['#commandPaletteOverlay'],
        """async () => {
            document.getElementById('commandPaletteBtn').click();
            const input = document.getElementById('commandPaletteInput');
            input.value = 'a';
            input.dispatchEvent(new Event('input'));
        }""",
    ),
    'command-palette-empty-result': (
        ['#commandPaletteOverlay'],
        """async () => {
            document.getElementById('commandPaletteBtn').click();
            const input = document.getElementById('commandPaletteInput');
            input.value = 'qqqqqq';
            input.dispatchEvent(new Event('input'));
        }""",
    ),
    # #211: the toolbar bell's alert list, one item of every type (read,
    # unread and resolved), rendered from injected state.
    'notifications-panel': (
        ['#notificationsWrap'],
        """async () => {
            const nc = await import('/src/notificationsCenter.js');
            const st = nc.getNotificationsState();
            const p = { name: '⟦Rent⟧', amount: 1200, dueDate: '2026-11-17', accountName: '⟦Checking⟧', balance: 50, threshold: 150, projectedBalance: 20, date: '2026-11-18' };
            st.items = [
                { id: 1, type: 'billDueToday', params: p, createdAt: '2026-11-15T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 2, type: 'billDueSoon', params: { ...p, daysUntil: 1 }, createdAt: '2026-11-15T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 3, type: 'billDueSoon', params: { ...p, daysUntil: 2 }, createdAt: '2026-11-15T12:00:00Z', readAt: '2026-11-15T13:00:00Z', resolvedAt: null },
                { id: 4, type: 'lowBalance', params: p, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: '2026-11-15T12:00:00Z' },
                { id: 5, type: 'zeroBalance', params: { accountName: null, balance: -5 }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 6, type: 'projectedLow', params: p, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 7, type: 'projectedLow', params: { ...p, threshold: null }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 9, type: 'promoEnding', params: { name: '⟦Store Card⟧', promoEndDate: '2026-12-31', daysUntil: 46, regularRate: 26.99, balance: 1200 }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 10, type: 'promoEnding', params: { name: null, promoEndDate: '2026-12-31', daysUntil: 46, regularRate: 26.99, balance: 1200, deferredInterest: true }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 15, type: 'statementClosing', params: { name: '⟦Visa⟧', debtId: 1, closeDate: '2026-11-20', daysUntil: 5, amount: 420 }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 16, type: 'statementClosing', params: { name: null, debtId: 2, closeDate: '2026-11-15', daysUntil: 0, amount: 20 }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 11, type: 'sinkingBehind', params: { name: '⟦Vacation⟧', fundId: 1, kind: 'behind', targetDate: '2027-06-01', targetAmount: 3000, remaining: 1800, required: 450, planned: 300 }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 12, type: 'sinkingBehind', params: { name: null, fundId: 2, kind: 'pastDue', targetDate: '2026-05-01', targetAmount: 3000, remaining: 1200 }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 17, type: 'subscriptionReminder', params: { reason: 'renewal', name: '⟦Prime⟧', templateId: 1, date: '2026-11-25', amount: 139, daysUntil: 10 }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 18, type: 'subscriptionReminder', params: { reason: 'trialEnd', name: '⟦Adobe⟧', templateId: 2, date: '2026-11-17', amount: 59.99, daysUntil: 2 }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 19, type: 'subscriptionReminder', params: { reason: 'cancelBy', name: null, templateId: 3, date: '2026-11-15', amount: 40, daysUntil: 0 }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 20, type: 'monthlyReview', params: { year: 2026, month: 9, income: 5000, spending: 1800, net: 3200, savingsRatePct: 12, netWorthChange: 400, housekeepingCount: 2 }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 21, type: 'monthlyReview', params: { year: null, month: 13, income: 0, spending: 0, savingsRatePct: 0, netWorthChange: null, housekeepingCount: 0 }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 13, type: 'backupStale', params: { state: 'stale', newestAt: '2026-11-12T02:00:00.000Z', maxAgeHours: 26 }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 14, type: 'backupStale', params: { state: 'missing', newestAt: null, maxAgeHours: 26 }, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
                { id: 8, type: 'mystery', params: {}, createdAt: '2026-11-14T12:00:00Z', readAt: null, resolvedAt: null },
            ];
            st.unreadCount = 7;
            st.loaded = true;
            st.failed = false;
            document.getElementById('notificationsPanel').classList.remove('hidden');
            nc.renderNotificationsCenter();
        }""",
    ),
    'notifications-panel-empty': (
        ['#notificationsWrap'],
        """async () => {
            const nc = await import('/src/notificationsCenter.js');
            const st = nc.getNotificationsState();
            st.items = []; st.unreadCount = 0; st.loaded = true; st.failed = false;
            document.getElementById('notificationsPanel').classList.remove('hidden');
            nc.renderNotificationsCenter();
        }""",
    ),
    # #649: the bell panel with a non-default saved filter and no matches:
    # the "Filtered: ..." line, its Clear button and the filtered empty text.
    'notifications-panel-filtered': (
        ['#notificationsWrap'],
        """async () => {
            const nc = await import('/src/notificationsCenter.js');
            const st = nc.getNotificationsState();
            window.app.settings = (window.app.settings || []).filter(s => !s.key.startsWith('notifyFilter'));
            window.app.settings.push({ key: 'notifyFilterType', value: 'overdrawn' });
            window.app.settings.push({ key: 'notifyFilterStatus', value: 'read' });
            window.app.settings.push({ key: 'notifyFilterAccount', value: 0 });
            st.items = []; st.unreadCount = 0; st.loaded = true; st.failed = false;
            document.getElementById('notificationsPanel').classList.remove('hidden');
            nc.renderNotificationsCenter();
        }""",
    ),
    'settings-advanced': (
        ['#settingsModal'],
        """async () => {
            window.app.openSettings({ page: 'advanced' });
        }""",
    ),
    # #456: the Security page.
    'login-gate-totp': (
        ['.login-gate-body'],
        "async () => {" + _TOTP_STUB + """
            const lg = await import('/src/loginGate.js');
            lg.showLoginGate(window.app);
            await wait(150);
            document.getElementById('loginGateEmail').value = 'me@example.com';
            document.getElementById('loginGatePassword').value = 'correct horse battery staple';
            document.getElementById('loginGateForm').requestSubmit();
            await wait(400);
            document.getElementById('loginGateTotpCode').value = '123456';
            document.getElementById('loginGateTotpForm').requestSubmit();
            await wait(300);
        }""",
    ),
    'login-gate-totp-recovery': (
        ['.login-gate-body'],
        "async () => {" + _TOTP_STUB + """
            const lg = await import('/src/loginGate.js');
            lg.showLoginGate(window.app);
            await wait(150);
            document.getElementById('loginGateEmail').value = 'me@example.com';
            document.getElementById('loginGatePassword').value = 'correct horse battery staple';
            document.getElementById('loginGateForm').requestSubmit();
            await wait(400);
            document.getElementById('loginGateTotpToggle').click();
            document.getElementById('loginGateTotpForm').requestSubmit();
            await wait(200);
        }""",
    ),
    'settings-two-factor-off': (
        ['#settingsModal'],
        "async () => {" + _TOTP_STUB + """
            window.__tfStatus = { available: true, enabled: false, enabledAt: null, pendingEnrolment: false, recoveryCodesRemaining: 0 };
""" + _TOTP_OPEN_SECURITY + """
        }""",
    ),
    'settings-two-factor-unavailable': (
        ['#settingsModal'],
        "async () => {" + _TOTP_STUB + """
            window.__tfStatus = { available: false, enabled: false, enabledAt: null, pendingEnrolment: false, recoveryCodesRemaining: 0 };
""" + _TOTP_OPEN_SECURITY + """
        }""",
    ),
    'settings-two-factor-scan': (
        ['#settingsModal'],
        "async () => {" + _TOTP_STUB + """
            window.__tfStatus = { available: true, enabled: false, enabledAt: null, pendingEnrolment: false, recoveryCodesRemaining: 0 };
""" + _TOTP_OPEN_SECURITY + """
            document.getElementById('settingsTwoFactorEnableBtn').click();
            document.getElementById('settingsTwoFactorStartPassword').value = 'correct horse battery staple';
            document.getElementById('settingsTwoFactorStartForm').requestSubmit();
            await wait(500);
            document.getElementById('settingsTwoFactorConfirmForm').requestSubmit();
            await wait(100);
        }""",
    ),
    'settings-two-factor-codes': (
        ['#settingsModal'],
        "async () => {" + _TOTP_STUB + """
            window.__tfStatus = { available: true, enabled: false, enabledAt: null, pendingEnrolment: false, recoveryCodesRemaining: 0 };
""" + _TOTP_OPEN_SECURITY + """
            document.getElementById('settingsTwoFactorEnableBtn').click();
            document.getElementById('settingsTwoFactorStartPassword').value = 'correct horse battery staple';
            document.getElementById('settingsTwoFactorStartForm').requestSubmit();
            await wait(500);
            document.getElementById('settingsTwoFactorConfirmCode').value = '123456';
            document.getElementById('settingsTwoFactorConfirmForm').requestSubmit();
            await wait(400);
        }""",
    ),
    'settings-two-factor-on': (
        ['#settingsModal'],
        "async () => {" + _TOTP_STUB + """
            window.__tfStatus = { available: true, enabled: true, enabledAt: '2026-12-01T10:00:00Z', pendingEnrolment: false, recoveryCodesRemaining: 7 };
""" + _TOTP_OPEN_SECURITY + """
            document.getElementById('settingsTwoFactorDisableBtn').click();
            document.getElementById('settingsTwoFactorActionToggle').click();
            document.getElementById('settingsTwoFactorActionForm').requestSubmit();
            await wait(100);
        }""",
    ),
    'settings-security': (
        ['#settingsModal'],
        """async () => {
            window.app.openSettings({ page: 'security' });
        }""",
    ),
    # #456: Security tab in Postgres mode, with the strength meter showing a
    # policy reason and a client-side error. The breach note is forced visible.
    'settings-security-postgres': (
        ['#settingsModal'],
        """async () => {
            window.app.openSettings({ page: 'security' });
            document.getElementById('settingsSecurityBreachNote').classList.remove('hidden');
            const pw = document.getElementById('settingsNewPassword');
            pw.value = 'short';
            pw.dispatchEvent(new Event('input'));
            document.getElementById('settingsChangePasswordBtn').click();
        }""",
    ),
    # #456: login gate in first-run setup mode (meter + client error). The
    # brand title in the header band is not scanned: it is the app's name.
    'login-gate-setup': (
        ['.login-gate-body'],
        """async () => {
            const orig = window.fetch;
            window.fetch = (u, o) => String(u).includes('/auth/setup-status')
                ? Promise.resolve(new Response('{"needsSetup":true}', { status: 200, headers: { 'Content-Type': 'application/json' } }))
                : orig(u, o);
            const lg = await import('/src/loginGate.js');
            lg.showLoginGate(window.app);
            await new Promise(r => setTimeout(r, 100));
            document.getElementById('loginGateSetupBreachNote').classList.remove('hidden');
            const pw = document.getElementById('loginGatePassword');
            pw.value = 'short';
            pw.dispatchEvent(new Event('input'));
            document.getElementById('loginGateSubmit').click();
        }""",
    ),
    # v7.0.0: "Can't reach your server" gate, after a failed Retry so the
    # polite status line holds the still-unreachable message too.
    'server-unreachable-gate': (
        ['#serverUnreachableGate'],
        """async () => {
            const orig = window.fetch;
            window.fetch = (u, o) => String(u).includes('/api/plan-settings')
                ? Promise.reject(new TypeError('Failed to fetch'))
                : orig(u, o);
            const gate = await import('/src/serverUnreachableGate.js');
            gate.showServerUnreachable(window.app);
            document.getElementById('serverUnreachableRetryBtn').click();
            await new Promise(r => setTimeout(r, 200));
            window.fetch = orig;
        }""",
    ),
    # v7.0.0: persistent sync-error banner, forced visible (spec section 6).
    'sync-error-banner': (
        ['#syncErrorBanner'],
        """async () => {
            const ui = await import('/src/ui.js');
            ui.showSyncErrorBanner();
        }""",
    ),
    # #565: record deleted elsewhere, forced visible.
    'record-gone-banner': (
        ['#recordGoneBanner'],
        """async () => {
            const ui = await import('/src/ui.js');
            ui.showRecordGoneBanner(window.app);
        }""",
    ),
    # #578: sync conflict modal, named and unnamed record variants.
    'sync-conflict-modal': (
        ['#syncConflictModal'],
        """async () => {
            const ui = await import('/src/ui.js');
            ui.showSyncConflictModal('⟦Seed Debt⟧');
        }""",
    ),
    'sync-conflict-modal-unnamed': (
        ['#syncConflictModal'],
        """async () => {
            const ui = await import('/src/ui.js');
            ui.showSyncConflictModal(null);
        }""",
    ),
    # v7.0.0: legacy browser-data modal, import variant with a failed transfer
    # (error line visible), then the cleanup variant.
    'legacy-data-modal-import': (
        ['#pgMigrationModal'],
        """async () => {
            const m = await import('/src/pgMigrationModal.js');
            const json = JSON.stringify({ accounts: [{ id: 1, name: 'A', type: 'Checking', startingBalance: 1 }], debts: [] });
            m.showPgMigrationModal({}, json);
            await new Promise(r => setTimeout(r, 100));
            document.getElementById('pgMigrationError').textContent = (await import('/src/i18n.js')).t('pgMigration.failed');
            document.getElementById('pgMigrationError').classList.remove('hidden');
        }""",
    ),
    'legacy-data-modal-cleanup': (
        ['#pgMigrationModal'],
        """async () => {
            const m = await import('/src/pgMigrationModal.js');
            m.showLegacyDataCleanupModal('{}');
            await new Promise(r => setTimeout(r, 100));
        }""",
    ),
    # #456: login gate reset-link mode.
    'login-gate-reset': (
        ['.login-gate-body'],
        """async () => {
            history.replaceState({}, '', '?reset_token=abc');
            const lg = await import('/src/loginGate.js');
            lg.showLoginGate(window.app);
            await new Promise(r => setTimeout(r, 100));
            const pw = document.getElementById('loginGateResetPassword');
            pw.value = '123456789012345';
            pw.dispatchEvent(new Event('input'));
            document.getElementById('loginGateResetForm').requestSubmit();
            history.replaceState({}, '', location.pathname);
        }""",
    ),
    'accounts': (
        ['#accountsSection', '#acctBreakdownModal', '#balanceHistoryModal', '#transferModal'],
        """async () => {
            window.app.switchPage('accounts');
            window.app.renderAccountsList();
            window.app.renderNetWorthWidget();
            document.getElementById('acctToggleArchived')?.click();
            document.querySelectorAll('#accountsSection details.acct-note').forEach(d => { d.open = true; });
""" + _ACCOUNT_OVERLAYS + """
        }""",
    ),
    'accounts-edit': (
        ['#accountsSection'],
        """async () => {
            window.app.switchPage('accounts');
            window.app.editingAccountId = 3;
            window.app.renderAccountsList();
        }""",
    ),
    'accounts-filter': (
        ['#accountsSection'],
        """async () => {
            window.app.switchPage('accounts');
            document.getElementById('accountTypeFilter').value = 'Cash';
            window.app.renderAccountsList();
        }""",
    ),
    'income': (
        ['#incomeSection'],
        """async () => {
            window.app.switchPage('income');
            window.app.renderIncomeList();
            window.app.renderBonusList();
            const yoy = document.getElementById('incomeTrendYoYToggle');
            if (yoy) { yoy.checked = true; if (yoy.onchange) yoy.onchange(); }
""" + _ADVICE + """
        }""",
    ),
    'income-edit': (
        ['#incomeSection'],
        """async () => {
            window.app.switchPage('income');
            window.app.editingIncomeId = 1;
            window.app.editingBonusId = (window.app.bonuses.find(b => b.recurringAnnually) || { id: 1 }).id;
            window.app.renderIncomeList();
            window.app.renderBonusList();
        }""",
    ),
    'savings-emergency': (_SAVINGS_ROOTS, _savings_setup('emergency')),
    'savings-sinking': (
        _SAVINGS_ROOTS + ['div[aria-labelledby="sinkingCompleteTitle"]'],
        _savings_setup('sinking', """if (!document.querySelector('[data-sinking-action="complete"]')) {
                window.app.sinkingFunds.push({ id: 99, name: '⟦Funded Goal⟧', allocationMethod: 'fixed',
                    monthlyAllocation: 10, targetAmount: 100, currentAmount: 100, accountId: 1 });
                window.app.renderSavingsPage();
                window.app.attachSavingsEventListeners();
            }
            document.querySelector('[data-sinking-action="complete"]')?.click();
            await new Promise(r => setTimeout(r, 100));"""),
    ),
    'savings-sinking-archived': (
        _SAVINGS_ROOTS,
        _savings_setup('sinking', "document.getElementById('toggleArchivedSinkingFunds')?.click();"),
    ),
    'savings-home': (_SAVINGS_ROOTS, _savings_setup('home')),
    'savings-home-ok': (
        _SAVINGS_ROOTS,
        """async () => {
            window.app.savingsSubTab = 'home';
            window.app.homePurchasePlan = { targetHomePrice: 400000, targetDownPaymentPct: 25,
                currentSavings: 100000, monthlyContribution: 0, housingCostEstimate: 0, notes: '' };
            window.app.debts = [];
            window.app.switchPage('savings');
            window.app.renderSavingsPage();
            window.app.attachSavingsEventListeners();
        }""",
    ),
    'liabilities-debts': (
        ['#liabilitiesSection'],
        """async () => {
            window.app.switchPage('liabilities');
            window.app.switchLiabilitiesSubTab('debts');
            window.openDebtForm?.();
            document.getElementById('debtFiltersBody')?.classList.add('is-open');
            window.app.renderDebtsList();
            document.querySelectorAll('[data-be-shortcut]').forEach(b => b.click());
            document.querySelectorAll('.debt-row-select').forEach(cb => { cb.checked = true; cb.dispatchEvent(new Event('change')); });
        }""",
    ),
    'liabilities-debts-paged': (
        ['#liabilitiesSection'],
        """async () => {
            // #330: pad past one page so the pager controls render.
            for (let i = 0; i < 30; i++) {
                window.app.debts.push({ id: 5000 + i, name: '⟦Pager Debt ' + i + '⟧', debtType: 'creditCard', accountBalance: 100 + i,
                    originalBalance: 500, minimumPayment: 10, interestRate: 5, dueDate: 5, category: '⟦Pager Cat⟧' });
            }
            window.app.switchPage('liabilities');
            window.app.switchLiabilitiesSubTab('debts');
            window.app._debtListPage = 1;
            window.app.renderDebtsList();
        }""",
    ),
    'liabilities-debts-filtered': (
        ['#liabilitiesSection'],
        """async () => {
            window.app.switchPage('liabilities');
            window.app.switchLiabilitiesSubTab('debts');
            window.app.renderDebtsList();
            document.getElementById('debtInterestFilter').value = 'noInterest';
            document.getElementById('debtProgressFilter').value = 'paid';
            window.app.renderDebtsList();
        }""",
    ),
    'liabilities-debts-grouped': (
        ['#liabilitiesSection'],
        """async () => {
            const settings = await import('/src/settings.js');
            settings.setSetting(window.app, settings.SHOW_ARCHIVED_DEBTS, true);
            window.app.switchPage('liabilities');
            window.app.switchLiabilitiesSubTab('debts');
            document.getElementById('debtGroupBy').value = 'person';
            window.app.renderDebtsList();
        }""",
    ),
    'liabilities-debts-edit': (
        ['#liabilitiesSection'],
        """async () => {
""" + _DEBT_NEEDED + """
            window.app.switchPage('liabilities');
            window.app.switchLiabilitiesSubTab('debts');
            window.app.editingDebtId = window.app.debts[0].id;
            window.app.renderDebtsList();
        }""",
    ),
    'liabilities-debts-edit-fixed': (
        ['#liabilitiesSection'],
        """async () => {
            if (!window.app.debts.some(d => d.debtType === 'fixedAmount')) {
                window.app.debts.push({ id: 902, name: '⟦Seed Fixed⟧', debtType: 'fixedAmount', fixedAmount: 100,
                    fixedStartDate: '2025-01-01', fixedEndDate: '2099-12-31' });
            }
            window.app.switchPage('liabilities');
            window.app.switchLiabilitiesSubTab('debts');
            window.app.editingDebtId = window.app.debts.find(d => d.debtType === 'fixedAmount').id;
            window.app.renderDebtsList();
        }""",
    ),
    'liabilities-debts-loan': (
        ['#liabilitiesSection'],
        """async () => {
            // The 401(k) loan: its card with a warning, its form section and the income prompt.
            const app = window.app;
            // The empty-state guard has no income; the loan needs one for its prompt and selects.
            if (!app.incomes.length) {
                app.incomes.push({ id: 906, name: '⟦Seed Pay⟧', amount: 2000, frequency: 'biweekly', firstPayDate: '2026-01-02', accountId: null, withholdingPercent: 0 });
            }
            if (!app.accounts.some(a => a.id === 903)) {
                app.accounts.push({ id: 903, name: '⟦Seed 401k⟧', type: 'Retirement', retirementSubtype: '401k', startingBalance: 5000 });
            }
            if (!app.debts.some(d => d.debtType === 'retirementLoan')) {
                app.debts.push({ id: 905, name: '⟦Seed Loan⟧', debtType: 'retirementLoan', accountBalance: 2000, originalBalance: 2600,
                    interestRate: 5, loanPayments: 26, paycheckPayment: 105, debtStartDate: '2026-01-01',
                    retirementAccountId: 903, incomeId: 99999, category: '⟦Seed Cat⟧' });
            }
            app.switchPage('liabilities');
            app.switchLiabilitiesSubTab('debts');
            window.openDebtForm?.();
            const type = document.getElementById('debtType');
            type.value = 'retirementLoan';
            app.updateFormVisibility();
            app.renderDebtsList();
            const form = await import('/src/retirementLoanForm.js');
            form.refreshLoanForm(app, { showAll: true });
            form.offerLoanIncomePrompt(app, { debtType: 'retirementLoan', incomeId: app.incomes[0].id, paycheckPayment: 105, debtStartDate: '2026-02-01' });
        }""",
    ),
    'liabilities-debts-loan-edit': (
        ['#liabilitiesSection'],
        """async () => {
            const app = window.app;
            // The empty-state guard has no income; the loan needs one for its prompt and selects.
            if (!app.incomes.length) {
                app.incomes.push({ id: 906, name: '⟦Seed Pay⟧', amount: 2000, frequency: 'biweekly', firstPayDate: '2026-01-02', accountId: null, withholdingPercent: 0 });
            }
            if (!app.accounts.some(a => a.id === 903)) {
                app.accounts.push({ id: 903, name: '⟦Seed 401k⟧', type: 'Retirement', retirementSubtype: '401k', startingBalance: 5000 });
            }
            if (!app.debts.some(d => d.debtType === 'retirementLoan')) {
                app.debts.push({ id: 905, name: '⟦Seed Loan⟧', debtType: 'retirementLoan', accountBalance: 2000, originalBalance: 2600,
                    interestRate: 5, loanPayments: 26, paycheckPayment: 105, debtStartDate: '2026-01-01',
                    retirementAccountId: 903, incomeId: app.incomes[0].id, category: '⟦Seed Cat⟧' });
            }
            app.switchPage('liabilities');
            app.switchLiabilitiesSubTab('debts');
            app.editingDebtId = app.debts.find(d => d.debtType === 'retirementLoan').id;
            app.renderDebtsList();
        }""",
    ),
    'liabilities-modals': (
        ['#alertModal', '#deleteConfirmModal', '#archiveConfirmModal', 'div[aria-labelledby="debtPaidOffTitle"]'],
        """async () => {
            if (!window.app.debts.some(d => d.debtType !== 'fixedAmount' && !d.archived && d.accountBalance <= 0)) {
                window.app.debts.push({ id: 904, name: '⟦Seed Paid⟧', debtType: 'creditCard', accountBalance: 0,
                    originalBalance: 100, minimumPayment: 0, interestRate: 5, dueDate: 5 });
            }
            window.app.switchPage('liabilities');
            window.app.switchLiabilitiesSubTab('debts');
            window.app.renderDebtsList();
            document.querySelector('[data-debt-action="celebrate"]').click();
        }""",
    ),
    'liabilities-update-balance': (
        ['#updateBalanceModal'],
        """async () => {
""" + _DEBT_NEEDED + """
            window.app.switchPage('liabilities');
            window.app.showUpdateBalanceModal((window.app.debts.find(d => d.paymentMethod === 'statement' && d.statementDay) || window.app.debts.find(d => d.debtType !== 'fixedAmount')).id);
        }""",
    ),
    # #880: the Statements section, with enough entries for the average.
    'liabilities-statements': (
        ['#balanceHistoryModal'],
        """async () => {
            window.app.switchPage('liabilities');
            const card = window.app.debts.find(d => (d.statements || []).length > 2) || window.app.debts[0];
            if (card) window.app.showBalanceHistoryModal({ kind: 'debt', id: card.id });
            if (card?.statements?.length) document.querySelector('#statementHistoryRows button').click();
        }""",
    ),
    'liabilities-accelerate': (
        ['#accelerateDebtModal'],
        """async () => {
""" + _DEBT_NEEDED + """
            window.app.switchPage('liabilities');
            window.app.showAccelerateModal(window.app.debts.find(d => d.debtType !== 'fixedAmount').id);
        }""",
    ),
    'liabilities-expenses': (
        ['#liabilitiesSection'],
        """async () => {
            window.app.switchPage('liabilities');
            window.app.switchLiabilitiesSubTab('expenses');
            document.getElementById('expenseFormToggle').click();
            window.app.renderBudgetPage();
            document.querySelector('.cashflow-tab[data-tab="charts"]')?.click();
        }""",
    ),
    'liabilities-expenses-edit': (
        ['#liabilitiesSection'],
        """async () => {
            if (!window.app.expenses.length) {
                window.app.expenses.push({ id: 903, name: '⟦Seed Expense⟧', budgetAmount: 20,
                    date: new Date().toISOString().slice(0, 10), category: 'Food', accountId: null });
            }
            window.app.switchPage('liabilities');
            window.app.switchLiabilitiesSubTab('expenses');
            window.app.editingExpenseId = window.app.expenses[0].id;
            window.app.renderBudgetPage();
        }""",
    ),
    'liabilities-expenses-empty-month': (
        ['#liabilitiesSection'],
        """async () => {
            window.app.switchPage('liabilities');
            window.app.switchLiabilitiesSubTab('expenses');
            window.app._expenseMonthOffset = 3;
            window.app.renderBudgetPage();
            window.app._expenseMonthOffset = 0;
        }""",
    ),
    'recurring': (
        ['#recurringSection'],
        """async () => {
            const settings = await import('/src/settings.js');
            settings.setSetting(window.app, settings.SHOW_ARCHIVED_RECURRING, true);
            window.app.switchPage('recurring');
            document.getElementById('recurringFormToggle').click();
            document.getElementById('recurringFiltersBody')?.classList.add('is-open');
            window.app.renderRecurringPage();
        }""",
    ),
    'recurring-paged': (
        ['#recurringSection'],
        """async () => {
            // #330: pad past one page so the pager controls render.
            for (let i = 0; i < 30; i++) {
                window.app.recurringTemplates.push({ id: 6000 + i, name: '⟦Pager Template ' + i + '⟧', type: 'subscription', amount: 10 + i,
                    frequency: 'monthly', dayOfMonth: 5, category: '⟦Pager Cat⟧', accountId: null, targetAccountId: null,
                    startDate: '2024-01-01', endDate: null, paused: false, archived: false, skippedMonths: [], paidMonths: [], paidAmounts: {} });
            }
            window.app.switchPage('recurring');
            window.app._recurringListPage = 1;
            window.app.renderRecurringPage();
        }""",
    ),
    'recurring-hidden-archived': (
        ['#recurringSection'],
        """async () => {
            window.app.switchPage('recurring');
            window.app.renderRecurringPage();
        }""",
    ),
    'recurring-overdue': (
        ['#recurringSection'],
        """async () => {
            window.app.switchPage('recurring');
            window.app.renderRecurringPage();
            document.getElementById('recurringOverdueFilterBtn')?.click();
        }""",
    ),
    'recurring-edit': (
        ['#recurringSection'],
        """async () => {
""" + _RECURRING_NEEDED + """
            window.app.switchPage('recurring');
            window.app.editingRecurringId = window.app.recurringTemplates[0].id;
            window.app.renderRecurringPage();
        }""",
    ),
    'recurring-mark-paid': (
        ['#recurringSection', '#recurringMarkPaidModal'],
        """async () => {
""" + _RECURRING_NEEDED + """
            window.app.switchPage('recurring');
            window.app.renderRecurringPage();
            const now = new Date();
            const key = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
            const t = window.app.recurringTemplates.find(x => x.frequency === 'weekly') || window.app.recurringTemplates[0];
            await window.app.openRecurringMarkPaidModal(t.id, key);
            // the error line is shown on a bad amount
            const amt = document.querySelector('#recurringMarkPaidModal input[type="number"]');
            if (amt) { amt.value = '-5'; document.getElementById('recurringMarkPaidConfirmBtn').click(); }
            await new Promise(r => setTimeout(r, 100));
        }""",
    ),
    'recurring-pause': (
        ['#recurringSection', '#recurringPauseModal'],
        """async () => {
""" + _RECURRING_NEEDED + """
            window.app.switchPage('recurring');
            window.app.renderRecurringPage();
            window.app.openRecurringPauseModal(window.app.recurringTemplates[0].id);
        }""",
    ),
    'retirement': (
        ['#retirementSection', '#retirementSnapshotModal'],
        """async () => {
            window.app.switchPage('retirement');
            await window.app.renderRetirementPage();
        }""",
    ),
    'notifications': (
        ['#notificationsPage'],
        """async () => {
            window.app.switchPage('notifications');
            await window.app.renderNotificationsPage();
            if (!window.app.accounts.length) return;
            // Inject one alert of every type (CI raises none on its own), with
            // a total above the loaded count so the "showing N of M" line shows.
            const nc = await import('/src/notificationsCenter.js');
            const s = nc.getNotificationsState();
            const day = (n) => new Date(Date.now() - n * 86400000).toISOString();
            const acct = { accountId: 1, accountName: '⟦Checking⟧' };
            s.all = [
                { id: 9001, type: 'billDueToday', params: { name: '⟦Rent⟧', amount: 1200, accountId: 1 },
                  createdAt: day(0), readAt: null, resolvedAt: null },
                { id: 9002, type: 'billDueSoon', params: { name: '⟦Phone⟧', amount: 40, daysUntil: 3,
                  dueDate: '2026-03-04', accountId: 1 }, createdAt: day(1), readAt: null, resolvedAt: null },
                { id: 9003, type: 'lowBalance', params: { ...acct, balance: 50, threshold: 100 },
                  createdAt: day(3), readAt: day(2), resolvedAt: null },
                { id: 9004, type: 'zeroBalance', params: { ...acct, balance: -25 },
                  createdAt: day(10), readAt: null, resolvedAt: day(9) },
                { id: 9005, type: 'projectedLow', params: { ...acct, projectedBalance: 20, threshold: 100,
                  date: '2026-03-10' }, createdAt: day(20), readAt: null, resolvedAt: null },
                { id: 9006, type: 'promoEnding', params: { name: '⟦Store Card⟧', debtId: 1, promoEndDate: '2026-04-30',
                  daysUntil: 40, regularRate: 26.99, balance: 1200 }, createdAt: day(21), readAt: null, resolvedAt: null },
                { id: 9011, type: 'statementClosing', params: { name: '⟦Visa⟧', debtId: 1, closeDate: '2026-03-25', daysUntil: 4, amount: 420 },
                  createdAt: day(21), readAt: null, resolvedAt: null },
                { id: 9007, type: 'sinkingBehind', params: { name: '⟦Vacation⟧', fundId: 1, kind: 'behind', targetDate: '2027-06-01',
                  targetAmount: 3000, remaining: 1800, required: 450, planned: 300 }, createdAt: day(22), readAt: null, resolvedAt: null },
                { id: 9008, type: 'sinkingBehind', params: { name: '⟦Car⟧', fundId: 2, kind: 'pastDue', targetDate: '2026-02-01',
                  targetAmount: 3000, remaining: 1200 }, createdAt: day(23), readAt: null, resolvedAt: null },
                { id: 9012, type: 'subscriptionReminder', params: { reason: 'renewal', name: '⟦Prime⟧', templateId: 1, date: '2026-04-01',
                  amount: 139, daysUntil: 10 }, createdAt: day(24), readAt: null, resolvedAt: null },
                { id: 9013, type: 'subscriptionReminder', params: { reason: 'trialEnd', name: '⟦Adobe⟧', templateId: 2, date: '2026-03-25',
                  amount: 59.99, daysUntil: 3 }, createdAt: day(24), readAt: null, resolvedAt: null },
                { id: 9014, type: 'subscriptionReminder', params: { reason: 'cancelBy', name: null, templateId: 3, date: '2026-03-22',
                  amount: 40, daysUntil: 0 }, createdAt: day(24), readAt: null, resolvedAt: null },
                { id: 9015, type: 'monthlyReview', params: { year: 2026, month: 1, income: 5000, spending: 1800, net: 3200,
                  savingsRatePct: 12, netWorthChange: 400, housekeepingCount: 2 }, createdAt: day(24), readAt: null, resolvedAt: null },
                { id: 9009, type: 'backupStale', params: { state: 'stale', newestAt: '2026-02-20T02:00:00.000Z', maxAgeHours: 26 },
                  createdAt: day(24), readAt: null, resolvedAt: null },
                { id: 9010, type: 'backupStale', params: { state: 'missing', newestAt: null, maxAgeHours: 26 },
                  createdAt: day(25), readAt: null, resolvedAt: null },
            ];
            s.total = 600;
            window.app._notificationsFilters = { status: 'all' };
            nc.renderNotificationsCenter();
            document.querySelector('#notificationsPage .notif-row-select')?.click();
        }""",
    ),
    'notifications-nomatch': (
        ['#notificationsPage'],
        """async () => {
            window.app.switchPage('notifications');
            await window.app.renderNotificationsPage();
            const nc = await import('/src/notificationsCenter.js');
            const s = nc.getNotificationsState();
            s.all = [{ id: 9101, type: 'zeroBalance', params: { accountId: 1, accountName: '⟦Checking⟧', balance: -5 },
                       createdAt: new Date().toISOString(), readAt: null, resolvedAt: null }];
            window.app._notificationsFilters = { status: 'read', category: 'bill', from: '2001-01-01' };
            document.getElementById('notifFiltersBody')?.classList.add('is-open');
            nc.renderNotificationsCenter();
        }""",
    ),
    'reconcile': (
        ['#reconcileSection', '#reconcileModal', '#reconSaveProgressModal'],
        """async () => {
            window.app.switchPage('reconcile');
            await window.app.renderReconciliationPage();
            if (window.app.accounts.length) {
                await window.app.openReconcileModal(window.app.accounts[0].id);
                const details = document.querySelector('#reconcileModal details');
                if (details) details.open = true;
            }
        }""",
    ),
    # #318: the non-blocking result panel shown after saving a reconciliation.
    'reconcile-result': (
        ['#reconcileResultRegion'],
        """async () => {
            const app = window.app;
            window.app.switchPage('reconcile');
            await window.app.renderReconciliationPage();
            const mod = await import('/src/reconciliation.js');
            const accountId = app.accounts.length ? app.accounts[0].id : 0;
            mod.showReconcileResult(app, { id: 1, accountId });
        }""",
    ),
    'strategy': (
        _PLAN_ROOTS + ['.milestone-host'],
        """async () => {
""" + _PLAN_CALC + """
            document.getElementById('targetDateToggle').click();
            document.getElementById('planHistoryToggle').click();
            window.app.showMilestone('⟦Paid Debt⟧');
        }""",
    ),
    'strategy-overview': (
        _PLAN_ROOTS,
        """async () => {
""" + _PLAN_CALC + """
            const slider = document.getElementById('whatifSlider');
            if (slider) { slider.value = '150'; slider.dispatchEvent(new Event('input')); }
            await new Promise(r => setTimeout(r, 400));
        }""",
    ),
    # #930: Plan > Scenarios, one change of each kind (one that cannot apply),
    # then a form error.
    'strategy-scenarios': (
        _PLAN_ROOTS,
        """async () => {
            const app = window.app;
            const d = new Date(); d.setMonth(d.getMonth() + 2);
            const iso = d.toISOString().slice(0, 10);
            // The empty-state run has no accounts or incomes: skipped changes then.
            const acct = app.accounts.length ? app.accounts[0].id : 0;
            const income = app.incomes.length ? app.incomes[0].id : 0;
            app._scenario = { horizon: 24, kind: 'oneOff', adjustments: [
                { kind: 'incomeChange', incomeId: income, from: iso, amount: 1000 },
                { kind: 'incomeChange', incomeId: income, from: iso, ends: true },
                { kind: 'newRecurring', name: '⟦Gym⟧', amount: 40, frequency: 'monthly', start: iso, end: null, accountId: acct },
                { kind: 'newRecurring', name: '⟦Gig⟧', isIncome: true, amount: 300, frequency: 'weekly', start: iso, end: iso, accountId: acct },
                { kind: 'oneOff', name: '⟦Roof⟧', date: iso, amount: -90000, accountId: acct },
                { kind: 'oneOff', name: '⟦Gift⟧', date: iso, amount: 500, accountId: acct },
                { kind: 'debtExtra', debtId: 1, amount: 100 },
                { kind: 'refinance', debtId: 2, from: iso, ratePct: 4 },
                { kind: 'debtExtra', debtId: 999, amount: 100 },
            ], savedId: 77001, name: '⟦Plan B⟧' };
            // #957: saved scenarios, in memory only (one open, plural counts 1 and 5).
            app.scenarios = [
                { id: 77001, name: '⟦Plan B⟧', horizon: 24, adjustments: [{ kind: 'debtExtra', debtId: 1, amount: 100 }] },
                { id: 77002, name: '⟦Plan C⟧', horizon: 12, adjustments: Array.from({ length: 5 }, () => ({ kind: 'debtExtra', debtId: 1, amount: 5 })) },
            ];
            app.switchPage('strategy', { subTab: 'scenarios' });
            await new Promise(r => setTimeout(r, 400));
        }""",
    ),
    'strategy-scenarios-error': (
        _PLAN_ROOTS,
        """async () => {
            window.app._scenario = null;
            window.app.switchPage('strategy', { subTab: 'scenarios' });
            await new Promise(r => setTimeout(r, 400));
            const kind = document.getElementById('scnKind');
            if (!kind) return; // nothing to change in the empty state
            if ([...kind.options].some(o => o.value === 'newRecurring')) {
                kind.value = 'newRecurring'; kind.dispatchEvent(new Event('change'));
            }
            document.getElementById('scnAdd').click();
            document.getElementById('scnSave').click(); // #957: the unnamed-save error
        }""",
    ),
    'strategy-refi': (_PLAN_ROOTS, "async () => {\n" + _plan_refi('5') + "}"),
    'strategy-refi-worse': (_PLAN_ROOTS, "async () => {\n" + _plan_refi('30') + "}"),
    'strategy-refi-nochange': (_PLAN_ROOTS, "async () => {\n" + _plan_refi('24') + "}"),
    # #853: the committed plan card (active, broken) and its dialogs.
    'strategy-committed': (_PLAN_ROOTS + ['#commitPlanModal'], "async () => {\n" + _PLAN_CALC + """
            const { commitPlan } = await import('/src/committedPlanCard.js');
            window.app.perMonthStimulus = [0, 0, 100]; if (window.app._planInputs) window.app._planInputs.stimulus = [0, 0, 100];
            commitPlan(window.app);
            await new Promise(r => setTimeout(r, 100));
            const now = new Date(); const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
            if (window.app.debts[0]) window.app.debts[0].dueDate = null;
            window.app.committedPlan = { strategy: 'avalanche', monthlyPayment: 900, lumpSums: [], startMonth: month, committedOn: `${month}-01` };
            window.app.renderStrategyIncomeWidget();
        }"""),
    'strategy-committed-broken': (_PLAN_ROOTS + ['#commitPlanModal'], "async () => {\n" + _PLAN_CALC + """
            const { stopCommittedPlan } = await import('/src/committedPlanCard.js');
            window.app.committedPlan = { strategy: 'snowball', monthlyPayment: 5, lumpSums: [], startMonth: '2026-01', committedOn: '2026-01-01' };
            window.app.renderStrategyIncomeWidget();
            stopCommittedPlan(window.app);
        }"""),
    'strategy-plan-compare': (_PLAN_ROOTS, _plan_compare()),
    'strategy-plan-compare-reverse': (_PLAN_ROOTS, _plan_compare("window.app._planCompareA = '3'; window.app._planCompareB = '2';")),
    'strategy-plan-compare-same': (_PLAN_ROOTS, _plan_compare("window.app._planCompareA = '3'; window.app._planCompareB = '3';")),
    'strategy-plan-compare-nodata': (_PLAN_ROOTS, _plan_compare("window.app._planCompareA = '1'; window.app._planCompareB = '3';")),
    'strategy-refi-invalid': (_PLAN_ROOTS, "async () => {\n" + _plan_refi('500') + "}"),
    # #681: an intro rate on the new terms, and the intro-rate validation message.
    'strategy-refi-promo': (_PLAN_ROOTS, "async () => {\n" + _plan_refi('18') + _REFI_PROMO % ('2099-06-30', '0') + "}"),
    'strategy-refi-promo-invalid': (_PLAN_ROOTS, "async () => {\n" + _plan_refi('18') + _REFI_PROMO % ('', '0') + "}"),
    'strategy-summary': (
        _PLAN_ROOTS,
        """async () => {
""" + _PLAN_CALC + """
            document.querySelector('[data-rtab="debt-summary"]').click();
            document.querySelector('#debtSummaryTable th[data-sort="minDue"]').click();
            document.querySelector('#debtSummaryTable th[data-sort="minDue"]').click();
            document.querySelector('[data-amortization]')?.click();
        }""",
    ),
    'strategy-schedule': (
        _PLAN_ROOTS,
        """async () => {
""" + _PLAN_CALC + """
            document.querySelector('[data-rtab="schedule"]').click();
            document.querySelector('button[data-tab="tabular"]').click();
        }""",
    ),
    'strategy-calendar': (
        _PLAN_ROOTS,
        """async () => {
""" + _PLAN_CALC + """
            document.querySelector('[data-rtab="schedule"]').click();
            document.querySelector('button[data-tab="calendar"]').click();
            await window.app.renderCalendarView(0);
            document.querySelector('.cal-next')?.click();
            await new Promise(r => setTimeout(r, 300));
        }""",
    ),
    'strategy-charts': (
        _PLAN_ROOTS,
        """async () => {
""" + _PLAN_CALC + """
            document.querySelector('[data-rtab="schedule"]').click();
            document.querySelector('button[data-tab="chart"]').click();
            await new Promise(r => setTimeout(r, 300));
        }""",
    ),
    'strategy-target': (
        _PLAN_ROOTS,
        """async () => {
""" + _PLAN_CALC + """
            document.getElementById('targetDateToggle').click();
            const d = new Date(); d.setFullYear(d.getFullYear() + 2);
            document.getElementById('targetPayoffDate').value = d.toISOString().slice(0, 10);
            document.getElementById('calcTargetBtn').click();
            await new Promise(r => setTimeout(r, 300));
        }""",
    ),
    'strategy-target-nodate': (
        _PLAN_ROOTS,
        """async () => {
""" + _PLAN_CALC + """
            document.getElementById('targetDateToggle').click();
            document.getElementById('targetPayoffDate').value = '';
            document.getElementById('calcTargetBtn').click();
            await new Promise(r => setTimeout(r, 300));
        }""",
    ),
    'strategy-target-past': (
        _PLAN_ROOTS,
        """async () => {
            window.app.switchPage('strategy');
            document.getElementById('targetDateToggle').click();
            document.getElementById('targetPayoffDate').value = '2020-01-01';
            document.getElementById('calcTargetBtn').click();
        }""",
    ),
    'strategy-target-soon': (
        _PLAN_ROOTS,
        """async () => {
            window.app.switchPage('strategy');
            document.getElementById('targetDateToggle').click();
            const d = new Date(); d.setDate(d.getDate() + 2);
            document.getElementById('targetPayoffDate').value = d.toISOString().slice(0, 10);
            document.getElementById('calcTargetBtn').click();
        }""",
    ),
    'strategy-target-unreachable': (
        _PLAN_ROOTS,
        """async () => {
            window.app.switchPage('strategy');
            document.getElementById('monthlyPayment').value = '1';
            document.getElementById('targetDateToggle').click();
            const d = new Date(); d.setMonth(d.getMonth() + 2);
            document.getElementById('targetPayoffDate').value = d.toISOString().slice(0, 10);
            window.app.debts.forEach(x => { if (x.debtType !== 'fixedAmount') x.accountBalance = 1e9; });
            document.getElementById('calcTargetBtn').click();
        }""",
    ),
    'strategy-stale': (
        _PLAN_ROOTS,
        """async () => {
""" + _PLAN_CALC + """
            window.app.debts.forEach(x => { x.accountBalance = (x.accountBalance || 0) + 1; });
            window.app.renderStrategyIncomeWidget();
        }""",
    ),
    'strategy-income-warn': (
        _PLAN_ROOTS,
        """async () => {
            window.app.switchPage('strategy');
            window.app.debts.forEach(x => { x.minimumPayment = 9000; });
            window.app.renderStrategyIncomeWidget();
        }""",
    ),
    'strategy-alert-invalid': (
        _PLAN_ROOTS,
        """async () => {
            window.app.switchPage('strategy');
            document.getElementById('monthlyPayment').value = '';
            window.app.calculatePaymentPlanFromInputs();
            await new Promise(r => setTimeout(r, 200));
        }""",
    ),
    'reports-calendar': (
        _REPORTS_ROOTS + ['#calendarDayModal'],
        _reports_setup('calendar', """
            const cell = document.querySelector('[data-cal-day]');
            if (cell) cell.click();
            await new Promise(r => setTimeout(r, 200));
"""),
    ),
    'reports-spending': (
        _REPORTS_ROOTS + ['#spendingDrilldownModal'],
        _reports_setup('spending', """
            const row = document.querySelector('#spendingRankedList [data-spending-cat]');
            if (row) row.click();
            await new Promise(r => setTimeout(r, 200));
"""),
    ),
    'reports-spending-yoy': (
        _REPORTS_ROOTS,
        _reports_setup('spending', """
            window.app._spendingYoYMode = true;
            window.app._reportRangeMonths = 3;
            await window.app.renderReportsPage();
"""),
    ),
    'reports-incomeexp': (_REPORTS_ROOTS, _reports_setup('incomeexp')),
    'reports-moneyflow': (_REPORTS_ROOTS, _reports_setup('moneyflow')),
    'reports-variance': (_REPORTS_ROOTS, _reports_setup('variance')),
    'reports-variance-range': (
        _REPORTS_ROOTS,
        _reports_setup('variance', """
            window.app._reportRangeMonths = 3;
            await window.app.renderReportsPage();
"""),
    ),
    'reports-networth': (_REPORTS_ROOTS, _reports_setup('networth')),
    'reports-forecast': (_REPORTS_ROOTS, _reports_setup('forecast')),
    'reports-forecast-account': (
        _REPORTS_ROOTS,
        _reports_setup('forecast', """
            window.app._forecastAccountId = '1';
            window.app._forecastRangeMonths = 6;
            await window.app.renderReportsPage();
"""),
    ),
    'reports-summary': (_REPORTS_ROOTS, _reports_setup('summary')),
    'reports-summary-year': (
        _REPORTS_ROOTS,
        _reports_setup('summary', """
            window.app._reportSummaryRange = 'year';
            await window.app.renderReportsPage();
"""),
    ),
    # #689: with seeded data, add in memory one event per "What happened" rule
    # (paid-off debt, amount change, differing payment, goal, reconciliation)
    # so every sentence is scanned; with empty data the empty state is scanned.
    'reports-yearreview': (
        _REPORTS_ROOTS,
        _reports_setup('yearreview', """
            const app = window.app;
            const y = new Date().getFullYear();
            if ((app.debts || []).length) {
                const debtId = app.debts[0].id;
                app.balanceHistory = [...(app.balanceHistory || []),
                    { id: 9901, debtId, accountId: null, date: `${y - 1}-12-01`, balance: 9000, minimumPayment: 0 },
                    { id: 9902, debtId, accountId: null, date: `${y}-01-20`, balance: 0, minimumPayment: 0 }];
                app.ledgerAmountOverrides = { ...(app.ledgerAmountOverrides || {}),
                    [`recurring|1|7|${y}-01-05`]: { amount: -25, originalAmount: -15, date: `${y}-01-05` } };
                if ((app.recurringTemplates || []).length) app.recurringTemplates[0].amountChanges = [{ from: `${y}-01-01`, amount: 99 }];
                app.sinkingFunds = [...(app.sinkingFunds || []), { id: 9903, name: '⟦Trip⟧', monthlyAllocation: 0, targetAmount: 10,
                    currentAmount: 10, accountId: 7, completedDate: `${y}-01-10` }];
                app.reconciliations = [...(app.reconciliations || []), { id: 9904, accountId: 7, date: `${y}-01-31`, difference: 5 }];
            }
            app._yearReviewYear = y;
            await app.renderReportsPage();
"""),
    ),
    # #938: last month with a snapshot on both sides (so the net worth split is
    # scanned), then the running month (its "still running" note).
    'reports-monthreview': (
        _REPORTS_ROOTS,
        _reports_setup('monthreview', """
            const app = window.app;
            const now = new Date();
            const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            app.monthlySnapshots = [...(app.monthlySnapshots || []),
                { date: iso(new Date(now.getFullYear(), now.getMonth() - 1, 0)), totalAssets: 9000, totalLiabilities: 3000, netWorth: 6000 },
                { date: iso(new Date(now.getFullYear(), now.getMonth(), 0)), totalAssets: 9500, totalLiabilities: 2800, netWorth: 6700 }];
            app._monthReview = null;
            await app.renderReportsPage();
"""),
    ),
    'reports-monthreview-running': (
        _REPORTS_ROOTS,
        _reports_setup('monthreview', """
            const now = new Date();
            window.app._monthReview = { year: now.getFullYear(), month: now.getMonth() };
            await window.app.renderReportsPage();
"""),
    ),
}

SCAN_JS = """
({ roots, allow }) => {
    const allowSet = new Set(allow);
    const months = new Set();
    for (let m = 0; m < 12; m++) {
        const d = new Date(2026, m, 15);
        for (const opt of [{ month: 'short' }, { month: 'long' }]) {
            months.add(d.toLocaleDateString('es-ES', opt).replace('.', '').toLowerCase());
        }
    }
    const strip = (s) => {
        let prev;
        do { prev = s; s = s.replace(/⟦[^⟦⟧]*⟧/g, ' '); } while (s !== prev);
        return s;
    };
    const describe = (el) => el.id ? '#' + el.id
        : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string'
            ? '.' + el.className.trim().split(/\\s+/).join('.') : '');
    const bad = [];
    // es-ES long dates ("15 de enero de 2026", "enero de 2026") carry the connector "de"; it is part of the
    // locale's own date format (month names above are already allowed), so strip whole month-anchored dates.
    const dateRe = new RegExp(String.raw`(?<!\\p{L})(?:\\d{1,2} de )?(?:` + [...months].join('|') + String.raw`)(?: de \\d{4})?(?!\\p{L})`, 'giu');
    const check = (text, where) => {
        const words = strip(text).replace(dateRe, ' ').match(/\\p{L}{2,}/gu) || [];
        const left = words.filter(w => !allowSet.has(w.toLowerCase()) && !months.has(w.toLowerCase()));
        if (left.length) bad.push(where + ' :: ' + text.trim().replace(/\\s+/g, ' ').slice(0, 140));
    };
    for (const sel of roots) {
        const root = document.querySelector(sel);
        if (!root) { bad.push(sel + ' :: MISSING ROOT'); continue; }
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let n;
        while ((n = walker.nextNode())) {
            // translate="no" marks identifiers and stored values shown as data
            // (Change history's field names and values, #580), never prose.
            if (!n.textContent.trim() || n.parentElement.closest('script,style,[translate="no"]')) continue;
            check(n.textContent, describe(n.parentElement));
        }
        for (const el of [root, ...root.querySelectorAll('[aria-label],[title],[placeholder]')]) {
            for (const attr of ['aria-label', 'title', 'placeholder']) {
                const v = el.getAttribute(attr);
                if (v) check(v, describe(el) + '@' + attr);
            }
        }
    }
    return bad;
}
"""


@pytest.fixture
def pseudo_page(browser, stack_user):
    """A page whose 'es' dictionary is pseudo-localised en.js. Service workers
    are blocked so the route always serves the pseudo module."""
    context = browser.new_context(service_workers='block')
    page = context.new_page()
    page.page_errors = []
    page.on('pageerror', lambda e: page.page_errors.append(str(e)))
    page.on('dialog', lambda d: d.accept())
    page.route(LOCALES_URL + 'es.js', lambda route: route.fulfill(
        status=200, content_type='application/javascript', body=PSEUDO_ES_MODULE))
    ensure_session(context)
    yield page
    context.close()


def _load_pseudo(page, state):
    page.add_init_script("try { localStorage.setItem('debtTrackerLocale', 'es'); } catch (e) {}")
    page.goto(BASE_URL, wait_until='networkidle', timeout=60000)
    wait_for_app_ready(page)
    seed_state(page, state, reload=False)
    page.reload()
    wait_for_app_ready(page)


def check_translated_page(pseudo_page, page_name, state_name):
    """The render guard for one page in one data state ('seeded' or 'empty')."""
    roots, setup = TRANSLATED_PAGES[page_name]
    seeded = (LEDGER_STATE if page_name.startswith(_LEDGER_PREFIXES)
              else LIABILITIES_STATE if page_name.startswith(_LIABILITIES_PREFIXES)
              else PLAN_STATE if page_name.startswith('strategy')
              else REPORTS_STATE if page_name.startswith('reports') else SEEDED_STATE)
    _load_pseudo(pseudo_page, seeded if state_name == 'seeded' else EMPTY_STATE)
    pseudo_page.evaluate(setup)
    pseudo_page.wait_for_timeout(300)
    bad = pseudo_page.evaluate(SCAN_JS, {'roots': roots, 'allow': sorted(NON_TRANSLATABLE)})
    assert not bad, f'{page_name} ({state_name}): {len(bad)} untranslated string(s):\n' + '\n'.join(bad[:40])
    assert not pseudo_page.page_errors, pseudo_page.page_errors
