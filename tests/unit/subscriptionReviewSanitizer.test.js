// #939: the subscription review fields on a recurring template.
const { sanitizeRecurringTemplate } = require('../../src/sanitizers.js');

describe('sanitizeRecurringTemplate subscription review fields', () => {
    test('keeps a valid override and dates, drops invalid dates', () => {
        const t = sanitizeRecurringTemplate({
            name: 'N', type: 'subscription', subscriptionReview: 'always',
            lastReviewedOn: '2026-01-05', trialEndsOn: '2026-02-30', cancelBy: 'x'
        }, 1);
        expect(t.subscriptionReview).toBe('always');
        expect(t.lastReviewedOn).toBe('2026-01-05');
        expect(t.trialEndsOn).toBeNull();
        expect(t.cancelBy).toBeNull();
    });

    test('an unknown override becomes null (follow the category)', () => {
        expect(sanitizeRecurringTemplate({ name: 'N', subscriptionReview: 'maybe' }, 1).subscriptionReview).toBeNull();
    });

    test('a missing override is null', () => {
        const t = sanitizeRecurringTemplate({ name: 'N' }, 1);
        expect(t.subscriptionReview).toBeNull();
        expect(t.lastReviewedOn).toBeNull();
        expect(t.trialEndsOn).toBeNull();
        expect(t.cancelBy).toBeNull();
    });

    test("'always' on a non-subscription type is dropped, 'never' is kept", () => {
        expect(sanitizeRecurringTemplate({ name: 'N', type: 'income', subscriptionReview: 'always' }, 1).subscriptionReview).toBeNull();
        expect(sanitizeRecurringTemplate({ name: 'N', type: 'income', subscriptionReview: 'never' }, 1).subscriptionReview).toBe('never');
    });
});
