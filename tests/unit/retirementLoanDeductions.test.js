// Task 10: a 401(k) loan is repaid on EACH payday of its income. One shared
// definition (getLoanDeductionsInMonth) feeds the Ledger projection, the .ics
// calendar and the totals, so these tests pin the dates, the amounts and the
// agreement between them.
const { getLoanDeductionsInMonth, loanWarnings, getLoanPlanSummary, getLoanBalanceOn } =require('../../src/recurringOccurrences.js');
const { buildLoanScheduleWithPayment, computeInstallment } = require('../../src/retirementLoan.js');
const { getLedgerTransactionsForMonth, buildProjectedAccountTransactions } = require('../../src/projectionCore.js');
const { buildIcs } = require('../../src/calendarCore.js');
const { computeNetWorthProjection } = require('../../src/reportsNetWorth.js');

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

// 2026-01-02 is a Friday: biweekly paydays fall on Jan 2, 16, 30; Feb 13, 27; Mar 13, 27 ...
const biweekly = (extra = {}) => ({ id: 7, name: 'Pay', amount: 2000, frequency: 'biweekly', firstPayDate: '2026-01-02', accountId: 1, ...extra });
const loanOf = (extra = {}) => ({
    id: 20, name: '401k Loan', debtType: 'retirementLoan', accountBalance: 2600, originalBalance: 2600,
    interestRate: 0, incomeId: 7, retirementAccountId: 2, loanPayments: 26, paycheckPayment: 100,
    debtStartDate: '2026-01-01', minimumPayment: 0, ...extra,
});
const dates = (debt, incomes, y, m) => getLoanDeductionsInMonth(debt, incomes, y, m).map(d => iso(d.date));

describe('buildLoanScheduleWithPayment', () => {
    test('0% level payments ending at exactly 0', () => {
        const rows = buildLoanScheduleWithPayment(300, 0, 3, 26, 100);
        expect(rows.map(r => r.payment)).toEqual([100, 100, 100]);
        expect(rows[2].balance).toBe(0);
    });
    test('the last installment is the remainder (hand-edited installment)', () => {
        const rows = buildLoanScheduleWithPayment(250, 0, 3, 26, 100);
        expect(rows.map(r => r.payment)).toEqual([100, 100, 50]);
        expect(rows[2].balance).toBe(0);
    });
    test('stops early when the installment clears the balance before the term', () => {
        const rows = buildLoanScheduleWithPayment(150, 0, 10, 26, 100);
        expect(rows.map(r => r.payment)).toEqual([100, 50]);
    });
    test('the term caps the schedule; the last row absorbs what is left', () => {
        const rows = buildLoanScheduleWithPayment(500, 0, 2, 26, 100);
        expect(rows.map(r => r.payment)).toEqual([100, 400]);
        expect(rows[1].balance).toBe(0);
    });
    test('with interest and the computed installment it matches the standard schedule total', () => {
        const inst = computeInstallment(5000, 6, 52, 26);
        const rows = buildLoanScheduleWithPayment(5000, 6, 52, 26, inst);
        expect(rows).toHaveLength(52);
        expect(rows[51].balance).toBe(0);
        expect(rows[0].payment).toBe(inst);
        expect(rows[0].interest).toBe(Math.round((5000 * 0.06 / 26 + Number.EPSILON) * 100) / 100);
    });
    test('invalid terms give no rows', () => {
        expect(buildLoanScheduleWithPayment(100, 0, 0, 26, 10)).toEqual([]);
        expect(buildLoanScheduleWithPayment(100, 0, 5, 26, 0)).toEqual([]);
        expect(buildLoanScheduleWithPayment(0, 0, 5, 26, 10)).toEqual([]);
        expect(buildLoanScheduleWithPayment(100, 0, 5, 7, 10)).toEqual([]);
    });
});

