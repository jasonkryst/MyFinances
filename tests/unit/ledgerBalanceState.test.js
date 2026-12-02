const { ledgerBalanceState } = require('../../src/ledgerStateCore.js');

describe('ledgerBalanceState', () => {
    test.each([
        [-0.01, 500, 'negative'],
        [-0.01, undefined, 'negative'],
        [-100, '500', 'negative'],
        [-0.004, 500, 'low'],
        [0, 500, 'low'],
        [0, undefined, 'ok'],
        [499.99, 500, 'low'],
        [500, 500, 'ok'],
        [500.004, 500, 'ok'],
        [499.99, '500', 'low'],
        [50, '', 'ok'],
        [50, null, 'ok'],
        [50, 0, 'ok'],
        [50, 'abc', 'ok'],
        [-1e-12, undefined, 'ok'],
        [1000, 500, 'ok'],
    ])('balance %p, threshold %p -> %s', (balance, threshold, expected) => {
        expect(ledgerBalanceState(balance, threshold)).toBe(expected);
    });

    // A credit card or loan balance is normally negative: never red or orange.
    test.each([
        ['Credit Card', -1250, undefined],
        ['Loan', -20000, 500],
        ['Credit Card', -0.01, 500],
    ])('%s with balance %p is ok', (type, balance, threshold) => {
        expect(ledgerBalanceState(balance, threshold, type)).toBe('ok');
    });

    test('an asset account type still colours', () => {
        expect(ledgerBalanceState(-5, undefined, 'Checking')).toBe('negative');
        expect(ledgerBalanceState(10, 500, 'Savings')).toBe('low');
    });
});
