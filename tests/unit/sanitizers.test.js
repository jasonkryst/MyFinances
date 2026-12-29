const {
    sanitizePerson,
    sanitizeAccount,
    sanitizeDebt,
    isValidRetirementLoan,
    withLoanOwner,
    asPlainDebt,
    remapDebtPersonRefs,
    remapAccountPersonRefs,
    remapIncomePersonRef,
    sanitizeIncome,
    sanitizeBonus,
    sanitizeBill,
    sanitizeExpense,
    sanitizeRecurringTemplate,
    sanitizeLedgerOverrides,
    sanitizeHomePurchasePlan,
    sanitizeLedgerClearedTransactions,
    sanitizeEmergencyFund,
    sanitizeSinkingFund,
    sanitizeNetWorthSnapshot,
    sanitizeForecastSettings,
    sanitizeLedgerSettings,
    sanitizeSetting,
    sanitizeRetirementSnapshot,
    sanitizeBalanceHistoryEntry,
    sanitizeReconciliation,
    sanitizePlanHistoryEntry,
    sanitizePlanHistoryDebts,
    sanitizeParsedState,
} = require('../../src/sanitizers.js');
// #965: the first page loads it without the rest of sanitizers.js.
const { sanitizeOwnershipSplit } = require('../../src/ownershipSplit.js');

describe('sanitizePerson', () => {
    // #971: an optional birth month, 'YYYY-MM' or null.
    test('keeps a birth month and drops anything else', () => {
        expect(sanitizePerson({ id: 1, name: 'A', birthMonth: '1980-03' }, 1).birthMonth).toBe('1980-03');
        expect(sanitizePerson({ id: 1, name: 'A', birthMonth: '1980-03-15' }, 1).birthMonth).toBe('1980-03');
        expect(sanitizePerson({ id: 1, name: 'A' }, 1).birthMonth).toBeNull();
        for (const bad of ['1980-13', '1899-12', '9999-01', 1980, '<b>1980-03</b>']) {
            expect(sanitizePerson({ id: 1, name: 'A', birthMonth: bad }, 1).birthMonth).toBeNull();
        }
    });
    test('passes through a well-formed record', () => {
        const result = sanitizePerson({ id: 7, name: 'Alice' }, 1);
        expect(result).toEqual({ id: 7, name: 'Alice', birthMonth: null });
    });

    test('applies idFallback when id is missing', () => {
        const result = sanitizePerson({ name: 'Bob' }, 99);
        expect(result.id).toBe(99);
    });

    test('strips HTML markup from name', () => {
        const result = sanitizePerson({ id: 1, name: '<script>evil</script>' }, 1);
        expect(result.name).not.toContain('<');
        expect(result.name).not.toContain('>');
    });

    test('clamps name to 80 characters', () => {
        const result = sanitizePerson({ id: 1, name: 'A'.repeat(100) }, 1);
        expect(result.name.length).toBeLessThanOrEqual(80);
    });

    test('returns empty name for missing name', () => {
        const result = sanitizePerson({ id: 1 }, 1);
        expect(result.name).toBe('');
    });

    test('handles null record gracefully', () => {
        const result = sanitizePerson(null, 5);
        expect(result.id).toBe(5);
        expect(result.name).toBe('');
    });
});

describe('sanitizeAccount', () => {
    test('passes through a well-formed record', () => {
        const result = sanitizeAccount({ id: 5, name: 'Checking', type: 'Bank', startingBalance: 100.5, interestRate: 2.5 }, 1);
        expect(result).toEqual({ id: 5, name: 'Checking', type: 'Bank', startingBalance: 100.5, interestRate: 2.5, retirementSubtype: 'Other', rateOfReturn: 0, employerMatchPercent: 0, pensionAnnualSalary: 0, pensionContributionRatePct: 0, pensionVestingYears: 0, pensionEstimatedMonthlyBenefit: 0, pensionYearsOfService: 0, minimumPayment: 0, catchUpEligible: false, hsaCoverageType: 'selfOnly', archived: false, notes: '', lowBalanceThreshold: null, muteBalanceAlerts: false, personIds: [], ownershipSplit: null, bankImportProfile: null });
    });

    test('applies fallbacks for an empty record', () => {
        const result = sanitizeAccount({}, 42);
        expect(result).toEqual({ id: 42, name: '', type: 'Other', startingBalance: 0, interestRate: 0, retirementSubtype: 'Other', rateOfReturn: 0, employerMatchPercent: 0, pensionAnnualSalary: 0, pensionContributionRatePct: 0, pensionVestingYears: 0, pensionEstimatedMonthlyBenefit: 0, pensionYearsOfService: 0, minimumPayment: 0, catchUpEligible: false, hsaCoverageType: 'selfOnly', archived: false, notes: '', lowBalanceThreshold: null, muteBalanceAlerts: false, personIds: [], ownershipSplit: null, bankImportProfile: null });
    });

    test('keeps multi-line notes, strips markup, caps at 500 and rejects non-strings (#286)', () => {
        expect(sanitizeAccount({ notes: ' Call <bank>\r\nRef 42 ' }, 1).notes).toBe('Call bank\nRef 42');
        expect(sanitizeAccount({ notes: 'n'.repeat(900) }, 1).notes).toHaveLength(500);
        expect(sanitizeAccount({ notes: 12345 }, 1).notes).toBe('');
        expect(sanitizeAccount({ notes: { x: 1 } }, 1).notes).toBe('');
    });

    test('strips markup from name and clamps interestRate to 100', () => {
        const result = sanitizeAccount({ name: '<b>Evil</b>', interestRate: 500 }, 1);
        expect(result.name).toBe('bEvil/b');
        expect(result.interestRate).toBe(100);
    });

    test('adds retirement fields with defaults for a non-retirement account', () => {
        const result = sanitizeAccount({ id: 1, name: 'Checking', type: 'Checking', startingBalance: 100, interestRate: 0 }, 1);
        expect(result.retirementSubtype).toBe('Other');
        expect(result.rateOfReturn).toBe(0);
        expect(result.employerMatchPercent).toBe(0);
    });

    test('accepts a valid retirement subtype and clamps rate/match to [0,100]', () => {
        const result = sanitizeAccount({
            name: '401k', type: 'Retirement', retirementSubtype: '401k',
            rateOfReturn: 250, employerMatchPercent: -5
        }, 1);
        expect(result.retirementSubtype).toBe('401k');
        expect(result.rateOfReturn).toBe(100);
        expect(result.employerMatchPercent).toBe(0);
    });

    test('falls back an unrecognized retirementSubtype to Other', () => {
        const result = sanitizeAccount({ name: 'IRA', type: 'Retirement', retirementSubtype: 'bogus' }, 1);
        expect(result.retirementSubtype).toBe('Other');
    });
});