describe('getLoanDeductionsInMonth: one deduction per payday', () => {
    const incomes = [biweekly()];
    test('biweekly: three in a three-payday month, two otherwise', () => {
        expect(dates(loanOf(), incomes, 2026, 0)).toEqual(['2026-01-02', '2026-01-16', '2026-01-30']);
        expect(dates(loanOf(), incomes, 2026, 1)).toEqual(['2026-02-13', '2026-02-27']);
    });
    test('weekly: four or five', () => {
        const wk = [biweekly({ frequency: 'weekly' })];
        expect(dates(loanOf(), wk, 2026, 1)).toHaveLength(4);
        expect(dates(loanOf(), wk, 2026, 0)).toHaveLength(5);
    });
    test('twice monthly: exactly two (15th and the last day)', () => {
        const tm = [biweekly({ frequency: 'twice_monthly', firstPayDate: '2026-01-15' })];
        expect(dates(loanOf(), tm, 2026, 1)).toEqual(['2026-02-15', '2026-02-28']);
        expect(dates(loanOf(), tm, 2026, 3)).toEqual(['2026-04-15', '2026-04-30']);
    });
    test('monthly: one', () => {
        const mo = [biweekly({ frequency: 'monthly', firstPayDate: '2026-01-31' })];
        expect(dates(loanOf(), mo, 2026, 1)).toEqual(['2026-02-28']);
    });
    test('every deduction stays inside the month and carries the installment and the income account', () => {
        const out = getLoanDeductionsInMonth(loanOf(), [biweekly({ accountId: 5 })], 2026, 0);
        for (const d of out) {
            expect(d.date.getMonth()).toBe(0);
            expect(d.amount).toBe(100);
            expect(d.accountId).toBe(5);
        }
    });
    test('the first deduction is the first payday on or after debtStartDate', () => {
        expect(dates(loanOf({ debtStartDate: '2026-01-16' }), incomes, 2026, 0)).toEqual(['2026-01-16', '2026-01-30']);
        expect(dates(loanOf({ debtStartDate: '2026-01-17' }), incomes, 2026, 0)).toEqual(['2026-01-30']);
        expect(dates(loanOf({ debtStartDate: '2026-02-01' }), incomes, 2026, 0)).toEqual([]);
    });
    test('without a start date the deductions begin at the income first pay date', () => {
        expect(dates(loanOf({ debtStartDate: null }), incomes, 2026, 0)).toEqual(['2026-01-02', '2026-01-16', '2026-01-30']);
    });
    test('an income end date stops the deductions (inclusive)', () => {
        const ended = [biweekly({ endDate: '2026-01-16' })];
        expect(dates(loanOf(), ended, 2026, 0)).toEqual(['2026-01-02', '2026-01-16']);
        expect(dates(loanOf(), ended, 2026, 1)).toEqual([]);
    });
    test('the first pay date is honoured by the income, not re-derived', () => {
        expect(dates(loanOf({ debtStartDate: '2025-01-01' }), [biweekly({ firstPayDate: '2026-01-16' })], 2026, 0))
            .toEqual(['2026-01-16', '2026-01-30']);
    });
});

