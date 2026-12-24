// #928: today's dollars. The pure helpers every long-range figure goes through.
import {
    realRate, inflationFactor, toRealDollars, toNominalDollars, sanitizeInflationRate,
    INFLATION_RATE_DEFAULT, INFLATION_RATE_MAX
} from '../../src/inflation.js';

describe('realRate (Fisher)', () => {
    test('(1 + n) / (1 + i) - 1, in percent', () => {
        expect(realRate(7, 3)).toBeCloseTo(3.883495, 5);
        expect(realRate(3, 3)).toBe(0);
        expect(realRate(2, 3)).toBeCloseTo(-0.970874, 5);
    });

    test('0% inflation leaves the rate as it is', () => {
        expect(realRate(7, 0)).toBe(7);
        expect(realRate(-2, 0)).toBe(-2);
    });

    test('a rate that is not a number counts as 0', () => {
        expect(realRate(Number.NaN, 3)).toBeCloseTo(-2.912621, 5);
        expect(realRate(7, undefined)).toBe(7);
    });
});

describe('inflationFactor and the conversions', () => {
    test('compounds yearly, prorated by month', () => {
        expect(inflationFactor(12, 3)).toBeCloseTo(1.03, 10);
        expect(inflationFactor(24, 3)).toBeCloseTo(1.0609, 10);
        expect(inflationFactor(6, 3)).toBeCloseTo(Math.sqrt(1.03), 10);
    });

    test('the issue example: $1,000,000 in 25 years at 3% buys about $478,000 today', () => {
        expect(toRealDollars(1_000_000, 300, 3)).toBeCloseTo(477605.57, 1);
    });

    test('0% inflation, today, or a past month changes nothing (the regression guard)', () => {
        expect(toRealDollars(1234.56, 300, 0)).toBe(1234.56);
        expect(toRealDollars(1234.56, 0, 3)).toBe(1234.56);
        expect(toRealDollars(1234.56, -5, 3)).toBe(1234.56);
        expect(inflationFactor(300, 0)).toBe(1);
    });

    test('toNominalDollars undoes toRealDollars', () => {
        expect(toNominalDollars(toRealDollars(50000, 120, 2.5), 120, 2.5)).toBeCloseTo(50000, 6);
        expect(toNominalDollars(100, 12, 10)).toBeCloseTo(110, 10);
    });

    test('a bad amount or rate never yields NaN', () => {
        expect(toRealDollars(Number.NaN, 12, 3)).toBe(0);
        expect(toRealDollars(100, Number.NaN, 3)).toBe(100);
        expect(toRealDollars(100, 12, 'x')).toBe(100);
    });
});

describe('sanitizeInflationRate', () => {
    test('keeps 0 to 15, rounded to hundredths', () => {
        expect(sanitizeInflationRate(2.5)).toBe(2.5);
        expect(sanitizeInflationRate('3.456')).toBe(3.46);
        expect(sanitizeInflationRate(0)).toBe(0);
        expect(sanitizeInflationRate(INFLATION_RATE_MAX)).toBe(15);
    });

    test('anything else falls back to the default', () => {
        for (const bad of [-0.5, 15.01, 100, 'abc', '', null, undefined, Number.NaN, Infinity]) {
            expect(sanitizeInflationRate(bad)).toBe(INFLATION_RATE_DEFAULT);
        }
        expect(INFLATION_RATE_DEFAULT).toBe(2.5);
    });
});

describe('edge inputs (from the CI mutation report)', () => {
    test('a blank or missing rate is the default, not 0%', () => {
        expect(sanitizeInflationRate(null)).toBe(2.5);
        expect(sanitizeInflationRate('')).toBe(2.5);
        expect(sanitizeInflationRate(undefined)).toBe(2.5);
        expect(sanitizeInflationRate('0')).toBe(0);
    });

    test('an unreadable distance or rate means no change', () => {
        expect(inflationFactor(NaN, 3)).toBe(1);
        expect(inflationFactor(12, 'abc')).toBe(1);
        expect(inflationFactor(12, NaN)).toBe(1);
        expect(inflationFactor(-12, 3)).toBe(1);
    });

    test('an unreadable amount is 0 either way', () => {
        expect(toNominalDollars(NaN, 12, 3)).toBe(0);
        expect(toNominalDollars('abc', 12, 3)).toBe(0);
        expect(toRealDollars(undefined, 12, 3)).toBe(0);
        expect(toNominalDollars('1000', 12, 3)).toBeCloseTo(1030, 8);
    });
});