describe('sanitizeDebt', () => {
    test('passes through a well-formed creditCard record', () => {
        const result = sanitizeDebt({
            id: 1, name: 'Visa', category: 'Credit Card', debtType: 'creditCard',
            priority: 3, accountBalance: 1500, interestRate: 19.99, minimumPayment: 50, dueDate: 15,
        }, 99);
        expect(result.debtType).toBe('creditCard');
        expect(result.accountBalance).toBe(1500);
        expect(result.priority).toBe(3);
        expect(result.dueDate).toBe(15);
    });

    test('paidOffOn is kept only for a 401(k) loan at balance 0 and cleared otherwise', () => {
        const loan = { debtType: 'retirementLoan', accountBalance: 0, paidOffOn: '2026-02-20', retirementAccountId: 2, incomeId: 1 };
        expect(sanitizeDebt(loan, 1).paidOffOn).toBe('2026-02-20');
        expect(sanitizeDebt({ ...loan, accountBalance: 5 }, 1).paidOffOn).toBeNull();
        expect(sanitizeDebt({ ...loan, paidOffOn: 'not a date' }, 1).paidOffOn).toBeNull();
        expect(sanitizeDebt({ ...loan, paidOffOn: undefined }, 1).paidOffOn).toBeNull();
        expect(sanitizeDebt({ ...loan, debtType: 'creditCard' }, 1).paidOffOn).toBeNull();
        expect(sanitizeDebt({ ...loan, debtType: 'fixedAmount' }, 1).paidOffOn).toBeNull();
        expect(asPlainDebt(sanitizeDebt(loan, 1)).paidOffOn).toBeNull();
    });

    test('balanceAsOf (#851, #854) is kept for every debt type, as a date', () => {
        const loan = { debtType: 'retirementLoan', accountBalance: 900, balanceAsOf: '2026-02-20', retirementAccountId: 2, incomeId: 1 };
        expect(sanitizeDebt(loan, 1).balanceAsOf).toBe('2026-02-20');
        expect(sanitizeDebt({ ...loan, accountBalance: 0 }, 1).balanceAsOf).toBe('2026-02-20');
        expect(sanitizeDebt({ ...loan, balanceAsOf: 'not a date' }, 1).balanceAsOf).toBeNull();
        expect(sanitizeDebt({ ...loan, balanceAsOf: undefined }, 1).balanceAsOf).toBeNull();
        expect(sanitizeDebt({ ...loan, debtType: 'creditCard' }, 1).balanceAsOf).toBe('2026-02-20');
        expect(sanitizeDebt({ ...loan, debtType: 'fixedAmount' }, 1).balanceAsOf).toBe('2026-02-20');
        expect(sanitizeDebt({ ...loan, debtType: 'creditCard', balanceAsOf: 'nope' }, 1).balanceAsOf).toBeNull();
        const plain = asPlainDebt(sanitizeDebt(loan, 1));
        expect(plain.balanceAsOf).toBe('2026-02-20');
        expect([plain.retirementAccountId, plain.incomeId, plain.loanPayments, plain.paycheckPayment, plain.paidOffOn]).toEqual([null, null, null, null, null]);
    });

    test('falls back to creditCard for an unrecognized debtType', () => {
        expect(sanitizeDebt({ debtType: 'bogus' }, 1).debtType).toBe('creditCard');
    });

    test('clamps negative accountBalance to 0 and out-of-range dueDate to 31', () => {
        const result = sanitizeDebt({ accountBalance: -500, dueDate: 99 }, 1);
        expect(result.accountBalance).toBe(0);
        expect(result.dueDate).toBe(31);
    });

    test('returns null debtStartDate for a malformed date', () => {
        expect(sanitizeDebt({ debtStartDate: 'garbage' }, 1).debtStartDate).toBeNull();
    });

    test('passes through a valid updatedAt date unchanged', () => {
        expect(sanitizeDebt({ updatedAt: '2026-08-01' }, 1).updatedAt).toBe('2026-08-01');
    });

    test('returns null updatedAt when missing or malformed', () => {
        expect(sanitizeDebt({}, 1).updatedAt).toBeNull();
        expect(sanitizeDebt({ updatedAt: 'not-a-date' }, 1).updatedAt).toBeNull();
    });

    test('does not pass through unrecognized fields from the raw input (allowlist, not spread-then-override)', () => {
        const result = sanitizeDebt({ name: 'Visa', notAField: 'evil', __proto__: { polluted: true } }, 1);
        expect(result.notAField).toBeUndefined();
        expect(Object.keys(result).sort()).toEqual([
            'accountBalance', 'accountId', 'addedOn', 'archived', 'archivedOn', 'balanceAsOf', 'category', 'creditLimit', 'debtStartDate', 'debtType',
            'deferredInterest', 'deferredInterestAccrued', 'dueDate',
            'fixedAmount', 'fixedEndDate', 'fixedStartDate', 'id', 'incomeId', 'interestRate', 'loanPayments', 'minimumPayment',
            'name', 'nextPaymentDue', 'notes', 'originalBalance', 'originalMinimumPayment', 'ownershipSplit', 'paidOffOn', 'paycheckPayment', 'paymentAmount', 'paymentMethod', 'personIds', 'priority',
            'promoEndDate', 'promoRate', 'retirementAccountId', 'statementDay', 'statements', 'tags', 'updatedAt', 'weekendRule',
        ]);
    });

    test('ownershipSplit defaults to null (equal share) for legacy records', () => {
        expect(sanitizeDebt({ personIds: [1, 2] }, 1).ownershipSplit).toBeNull();
    });

    test('statementDay keeps a whole day from 1 to 31 on an ordinary debt only (#873)', () => {
        for (const [raw, day] of [[1, 1], [31, 31], ['15', 15]]) expect(sanitizeDebt({ statementDay: raw }, 1).statementDay).toBe(day);
        for (const raw of [0, 32, -3, 2.5, '2.5', '', ' ', 'x', null, undefined, true, [5]]) expect(sanitizeDebt({ statementDay: raw }, 1).statementDay).toBeNull();
        for (const debtType of ['retirementLoan', 'fixedAmount']) expect(sanitizeDebt({ debtType, statementDay: 9 }, 1).statementDay).toBeNull();
    });

    describe('statements (#880)', () => {
        const read = (statements, extra) => sanitizeDebt({ statements, ...extra }, 1).statements;
        const one = { balance: 812.4, closedOn: '2026-12-09' };

        test('each needs a balance of 0 or more and a real closing date', () => {
            expect(read([one])).toEqual([one]);
            expect(read([{ ...one, balance: '0' }])).toEqual([{ ...one, balance: 0 }]);
            expect(read([{ ...one, balance: 812.406, note: 'x' }])).toEqual([{ ...one, balance: 812.41 }]);
            for (const bad of [null, 'x', {}, ...[null, '', 'x', -1, undefined].map(balance => ({ ...one, balance })),
                ...[null, 'soon', '2026-02-30', undefined].map(closedOn => ({ ...one, closedOn }))]) expect(read([bad, one])).toEqual([one]);
            for (const bad of [null, 'x', {}, 5]) expect(read(bad)).toEqual([]);
        });
        test('in date order, the last of a repeated date, and at most the latest 60', () => {
            expect(read([{ balance: 2, closedOn: '2026-11-09' }, { balance: 1, closedOn: '2026-10-09' }, { balance: 3, closedOn: '2026-11-09' }]))
                .toEqual([{ balance: 1, closedOn: '2026-10-09' }, { balance: 3, closedOn: '2026-11-09' }]);
            const many = Array.from({ length: 62 }, (_, i) => ({ balance: i, closedOn: `${2020 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, '0')}-09` }));
            expect(read(many)).toEqual(many.slice(2));
        });
        test('kept when the card is paid another way, dropped for another kind of debt', () => {
            for (const extra of [{ paymentMethod: 'fixed', paymentAmount: 50 }, { paymentMethod: 'minimum' }, { statementDay: null }]) expect(read([one], extra)).toEqual([one]);
            for (const debtType of ['retirementLoan', 'fixedAmount']) expect(read([one], { debtType })).toEqual([]);
        });
        test('an older backup with one statement (#874) becomes the first entry', () => {
            const old = { statementBalance: 812.4, statementClosedOn: '2026-12-09' };
            expect(read(undefined, old)).toEqual([one]);
            expect(read([], old)).toEqual([]);
            expect(read(undefined, { statementBalance: null, statementClosedOn: null })).toEqual([]);
        });
    });

    test('passes through a valid creditLimit', () => {
        expect(sanitizeDebt({ creditLimit: 5000 }, 1).creditLimit).toBe(5000);
        expect(sanitizeDebt({ creditLimit: '2500' }, 1).creditLimit).toBe(2500);
    });

    test('returns null creditLimit when missing or non-numeric', () => {
        expect(sanitizeDebt({}, 1).creditLimit).toBeNull();
        expect(sanitizeDebt({ creditLimit: null }, 1).creditLimit).toBeNull();
        expect(sanitizeDebt({ creditLimit: 'abc' }, 1).creditLimit).toBeNull();
    });

    test('clamps negative creditLimit to 0', () => {
        expect(sanitizeDebt({ creditLimit: -1000 }, 1).creditLimit).toBe(0);
    });
});

describe('sanitizeIncome', () => {
    test('passes through a well-formed record', () => {
        const result = sanitizeIncome({ id: 1, name: 'Paycheck', amount: 2000, firstPayDate: '2026-01-02', frequency: 'monthly' }, 1);
        expect(result.frequency).toBe('monthly');
        expect(result.amount).toBe(2000);
    });

    test('falls back to monthly for an unrecognized frequency', () => {
        expect(sanitizeIncome({ frequency: 'bogus' }, 1).frequency).toBe('monthly');
    });

    test('passes through weekly frequency', () => {
        expect(sanitizeIncome({ frequency: 'weekly' }, 1).frequency).toBe('weekly');
    });

    test('passes through twice_monthly frequency', () => {
        expect(sanitizeIncome({ frequency: 'twice_monthly' }, 1).frequency).toBe('twice_monthly');
    });

    test('normalises bi-weekly to biweekly', () => {
        expect(sanitizeIncome({ frequency: 'bi-weekly' }, 1).frequency).toBe('biweekly');
    });

    test('clamps a negative amount to 0', () => {
        expect(sanitizeIncome({ amount: -100 }, 1).amount).toBe(0);
    });

    test('defaults isVariable to false when absent', () => {
        expect(sanitizeIncome({}, 1).isVariable).toBe(false);
    });

    test('preserves isVariable: true', () => {
        expect(sanitizeIncome({ isVariable: true }, 1).isVariable).toBe(true);
    });

    test('coerces truthy string to true and falsy value to false', () => {
        expect(sanitizeIncome({ isVariable: 'yes' }, 1).isVariable).toBe(true);
        expect(sanitizeIncome({ isVariable: 0 }, 1).isVariable).toBe(false);
        expect(sanitizeIncome({ isVariable: null }, 1).isVariable).toBe(false);
    });

    test('passes through a valid updatedAt (#383)', () => {
        expect(sanitizeIncome({ updatedAt: '2026-08-01' }, 1).updatedAt).toBe('2026-08-01');
    });

    test('returns null updatedAt when missing or malformed (#383)', () => {
        expect(sanitizeIncome({}, 1).updatedAt).toBeNull();
        expect(sanitizeIncome({ updatedAt: 'not-a-date' }, 1).updatedAt).toBeNull();
    });

    // #251: optional tax withholding percent, clamped [0, 99.9], default 0.
    describe('withholdingPercent (#251)', () => {
        test('defaults to 0 when absent', () => {
            expect(sanitizeIncome({}, 1).withholdingPercent).toBe(0);
        });

        test('passes through valid values: 0, 15.5, 99.9', () => {
            expect(sanitizeIncome({ withholdingPercent: 0 }, 1).withholdingPercent).toBe(0);
            expect(sanitizeIncome({ withholdingPercent: 15.5 }, 1).withholdingPercent).toBe(15.5);
            expect(sanitizeIncome({ withholdingPercent: 99.9 }, 1).withholdingPercent).toBe(99.9);
        });

        test('clamps a negative value to 0', () => {
            expect(sanitizeIncome({ withholdingPercent: -10 }, 1).withholdingPercent).toBe(0);
        });

        test('clamps a value of 100 or more to 99.9', () => {
            expect(sanitizeIncome({ withholdingPercent: 100 }, 1).withholdingPercent).toBe(99.9);
            expect(sanitizeIncome({ withholdingPercent: 250 }, 1).withholdingPercent).toBe(99.9);
        });

        test('falls back to 0 for a non-numeric value', () => {
            expect(sanitizeIncome({ withholdingPercent: 'abc' }, 1).withholdingPercent).toBe(0);
        });

        test('falls back to 0 when null or undefined', () => {
            expect(sanitizeIncome({ withholdingPercent: null }, 1).withholdingPercent).toBe(0);
            expect(sanitizeIncome({ withholdingPercent: undefined }, 1).withholdingPercent).toBe(0);
        });

        test('round-trips through a second sanitize pass unchanged (export/import)', () => {
            const once = sanitizeIncome({ name: 'Paycheck', amount: 2000, withholdingPercent: 22.5 }, 1);
            const twice = sanitizeIncome(once, 1);
            expect(twice.withholdingPercent).toBe(22.5);
        });
    });
});

