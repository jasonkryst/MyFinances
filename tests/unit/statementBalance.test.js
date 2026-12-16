// #874, #880: a card's statements: which one is being entered, when each is paid,
// the payments they replace, and the usual amount they suggest.
const { getStatementDueDate, getStatementToEnter } = require('../../src/weekendRule.js');
const {
    getRecordedStatements, withStatement, averageStatement, getStatementStatus, buildPayoffSchedule, plannedDebtPayment, currentPlannedPayment, computeStatementHint,
} = require('../../src/debtPayoffSchedule.js');

const TODAY = '2026-12-15';
const card = ({ balance = 812.4, closedOn = '2026-12-09', ...extra } = {}) => ({
    debtType: 'creditCard', accountBalance: 1920, creditLimit: 5000, interestRate: 0, minimumPayment: 35, dueDate: 5, statementDay: 9,
    paymentMethod: 'statement', paymentAmount: 1000, balanceAsOf: TODAY, statements: [{ closedOn, balance }], ...extra,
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
    ['no statement', { statements: [] }], ['no list', { statements: undefined }], ['no closing day', { statementDay: null }],
    ['no due day', { dueDate: null }], ['a fixed amount', { paymentMethod: 'fixed' }], ['the minimum', { paymentMethod: 'minimum' }],
    ['a 401(k) loan', { debtType: 'retirementLoan' }],
];

const three = [{ closedOn: '2026-10-09', balance: 600 }, { closedOn: '2026-11-09', balance: 900.5 }, { closedOn: '2026-12-09', balance: 812.4 }];

describe('getRecordedStatements', () => {
    test('each stored statement and its due date; 0 counts', () => {
        expect(getRecordedStatements(card())).toEqual([{ ...december, amount: 812.4 }]);
        expect(getRecordedStatements(card({ balance: 0 }))).toEqual([{ ...december, amount: 0 }]);
    });
    test('by due date, whatever the stored order', () => {
        expect(getRecordedStatements(card({ statements: [three[2], three[0], three[1]] })).map(s => [s.dueISO, s.amount]))
            .toEqual([['2026-11-05', 600], ['2026-12-05', 900.5], ['2027-01-05', 812.4]]);
    });
    test.each(notRecorded)('none with %s', (_name, extra) => expect(getRecordedStatements(card(extra))).toEqual([]));
    test('none for no debt', () => expect(getRecordedStatements(null)).toEqual([]));
});

describe('withStatement', () => {
    test('adds a statement in date order and leaves the debt alone', () => {
        const debt = card({ statements: [three[0], three[2]] });
        expect(withStatement(debt, '2026-11-09', 900.5)).toEqual(three);
        expect(debt.statements).toHaveLength(2);
        expect(withStatement(card({ statements: undefined }), '2026-11-09', 1)).toEqual([{ closedOn: '2026-11-09', balance: 1 }]);
    });
    test('replaces the same closing date, and null removes it', () => {
        expect(withStatement(card({ statements: three }), '2026-12-09', 5)).toEqual([three[0], three[1], { closedOn: '2026-12-09', balance: 5 }]);
        expect(withStatement(card({ statements: three }), '2026-12-09', null)).toEqual([three[0], three[1]]);
    });
    test('a corrected closing day replaces the same bill', () => {
        expect(withStatement(card({ statements: three, statementDay: 10 }), '2026-12-10', 5))
            .toEqual([three[0], three[1], { closedOn: '2026-12-10', balance: 5 }]);
    });
    test('without a due day only the same closing date is replaced', () => {
        expect(withStatement(card({ statements: three, dueDate: null }), '2026-12-09', 5)).toHaveLength(3);
    });
});

describe('averageStatement', () => {
    const bills = (...balances) => card({ statements: balances.map((balance, i) => ({ closedOn: `2026-${String(i + 1).padStart(2, '0')}-09`, balance })) });
    test.each([
        ['three', [600, 900.5, 812.4], { count: 3, amount: 770.97 }],
        ['the latest six only', [9000, 100, 200, 300, 400, 500, 600], { count: 6, amount: 350 }],
        ['a $0 bill counts', [0, 300, 300], { count: 3, amount: 200 }],
        ['two are not enough', [600, 900], null],
        ['nothing to average', [0, 0, 0], null],
        ['none', [], null],
    ])('%s', (_name, balances, want) => expect(averageStatement(bills(...balances))).toEqual(want));
    test('none for a card paid another way', () => {
        expect(averageStatement({ ...bills(1, 2, 3), paymentMethod: 'fixed' })).toBeNull();
    });
});

describe('getStatementStatus', () => {
    const due = { status: 'due', ...december, amount: 812.4 };
    test.each([
        [TODAY, due], ['2027-01-05', due], ['2027-01-06', null], ['2027-01-08', null],
        ['2027-01-09', { status: 'enter', ...january }], ['2027-02-06', { status: 'enter', closeISO: '2027-02-09', dueISO: '2027-03-05' }],
    ])('on %s', (today, expected) => expect(getStatementStatus(card(), today)).toEqual(expected));

    test('a newer statement does not hide one still to be paid (#880)', () => {
        // Closes on the 28th and is paid on the 5th of the month after next.
        const late = card({ statementDay: 28, statements: [{ closedOn: '2026-11-28', balance: 70 }, { closedOn: '2026-12-28', balance: 90 }] });
        expect(getStatementStatus(late, '2026-12-30')).toMatchObject({ status: 'due', dueISO: '2027-01-05', amount: 70 });
        expect(getStatementStatus(late, '2027-01-06')).toMatchObject({ status: 'due', dueISO: '2027-02-05', amount: 90 });
    });
    test('a statement entered a day early is not asked for again', () => {
        const early = card({ closedOn: '2027-01-09' });
        expect(getStatementStatus(early, '2027-01-08')).toMatchObject({ status: 'due', dueISO: '2027-02-05' });
        expect(getStatementStatus(early, '2027-01-09')).toMatchObject({ status: 'due', dueISO: '2027-02-05' });
    });
    test('nothing for an archived card or one with no statement', () => {
        expect(getStatementStatus(card({ archived: true }), TODAY)).toBeNull();
        expect(getStatementStatus(card({ statements: [] }), '2027-01-09')).toBeNull();
    });
});

describe('a closing day corrected while a statement is pending', () => {
    test.each([
        ['9 to 10', { statementDay: 10 }, '2027-01-05'],
        ['30 to 1, across the month end', { statementDay: 1, dueDate: 25, closedOn: '2026-11-30' }, '2026-12-25'],
        ['1 to 30, across the month end', { statementDay: 30, dueDate: 25, closedOn: '2026-12-01' }, '2026-12-25'],
        ['9 to 22', { statementDay: 22 }, '2027-01-05'],
        ['31 in a short month is not a correction', { statementDay: 31, dueDate: 15, closedOn: '2027-02-28' }, '2027-03-15'],
    ])('%s keeps the due date', (_name, extra, dueISO) => {
        expect(getRecordedStatements(card(extra))[0].dueISO).toBe(dueISO);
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
    test('every statement covers its own month (#880)', () => {
        const schedule = buildPayoffSchedule(card({ statements: three }), TODAY);
        expect([9, 10, 11, 12, 13].map(m => schedule.amountForMonth(2026 + Math.floor(m / 12), m % 12))).toEqual([1000, 600, 900.5, 812.4, 1000]);
    });
    test('0 means no payment, and less than the minimum is kept', () => {
        expect(pays({ balance: 0 })).toEqual([1000, 0, 1000]);
        expect(pays({ balance: 20 })).toEqual([1000, 20, 1000]);
    });
    test('a due date the weekend rule moves stays in its month', () => {
        expect(pays({ dueDate: 6, weekendRule: 'after', closedOn: '2027-01-09' })).toEqual([1000, 1000, 812.4]);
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
    ])('a statement of %d', (balance, status, amount) => {
        expect(computeStatementHint(card({ balance }), TODAY)).toMatchObject({ status, amount });
    });
    test('a statement for another cycle leaves the usual amount', () => {
        expect(computeStatementHint(card({ balance: 0, closedOn: '2026-11-09' }), TODAY)).toMatchObject({ status: 'covered' });
    });
});
