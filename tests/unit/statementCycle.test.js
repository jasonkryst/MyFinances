// #873: statement closing dates, the due date of today's purchases, and what to
// pay before a close to report 30% of the limit or less.
const {
    getStatementCloseInMonth, getNextStatementClose, getPreviousStatementClose, getPurchaseDueDate,
} = require('../../src/weekendRule.js');
const { computeStatementHint } = require('../../src/debtPayoffSchedule.js');

const TODAY = '2026-12-15';

describe('closing dates', () => {
    test.each([
        [9, TODAY, '2027-01-09'], [9, '2027-01-09', '2027-01-09'], [9, '2027-01-10', '2027-02-09'], [20, TODAY, '2026-12-20'],
        [31, '2027-02-01', '2027-02-28'], [31, '2028-02-01', '2028-02-29'], [30, '2027-02-28', '2027-02-28'], [31, '2027-04-30', '2027-04-30'],
    ])('day %i seen from %s closes next on %s', (statementDay, today, expected) => {
        expect(getNextStatementClose({ statementDay }, today)).toBe(expected);
    });

    test.each([
        [9, TODAY, '2026-12-09'], [9, '2027-01-09', '2026-12-09'], [20, '2027-01-15', '2026-12-20'], [31, '2027-03-15', '2027-02-28'],
    ])('day %i seen from %s closed last on %s', (statementDay, today, expected) => {
        expect(getPreviousStatementClose({ statementDay }, today)).toBe(expected);
    });

    test('a month is 0-indexed, and no or a bad day gives null everywhere', () => {
        expect(getStatementCloseInMonth({ statementDay: 31 }, 2027, 1)).toBe('2027-02-28');
        for (const debt of [{}, null, { statementDay: null }, { statementDay: 0 }, { statementDay: 32 }]) {
            expect(getStatementCloseInMonth(debt, 2027, 1)).toBeNull();
            expect(getNextStatementClose(debt, TODAY)).toBeNull();
            expect(getPreviousStatementClose(debt, TODAY)).toBeNull();
            expect(getPurchaseDueDate({ ...debt, dueDate: 5 }, TODAY)).toBeNull();
        }
    });
});

describe('getPurchaseDueDate', () => {
    test.each([
        ['due before the closing day', { statementDay: 9, dueDate: 5 }, '2027-02-05'],
        ['due just after it: the next month', { statementDay: 9, dueDate: 12 }, '2027-02-12'],
        ['due later the same month', { statementDay: 5, dueDate: 28 }, '2027-01-28'],
        ['exactly 14 days after', { statementDay: 5, dueDate: 19 }, '2027-01-19'],
        ['13 days after is the previous statement', { statementDay: 5, dueDate: 18 }, '2027-02-18'],
        ['moved off a weekend', { statementDay: 9, dueDate: 6, weekendRule: 'before' }, '2027-02-05'],
    ])('%s', (_name, debt, expected) => {
        expect(getPurchaseDueDate(debt, TODAY)).toBe(expected);
    });

    test.each([
        ['a due day past the end of February is its last day', { statementDay: 5, dueDate: 30 }, '2027-02-03', '2027-02-28'],
        ['a short February does not skip a month', { statementDay: 20, dueDate: 5 }, '2027-02-10', '2027-03-05'],
        ['the same card in a long month', { statementDay: 20, dueDate: 5 }, '2027-01-10', '2027-02-05'],
        ['both on the last day', { statementDay: 31, dueDate: 31 }, '2027-02-10', '2027-03-31'],
    ])('%s', (_name, debt, today, expected) => expect(getPurchaseDueDate(debt, today)).toBe(expected));

    test('a short February still leaves the normal due date, and no due day gives null', () => {
        expect(getPurchaseDueDate({ statementDay: 9, dueDate: 1 }, '2027-02-05')).toBe('2027-03-01');
        expect(getPurchaseDueDate({ statementDay: 9 }, TODAY)).toBeNull();
    });
});

describe('computeStatementHint', () => {
    const card = (extra) => ({
        debtType: 'creditCard', accountBalance: 1920, creditLimit: 5000, interestRate: 0, minimumPayment: 0,
        statementDay: 9, balanceAsOf: TODAY, ...extra,
    });
    const hint = (extra, today = TODAY) => computeStatementHint(card(extra), today);
    const pay = (amount, balanceFrom = null) => ({ status: 'pay', closeISO: '2027-01-09', amount, balanceFrom });
    const covered = { status: 'covered', closeISO: '2027-01-09', amount: 0, balanceFrom: null };
    const fixed = (paymentAmount) => ({ dueDate: 5, paymentMethod: 'fixed', paymentAmount });
    const statement = (paymentAmount, dueDate = 5) => ({ dueDate, paymentMethod: 'statement', paymentAmount });

    test('what is over 30% of the limit', () => {
        expect(hint()).toEqual(pay(420));
        expect(hint({ accountBalance: 1500.01 })).toEqual(pay(0.01));
        expect(hint({ accountBalance: 1500 })).toBeNull();
    });

    test('planned payments before the close count first', () => {
        expect(hint(fixed(600))).toEqual(covered);
        expect(hint(fixed(100))).toEqual(pay(320));
        expect(hint({ ...fixed(600), dueDate: 12 })).toEqual(pay(420)); // lands after the close
    });

    test('a statement-paid card counts one payment, only when it lands before the close', () => {
        expect(hint(statement(1000))).toEqual(covered);
        expect(hint(statement(1000, 12))).toEqual(pay(420));
        expect(hint(statement(1000, 9))).toEqual(covered);
        expect(hint({ ...statement(5000) })).toEqual(covered);
    });

    test('an old balance still counts one statement payment, and says its date', () => {
        expect(hint({ ...statement(100), balanceAsOf: '2026-09-01' })).toEqual(pay(320, '2026-09-01'));
        expect(hint({ balanceAsOf: '2026-12-09' })).toEqual(pay(420));
        expect(hint({ balanceAsOf: '2026-12-08' })).toEqual(pay(420, '2026-12-08'));
    });

    test('February: a due day of 31 is paid on the 28th, in time for a close on the 31st', () => {
        const february = { ...statement(1000, 31), statementDay: 31, balanceAsOf: '2027-02-10' };
        expect(hint(february, '2027-02-10')).toMatchObject({ status: 'covered', closeISO: '2027-02-28' });
    });

    test('a weekend rule that moves the payment past the close leaves the gap', () => {
        // Jan 9, 2027 is a Saturday: due and closing that day.
        expect(hint({ ...statement(1000, 9), weekendRule: 'after' })).toEqual(pay(420));
        expect(hint({ ...statement(1000, 9), weekendRule: 'before' })).toEqual(covered);
    });

    test('a payment already in the balance is not counted again', () => {
        expect(hint({ ...statement(1000), balanceAsOf: '2027-01-06' }, '2027-01-06')).toEqual(pay(420));
    });

    test('interest until the close is included for a balance being paid down', () => {
        const { amount } = hint({ interestRate: 24, dueDate: 5, minimumPayment: 40 });
        expect(amount).toBeGreaterThan(380);
        expect(amount).toBeLessThan(420);
    });

    test.each([
        ['no limit', { creditLimit: null }], ['a zero limit', { creditLimit: 0 }], ['no closing day', { statementDay: null }],
        ['archived', { archived: true }], ['a 401(k) loan', { debtType: 'retirementLoan' }], ['a fixed-amount debt', { debtType: 'fixedAmount' }],
        ['no balance', { accountBalance: 0 }],
    ])('nothing for %s', (_name, extra) => expect(hint(extra)).toBeNull());
});