describe('getLoanDeductionsInMonth: the term and the balance', () => {
    const incomes = [biweekly()];
    test('nothing after loanPayments deductions; the last one is the remainder (balance ends at exactly 0)', () => {
        // 250 at 100 per payday: Jan 2 and 16 pay 100, Jan 30 pays the remaining 50.
        const loan = loanOf({ accountBalance: 250, originalBalance: 250, loanPayments: 5 });
        const jan = getLoanDeductionsInMonth(loan, incomes, 2026, 0);
        expect(jan.map(d => d.amount)).toEqual([100, 100, 50]);
        expect(getLoanDeductionsInMonth(loan, incomes, 2026, 1)).toEqual([]);
        expect(getLoanDeductionsInMonth(loan, incomes, 2027, 5)).toEqual([]);
    });
    test('the term caps the count across months', () => {
        const loan = loanOf({ accountBalance: 500, originalBalance: 500, loanPayments: 4, paycheckPayment: 125 });
        expect(getLoanDeductionsInMonth(loan, incomes, 2026, 0).map(d => d.amount)).toEqual([125, 125, 125]);
        expect(getLoanDeductionsInMonth(loan, incomes, 2026, 1).map(d => d.amount)).toEqual([125]);
        expect(getLoanDeductionsInMonth(loan, incomes, 2026, 2)).toEqual([]);
    });
    test('payment numbers count paydays before a later month', () => {
        const out = getLoanDeductionsInMonth(loanOf(), incomes, 2026, 1);
        expect(out.map(d => d.n)).toEqual([4, 5]);
    });
    test('interest is honoured: total repaid exceeds principal and ends at 0', () => {
        const inst = computeInstallment(1000, 12, 10, 26);
        const loan = loanOf({ accountBalance: 1000, originalBalance: 1000, interestRate: 12, loanPayments: 10, paycheckPayment: inst });
        let total = 0; let count = 0;
        for (let m = 0; m < 6; m++) {
            for (const d of getLoanDeductionsInMonth(loan, incomes, 2026, m)) { total += d.amount; count++; }
        }
        expect(count).toBe(10);
        expect(total).toBeGreaterThan(1000);
        expect(total).toBeLessThan(1030);
    });
    test('an archived loan, a zero balance, a missing or invalid income and a non-loan emit nothing', () => {
        expect(getLoanDeductionsInMonth(loanOf({ archived: true }), incomes, 2026, 0)).toEqual([]);
        expect(getLoanDeductionsInMonth(loanOf({ accountBalance: 0, paidOffOn: '2025-12-01' }), incomes, 2026, 0)).toEqual([]);
        expect(getLoanDeductionsInMonth(loanOf({ incomeId: 99 }), incomes, 2026, 0)).toEqual([]);
        expect(getLoanDeductionsInMonth(loanOf({ incomeId: null }), incomes, 2026, 0)).toEqual([]);
        expect(getLoanDeductionsInMonth(loanOf(), [biweekly({ frequency: 'yearly' })], 2026, 0)).toEqual([]);
        expect(getLoanDeductionsInMonth(loanOf(), [biweekly({ firstPayDate: '' })], 2026, 0)).toEqual([]);
        expect(getLoanDeductionsInMonth(loanOf({ paycheckPayment: null }), incomes, 2026, 0)).toEqual([]);
        expect(getLoanDeductionsInMonth(loanOf({ loanPayments: null }), incomes, 2026, 0)).toEqual([]);
        expect(getLoanDeductionsInMonth({ ...loanOf(), debtType: 'creditCard' }, incomes, 2026, 0)).toEqual([]);
        expect(getLoanDeductionsInMonth(null, incomes, 2026, 0)).toEqual([]);
        expect(getLoanDeductionsInMonth(loanOf(), null, 2026, 0)).toEqual([]);
    });
    test('the schedule starts from the original balance, not the current one', () => {
        const loan = loanOf({ accountBalance: 2000, originalBalance: 2600 });
        expect(getLoanDeductionsInMonth(loan, incomes, 2026, 0)).toHaveLength(3);
    });
    test('a missing original balance falls back to the current balance', () => {
        const loan = loanOf({ accountBalance: 200, originalBalance: null, loanPayments: 5 });
        expect(getLoanDeductionsInMonth(loan, incomes, 2026, 0).map(d => d.amount)).toEqual([100, 100]);
    });
});

