// #928: the today's-money view preference and the inflation rate setting.
import { getDollarsView, setDollarsView, getInflationRate, forView, DOLLARS_VIEW_KEY } from '../../src/dollarsView.js';

const realStorage = global.localStorage;
let store;

beforeEach(() => {
    store = new Map();
    global.localStorage = {
        getItem: k => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
        removeItem: k => { store.delete(k); }
    };
});

afterAll(() => { global.localStorage = realStorage; });

const appWith = rate => ({ settings: rate === undefined ? [] : [{ key: 'inflationRatePct', value: rate }] });

describe('the view preference', () => {
    test("today's money is the default", () => {
        expect(getDollarsView()).toBe('real');
    });

    test('face value is remembered under its own key', () => {
        expect(setDollarsView('nominal')).toBe('nominal');
        expect(store.get(DOLLARS_VIEW_KEY)).toBe('nominal');
        expect(getDollarsView()).toBe('nominal');
        setDollarsView('real');
        expect(getDollarsView()).toBe('real');
    });

    test('anything else reads and saves as today\'s money', () => {
        store.set(DOLLARS_VIEW_KEY, 'bogus');
        expect(getDollarsView()).toBe('real');
        expect(setDollarsView('<script>')).toBe('real');
        expect(store.get(DOLLARS_VIEW_KEY)).toBe('real');
    });

    test('no storage at all still works', () => {
        global.localStorage = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
        expect(getDollarsView()).toBe('real');
        expect(setDollarsView('nominal')).toBe('nominal');
    });
});

describe('the rate and the conversion', () => {
    test('the plan setting, else 2.5%', () => {
        expect(getInflationRate(appWith(4))).toBe(4);
        expect(getInflationRate(appWith(undefined))).toBe(2.5);
        expect(getInflationRate(appWith(99))).toBe(2.5);
        expect(getInflationRate({})).toBe(2.5);
    });

    test("today's money divides by the rate's growth; face value leaves the amount", () => {
        const app = appWith(3);
        expect(forView(app, 1030, 12, 'real')).toBeCloseTo(1000, 8);
        expect(forView(app, 1030, 12, 'nominal')).toBe(1030);
    });

    test('at 0% both views agree', () => {
        const app = appWith(0);
        expect(forView(app, 123456.78, 300, 'real')).toBe(123456.78);
        expect(forView(app, 123456.78, 300, 'nominal')).toBe(123456.78);
    });

    test('the stored view is used when none is given', () => {
        store.set(DOLLARS_VIEW_KEY, 'nominal');
        expect(forView(appWith(3), 1030, 12)).toBe(1030);
    });
});