describe('sanitizeBill', () => {
    test('passes through a well-formed record', () => {
        const result = sanitizeBill({ id: 1, name: 'Electric', amount: 120, dueDay: 10, category: 'Utilities' }, 1);
        expect(result).toMatchObject({ name: 'Electric', amount: 120, dueDay: 10, category: 'Utilities' });
    });

    test('clamps dueDay to [1, 31] and falls back category to Other', () => {
        const result = sanitizeBill({ dueDay: 99 }, 1);
        expect(result.dueDay).toBe(31);
        expect(result.category).toBe('Other');
    });
});

describe('sanitizeExpense', () => {
    test('converts a valid date string to a Date at midnight', () => {
        const result = sanitizeExpense({ date: '2026-08-02', name: 'Groceries', budgetAmount: 50 }, 1);
        expect(result.date).toBeInstanceOf(Date);
        expect(result.date.getFullYear()).toBe(2026);
        expect(result.date.getMonth()).toBe(7);
        expect(result.date.getDate()).toBe(2);
    });

    test('returns null date for a malformed date string', () => {
        expect(sanitizeExpense({ date: 'bad-date' }, 1).date).toBeNull();
    });
});

describe('sanitizeRecurringTemplate', () => {
    test('falls back frequency to monthly and type to subscription for unrecognized values', () => {
        const result = sanitizeRecurringTemplate({ frequency: 'bogus', type: 'bogus' }, 1);
        expect(result.frequency).toBe('monthly');
        expect(result.type).toBe('subscription');
    });

    test('keeps every supported frequency, including biennial (every other year)', () => {
        for (const frequency of ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', 'biennial']) {
            expect(sanitizeRecurringTemplate({ frequency }, 1).frequency).toBe(frequency);
        }
    });

    test('keeps the income type (#252) and leaves reimbursement unchanged', () => {
        expect(sanitizeRecurringTemplate({ type: 'income' }, 1).type).toBe('income');
        expect(sanitizeRecurringTemplate({ type: 'reimbursement' }, 1).type).toBe('reimbursement');
        expect(sanitizeRecurringTemplate({ type: 'Income' }, 1).type).toBe('subscription');
    });

    test('filters skippedMonths to YYYY-MM-shaped strings only (does not validate calendar range)', () => {
        const result = sanitizeRecurringTemplate({ skippedMonths: ['2026-08', 'bad-format', '2026-13'] }, 1);
        expect(result.skippedMonths).toEqual(['2026-08', '2026-13']);
    });

    test('issue #299: passes through a well-formed pauseUntil date', () => {
        const result = sanitizeRecurringTemplate({ paused: true, pauseUntil: '2026-10-31' }, 1);
        expect(result.pauseUntil).toBe('2026-10-31');
    });

    test('issue #299: sanitizes a malformed pauseUntil to null', () => {
        const result = sanitizeRecurringTemplate({ paused: true, pauseUntil: 'not-a-date' }, 1);
        expect(result.pauseUntil).toBeNull();
    });

    test('issue #299: pauseUntil defaults to null when absent (backward compatible with pre-#299 records)', () => {
        const result = sanitizeRecurringTemplate({ paused: false }, 1);
        expect(result.pauseUntil).toBeNull();
    });
});

