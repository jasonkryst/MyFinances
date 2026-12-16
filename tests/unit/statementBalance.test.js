// #874: a card's latest statement: which one is being entered, when it is paid,
// and the one payment it replaces.
const { getStatementDueDate, getStatementToEnter } = require('../../src/weekendRule.js');
const {
    getRecordedStatement, getStatementStatus, buildPayoffSchedule, plannedDebtPayment, currentPlannedPayment, computeStatementHint,
} = require('../../src/debtPayoffSchedule.js');

const TODAY = '2026-12-15';
const card = (extra) => ({
    debtType: 'creditCard', accountBalance: 1920, creditLimit: 5000, interestRate: 0, minimumPayment: 35, dueDate: 5, statementDay: 9,
    paymentMethod: 'statement', paymentAmount: 1000, balanceAsOf: TODAY, statementBalance: 812.4, statementClosedOn: '2026-12-09', ...extra,
});
const december = { closeISO: '2026-12-09', dueISO: '2027-01-05' };
const january = { closeISO: '2027-01-09', dueISO: '2027-02-05' };

describe('getStatementDueDate', () => {
    test.each([
        ['a December close is paid in January', {}, '2026-12-09', '2027-01-05'],
        ['later the same month', { statementDay: 5, dueDate: 28 }, '2026-12-05', '2026-12-28'],
        ['just after the close: the next month', { dueDate: 12 }, '2026-12-09', '2027-01-12'],
        ['a Saturday moved on by the weekend rule', { dueDate: 6, weekendRule: 'after' }, '2027-01-09', '2027-02-08'],
    ])('%s', (_name, extra, close, expected) => expect(getStatementDueDate(card(extra), close)).toBe(expected));

    test('none without a due day, a closing day or a close', () => {
        expect(getStatementDueDate(card({ dueDate: null }), '2026-12-09')).toBeNull();
        expect(getStatementDueDate(card({ statementDay: null }), '2026-12-09')).toBeNull();
        expect(getStatementDueDate(card(), null)).toBeNull();
    });
});

describe('getStatementToEnter', () => {
    test.each([
        ['between the close and the due date', TODAY, december],
        ['on the due date', '2027-01-05', december],
        ['the day after it, before the next close', '2027-01-06', january],
        ['on the closing day', '2027-01-09', january],
        ['on the earlier closing day', '2026-12-09', december],
    ])('%s', (_name, today, expected) => expect(getStatementToEnter(card(), today)).toEqual(expected));

    test('none without a closing day or a due day', () => {
        expect(getStatementToEnter(card({ statementDay: null }), TODAY)).toBeNull();
        expect(getStatementToEnter(card({ dueDate: null }), TODAY)).toBeNull();
    });
});

const notRecorded = [
    ['no balance', { statementBalance: null }], ['no closing date', { statementClosedOn: null }], ['no closing day', { statementDay: null }],
    ['no due day', { dueDate: null }], ['a fixed amount', { paymentMethod: 'fixed' }], ['the minimum', { paymentMethod: 'minimum' }],
    ['a 401(k) loan', { debtType: 'retirementLoan' }],
];

describe('getRecordedStatement', () => {
    test('the stored statement and its due date; 0 counts', () => {
        expect(getRecordedStatement(card())).toEqual({ ...december, amount: 812.4 });
        expect(getRecordedStatement(card({ statementBalance: 0 }))).toEqual({ ...december, amount: 0 });
    });
    test.each(notRecorded)('none with %s', (_name, extra) => expect(getRecordedStatement(card(extra))).toBeNull());
    test('none for no debt', () => expect(getRecordedStatement(null)).toBeNull());
});