describe('a loan paid off early (balance 0): past deductions stay, later ones stop', () => {
    const incomes = [biweekly()];
    // Update Balance to 0 on 2026-02-20 (paidOffOn): Jan and the Feb 13 payday stay; Feb 27 on is gone.
    const paid = loanOf({ accountBalance: 0, paidOffOn: '2026-02-20' });
    test('rows dated on or before the payoff date remain; later rows are dropped', () => {
        expect(dates(paid, incomes, 2026, 0)).toEqual(['2026-01-02', '2026-01-16', '2026-01-30']);
        expect(dates(paid, incomes, 2026, 1)).toEqual(['2026-02-13']);
        expect(dates(paid, incomes, 2026, 2)).toEqual([]);
        expect(dates(paid, incomes, 2026, 5)).toEqual([]);
    });
    test('the payoff day itself still carries its deduction', () => {
        expect(dates(loanOf({ accountBalance: 0, paidOffOn: '2026-02-13' }), incomes, 2026, 1)).toEqual(['2026-02-13']);
        expect(dates(loanOf({ accountBalance: 0, paidOffOn: '2026-02-12' }), incomes, 2026, 1)).toEqual([]);
    });
    test('amounts and payment numbers in the kept rows are unchanged', () => {
        const out = getLoanDeductionsInMonth(paid, incomes, 2026, 1);
        expect(out.map(d => [d.n, d.amount])).toEqual([[4, 100]]);
    });
    test('the cutoff is paidOffOn, never updatedAt: a later edit (new updatedAt) changes nothing', () => {
        const edited = loanOf({ accountBalance: 0, paidOffOn: '2026-02-20', updatedAt: '2026-06-30' });
        expect(dates(edited, incomes, 2026, 1)).toEqual(['2026-02-13']);
        expect(dates(edited, incomes, 2026, 2)).toEqual([]);
        expect(dates(loanOf({ accountBalance: 0, paidOffOn: '2026-02-20', updatedAt: '2026-01-01' }), incomes, 2026, 1)).toEqual(['2026-02-13']);
    });
    test('balance 0 with no payoff date (legacy or imported) keeps the whole schedule and never follows today', () => {
        for (const today of [new Date(2026, 1, 20, 12), new Date(2027, 5, 1, 12)]) {
            jest.useFakeTimers().setSystemTime(today);
            try {
                const legacy = loanOf({ accountBalance: 0, paidOffOn: null, updatedAt: '2026-02-20' });
                expect(dates(legacy, incomes, 2026, 0)).toHaveLength(3);
                expect(dates(legacy, incomes, 2026, 1)).toEqual(['2026-02-13', '2026-02-27']);
                expect(dates(legacy, incomes, 2026, 5)).not.toEqual([]);
                expect(dates(loanOf({ accountBalance: 0 }), incomes, 2026, 1)).toEqual(['2026-02-13', '2026-02-27']);
            } finally { jest.useRealTimers(); }
        }
    });
    test('an open loan (balance > 0) ignores paidOffOn', () => {
        expect(dates(loanOf({ paidOffOn: '2026-02-20' }), incomes, 2026, 5)).not.toEqual([]);
        expect(dates(loanOf({ paidOffOn: '2026-02-20' }), incomes, 2026, 1)).toEqual(['2026-02-13', '2026-02-27']);
    });
    test('a paid-off loan never warns and has no plan summary (legacy zero balance too)', () => {
        expect(getLoanPlanSummary(loanOf({ accountBalance: 0 }), incomes, '2026-06-01')).toBeNull();
        expect(loanWarnings(loanOf({ accountBalance: 0, incomeId: 99 }), incomes, '2026-06-01')).toEqual([]);
        const gone = loanOf({ accountBalance: 0, paidOffOn: '2026-02-20', incomeId: 99 });
        expect(loanWarnings(gone, incomes, '2026-06-01')).toEqual([]);
        expect(loanWarnings(paid, [biweekly({ endDate: '2026-02-01' })], '2026-06-01')).toEqual([]);
        expect(getLoanPlanSummary(paid, incomes, '2026-06-01')).toBeNull();
    });
    test('the Ledger keeps the past rows (and their keys) and drops the later ones', () => {
        const a = { accounts: [{ id: 1, name: 'Checking', startingBalance: 5000, interestRate: 0 }], incomes, debts: [paid] };
        const keys = m => getLedgerTransactionsForMonth(a, 2026, m).filter(t => t.type === 'debt').map(t => t.transactionId);
        expect(keys(0)).toEqual(['debt|20|1|2026-01-02', 'debt|20|1|2026-01-16', 'debt|20|1|2026-01-30']);
        expect(keys(1)).toEqual(['debt|20|1|2026-02-13']);
        expect(keys(2)).toEqual([]);
    });
});

describe('getLoanBalanceOn: the schedule balance after the deductions dated on or before a day', () => {
    const incomes = [biweekly()];
    test('full principal before the first deduction, then one installment less per payday', () => {
        expect(getLoanBalanceOn(loanOf(), incomes, '2026-01-01')).toBe(2600);
        expect(getLoanBalanceOn(loanOf(), incomes, '2026-01-02')).toBe(2500);
        expect(getLoanBalanceOn(loanOf(), incomes, '2026-01-20')).toBe(2400);
        expect(getLoanBalanceOn(loanOf(), incomes, '2026-02-13')).toBe(2200);
    });
    test('0 once the schedule is done', () => {
        expect(getLoanBalanceOn(loanOf(), incomes, '2027-06-01')).toBe(0);
    });
    test('a start date in the future keeps the whole principal', () => {
        expect(getLoanBalanceOn(loanOf({ debtStartDate: '2030-01-01' }), incomes, '2026-06-01')).toBe(2600);
    });
    test('interest is honoured: the balance falls by principal only', () => {
        const stored = computeInstallment(2600, 10, 26, 26);
        const rows = buildLoanScheduleWithPayment(2600, 10, 26, 26, stored);
        expect(getLoanBalanceOn(loanOf({ interestRate: 10, paycheckPayment: stored }), incomes, '2026-01-20')).toBe(rows[1].balance);
    });
    test('remaining paychecks of the plan summary match the balance (0% loan)', () => {
        const debt = loanOf();
        const today = '2026-06-01';
        const summary = getLoanPlanSummary(debt, incomes, today);
        expect(getLoanBalanceOn(debt, incomes, today) / 100).toBe(summary.remaining);
    });
    test('null when there is no schedule (missing income, archived, unusable terms)', () => {
        expect(getLoanBalanceOn(loanOf({ incomeId: 99 }), incomes, '2026-06-01')).toBeNull();
        expect(getLoanBalanceOn(loanOf({ archived: true }), incomes, '2026-06-01')).toBeNull();
        expect(getLoanBalanceOn(loanOf({ loanPayments: null }), incomes, '2026-06-01')).toBeNull();
        expect(getLoanBalanceOn({ debtType: 'creditCard' }, incomes, '2026-06-01')).toBeNull();
    });
});