describe('sanitizeLedgerOverrides', () => {
    test('returns an empty object for null, undefined, or non-object input', () => {
        expect(sanitizeLedgerOverrides(null)).toEqual({});
        expect(sanitizeLedgerOverrides(undefined)).toEqual({});
        expect(sanitizeLedgerOverrides('not-an-object')).toEqual({});
    });

    test('passes through a well-formed entry', () => {
        const result = sanitizeLedgerOverrides({
            'bill|1|2|2026-08-01': { amount: 120.5, originalAmount: 100, transactionName: 'Electric', accountId: 2, date: '2026-08-01', updatedAt: '2026-08-01T05:00:00.000Z' },
        });
        expect(result['bill|1|2|2026-08-01']).toEqual({
            amount: 120.5, originalAmount: 100, transactionName: 'Electric', accountId: 2, date: '2026-08-01', updatedAt: '2026-08-01T05:00:00.000Z', memo: '',
        });
    });

    test('preserves a memo string present in the entry', () => {
        const result = sanitizeLedgerOverrides({
            'expense|5|3|2026-09-01': { amount: 42, memo: 'split with roommate', updatedAt: '2026-09-01T00:00:00.000Z' },
        });
        expect(result['expense|5|3|2026-09-01'].memo).toBe('split with roommate');
    });

    test('defaults memo to empty string when absent', () => {
        const result = sanitizeLedgerOverrides({ a: { amount: 50, updatedAt: '2026-08-01T05:00:00.000Z' } });
        expect(result.a.memo).toBe('');
    });

    test('truncates memo longer than 500 characters', () => {
        const longMemo = 'x'.repeat(600);
        const result = sanitizeLedgerOverrides({ a: { amount: 50, memo: longMemo, updatedAt: '2026-08-01T05:00:00.000Z' } });
        expect(result.a.memo.length).toBe(500);
        expect(result.a.memo).toBe('x'.repeat(500));
    });

    test('strips HTML-like characters from memo via normalizeText', () => {
        const result = sanitizeLedgerOverrides({ a: { amount: 50, memo: '<script>alert(1)</script>', updatedAt: '2026-08-01T05:00:00.000Z' } });
        expect(result.a.memo).not.toMatch(/[<>]/);
    });

    test('drops an entry whose amount is missing or non-finite', () => {
        const result = sanitizeLedgerOverrides({ a: { amount: 'not-a-number' }, b: {} });
        expect(result).toEqual({});
    });

    test('drops an entry keyed by an empty string', () => {
        const result = sanitizeLedgerOverrides({ '': { amount: 50 } });
        expect(result).toEqual({});
    });

    test('defaults updatedAt to the current time when missing or malformed', () => {
        const result = sanitizeLedgerOverrides({ a: { amount: 50, updatedAt: 'garbage' } });
        expect(result.a.updatedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    });
});

describe('sanitizeHomePurchasePlan', () => {
    test('passes through a well-formed plan', () => {
        const result = sanitizeHomePurchasePlan({
            targetHomePrice: 400000, targetDownPaymentPct: 10, currentSavings: 15000,
            monthlyContribution: 500, housingCostEstimate: 2200, notes: 'First home'
        });
        expect(result).toEqual({
            targetHomePrice: 400000, targetDownPaymentPct: 10, currentSavings: 15000,
            monthlyContribution: 500, housingCostEstimate: 2200, notes: 'First home'
        });
    });

    test('returns null when raw input is null, undefined, or not an object', () => {
        expect(sanitizeHomePurchasePlan(null)).toBeNull();
        expect(sanitizeHomePurchasePlan(undefined)).toBeNull();
        expect(sanitizeHomePurchasePlan('nope')).toBeNull();
    });

    test('returns null when targetHomePrice is missing, zero, or negative', () => {
        expect(sanitizeHomePurchasePlan({})).toBeNull();
        expect(sanitizeHomePurchasePlan({ targetHomePrice: 0 })).toBeNull();
        expect(sanitizeHomePurchasePlan({ targetHomePrice: -50000 })).toBeNull();
    });

    test('defaults targetDownPaymentPct to 20 and clamps to 0-100', () => {
        expect(sanitizeHomePurchasePlan({ targetHomePrice: 300000 }).targetDownPaymentPct).toBe(20);
        expect(sanitizeHomePurchasePlan({ targetHomePrice: 300000, targetDownPaymentPct: -5 }).targetDownPaymentPct).toBe(0);
        expect(sanitizeHomePurchasePlan({ targetHomePrice: 300000, targetDownPaymentPct: 150 }).targetDownPaymentPct).toBe(100);
    });

    test('clamps negative currentSavings/monthlyContribution/housingCostEstimate to 0', () => {
        const result = sanitizeHomePurchasePlan({
            targetHomePrice: 300000, currentSavings: -1, monthlyContribution: -1, housingCostEstimate: -1
        });
        expect(result.currentSavings).toBe(0);
        expect(result.monthlyContribution).toBe(0);
        expect(result.housingCostEstimate).toBe(0);
    });

    test('strips HTML/script content from notes and truncates to 500 chars', () => {
        const result = sanitizeHomePurchasePlan({ targetHomePrice: 300000, notes: '<script>evil</script>' + 'x'.repeat(600) });
        expect(result.notes).not.toContain('<script>');
        expect(result.notes.length).toBeLessThanOrEqual(500);
    });

    test('defaults notes to an empty string when missing', () => {
        expect(sanitizeHomePurchasePlan({ targetHomePrice: 300000 }).notes).toBe('');
    });
});

describe('sanitizeLedgerClearedTransactions', () => {
    test('returns an empty object for null, undefined, or non-object input', () => {
        expect(sanitizeLedgerClearedTransactions(null)).toEqual({});
        expect(sanitizeLedgerClearedTransactions(undefined)).toEqual({});
        expect(sanitizeLedgerClearedTransactions('not-an-object')).toEqual({});
    });

    test('passes through a well-formed entry with a full-precision timestamp', () => {
        const result = sanitizeLedgerClearedTransactions({ 'bill|1|2|2026-08-01': { clearedAt: '2026-08-30T14:23:05.123Z' } });
        expect(result['bill|1|2|2026-08-01']).toEqual({ clearedAt: '2026-08-30T14:23:05.123Z' });
    });

    test('drops an entry whose clearedAt is missing or malformed', () => {
        const result = sanitizeLedgerClearedTransactions({ a: {}, b: { clearedAt: 'not-a-date' } });
        expect(result).toEqual({});
    });

    test('drops an entry keyed by an empty string', () => {
        const result = sanitizeLedgerClearedTransactions({ '': { clearedAt: '2026-08-30T14:23:05.123Z' } });
        expect(result).toEqual({});
    });
});

describe('sanitizeRetirementSnapshot', () => {
    test('passes through a well-formed record', () => {
        const result = sanitizeRetirementSnapshot({ id: 1, accountId: 5, date: '2026-01-01', balance: 10000, contribution: 500 }, 99);
        expect(result).toEqual({ id: 1, accountId: 5, date: '2026-01-01', balance: 10000, contribution: 500, annualSalary: null });
    });

    test('defaults date to today, balance to 0 and contribution to not entered when missing', () => {
        const result = sanitizeRetirementSnapshot({ accountId: 5 }, 42);
        expect(result.id).toBe(42);
        expect(result.accountId).toBe(5);
        expect(result.balance).toBe(0);
        expect(result.contribution).toBeNull();
        expect(typeof result.date).toBe('string');
    });

    test('rejects a negative balance by clamping to 0', () => {
        const result = sanitizeRetirementSnapshot({ accountId: 1, date: '2026-01-01', balance: -500 }, 1);
        expect(result.balance).toBe(0);
    });

    test.each([[null, null], ['', null], ['abc', null], [0, 0], [400.25, 400.25], [-5, 0]])('contribution %p is stored as %p', (given, stored) => {
        expect(sanitizeRetirementSnapshot({ accountId: 5, contribution: given }, 1).contribution).toBe(stored);
    });

    test('round-trips annualSalary null as null', () => {
        const result = sanitizeRetirementSnapshot({ accountId: 5, annualSalary: null }, 42);
        expect(result.annualSalary).toBeNull();
    });

    test('preserves valid annualSalary numeric value', () => {
        const result = sanitizeRetirementSnapshot({ accountId: 5, annualSalary: 75000 }, 42);
        expect(result.annualSalary).toBe(75000);
    });
});

describe('sanitizeAccount minimumPayment', () => {
    test('defaults to 0 and clamps negatives', () => {
        expect(sanitizeAccount({ name: 'Visa', type: 'Credit Card' }, 1).minimumPayment).toBe(0);
        expect(sanitizeAccount({ name: 'Visa', minimumPayment: -5 }, 1).minimumPayment).toBe(0);
        expect(sanitizeAccount({ name: 'Visa', minimumPayment: '35.5' }, 1).minimumPayment).toBe(35.5);
    });
});

describe('sanitizeBalanceHistoryEntry', () => {
    test('valid debt entry', () => {
        expect(sanitizeBalanceHistoryEntry({ id: 3, debtId: '5', date: '2026-09-01', balance: '120.5', minimumPayment: 25 }, 9))
            .toEqual({ id: 3, debtId: 5, accountId: null, date: '2026-09-01', balance: 120.5, minimumPayment: 25 });
    });
    test('valid account entry keeps negative balance', () => {
        expect(sanitizeBalanceHistoryEntry({ accountId: 7, date: '2026-09-01', balance: -400, minimumPayment: 10 }, 9))
            .toEqual({ id: 9, debtId: null, accountId: 7, date: '2026-09-01', balance: -400, minimumPayment: 10 });
    });
    test('null/absent balance stays null (fixed amount)', () => {
        expect(sanitizeBalanceHistoryEntry({ debtId: 5, date: '2026-09-01', balance: null, minimumPayment: 800 }, 9).balance).toBeNull();
        expect(sanitizeBalanceHistoryEntry({ debtId: 5, date: '2026-09-01', minimumPayment: 800 }, 9).balance).toBeNull();
    });
    test('non-numeric balance becomes null', () => {
        expect(sanitizeBalanceHistoryEntry({ debtId: 5, date: '2026-09-01', balance: 'abc' }, 9).balance).toBeNull();
    });
    test('minimumPayment defaults to 0 and clamps negatives', () => {
        expect(sanitizeBalanceHistoryEntry({ debtId: 5, date: '2026-09-01' }, 9).minimumPayment).toBe(0);
        expect(sanitizeBalanceHistoryEntry({ debtId: 5, date: '2026-09-01', minimumPayment: -1 }, 9).minimumPayment).toBe(0);
    });
    test('rejects both owners, neither owner, and missing/invalid date', () => {
        expect(sanitizeBalanceHistoryEntry({ debtId: 5, accountId: 7, date: '2026-09-01' }, 9)).toBeNull();
        expect(sanitizeBalanceHistoryEntry({ date: '2026-09-01' }, 9)).toBeNull();
        expect(sanitizeBalanceHistoryEntry({ debtId: 5 }, 9)).toBeNull();
        expect(sanitizeBalanceHistoryEntry({ debtId: 5, date: 'not-a-date' }, 9)).toBeNull();
        expect(sanitizeBalanceHistoryEntry(null, 9)).toBeNull();
    });
});

describe('sanitizeParsedState balanceHistory', () => {
    test('keeps entries whose owner exists and drops orphans', () => {
        const state = sanitizeParsedState({
            debts: [{ id: 1, name: 'Visa' }],
            accounts: [{ id: 7, name: 'Loan', type: 'Loan' }],
            balanceHistory: [
                { id: 1, debtId: 1, date: '2026-09-01', balance: 10, minimumPayment: 1 },
                { id: 2, accountId: 7, date: '2026-09-01', balance: -10, minimumPayment: 1 },
                { id: 3, debtId: 99, date: '2026-09-01', balance: 10, minimumPayment: 1 },
                { id: 4, accountId: 98, date: '2026-09-01', balance: 10, minimumPayment: 1 },
                { id: 5, date: '2026-09-01' }
            ]
        });
        expect(state.balanceHistory.map(h => h.id)).toEqual([1, 2]);
    });
    test('missing balanceHistory yields empty array', () => {
        expect(sanitizeParsedState({}).balanceHistory).toEqual([]);
    });
});

describe('sanitizeParsedState warnings collection (issue #291)', () => {
    test('omitting warnings param leaves output and behavior unchanged', () => {
        const withoutWarnings = sanitizeParsedState({ debts: [{ name: 'Visa', minimumPayment: 'not-a-number' }] });
        expect(withoutWarnings.debts).toHaveLength(1);
        expect(withoutWarnings.debts[0].minimumPayment).toBe(0);
    });

    test('reports a coerced field with its original and new value', () => {
        const warnings = [];
        sanitizeParsedState({ debts: [{ name: 'Visa', minimumPayment: 'foo' }] }, warnings);
        const w = warnings.find(x => x.recordType === 'Debt' && x.field === 'minimumPayment');
        expect(w).toMatchObject({ recordName: 'Visa', kind: 'coerced', field: 'minimumPayment', from: 'foo', to: 0 });
    });

    test('does not warn when an optional field is simply omitted (not a coercion)', () => {
        const warnings = [];
        sanitizeParsedState({ debts: [{ name: 'Visa', accountBalance: 500 }] }, warnings);
        expect(warnings.find(x => x.field === 'originalBalance')).toBeUndefined();
    });

    test('reports a rejected record that is missing its required name field', () => {
        const warnings = [];
        sanitizeParsedState({ debts: [{ minimumPayment: 50 }] }, warnings);
        const w = warnings.find(x => x.recordType === 'Debt' && x.kind === 'rejected');
        expect(w).toBeTruthy();
        expect(w.reason).toMatch(/not imported/i);
    });

    test('labels a rejected record by position when no name is available', () => {
        const warnings = [];
        sanitizeParsedState({ debts: [{ minimumPayment: 50 }] }, warnings);
        const w = warnings.find(x => x.recordType === 'Debt' && x.kind === 'rejected');
        expect(w.recordName).toBe('Record #1');
    });

    test('does not falsely flag expenses.date as coerced when the raw date is valid', () => {
        const warnings = [];
        sanitizeParsedState({ expenses: [{ name: 'Groceries', date: '2026-05-01', budgetAmount: 100 }] }, warnings);
        expect(warnings.find(x => x.recordType === 'Expense' && x.field === 'date')).toBeUndefined();
    });

    test('reports coercion for a record type without a name field, labeled by a fallback identifier', () => {
        const warnings = [];
        sanitizeParsedState({
            accounts: [{ id: 1, name: 'Checking' }],
            emergencyFunds: [{ accountId: 1, targetAmount: 'lots' }]
        }, warnings);
        const w = warnings.find(x => x.recordType === 'Emergency Fund' && x.field === 'targetAmount');
        expect(w).toMatchObject({ recordName: 'Emergency Fund (account 1)', kind: 'coerced', from: 'lots', to: 0 });
    });

    test('reports a rejected balance history entry orphaned after debts/accounts are finalized', () => {
        const warnings = [];
        sanitizeParsedState({ balanceHistory: [{ debtId: 404, date: '2026-09-01', balance: 10 }] }, warnings);
        const w = warnings.find(x => x.recordType === 'Balance History' && x.kind === 'rejected');
        expect(w).toBeTruthy();
        expect(w.reason).toMatch(/no longer exists/i);
    });

    test('reports a rejected ledger override missing its amount', () => {
        const warnings = [];
        sanitizeParsedState({ ledgerAmountOverrides: { 'debt|1|2|2026-01-01': { memo: 'oops' } } }, warnings);
        const w = warnings.find(x => x.recordType === 'Ledger Override' && x.kind === 'rejected');
        expect(w).toBeTruthy();
    });

    test('reports plan history entries dropped by the cap is handled by dataExport.js, not here', () => {
        // sanitizeParsedState itself has no cap; dataExport.js applies PLAN_HISTORY_CAP
        // after calling it and reports its own warning there (see test_data_export.py).
        const warnings = [];
        const state = sanitizeParsedState({ planHistory: [] }, warnings);
        expect(state.planHistory).toEqual([]);
        expect(warnings).toEqual([]);
    });
});

describe('sanitizeReconciliation statement range (issue #275)', () => {
    const base = { id: 9, accountId: 7, date: '2026-09-30', previousBalance: 100, statementBalance: 120, difference: 20, note: '' };

    test('preserves valid statementStartDate/statementEndDate', () => {
        const result = sanitizeReconciliation({ ...base, statementStartDate: '2026-09-01', statementEndDate: '2026-09-30' }, 1);
        expect(result.statementStartDate).toBe('2026-09-01');
        expect(result.statementEndDate).toBe('2026-09-30');
    });

    test('legacy records without range fields get null (not today)', () => {
        const result = sanitizeReconciliation(base, 1);
        expect(result.statementStartDate).toBeNull();
        expect(result.statementEndDate).toBeNull();
    });

    test('malformed range dates are dropped to null', () => {
        const result = sanitizeReconciliation({ ...base, statementStartDate: '<script>', statementEndDate: '2026-13-45' }, 1);
        expect(result.statementStartDate).toBeNull();
        expect(result.statementEndDate).toBeNull();
    });

    test('heals full ISO timestamps to YYYY-MM-DD', () => {
        const result = sanitizeReconciliation({ ...base, statementStartDate: '2026-09-01T05:00:00.000Z', statementEndDate: '2026-09-30T05:00:00.000Z' }, 1);
        expect(result.statementStartDate).toBe('2026-09-01');
        expect(result.statementEndDate).toBe('2026-09-30');
    });

    test('an end date before the start date drops the start date', () => {
        const result = sanitizeReconciliation({ ...base, statementStartDate: '2026-10-05', statementEndDate: '2026-09-30' }, 1);
        expect(result.statementStartDate).toBeNull();
        expect(result.statementEndDate).toBe('2026-09-30');
    });
});

describe('sanitizeBonus', () => {
    describe('annual recurrence (#290)', () => {
        const base = { name: 'Year-end', amount: 100, date: '2026-12-15' };

        test('defaults to a one-time bonus with no end date', () => {
            const r = sanitizeBonus(base, 1);
            expect(r.recurringAnnually).toBe(false);
            expect(r.recurUntil).toBeNull();
        });

        test('keeps recurringAnnually and a valid recurUntil', () => {
            const r = sanitizeBonus({ ...base, recurringAnnually: true, recurUntil: '2030-12-15' }, 1);
            expect(r.recurringAnnually).toBe(true);
            expect(r.recurUntil).toBe('2030-12-15');
        });

        test('keeps recurUntil equal to the date', () => {
            expect(sanitizeBonus({ ...base, recurringAnnually: true, recurUntil: '2026-12-15' }, 1).recurUntil).toBe('2026-12-15');
        });

        test('drops recurUntil when the bonus is not recurring', () => {
            expect(sanitizeBonus({ ...base, recurringAnnually: false, recurUntil: '2030-12-15' }, 1).recurUntil).toBeNull();
            expect(sanitizeBonus({ ...base, recurUntil: '2030-12-15' }, 1).recurUntil).toBeNull();
        });

        test('drops recurUntil that is before the date', () => {
            const r = sanitizeBonus({ ...base, recurringAnnually: true, recurUntil: '2026-12-14' }, 1);
            expect(r.recurringAnnually).toBe(true);
            expect(r.recurUntil).toBeNull();
        });

        test('drops recurUntil when the date itself is invalid', () => {
            expect(sanitizeBonus({ ...base, date: 'nope', recurringAnnually: true, recurUntil: '2030-12-15' }, 1).recurUntil).toBeNull();
        });

        test('coerces garbage: only a real boolean true recurs, a bad end date is dropped', () => {
            expect(sanitizeBonus({ ...base, recurringAnnually: 'true' }, 1).recurringAnnually).toBe(false);
            expect(sanitizeBonus({ ...base, recurringAnnually: 1 }, 1).recurringAnnually).toBe(false);
            expect(sanitizeBonus({ ...base, recurringAnnually: null }, 1).recurringAnnually).toBe(false);
            expect(sanitizeBonus({ ...base, recurringAnnually: true, recurUntil: 'garbage' }, 1).recurUntil).toBeNull();
            expect(sanitizeBonus({ ...base, recurringAnnually: true, recurUntil: 12345 }, 1).recurUntil).toBeNull();
        });
    });

    test('passes through a well-formed record', () => {
        const result = sanitizeBonus({ id: 3, name: 'Q4 Bonus', amount: 2500, date: '2026-12-01', category: 'Work', accountId: 7, purpose: 'cashFlow' }, 1);
        expect(result).toEqual({ id: 3, name: 'Q4 Bonus', amount: 2500, date: '2026-12-01', category: 'Work', accountId: 7, purpose: 'cashFlow', recurringAnnually: false, recurUntil: null });
    });

    test('applies idFallback and defaults for an empty record', () => {
        const result = sanitizeBonus({}, 42);
        expect(result.id).toBe(42);
        expect(result.amount).toBe(0);
        expect(result.category).toBe('Other');
        expect(result.accountId).toBeNull();
        expect(result.purpose).toBeNull();
    });

    test('clamps negative amount to 0', () => {
        expect(sanitizeBonus({ amount: -500 }, 1).amount).toBe(0);
    });

    test('passes through savings purpose', () => {
        expect(sanitizeBonus({ purpose: 'savings' }, 1).purpose).toBe('savings');
    });

    test('drops unrecognized purpose to null', () => {
        expect(sanitizeBonus({ purpose: 'bogus' }, 1).purpose).toBeNull();
        expect(sanitizeBonus({ purpose: null }, 1).purpose).toBeNull();
    });

    test('returns null date for a malformed date', () => {
        expect(sanitizeBonus({ date: 'not-a-date' }, 1).date).toBeNull();
    });

    test('handles null record gracefully', () => {
        const result = sanitizeBonus(null, 99);
        expect(result.id).toBe(99);
        expect(result.purpose).toBeNull();
    });
});

describe('sanitizeEmergencyFund', () => {
    test('passes through a well-formed record', () => {
        const result = sanitizeEmergencyFund({ id: 1, accountId: 5, targetAmount: 5000, currentAmount: 1500, monthlyContribution: 250, autoContribute: true, autoSyncBalance: true, notes: 'Safety net' }, 99);
        expect(result).toEqual({ id: 1, accountId: 5, targetAmount: 5000, currentAmount: 1500, monthlyContribution: 250, autoContribute: true, autoSyncBalance: true, notes: 'Safety net' });
    });

    test('applies defaults for an empty record', () => {
        const result = sanitizeEmergencyFund({}, 10);
        expect(result.id).toBe(10);
        expect(result.accountId).toBeNull();
        expect(result.targetAmount).toBe(0);
        expect(result.currentAmount).toBe(0);
        expect(result.monthlyContribution).toBe(0);
        expect(result.autoContribute).toBe(false);
        expect(result.notes).toBe('');
    });

    test('clamps negative amounts to 0', () => {
        const result = sanitizeEmergencyFund({ targetAmount: -100, currentAmount: -50, monthlyContribution: -25 }, 1);
        expect(result.targetAmount).toBe(0);
        expect(result.currentAmount).toBe(0);
        expect(result.monthlyContribution).toBe(0);
    });

    test('coerces truthy/falsy to boolean for autoContribute', () => {
        expect(sanitizeEmergencyFund({ autoContribute: 1 }, 1).autoContribute).toBe(true);
        expect(sanitizeEmergencyFund({ autoContribute: 0 }, 1).autoContribute).toBe(false);
        expect(sanitizeEmergencyFund({ autoContribute: null }, 1).autoContribute).toBe(false);
    });
});

describe('sanitizeSinkingFund', () => {
    test('keeps a valid targetDate only for target_date (#680)', () => {
        expect(sanitizeSinkingFund({ allocationMethod: 'target_date', targetDate: '2027-06-30' }, 1).targetDate).toBe('2027-06-30');
        expect(sanitizeSinkingFund({ allocationMethod: 'fixed', targetDate: '2027-06-30' }, 1).targetDate).toBeNull();
        expect(sanitizeSinkingFund({ allocationMethod: 'annual', targetDate: '2027-06-30' }, 1).targetDate).toBeNull();
    });

    test('drops an invalid or missing targetDate (#680)', () => {
        expect(sanitizeSinkingFund({ allocationMethod: 'target_date', targetDate: 'soon' }, 1).targetDate).toBeNull();
        expect(sanitizeSinkingFund({ allocationMethod: 'target_date', targetDate: '2027-02-30' }, 1).targetDate).toBeNull();
        expect(sanitizeSinkingFund({ allocationMethod: 'target_date' }, 1).targetDate).toBeNull();
    });

    test('passes through a well-formed record', () => {
        const result = sanitizeSinkingFund({ id: 2, name: 'Vacation', allocationMethod: 'target_date', monthlyAllocation: 100, targetAmount: 1200, currentAmount: 300, autoContribute: true, accountId: 5, notes: 'Summer trip' }, 1);
        expect(result.allocationMethod).toBe('target_date');
        expect(result.name).toBe('Vacation');
        expect(result.monthlyAllocation).toBe(100);
    });

    test('passes through each valid allocationMethod', () => {
        expect(sanitizeSinkingFund({ allocationMethod: 'fixed' }, 1).allocationMethod).toBe('fixed');
        expect(sanitizeSinkingFund({ allocationMethod: 'annual' }, 1).allocationMethod).toBe('annual');
        expect(sanitizeSinkingFund({ allocationMethod: 'target_date' }, 1).allocationMethod).toBe('target_date');
    });

    test('falls back to fixed for an unrecognized allocationMethod', () => {
        expect(sanitizeSinkingFund({ allocationMethod: 'bogus' }, 1).allocationMethod).toBe('fixed');
        expect(sanitizeSinkingFund({}, 1).allocationMethod).toBe('fixed');
    });

    test('applies defaults for an empty record', () => {
        const result = sanitizeSinkingFund({}, 7);
        expect(result.id).toBe(7);
        expect(result.monthlyAllocation).toBe(0);
        expect(result.targetAmount).toBe(0);
        expect(result.currentAmount).toBe(0);
        expect(result.accountId).toBeNull();
        expect(result.autoContribute).toBe(false);
    });

    test('clamps negative numeric fields to 0', () => {
        const result = sanitizeSinkingFund({ monthlyAllocation: -50, targetAmount: -200, currentAmount: -10 }, 1);
        expect(result.monthlyAllocation).toBe(0);
        expect(result.targetAmount).toBe(0);
        expect(result.currentAmount).toBe(0);
    });
});

describe('sanitizeNetWorthSnapshot', () => {
    test('passes through a well-formed record', () => {
        const result = sanitizeNetWorthSnapshot({ date: '2026-09-30', totalAssets: 50000, totalLiabilities: 20000, netWorth: 30000, debtPaymentMade: 500, incomeReceived: 4000, source: 'auto' });
        expect(result).toEqual({ date: '2026-09-30', totalAssets: 50000, totalLiabilities: 20000, netWorth: 30000, debtPaymentMade: 500, incomeReceived: 4000, source: 'auto', propertyAssets: null });
    });

    test('returns null when date is missing or malformed', () => {
        expect(sanitizeNetWorthSnapshot({})).toBeNull();
        expect(sanitizeNetWorthSnapshot({ date: 'not-a-date' })).toBeNull();
        expect(sanitizeNetWorthSnapshot(null)).toBeNull();
    });

    test('defaults netWorth to totalAssets - totalLiabilities when missing', () => {
        const result = sanitizeNetWorthSnapshot({ date: '2026-09-30', totalAssets: 50000, totalLiabilities: 20000 });
        expect(result.netWorth).toBe(30000);
    });

    test('passes through manual source and defaults unknown source to auto', () => {
        expect(sanitizeNetWorthSnapshot({ date: '2026-09-30', source: 'manual' }).source).toBe('manual');
        expect(sanitizeNetWorthSnapshot({ date: '2026-09-30', source: 'bogus' }).source).toBe('auto');
        expect(sanitizeNetWorthSnapshot({ date: '2026-09-30' }).source).toBe('auto');
    });

    test('defaults numeric fields to 0', () => {
        const result = sanitizeNetWorthSnapshot({ date: '2026-09-30' });
        expect(result.totalAssets).toBe(0);
        expect(result.totalLiabilities).toBe(0);
        expect(result.debtPaymentMade).toBe(0);
        expect(result.incomeReceived).toBe(0);
    });
});

describe('sanitizeLedgerSettings (#571)', () => {
    test('passes through a valid record, category and page size included', () => {
        const rec = { accountFilter: '7', dateRange: 'next30', sortKey: 'amount', sortDir: 'asc',
            clearedFilter: 'cleared', categoryFilter: 'Housing', tagFilter: 'Denver trip', pageSize: 50 };
        expect(sanitizeLedgerSettings(rec)).toEqual(rec);
    });

    test.each([10, 25, 50, 100])('accepts page size %p', size => {
        expect(sanitizeLedgerSettings({ pageSize: size }).pageSize).toBe(size);
    });

    test.each([7, 0, -25, 'abc', null, undefined, 1e9])('page size %p falls back to 25', size => {
        expect(sanitizeLedgerSettings({ pageSize: size }).pageSize).toBe(25);
    });

    test('defaults and the date range default parameter', () => {
        expect(sanitizeLedgerSettings(undefined)).toEqual({ accountFilter: 'all', dateRange: 'around7', sortKey: 'date',
            sortDir: 'desc', clearedFilter: 'all', categoryFilter: 'all', tagFilter: 'all', pageSize: 25 });
        expect(sanitizeLedgerSettings({}, 'all').dateRange).toBe('all');
        expect(sanitizeLedgerSettings({ dateRange: 'next7' }, 'all').dateRange).toBe('next7');
    });

    test('an unknown Status becomes all, an oversized category is cut to 40, a blank one is all', () => {
        expect(sanitizeLedgerSettings({ clearedFilter: 'bogus' }).clearedFilter).toBe('all');
        expect(sanitizeLedgerSettings({ categoryFilter: 'x'.repeat(500) }).categoryFilter).toHaveLength(40);
        expect(sanitizeLedgerSettings({ categoryFilter: '   ' }).categoryFilter).toBe('all');
    });
});

describe('sanitizeForecastSettings', () => {
    test('passes through a valid record', () => {
        const result = sanitizeForecastSettings({ rangeMonths: 6, accountId: 'total', notableThresholdPct: 150 });
        expect(result).toEqual({ rangeMonths: 6, accountId: 'total', notableThresholdPct: 150 });
    });

    test('passes through each valid rangeMonths value', () => {
        for (const v of [1, 2, 3, 6, 12]) {
            expect(sanitizeForecastSettings({ rangeMonths: v }).rangeMonths).toBe(v);
        }
    });

    test('falls back to 1 for an invalid rangeMonths value', () => {
        expect(sanitizeForecastSettings({ rangeMonths: 4 }).rangeMonths).toBe(1);
        expect(sanitizeForecastSettings({ rangeMonths: 0 }).rangeMonths).toBe(1);
        expect(sanitizeForecastSettings({}).rangeMonths).toBe(1);
    });

    test('defaults accountId to total when missing or empty', () => {
        expect(sanitizeForecastSettings({}).accountId).toBe('total');
        expect(sanitizeForecastSettings({ accountId: '' }).accountId).toBe('total');
        expect(sanitizeForecastSettings({ accountId: 'total' }).accountId).toBe('total');
    });

    test('clamps notableThresholdPct to [100, 500] and defaults to 130', () => {
        expect(sanitizeForecastSettings({ notableThresholdPct: 50 }).notableThresholdPct).toBe(100);
        expect(sanitizeForecastSettings({ notableThresholdPct: 600 }).notableThresholdPct).toBe(500);
        expect(sanitizeForecastSettings({}).notableThresholdPct).toBe(130);
    });

    test('defaults all fields for a null/empty record', () => {
        const result = sanitizeForecastSettings(null);
        expect(result.rangeMonths).toBe(1);
        expect(result.accountId).toBe('total');
        expect(result.notableThresholdPct).toBe(130);
    });
});

describe('sanitizeSetting', () => {
    test('passes through a valid boolean value', () => {
        expect(sanitizeSetting({ key: 'showArchived', value: true })).toEqual({ key: 'showArchived', value: true });
        expect(sanitizeSetting({ key: 'showArchived', value: false })).toEqual({ key: 'showArchived', value: false });
    });

    test('passes through a valid number value', () => {
        expect(sanitizeSetting({ key: 'pageSize', value: 25 })).toEqual({ key: 'pageSize', value: 25 });
    });

    test('passes through a valid string value (normalized)', () => {
        expect(sanitizeSetting({ key: 'theme', value: 'dark' })).toEqual({ key: 'theme', value: 'dark' });
    });

    test('returns null when key is missing or empty', () => {
        expect(sanitizeSetting({ value: true })).toBeNull();
        expect(sanitizeSetting({ key: '', value: true })).toBeNull();
        expect(sanitizeSetting({})).toBeNull();
    });

    test('returns null for array, object, null, or undefined value', () => {
        expect(sanitizeSetting({ key: 'x', value: [] })).toBeNull();
        expect(sanitizeSetting({ key: 'x', value: {} })).toBeNull();
        expect(sanitizeSetting({ key: 'x', value: null })).toBeNull();
        expect(sanitizeSetting({ key: 'x', value: undefined })).toBeNull();
    });

    test('strips HTML markup from key', () => {
        const result = sanitizeSetting({ key: '<script>evil</script>', value: 'x' });
        expect(result.key).not.toContain('<');
    });

    test('handles null record gracefully', () => {
        expect(sanitizeSetting(null)).toBeNull();
    });
});

describe('sanitizePlanHistoryEntry', () => {
    test('passes through a well-formed record', () => {
        const result = sanitizePlanHistoryEntry({ id: 1, monthlyPayment: 300, strategy: 'avalanche', totalInterest: 1500, monthsToPayOff: 24, payoffDate: '2028-10-01', totalDebt: 7200, createdAt: '2026-10-01T12:00:00.000Z' }, 99);
        expect(result).toEqual({ id: 1, monthlyPayment: 300, strategy: 'avalanche', totalInterest: 1500, monthsToPayOff: 24, payoffDate: '2028-10-01', totalDebt: 7200, debts: [], createdAt: '2026-10-01T12:00:00.000Z' });
    });

    test('applies defaults for an empty record', () => {
        const result = sanitizePlanHistoryEntry({}, 5);
        expect(result.id).toBe(5);
        expect(result.monthlyPayment).toBe(0);
        expect(result.strategy).toBeNull();
        expect(result.totalInterest).toBe(0);
        expect(result.monthsToPayOff).toBe(0);
        expect(result.payoffDate).toBeNull();
        expect(result.totalDebt).toBe(0);
        expect(typeof result.createdAt).toBe('string');
    });

    test('returns null strategy when missing or empty', () => {
        expect(sanitizePlanHistoryEntry({ strategy: '' }, 1).strategy).toBeNull();
        expect(sanitizePlanHistoryEntry({}, 1).strategy).toBeNull();
    });

    test('clamps negative numeric fields to 0', () => {
        const result = sanitizePlanHistoryEntry({ monthlyPayment: -100, totalInterest: -50, monthsToPayOff: -5, totalDebt: -200 }, 1);
        expect(result.monthlyPayment).toBe(0);
        expect(result.totalInterest).toBe(0);
        expect(result.monthsToPayOff).toBe(0);
        expect(result.totalDebt).toBe(0);
    });

    test('defaults createdAt to current ISO timestamp when missing', () => {
        const before = Date.now();
        const result = sanitizePlanHistoryEntry({}, 1);
        const after = Date.now();
        const ts = new Date(result.createdAt).getTime();
        expect(ts).toBeGreaterThanOrEqual(before);
        expect(ts).toBeLessThanOrEqual(after);
    });

    test('defaults createdAt when the value is not a parseable date string', () => {
        const result = sanitizePlanHistoryEntry({ createdAt: 'garbage' }, 1);
        expect(new Date(result.createdAt).getTime()).not.toBeNaN();
    });

    test('sanitizes payoffDate to YYYY-MM-DD or null', () => {
        expect(sanitizePlanHistoryEntry({ payoffDate: '2028-06-15' }, 1).payoffDate).toBe('2028-06-15');
        expect(sanitizePlanHistoryEntry({ payoffDate: 'bad' }, 1).payoffDate).toBeNull();
    });
});

describe('sanitizeOwnershipSplit (#272)', () => {
    test('keeps a valid split over the linked people', () => {
        expect(sanitizeOwnershipSplit({ 1: 0.6, 2: 0.4 }, [1, 2])).toEqual({ 1: 0.6, 2: 0.4 });
    });

    test('normalizes a split whose sum is off by more than 0.01', () => {
        const out = sanitizeOwnershipSplit({ 1: 0.3, 2: 0.2 }, [1, 2]);
        expect(out[1]).toBeCloseTo(0.6);
        expect(out[2]).toBeCloseTo(0.4);
    });

    test('returns null for fewer than two people, non-objects, arrays, and all-zero splits', () => {
        expect(sanitizeOwnershipSplit({ 1: 1 }, [1])).toBeNull();
        expect(sanitizeOwnershipSplit('60/40', [1, 2])).toBeNull();
        expect(sanitizeOwnershipSplit([0.5, 0.5], [1, 2])).toBeNull();
        expect(sanitizeOwnershipSplit({ 1: 0, 2: 0 }, [1, 2])).toBeNull();
    });

    test('drops keys for unlinked people and treats non-number/negative values as 0', () => {
        const out = sanitizeOwnershipSplit({ 1: 1, 2: '0.5', 3: 0.9, 4: -2 }, [1, 2, 4]);
        expect(Object.keys(out).sort()).toEqual(['1', '2', '4']);
        expect(out[1]).toBe(1);
        expect(out[2]).toBe(0);
        expect(out[4]).toBe(0);
    });

    test('never copies prototype keys', () => {
        const out = sanitizeOwnershipSplit(JSON.parse('{"1":0.5,"2":0.5,"__proto__":{"polluted":true}}'), [1, 2]);
        expect(out.polluted).toBeUndefined();
        expect({}.polluted).toBeUndefined();
    });
});

describe('person-reference remapping on import (#421)', () => {
    test('remapIncomePersonRef maps through the id map', () => {
        expect(remapIncomePersonRef({ id: 1, personId: 5 }, { 5: 50 }).personId).toBe(50);
    });

    test('remapIncomePersonRef nulls unresolved, missing, and prototype-key ids', () => {
        expect(remapIncomePersonRef({ personId: 7 }, { 5: 50 }).personId).toBeNull();
        expect(remapIncomePersonRef({ personId: null }, { 5: 50 }).personId).toBeNull();
        expect(remapIncomePersonRef({}, { 5: 50 }).personId).toBeNull();
        expect(remapIncomePersonRef({ personId: 'constructor' }, {}).personId).toBeNull();
    });

    test('remapDebtPersonRefs remaps personIds and split keys, dropping unresolved ids', () => {
        const out = remapDebtPersonRefs({ personIds: [1, 2, 3], ownershipSplit: { 1: 0.5, 2: 0.3, 3: 0.2 } }, { 1: 10, 2: 20 });
        expect(out.personIds).toEqual([10, 20]);
        expect(out.ownershipSplit[10]).toBeCloseTo(0.625);
        expect(out.ownershipSplit[20]).toBeCloseTo(0.375);
    });

    test('remapAccountPersonRefs behaves like remapDebtPersonRefs and leaves an account without owners alone', () => {
        const acct = { personIds: [1, 2, 3], ownershipSplit: { 1: 0.5, 2: 0.3, 3: 0.2 } };
        expect(remapAccountPersonRefs(acct, { 1: 10, 2: 20 })).toEqual(remapDebtPersonRefs(acct, { 1: 10, 2: 20 }));
        expect(remapAccountPersonRefs({ name: 'x' }, { 1: 10 })).toEqual({ name: 'x' });
        expect(remapAccountPersonRefs({ personIds: [1] }, undefined).personIds).toEqual([]);
    });

    test('remapDebtPersonRefs clears the split when fewer than two owners survive', () => {
        const out = remapDebtPersonRefs({ personIds: [1, 2], ownershipSplit: { 1: 0.6, 2: 0.4 } }, { 1: 10 });
        expect(out.personIds).toEqual([10]);
        expect(out.ownershipSplit).toBeNull();
    });
});

// #678: effective-dated amounts ride both record types.
describe('amountChanges on income and recurring templates', () => {
    const good = [{ from: '2027-01-01', amount: 18 }];
    test('sanitizeIncome keeps a valid change list', () => {
        expect(sanitizeIncome({ name: 'Pay', amount: 15, amountChanges: good }, 1).amountChanges).toEqual(good);
    });
    test('sanitizeIncome drops a non-positive change amount', () => {
        expect(sanitizeIncome({ name: 'Pay', amount: 15, amountChanges: [{ from: '2027-01-01', amount: 0 }] }, 1).amountChanges).toEqual([]);
        expect(sanitizeIncome({ name: 'Pay', amount: 15, amountChanges: [{ from: '2027-01-01', amount: -1 }] }, 1).amountChanges).toEqual([]);
    });
    test('sanitizeIncome gives a legacy record an empty list', () => {
        expect(sanitizeIncome({ name: 'Pay', amount: 15 }, 1).amountChanges).toEqual([]);
    });
    test('sanitizeRecurringTemplate keeps a valid change list, including $0', () => {
        const zero = [{ from: '2027-01-01', amount: 0 }];
        expect(sanitizeRecurringTemplate({ name: 'N', amount: 15, amountChanges: good }, 1).amountChanges).toEqual(good);
        expect(sanitizeRecurringTemplate({ name: 'N', amount: 15, amountChanges: zero }, 1).amountChanges).toEqual(zero);
    });
    test('sanitizeRecurringTemplate drops a negative change and defaults to an empty list', () => {
        expect(sanitizeRecurringTemplate({ name: 'N', amount: 15, amountChanges: [{ from: '2027-01-01', amount: -1 }] }, 1).amountChanges).toEqual([]);
        expect(sanitizeRecurringTemplate({ name: 'N', amount: 15 }, 1).amountChanges).toEqual([]);
    });
});

// #681: promotional APR fields.
describe('sanitizeDebt promo fields', () => {
    const base = { name: 'Card', debtType: 'creditCard', interestRate: 24.99 };

    test('a rate and an end date are kept together', () => {
        expect(sanitizeDebt({ ...base, promoRate: 0, promoEndDate: '2027-06-30' }, 1)).toMatchObject({
            promoRate: 0, promoEndDate: '2027-06-30', deferredInterest: false, deferredInterestAccrued: 0,
        });
        expect(sanitizeDebt({ ...base, promoRate: '2.5', promoEndDate: '2027-06-30' }, 1).promoRate).toBe(2.5);
    });

    test('the rate is clamped to 0-100', () => {
        expect(sanitizeDebt({ ...base, promoRate: 150, promoEndDate: '2027-06-30' }, 1).promoRate).toBe(100);
        expect(sanitizeDebt({ ...base, promoRate: -3, promoEndDate: '2027-06-30' }, 1).promoRate).toBe(0);
    });

    test('a partial, invalid or fixed-amount promo is cleared, deferred fields with it', () => {
        const cleared = { promoRate: null, promoEndDate: null, deferredInterest: false, deferredInterestAccrued: 0 };
        expect(sanitizeDebt({ ...base, promoRate: 0, deferredInterest: true, deferredInterestAccrued: 40 }, 1)).toMatchObject(cleared);
        expect(sanitizeDebt({ ...base, promoEndDate: '2027-06-30', deferredInterest: true }, 1)).toMatchObject(cleared);
        expect(sanitizeDebt({ ...base, promoRate: 'abc', promoEndDate: '2027-06-30' }, 1)).toMatchObject(cleared);
        expect(sanitizeDebt({ ...base, promoRate: '', promoEndDate: '2027-06-30' }, 1)).toMatchObject(cleared);
        expect(sanitizeDebt({ ...base, promoRate: 0, promoEndDate: 'soon' }, 1)).toMatchObject(cleared);
        expect(sanitizeDebt({ ...base, debtType: 'fixedAmount', promoRate: 0, promoEndDate: '2027-06-30' }, 1)).toMatchObject(cleared);
        expect(sanitizeDebt(base, 1)).toMatchObject(cleared);
    });

    test('deferred interest needs a literal true; the accrued amount only rides along with it', () => {
        const promo = { ...base, promoRate: 0, promoEndDate: '2027-06-30' };
        expect(sanitizeDebt({ ...promo, deferredInterest: 'true', deferredInterestAccrued: 40 }, 1))
            .toMatchObject({ deferredInterest: false, deferredInterestAccrued: 0 });
        expect(sanitizeDebt({ ...promo, deferredInterest: true, deferredInterestAccrued: 40 }, 1))
            .toMatchObject({ deferredInterest: true, deferredInterestAccrued: 40 });
        expect(sanitizeDebt({ ...promo, deferredInterest: true, deferredInterestAccrued: -5 }, 1).deferredInterestAccrued).toBe(0);
        expect(sanitizeDebt({ ...promo, deferredInterest: true, deferredInterestAccrued: 5e12 }, 1).deferredInterestAccrued).toBe(1e9);
        expect(sanitizeDebt({ ...promo, deferredInterest: true }, 1).deferredInterestAccrued).toBe(0);
    });
});

// #312: per-debt results on Plan History entries.
describe('sanitizePlanHistoryDebts', () => {
    test('keeps well-formed entries and normalizes the payoff date to the month start', () => {
        expect(sanitizePlanHistoryDebts([
            { debtId: 3, name: ' Visa ', payoffDate: '2027-06-17', totalInterest: 120.5 },
            { debtId: '4', name: 'Loan', payoffDate: null, totalInterest: '30' },
        ])).toEqual([
            { debtId: 3, name: 'Visa', payoffDate: '2027-06-01', totalInterest: 120.5 },
            { debtId: 4, name: 'Loan', payoffDate: null, totalInterest: 30 },
        ]);
    });

    test('drops non-objects, clamps values, caps the list', () => {
        expect(sanitizePlanHistoryDebts([null, 5, 'x', [1], { debtId: 'abc', payoffDate: 'soon', totalInterest: -5 }]))
            .toEqual([{ debtId: null, name: '', payoffDate: null, totalInterest: 0 }]);
        expect(sanitizePlanHistoryDebts([{ totalInterest: 5e15 }])[0].totalInterest).toBe(1e12);
        expect(sanitizePlanHistoryDebts([{ name: 'x'.repeat(100) }])[0].name).toHaveLength(80);
        expect(sanitizePlanHistoryDebts(Array.from({ length: 250 }, () => ({})))).toHaveLength(200);
    });

    test('anything but an array is an empty list', () => {
        expect(sanitizePlanHistoryDebts(undefined)).toEqual([]);
        expect(sanitizePlanHistoryDebts({ debtId: 1 })).toEqual([]);
        expect(sanitizePlanHistoryDebts('[]')).toEqual([]);
        expect(sanitizePlanHistoryEntry({ debts: [{ debtId: 1, name: 'A', payoffDate: '2027-01-31', totalInterest: 1 }] }, 1).debts)
            .toEqual([{ debtId: 1, name: 'A', payoffDate: '2027-01-01', totalInterest: 1 }]);
    });
});

// 401(k) loans: debtType 'retirementLoan' and its four loan fields.
describe('sanitizeDebt retirementLoan', () => {
    const loan = {
        name: '401k loan', debtType: 'retirementLoan', accountBalance: 5000, originalBalance: 5000, interestRate: 8.5,
        retirementAccountId: 3, incomeId: 4, loanPayments: 130, paycheckPayment: 61.5,
        promoRate: 0, promoEndDate: '2027-06-30', deferredInterest: true, creditLimit: 9000,
    };

    test('accepts the type and keeps the four loan fields', () => {
        expect(sanitizeDebt(loan, 1)).toMatchObject({
            debtType: 'retirementLoan', retirementAccountId: 3, incomeId: 4, loanPayments: 130, paycheckPayment: 61.5,
        });
    });

    test('clears promo, deferred interest and credit limit', () => {
        expect(sanitizeDebt(loan, 1)).toMatchObject({
            promoRate: null, promoEndDate: null, deferredInterest: false, deferredInterestAccrued: 0, creditLimit: null,
        });
    });

    test('an unknown debtType still falls back to creditCard', () => {
        expect(sanitizeDebt({ ...loan, debtType: 'retirementloan' }, 1).debtType).toBe('creditCard');
    });

    test('other types carry the four fields as null, whatever was sent', () => {
        for (const debtType of ['creditCard', 'fixedAmount']) {
            expect(sanitizeDebt({ ...loan, debtType }, 1)).toMatchObject({
                retirementAccountId: null, incomeId: null, loanPayments: null, paycheckPayment: null,
            });
        }
    });

    test('junk loan fields become null', () => {
        expect(sanitizeDebt({ ...loan, loanPayments: 'x', paycheckPayment: -4, incomeId: 'y' }, 1)).toMatchObject({
            loanPayments: null, paycheckPayment: null, incomeId: null,
        });
        expect(sanitizeDebt({ ...loan, loanPayments: 0 }, 1).loanPayments).toBeNull();
    });

    test('creditCard and fixedAmount output is unchanged apart from the null loan fields', () => {
        const card = sanitizeDebt({ name: 'Visa', debtType: 'creditCard', accountBalance: 100, creditLimit: 500, promoRate: 0, promoEndDate: '2027-01-01' }, 1);
        const { retirementAccountId, incomeId, loanPayments, paycheckPayment, paidOffOn, balanceAsOf, ...rest } = card;
        // balanceAsOf applies to every debt (#854); with no input it is null.
        expect([retirementAccountId, incomeId, loanPayments, paycheckPayment, paidOffOn, balanceAsOf]).toEqual([null, null, null, null, null, null]);
        expect(rest).toEqual({
            paymentMethod: 'minimum', paymentAmount: null, statementDay: null, statements: [], tags: [],
            id: 1, name: 'Visa', category: '', debtType: 'creditCard', priority: null, accountId: null,
            accountBalance: 100, originalBalance: 100, interestRate: 0, minimumPayment: 0, originalMinimumPayment: 0,
            dueDate: null, weekendRule: rest.weekendRule, debtStartDate: null, fixedAmount: 0, fixedStartDate: null,
            fixedEndDate: null, creditLimit: 500, updatedAt: null, archived: false, addedOn: null, archivedOn: null, personIds: [],
            ownershipSplit: null, notes: '', nextPaymentDue: null, promoRate: 0, promoEndDate: '2027-01-01',
            deferredInterest: false, deferredInterestAccrued: 0,
        });
    });
});

describe('isValidRetirementLoan', () => {
    const accounts = [
        { id: 10, type: 'Retirement', retirementSubtype: '401k', personIds: [1] },
        { id: 11, type: 'Retirement', retirementSubtype: '401k', personIds: [] },
        { id: 12, type: 'Retirement', retirementSubtype: 'Roth IRA', personIds: [1] },
        { id: 13, type: 'Checking', personIds: [1] },
    ];
    const incomes = [{ id: 20, personId: 1 }, { id: 21, personId: 2 }, { id: 22, personId: null }];
    const good = { debtType: 'retirementLoan', retirementAccountId: 10, incomeId: 20, loanPayments: 52, paycheckPayment: 40 };
    const ok = d => isValidRetirementLoan({ ...good, ...d }, accounts, incomes);

    test('a complete loan is valid', () => { expect(ok({})).toBe(true); });
    test('a non-loan debt is always valid', () => {
        expect(isValidRetirementLoan({ debtType: 'creditCard', retirementAccountId: 999 }, accounts, incomes)).toBe(true);
    });
    test('the account must exist and be a 401k', () => {
        expect(ok({ retirementAccountId: 99 })).toBe(false);
        expect(ok({ retirementAccountId: null })).toBe(false);
        expect(ok({ retirementAccountId: 12 })).toBe(false);
        expect(ok({ retirementAccountId: 13 })).toBe(false);
    });
    test('the income must exist', () => {
        expect(ok({ incomeId: 99 })).toBe(false);
        expect(ok({ incomeId: null })).toBe(false);
    });
    test('the income person must match the account owner, unless either side is unassigned', () => {
        expect(ok({ incomeId: 21 })).toBe(false);
        expect(ok({ incomeId: 22 })).toBe(true);
        expect(ok({ retirementAccountId: 11, incomeId: 21 })).toBe(true);
    });
    test('loanPayments is an integer of at least 1', () => {
        expect(ok({ loanPayments: 0 })).toBe(false);
        expect(ok({ loanPayments: 1.5 })).toBe(false);
        expect(ok({ loanPayments: null })).toBe(false);
        expect(ok({ loanPayments: 1 })).toBe(true);
    });
    test('paycheckPayment is above zero', () => {
        expect(ok({ paycheckPayment: 0 })).toBe(false);
        expect(ok({ paycheckPayment: null })).toBe(false);
        expect(ok({ paycheckPayment: 0.01 })).toBe(true);
    });
    test('tolerates missing lists', () => {
        expect(isValidRetirementLoan(good, undefined, undefined)).toBe(false);
    });
});

describe('401(k) loan limits and owner', () => {
    const loan = { name: 'L', debtType: 'retirementLoan', retirementAccountId: 1, incomeId: 2, loanPayments: 100, paycheckPayment: 50 };

    test('a term above 1200 is cleared, 1200 is kept', () => {
        expect(sanitizeDebt({ ...loan, loanPayments: 1200 }, 1).loanPayments).toBe(1200);
        expect(sanitizeDebt({ ...loan, loanPayments: 1201 }, 1).loanPayments).toBeNull();
        expect(sanitizeDebt({ ...loan, loanPayments: 99999999999 }, 1).loanPayments).toBeNull();
    });

    test('the installment is rounded to cents and must reach one cent', () => {
        expect(sanitizeDebt({ ...loan, paycheckPayment: 61.456 }, 1).paycheckPayment).toBe(61.46);
        expect(sanitizeDebt({ ...loan, paycheckPayment: 0.004 }, 1).paycheckPayment).toBeNull();
        expect(sanitizeDebt({ ...loan, paycheckPayment: 0.005 }, 1).paycheckPayment).toBe(0.01);
    });

    test('isValidRetirementLoan rejects a term above 1200 and an installment under a cent', () => {
        const accounts = [{ id: 1, type: 'Retirement', retirementSubtype: '401k', personIds: [] }];
        const incomes = [{ id: 2, personId: null }];
        const ok = d => isValidRetirementLoan({ ...loan, ...d }, accounts, incomes);
        expect(ok({})).toBe(true);
        expect(ok({ loanPayments: 1201 })).toBe(false);
        expect(ok({ paycheckPayment: 0.004 })).toBe(false);
    });

    test('withLoanOwner sets the account owner and clears the split for one owner', () => {
        const debt = { name: 'L', personIds: [9], ownershipSplit: { 9: 1 } };
        expect(withLoanOwner(debt, { personIds: [4], ownershipSplit: { 4: 1 } })).toEqual({ name: 'L', personIds: [4], ownershipSplit: null });
        expect(withLoanOwner(debt, { personIds: [4, 5], ownershipSplit: { 4: 0.5, 5: 0.5 } })).toMatchObject({ personIds: [4, 5], ownershipSplit: { 4: 0.5, 5: 0.5 } });
        expect(withLoanOwner(debt, { personIds: [] })).toBe(debt);
        expect(withLoanOwner(debt, undefined)).toBe(debt);
    });
});
