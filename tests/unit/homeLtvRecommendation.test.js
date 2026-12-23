// #936: Health points out a home whose linked loans are above 80% of its value.
import { homeLtvRecommendation } from '../../src/health.js';

const home = (over = {}) => ({ id: 1, name: 'Elm St', subtype: 'home', value: 100000, valueAsOf: '2026-01-01', valueModel: 'manual', annualRatePct: 0, linkedDebtIds: [10], valueHistory: [], ...over });
const appWith = (balance, assets) => ({ debts: [{ id: 10, name: 'Mortgage', accountBalance: balance }], assets });

describe('homeLtvRecommendation', () => {
    test('a home above 80% loan-to-value gets a recommendation', () => {
        const r = homeLtvRecommendation(appWith(81000, [home()]), '2026-06-01');
        expect(r).toMatchObject({ actionPage: 'accounts', severity: 1 });
        expect(r.text).toContain('Elm St');
        expect(r.text).toContain('81');
    });

    test('exactly 80% does not', () => {
        expect(homeLtvRecommendation(appWith(80000, [home()]), '2026-06-01')).toBeNull();
    });

    test('a vehicle, a sold home, or no assets do not', () => {
        expect(homeLtvRecommendation(appWith(95000, [home({ subtype: 'vehicle' })]), '2026-06-01')).toBeNull();
        expect(homeLtvRecommendation(appWith(95000, [home({ soldOn: '2026-03-01' })]), '2026-06-01')).toBeNull();
        expect(homeLtvRecommendation({ debts: [] }, '2026-06-01')).toBeNull();
    });

    test('the highest loan-to-value home is the one named', () => {
        const app = { debts: [{ id: 10, accountBalance: 85000 }, { id: 11, accountBalance: 95000 }],
            assets: [home(), home({ id: 2, name: 'Lake cabin', linkedDebtIds: [11] })] };
        expect(homeLtvRecommendation(app, '2026-06-01').text).toContain('Lake cabin');
    });
});