describe('loanWarnings', () => {
    const today = '2026-06-01';
    test('none for a healthy loan, an archived loan or a non-loan', () => {
        expect(loanWarnings(loanOf(), [biweekly()], today)).toEqual([]);
        expect(loanWarnings(loanOf({ archived: true }), [], today)).toEqual([]);
        expect(loanWarnings({ debtType: 'creditCard' }, [], today)).toEqual([]);
        expect(loanWarnings(null, [], today)).toEqual([]);
    });
    test('incomeMissing when the income is gone or its frequency unsupported', () => {
        expect(loanWarnings(loanOf({ incomeId: 99 }), [biweekly()], today)).toEqual(['incomeMissing']);
        expect(loanWarnings(loanOf(), [biweekly({ frequency: 'yearly' })], today)).toEqual(['incomeMissing']);
    });
    test('incomeEnded once the end date has passed with a balance still owed', () => {
        expect(loanWarnings(loanOf(), [biweekly({ endDate: '2026-05-31' })], today)).toContain('incomeEnded');
        expect(loanWarnings(loanOf(), [biweekly({ endDate: '2026-06-01' })], today)).not.toContain('incomeEnded');
        expect(loanWarnings(loanOf({ accountBalance: 0 }), [biweekly({ endDate: '2026-05-31' })], today)).toEqual([]);
    });
    test('an ended income after the schedule completed gives no warning; before it completes it warns', () => {
        // 26 biweekly paydays from 2026-01-02 end on 2026-12-25.
        expect(loanWarnings(loanOf(), [biweekly({ endDate: '2027-03-01' })], '2027-06-01')).toEqual([]);
        expect(loanWarnings(loanOf(), [biweekly({ endDate: '2026-12-25' })], '2027-06-01')).toEqual([]);
        expect(loanWarnings(loanOf(), [biweekly({ endDate: '2026-05-31' })], '2027-06-01')).toEqual(['incomeEnded']);
    });
    test('termOutlivesIncome when the end date cuts the schedule short', () => {
        const w = loanWarnings(loanOf(), [biweekly({ endDate: '2026-09-30' })], today);
        expect(w).toContain('termOutlivesIncome');
        expect(w).not.toContain('incomeEnded');
        expect(loanWarnings(loanOf({ loanPayments: 2, paycheckPayment: 1300 }), [biweekly({ endDate: '2026-09-30' })], today)).toEqual([]);
    });
    test('installmentMismatch when the income frequency no longer matches the stored installment', () => {
        const stored = computeInstallment(2600, 10, 26, 26);
        const loan = loanOf({ interestRate: 10, paycheckPayment: stored });
        expect(loanWarnings(loan, [biweekly()], today)).toEqual([]);
        expect(loanWarnings(loan, [biweekly({ frequency: 'weekly' })], today)).toEqual(['installmentMismatch']);
    });
});

