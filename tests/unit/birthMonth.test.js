// #971: a person's birth month ('YYYY-MM') and the ages Retirement shows.
const { sanitizeBirthMonth, ageOnDate, dateAtAge, agePerson, personsWithBirthMonth, MIN_BIRTH_YEAR, MAX_AGE } = require('../../src/birthMonth.js');

const TODAY = '2026-12-25';

describe('sanitizeBirthMonth', () => {
    test.each([
        ['1980-03', '1980-03'],
        [' 1980-03 ', '1980-03'],
        ['1900-01', '1900-01'],
        ['2026-12', '2026-12'],          // this month is fine
        ['1980-03-15', '1980-03'],       // a full date keeps only its month
    ])('%j becomes %j', (input, out) => {
        expect(sanitizeBirthMonth(input, TODAY)).toBe(out);
    });

    test.each([
        [null], [undefined], [''], ['  '], [1980], [{}], [['1980-03']],
        ['1980-3'], ['80-03'], ['1980/03'], ['1980-00'], ['1980-13'], ['abcd-ef'],
        ['1899-12'],                      // before MIN_BIRTH_YEAR
        ['2027-01'],                      // after this month
        ['1980-03-99'],                   // not a real date
        ['1980-03x'],
    ])('%j is no birth month', input => {
        expect(sanitizeBirthMonth(input, TODAY)).toBeNull();
    });

    test('the limits are what the spec says', () => {
        expect(MIN_BIRTH_YEAR).toBe(1900);
        expect(MAX_AGE).toBe(120);
    });

    test('without a usable today, only the shape and the year floor apply', () => {
        expect(sanitizeBirthMonth('2099-01', 'not a date')).toBe('2099-01');
        expect(sanitizeBirthMonth('1899-01', undefined)).toBeNull();
    });
});

describe('ageOnDate', () => {
    test.each([
        ['1980-03', '2026-02-28', 45],   // the month before the birthday month
        ['1980-03', '2026-03-01', 46],   // the birthday month counts as the birthday
        ['1980-03', '2026-03-31', 46],
        ['1980-03', '2026-12-25', 46],
        ['1980-12', '2026-11-30', 45],
        ['1980-12', '2026-12-01', 46],
        ['1980-01', '1980-01-01', 0],
        ['1980-01', '2047-01-01', 67],
        ['2000-06', '2000-05-31', null], // before birth
    ])('born %s, on %s: %j', (born, date, age) => {
        expect(ageOnDate(born, date)).toBe(age);
    });

    test.each([[null, '2026-01-01'], ['1980-03', null], ['1980-3', '2026-01-01'], ['1980-03', '2026-1-1'], ['1980-03', 'soon']])(
        'no age from %j and %j', (born, date) => {
            expect(ageOnDate(born, date)).toBeNull();
        });
});

describe('dateAtAge', () => {
    test.each([
        ['1980-03', 60, '2040-03-01'],
        ['1980-03', 62, '2042-03-01'],
        ['1980-12', 67, '2047-12-01'],
        ['1964-07', 70, '2034-07-01'],
        ['1980-03', 0, '1980-03-01'],
        ['1980-03', 120, '2100-03-01'],
    ])('born %s, at %i: %s', (born, age, date) => {
        expect(dateAtAge(born, age)).toBe(date);
        expect(ageOnDate(born, date)).toBe(age);
    });

    test.each([[-1], [121], [60.5], [NaN], ['60'], [null]])('age %j gives no date', age => {
        expect(dateAtAge('1980-03', age)).toBeNull();
    });

    test('no birth month gives no date', () => {
        expect(dateAtAge(null, 60)).toBeNull();
        expect(dateAtAge('1980-13', 60)).toBeNull();
    });
});


// Whose age Retirement shows beside the household's target date.
describe('agePerson', () => {
    const ann = { id: 1, name: 'Ann', birthMonth: '1980-03' };
    const bob = { id: 2, name: 'Bob', birthMonth: null };
    const cy = { id: 3, name: 'Cy', birthMonth: '1978-11' };

    test('the chosen person, when they have a birth month', () => {
        expect(agePerson([ann, bob, cy], 3)).toBe(cy);
        expect(agePerson([ann, bob, cy], '3')).toBe(cy);
    });
    test('otherwise the first person with a birth month (0, unknown or no birth month)', () => {
        expect(agePerson([bob, ann, cy], 0)).toBe(ann);
        expect(agePerson([bob, ann, cy], 99)).toBe(ann);
        expect(agePerson([bob, ann, cy], 2)).toBe(ann);
        expect(agePerson([bob, ann, cy], undefined)).toBe(ann);
    });
    test('no one with a birth month gives null (negative)', () => {
        expect(agePerson([bob], 2)).toBeNull();
        expect(agePerson([], 0)).toBeNull();
        expect(agePerson(null, 0)).toBeNull();
        expect(agePerson([{ id: 4, birthMonth: '1980-13' }], 4)).toBeNull();
    });
});


describe('personsWithBirthMonth', () => {
    test('keeps, in order, only people with a well-formed birth month', () => {
        const a = { id: 1, birthMonth: '1980-03' };
        const b = { id: 2, birthMonth: null };
        const c = { id: 3, birthMonth: '1978-11' };
        expect(personsWithBirthMonth([a, b, c, { id: 4, birthMonth: '1980-3' }, null])).toEqual([a, c]);
        expect(personsWithBirthMonth(undefined)).toEqual([]);
    });
});
