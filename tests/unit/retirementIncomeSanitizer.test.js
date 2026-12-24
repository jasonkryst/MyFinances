// #929: the shape of a retirement income stream.
const {
    sanitizeRetirementIncome, isValidRetirementIncome, RETIREMENT_INCOME_KINDS
} = require('../../src/sanitizers.js');

const opt = (startDate, monthlyAmount) => ({ startDate, monthlyAmount });
const ss = extra => sanitizeRetirementIncome({ name: 'SS', kind: 'socialSecurity', options: [opt('2047-01-01', 2400)], ...extra });

describe('sanitizeRetirementIncome', () => {
    test('defaults', () => {
        const r = ss({ id: 7 });
        expect(r).toEqual({
            id: 7, name: 'SS', kind: 'socialSecurity', personId: null, basis: 'today', colaPct: 0, survivorPct: null,
            options: [opt('2047-01-01', 2400)], chosenOption: 0, archived: false
        });
        expect(RETIREMENT_INCOME_KINDS).toEqual(['socialSecurity', 'pension', 'annuity', 'other']);
    });

    test('kind, basis, COLA and survivor are kept to their ranges', () => {
        expect(ss({ kind: 'lottery' }).kind).toBe('other');
        expect(ss({ basis: 'start' }).basis).toBe('start');
        expect(ss({ basis: 'later' }).basis).toBe('today');
        expect(ss({ colaPct: 12 }).colaPct).toBe(10);
        expect(ss({ colaPct: -1 }).colaPct).toBe(0);
        expect(ss({ colaPct: 2.345 }).colaPct).toBe(2.35);
        expect(ss({ survivorPct: 150 }).survivorPct).toBeNull();
        expect(ss({ survivorPct: 50 }).survivorPct).toBe(50);
        expect(ss({ personId: '4' }).personId).toBe(4);
        expect(ss({ archived: 1 }).archived).toBe(true);
    });

    test('bad options are dropped; the rest are distinct, sorted and at most three', () => {
        const r = ss({
            options: [opt('2050-01-01', 3000), opt('nope', 100), opt('2045-01-01', -5), opt('2046-01-01', 100001),
                opt('2040-01-01', 1500), opt('2040-01-01', 1600), opt('2044-01-01', 2000), opt('2048-01-01', 2600)]
        });
        expect(r.options).toEqual([opt('2040-01-01', 1500), opt('2044-01-01', 2000), opt('2048-01-01', 2600)]);
    });

    test('only Social Security has more than one option: the earliest is kept', () => {
        const r = sanitizeRetirementIncome({ name: 'Pension', kind: 'pension', options: [opt('2050-01-01', 900), opt('2047-01-01', 800)], chosenOption: 1 });
        expect(r.options).toEqual([opt('2047-01-01', 800)]);
        expect(r.chosenOption).toBe(0);
    });

    test('the chosen option stays in range', () => {
        const three = [opt('2040-01-01', 1), opt('2044-01-01', 2), opt('2048-01-01', 3)];
        expect(ss({ options: three, chosenOption: 2 }).chosenOption).toBe(2);
        expect(ss({ options: three, chosenOption: 9 }).chosenOption).toBe(2);
        expect(ss({ options: three, chosenOption: -1 }).chosenOption).toBe(0);
        expect(ss({ options: three, chosenOption: 'x' }).chosenOption).toBe(0);
        // Edited down from three options to one.
        expect(ss({ options: [opt('2040-01-01', 1)], chosenOption: 2 }).chosenOption).toBe(0);
        expect(ss({ options: [], chosenOption: 2 }).chosenOption).toBe(0);
    });

    test('the name is text, at most 80 characters', () => {
        expect(ss({ name: 'x'.repeat(90) }).name).toHaveLength(80);
        // normalizeText, like every record name: markup characters are dropped.
        expect(ss({ name: '<b>SS</b>' }).name).toBe('bSS/b');
    });
});

describe('isValidRetirementIncome', () => {
    test('needs a name and an option', () => {
        expect(isValidRetirementIncome(ss({}))).toBe(true);
        expect(isValidRetirementIncome(ss({ name: '' }))).toBe(false);
        expect(isValidRetirementIncome(ss({ options: [] }))).toBe(false);
        expect(isValidRetirementIncome(null)).toBe(false);
    });

    test('only Social Security may hold several options', () => {
        const three = [opt('2040-01-01', 1), opt('2044-01-01', 2), opt('2048-01-01', 3)];
        expect(isValidRetirementIncome(ss({ options: three, chosenOption: 1 }))).toBe(true);
        expect(isValidRetirementIncome({ name: 'P', kind: 'pension', options: three.slice(0, 2), chosenOption: 0 })).toBe(false);
        expect(isValidRetirementIncome({ name: 'P', kind: 'socialSecurity', options: three, chosenOption: 3 })).toBe(false);
    });
});