describe('Ledger projection', () => {
    const app = (extra = {}) => ({
        accounts: [{ id: 1, name: 'Checking', startingBalance: 5000, interestRate: 0 }, { id: 2, name: '401k', startingBalance: 0, interestRate: 0 }],
        incomes: [biweekly()],
        debts: [loanOf()],
        ...extra,
    });
    test('one debt row per payday, keyed type|id|account|date, from the income account', () => {
        const txs = getLedgerTransactionsForMonth(app(), 2026, 0).filter(t => t.type === 'debt');
        expect(txs.map(t => t.transactionId)).toEqual([
            'debt|20|1|2026-01-02', 'debt|20|1|2026-01-16', 'debt|20|1|2026-01-30',
        ]);
        expect(txs.every(t => t.originalAmount === -100 && t.name === '401k Loan')).toBe(true);
    });
    test('a month with two paydays has two rows', () => {
        expect(getLedgerTransactionsForMonth(app(), 2026, 1).filter(t => t.type === 'debt')).toHaveLength(2);
    });
    test('an income deposit account of null posts under the unlinked bucket without throwing', () => {
        const a = app({ incomes: [biweekly({ accountId: null })] });
        const map = buildProjectedAccountTransactions(a, 2026, 0, 1);
        expect(map.__unlinked__.txs.filter(t => t.type === 'debt')).toHaveLength(3);
    });
    test('the balance falls by the deductions', () => {
        const a = app({ incomes: [biweekly({ amount: 0 })] });
        const bal = require('../../src/projectionCore.js').computeAccountBalance(a, 1, 2026, 0);
        expect(bal).toBe(5000 - 300);
    });
    test('a loan that also carries a stored minimum and due day emits only the paydays', () => {
        const a = app({ debts: [loanOf({ minimumPayment: 40, dueDate: 10 })] });
        expect(getLedgerTransactionsForMonth(a, 2026, 0).filter(t => t.type === 'debt')).toHaveLength(3);
    });
    test('an ended loan emits nothing; other debts are unchanged', () => {
        const card = { id: 3, name: 'Card', accountBalance: 500, minimumPayment: 50, dueDate: 10, accountId: 1 };
        const a = app({ debts: [loanOf({ archived: true }), card] });
        const txs = getLedgerTransactionsForMonth(a, 2026, 0).filter(t => t.type === 'debt');
        expect(txs).toHaveLength(1);
        expect(txs[0].name).toBe('Card');
    });
});

describe('Calendar feed', () => {
    const NOW = new Date(2026, 0, 10, 12);
    const events = (ics) => ics.split('BEGIN:VEVENT').slice(1);
    test('one event per payday with the installment', () => {
        const ics = buildIcs({ now: NOW, incomes: [biweekly()], debts: [loanOf()], accounts: [{ id: 1, name: 'Checking' }] });
        const loanEvents = events(ics).filter(e => e.includes('SUMMARY:Debt - 401k Loan'));
        expect(loanEvents.some(e => e.includes('DTSTART;VALUE=DATE:20260102'))).toBe(true);
        expect(loanEvents.some(e => e.includes('DTSTART;VALUE=DATE:20260116'))).toBe(true);
        expect(loanEvents.some(e => e.includes('DTSTART;VALUE=DATE:20260130'))).toBe(true);
        expect(loanEvents.some(e => e.includes('DTSTART;VALUE=DATE:20260213'))).toBe(true);
        expect(loanEvents.every(e => e.includes('Amount Due: $100.00'))).toBe(true);
        expect(loanEvents.every(e => e.includes('Account: Checking'))).toBe(true);
    });
    test('the loan never gets a due-day event of its own and an ended window has none', () => {
        const ics = buildIcs({ now: NOW, incomes: [biweekly({ endDate: '2026-01-02' })], debts: [loanOf({ dueDate: 9, nextPaymentDue: '2026-01-09' })] });
        const loanEvents = events(ics).filter(e => e.includes('SUMMARY:Debt - 401k Loan'));
        expect(loanEvents).toHaveLength(1);
        expect(loanEvents[0]).toContain('DTSTART;VALUE=DATE:20260102');
    });
    test('an archived loan is skipped unless archived debts are shown', () => {
        const base = { now: NOW, incomes: [biweekly()], debts: [loanOf({ archived: true })] };
        expect(buildIcs(base)).not.toContain('401k Loan');
        expect(buildIcs({ ...base, showArchived: true })).toContain('Debt (Archived) - 401k Loan');
    });
});