describe('getStatementStatus', () => {
    const due = { status: 'due', ...december, amount: 812.4 };
    test.each([
        [TODAY, due], ['2027-01-05', due], ['2027-01-06', null], ['2027-01-08', null],
        ['2027-01-09', { status: 'enter', ...january }], ['2027-02-06', { status: 'enter', closeISO: '2027-02-09', dueISO: '2027-03-05' }],
    ])('on %s', (today, expected) => expect(getStatementStatus(card(), today)).toEqual(expected));

    test('a statement entered a day early is not asked for again', () => {
        const early = card({ statementClosedOn: '2027-01-09' });
        expect(getStatementStatus(early, '2027-01-08')).toMatchObject({ status: 'due', dueISO: '2027-02-05' });
        expect(getStatementStatus(early, '2027-01-09')).toMatchObject({ status: 'due', dueISO: '2027-02-05' });
    });
    test('nothing for an archived card or one with no statement', () => {
        expect(getStatementStatus(card({ archived: true }), TODAY)).toBeNull();
        expect(getStatementStatus(card({ statementBalance: null }), '2027-01-09')).toBeNull();
    });
});

describe('a closing day corrected while a statement is pending', () => {
    test.each([
        ['9 to 10', { statementDay: 10 }, '2027-01-05'],
        ['30 to 1, across the month end', { statementDay: 1, dueDate: 25, statementClosedOn: '2026-11-30' }, '2026-12-25'],
        ['1 to 30, across the month end', { statementDay: 30, dueDate: 25, statementClosedOn: '2026-12-01' }, '2026-12-25'],
        ['9 to 22', { statementDay: 22 }, '2027-01-05'],
        ['31 in a short month is not a correction', { statementDay: 31, dueDate: 15, statementClosedOn: '2027-02-28' }, '2027-03-15'],
    ])('%s keeps the due date', (_name, extra, dueISO) => {
        expect(getRecordedStatement(card(extra)).dueISO).toBe(dueISO);
    });
    test('the card does not ask for a statement already entered', () => {
        const corrected = card({ statementDay: 10 });
        for (const today of ['2027-01-06', '2027-01-09']) expect(getStatementStatus(corrected, today)).toBeNull();
        expect(getStatementStatus(corrected, '2027-01-10')).toEqual({ status: 'enter', closeISO: '2027-01-10', dueISO: '2027-02-05' });
    });
});

describe('the payment it covers', () => {
    const pays = (extra) => {
        const schedule = buildPayoffSchedule(card(extra), TODAY);
        return [[2026, 11], [2027, 0], [2027, 1]].map(([y, m]) => schedule.amountForMonth(y, m));
    };
    test('that month only', () => expect(pays()).toEqual([1000, 812.4, 1000]));
    test('0 means no payment, and less than the minimum is kept', () => {
        expect(pays({ statementBalance: 0 })).toEqual([1000, 0, 1000]);
        expect(pays({ statementBalance: 20 })).toEqual([1000, 20, 1000]);
    });
    test('a due date the weekend rule moves stays in its month', () => {
        expect(pays({ dueDate: 6, weekendRule: 'after', statementClosedOn: '2027-01-09' })).toEqual([1000, 1000, 812.4]);
    });
    test.each(notRecorded.filter(([name]) => !/fixed|minimum|401/.test(name)))('the usual amount with %s', (_name, extra) => {
        expect(pays(extra)).toEqual([1000, 1000, 1000]);
    });
    test('a card switched to a fixed amount ignores it', () => {
        expect(buildPayoffSchedule(card({ paymentMethod: 'fixed' }), TODAY).amountForMonth(2027, 0)).toBe(1000);
    });
    test('the usual monthly amount does not change', () => {
        expect([plannedDebtPayment(card(), []), currentPlannedPayment(card(), [])]).toEqual([1000, 1000]);
    });
});

describe('the 30% hint counts the real payment', () => {
    test.each([
        [812.4, 'covered', 0], [200, 'pay', 220], [0, 'pay', 420],
    ])('a statement of %d', (statementBalance, status, amount) => {
        expect(computeStatementHint(card({ statementBalance }), TODAY)).toMatchObject({ status, amount });
    });
    test('a statement for another cycle leaves the usual amount', () => {
        expect(computeStatementHint(card({ statementBalance: 0, statementClosedOn: '2026-11-09' }), TODAY)).toMatchObject({ status: 'covered' });
    });
});
