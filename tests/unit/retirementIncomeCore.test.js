// #929: the arithmetic of retirement income streams.
import {
    chosenStart, monthsBetween, addMonthsISO, streamFaceValueOn, guaranteedFaceValueOn,
    fireGuaranteedAnnual, claimingComparison
} from '../../src/retirementIncomeCore.js';

const TODAY = '2026-12-15';
const I = 3;
const stream = extra => ({
    id: 1, name: 'S', kind: 'socialSecurity', basis: 'today', colaPct: 0, archived: false,
    options: [{ startDate: '2046-12-15', monthlyAmount: 2000 }], chosenOption: 0, ...extra
});

describe('dates', () => {
    test('months between two dates', () => {
        expect(monthsBetween(TODAY, '2046-12-15')).toBe(240);
        expect(monthsBetween('2046-12-15', TODAY)).toBe(-240);
        expect(monthsBetween('2026-12-15', '2027-01-30')).toBeCloseTo(1.5, 8);
    });

    test('adding months keeps the day, or the month end', () => {
        expect(addMonthsISO('2038-12-15', 200)).toBe('2055-08-15');
        expect(addMonthsISO('2027-01-31', 1)).toBe('2027-02-28');
    });

    test('the chosen start', () => {
        expect(chosenStart(stream({}))).toBe('2046-12-15');
        expect(chosenStart({ options: [] })).toBeNull();
    });
});

describe('face value on a date', () => {
    test("today's money keeps pace with prices until it starts", () => {
        const s = stream({});
        expect(streamFaceValueOn(s, '2046-11-15', TODAY, I)).toBe(0);
        expect(streamFaceValueOn(s, '2046-12-15', TODAY, I)).toBeCloseTo(2000 * 1.03 ** 20, 2);
    });

    test('then grows by its cost-of-living adjustment', () => {
        expect(streamFaceValueOn(stream({ colaPct: 3 }), '2056-12-15', TODAY, I)).toBeCloseTo(2000 * 1.03 ** 30, 2);
    });

    test('a start-date amount grows only by its COLA', () => {
        expect(streamFaceValueOn(stream({ basis: 'start', colaPct: 2 }), '2048-12-15', TODAY, I)).toBeCloseTo(2000 * 1.02 ** 2, 6);
    });

    test("an already-paying stream in today's money grows from today, not from its start", () => {
        const s = stream({ colaPct: 3, options: [{ startDate: '2020-01-01', monthlyAmount: 1500 }] });
        expect(streamFaceValueOn(s, TODAY, TODAY, I)).toBeCloseTo(1500, 8);
        expect(streamFaceValueOn(s, '2027-12-15', TODAY, I)).toBeCloseTo(1545, 6);
    });

    test('another option can be priced, and a missing one is 0', () => {
        const s = stream({ options: [{ startDate: '2040-12-15', monthlyAmount: 1000 }, { startDate: '2046-12-15', monthlyAmount: 2000 }], chosenOption: 1 });
        expect(streamFaceValueOn(s, '2046-12-15', TODAY, 0, 0)).toBe(1000);
        expect(streamFaceValueOn(s, '2046-12-15', TODAY, 0, 5)).toBe(0);
    });

    test('archived streams are left out of the total', () => {
        const total = guaranteedFaceValueOn([stream({}), stream({ archived: true })], '2046-12-15', TODAY, 0);
        expect(total).toBe(2000);
        expect(guaranteedFaceValueOn(null, '2046-12-15', TODAY, 0)).toBe(0);
    });
});

describe('the FIRE reduction', () => {
    test('counts only streams started by the retirement date, in today\'s money', () => {
        const r = fireGuaranteedAnnual([stream({}), stream({ options: [{ startDate: '2050-01-01', monthlyAmount: 900 }] })], '2046-12-15', TODAY, I);
        expect(r.counted).toBe(1);
        expect(r.later).toBe(1);
        expect(r.annual).toBeCloseTo(24000, 2);
    });

    test('with no retirement date, only streams already paying count', () => {
        const paying = stream({ options: [{ startDate: '2020-01-01', monthlyAmount: 1500 }] });
        const r = fireGuaranteedAnnual([paying, stream({})], null, TODAY, I);
        expect(r).toEqual({ annual: 18000, counted: 1, later: 1 });
    });

    test('archived streams count for nothing', () => {
        expect(fireGuaranteedAnnual([stream({ archived: true })], '2046-12-15', TODAY, I)).toEqual({ annual: 0, counted: 0, later: 0 });
    });
});

describe('claiming comparison', () => {
    const three = stream({
        colaPct: 3,
        options: [
            { startDate: '2038-12-15', monthlyAmount: 1400 },
            { startDate: '2043-12-15', monthlyAmount: 2000 },
            { startDate: '2046-12-15', monthlyAmount: 2480 }
        ]
    });

    test("each option's monthly amount at its start, in today's money", () => {
        const rows = claimingComparison(three, TODAY, I);
        expect(rows.map(r => r.index)).toEqual([0, 1, 2]);
        rows.forEach((r, k) => expect(r.monthlyAtStartToday).toBeCloseTo([1400, 2000, 2480][k], 6));
        expect(rows[0].breakevenISO).toBeNull();
    });

    test('a later option breaks even when its total passes the earliest', () => {
        expect(claimingComparison(three, TODAY, I)[1].breakevenISO).toBe('2055-08-15');
    });

    test('an option that never catches up within 40 years', () => {
        const s = stream({ colaPct: 3, options: [{ startDate: '2038-12-15', monthlyAmount: 1400 }, { startDate: '2046-12-15', monthlyAmount: 1401 }] });
        expect(claimingComparison(s, TODAY, I)[1].breakevenISO).toBeNull();
    });
});