describe('Totals agree', () => {
    test('Reports, Forecast and the account balance read the same deductions for a month', () => {
        const a = {
            accounts: [{ id: 1, name: 'Checking', startingBalance: 5000, interestRate: 0 }],
            incomes: [biweekly()], debts: [loanOf()],
        };
        const out = (y, m) => getLedgerTransactionsForMonth(a, y, m).filter(t => t.type === 'debt')
            .reduce((s, t) => s + Math.abs(t.originalAmount), 0);
        expect(out(2026, 0)).toBe(300);
        expect(out(2026, 1)).toBe(200);
    });
    test('the flat net worth model leaves the loan deductions out (net worth neutral, like its liability)', () => {
        const a = {
            accounts: [{ id: 1, name: 'Checking', startingBalance: 5000, interestRate: 0 }],
            incomes: [biweekly({ amount: 0 })], bonuses: [], debts: [loanOf()], monthlySnapshots: [{ date: '2026-01-01', totalAssets: 5000, totalLiabilities: 0, netWorth: 5000 }],
        };
        jest.useFakeTimers().setSystemTime(new Date(2026, 2, 15, 12));
        let withLoan; let without;
        try {
            withLoan = computeNetWorthProjection(a, 3);
            without = computeNetWorthProjection({ ...a, debts: [] }, 3);
        } finally { jest.useRealTimers(); }
        expect(withLoan.map(p => p.netWorth)).toEqual(without.map(p => p.netWorth));
    });
});

// #851: the server's daily sync lowers a loan's stored balance to its
// schedule's balance once paydays pass; it never raises one.
describe('getLoanSyncUpdate', () => {
    const { getLoanSyncUpdate } = require('../../src/recurringOccurrences.js');
    const incomes = [biweekly()];
    test('lowers the balance to the schedule after paydays pass, dated the last one', () => {
        // Jan 2 and Jan 16 deductions on or before Jan 20.
        expect(getLoanSyncUpdate(loanOf(), incomes, '2026-01-20')).toEqual({ accountBalance: 2400, paidOffOn: null, balanceAsOf: '2026-01-16' });
    });
    test('a payday counts on its own date', () => {
        expect(getLoanSyncUpdate(loanOf(), incomes, '2026-01-02')).toEqual({ accountBalance: 2500, paidOffOn: null, balanceAsOf: '2026-01-02' });
    });
    test('nothing before the first deduction', () => {
        expect(getLoanSyncUpdate(loanOf(), incomes, '2026-01-01')).toBeNull();
    });
    test('nothing when the stored balance already matches the schedule', () => {
        expect(getLoanSyncUpdate(loanOf({ accountBalance: 2400 }), incomes, '2026-01-20')).toBeNull();
    });
    test('never raises a balance entered below the schedule (an extra payment)', () => {
        expect(getLoanSyncUpdate(loanOf({ accountBalance: 1000 }), incomes, '2026-01-20')).toBeNull();
    });
    test('the final deduction pays it off and records that payday', () => {
        // The 26th biweekly payday from Jan 2 is Dec 18.
        expect(getLoanSyncUpdate(loanOf(), incomes, '2027-03-01')).toEqual({ accountBalance: 0, paidOffOn: '2026-12-18', balanceAsOf: '2026-12-18' });
    });
    test('skips loans that are paid off, archived, unlinked or not loans', () => {
        expect(getLoanSyncUpdate(loanOf({ accountBalance: 0, paidOffOn: '2026-01-10' }), incomes, '2026-06-01')).toBeNull();
        expect(getLoanSyncUpdate(loanOf({ archived: true }), incomes, '2026-06-01')).toBeNull();
        expect(getLoanSyncUpdate(loanOf({ incomeId: 999 }), incomes, '2026-06-01')).toBeNull();
        expect(getLoanSyncUpdate(loanOf({ debtType: 'creditCard' }), incomes, '2026-06-01')).toBeNull();
    });
    test('stops at the last payday an ended income still has', () => {
        const ended = [biweekly({ endDate: '2026-01-20' })];
        expect(getLoanSyncUpdate(loanOf(), ended, '2026-06-01')).toEqual({ accountBalance: 2400, paidOffOn: null, balanceAsOf: '2026-01-16' });
    });
    test('rejects a malformed date', () => {
        expect(getLoanSyncUpdate(loanOf(), incomes, 'not-a-date')).toBeNull();
    });
});

// #851: a loan's stored balance is accurate as of balanceAsOf (set when the
// balance is entered or synced). Every payday after it takes its deduction
// from that balance, so an extra payment carries forward and ends the loan sooner.
describe('anchored balance (balanceAsOf)', () => {
    const { getLoanSyncUpdate } = require('../../src/recurringOccurrences.js');
    const incomes = [biweekly()];
    // Two paydays (Jan 2, 16) put the schedule at 2400; an extra $400 on Jan 20 leaves 2000.
    const extra = (more = {}) => loanOf({ accountBalance: 2000, balanceAsOf: '2026-01-20', ...more });
    test('each payday after the anchor deducts from the entered balance', () => {
        // Jan 30 and Feb 13 come after the anchor.
        expect(getLoanSyncUpdate(extra(), incomes, '2026-02-14')).toEqual({ accountBalance: 1800, paidOffOn: null, balanceAsOf: '2026-02-13' });
    });
    test('no payday since the anchor: nothing to change', () => {
        expect(getLoanSyncUpdate(extra(), incomes, '2026-01-29')).toBeNull();
    });
    test('re-running from the synced anchor is idempotent', () => {
        expect(getLoanSyncUpdate(extra({ accountBalance: 1800, balanceAsOf: '2026-02-13' }), incomes, '2026-02-20')).toBeNull();
    });
    test('the extra payment ends the loan earlier: summary, last payday and paychecks left', () => {
        const s = getLoanPlanSummary(extra(), incomes, '2026-01-20');
        // 2000 / 100 = 20 more deductions after the two already made: the 22nd payday, Oct 23.
        expect(s.remaining).toBe(20);
        expect(s.last).toBe('2026-10-23');
        expect(s.total).toBe(22);
    });
    test('the Ledger deductions stop at the earlier payoff', () => {
        expect(dates(extra(), incomes, 2026, 9)).toEqual(['2026-10-09', '2026-10-23']);
        expect(dates(extra(), incomes, 2026, 10)).toEqual([]);
        // Months before the anchor keep the original schedule.
        expect(dates(extra(), incomes, 2026, 0)).toEqual(['2026-01-02', '2026-01-16', '2026-01-30']);
    });
    test('the final deduction after the anchor pays it off', () => {
        expect(getLoanSyncUpdate(extra(), incomes, '2026-11-01')).toEqual({ accountBalance: 0, paidOffOn: '2026-10-23', balanceAsOf: '2026-10-23' });
    });
    test('an anchor equal to the schedule changes nothing about the dates (negative)', () => {
        const s = getLoanPlanSummary(loanOf({ accountBalance: 2400, balanceAsOf: '2026-01-20' }), incomes, '2026-01-20');
        expect(s.last).toBe('2026-12-18');
        expect(s.remaining).toBe(24);
    });
    test('a malformed anchor is ignored: the original schedule applies (negative)', () => {
        expect(getLoanSyncUpdate(loanOf({ balanceAsOf: 'garbage' }), incomes, '2026-01-20')).toEqual({ accountBalance: 2400, paidOffOn: null, balanceAsOf: '2026-01-16' });
    });
    test('the installment stays the same: only the number of paychecks shrinks', () => {
        const all = [];
        for (let m = 0; m < 12; m++) all.push(...getLoanDeductionsInMonth(extra(), incomes, 2026, m));
        expect(all).toHaveLength(22);
        expect(all.every(d => d.amount === 100)).toBe(true);
    });
    test('an extra payment that is not a whole installment leaves a smaller last one', () => {
        const all = [];
        for (let m = 0; m < 12; m++) all.push(...getLoanDeductionsInMonth(extra({ accountBalance: 2050 }), incomes, 2026, m));
        expect(all.map(d => d.amount).slice(-2)).toEqual([100, 50]);
        expect(all.slice(0, -1).every(d => d.amount === 100)).toBe(true);
    });
    test('with interest, the extra payment also saves interest', () => {
        const { computeInstallment } = require('../../src/retirementLoan.js');
        const inst = computeInstallment(5200, 9, 52, 26);
        const base = loanOf({ accountBalance: 5200, originalBalance: 5200, interestRate: 9, loanPayments: 52, paycheckPayment: inst });
        const plain = getLoanPlanSummary(base, incomes, '2026-01-20');
        const paid = getLoanPlanSummary({ ...base, accountBalance: 3000, balanceAsOf: '2026-01-20' }, incomes, '2026-01-20');
        expect(paid.remaining).toBeLessThan(plain.remaining);
        expect(paid.last < plain.last).toBe(true);
    });
});
