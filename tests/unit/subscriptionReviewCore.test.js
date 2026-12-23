// #939: subscription review calculations, shared by the page, Health and the
// server notifications job.
const {
    isInSubscriptionReview,
    annualCost,
    nextCharge,
    priceChange,
    reviewStatus,
    needsReview,
    subscriptionReviewRows,
    subscriptionReminderEvents
} = require('../../src/subscriptionReviewCore.js');

const TODAY = '2026-12-22';

function sub(over = {}) {
    return { id: 1, name: 'S', type: 'subscription', category: 'Subscription', amount: 10, frequency: 'monthly', dayOfMonth: 9, startDate: '2025-01-01', ...over };
}

describe('isInSubscriptionReview', () => {
    test.each(['Subscription', 'subscription', 'Subscriptions ', ' SUBSCRIPTION'])('category %p is in', category => {
        expect(isInSubscriptionReview(sub({ category }), TODAY)).toBe(true);
    });
    test('another category is out', () => {
        expect(isInSubscriptionReview(sub({ category: 'Utilities' }), TODAY)).toBe(false);
    });
    test("'always' brings another category in", () => {
        expect(isInSubscriptionReview(sub({ category: 'Utilities', subscriptionReview: 'always' }), TODAY)).toBe(true);
    });
    test("'never' keeps a Subscription out", () => {
        expect(isInSubscriptionReview(sub({ subscriptionReview: 'never' }), TODAY)).toBe(false);
    });
    test('non-subscription types are out, even with always', () => {
        expect(isInSubscriptionReview(sub({ type: 'income', subscriptionReview: 'always' }), TODAY)).toBe(false);
        expect(isInSubscriptionReview(sub({ type: 'transfer' }), TODAY)).toBe(false);
    });
    test('archived is out', () => {
        expect(isInSubscriptionReview(sub({ archived: true }), TODAY)).toBe(false);
    });
    test('ended before today is out; ending today is in', () => {
        expect(isInSubscriptionReview(sub({ endDate: '2026-12-01' }), TODAY)).toBe(false);
        expect(isInSubscriptionReview(sub({ endDate: TODAY }), TODAY)).toBe(true);
    });
    test('a missing template is out', () => {
        expect(isInSubscriptionReview(null, TODAY)).toBe(false);
    });
});

describe('annualCost', () => {
    test('monthly', () => expect(annualCost(sub({ amount: 15.99 }), TODAY)).toBe(191.88));
    test('weekly', () => expect(annualCost(sub({ frequency: 'weekly' }), TODAY)).toBe(520));
    test('biweekly', () => expect(annualCost(sub({ frequency: 'biweekly' }), TODAY)).toBe(260));
    test('quarterly', () => expect(annualCost(sub({ frequency: 'quarterly' }), TODAY)).toBe(40));
    test('yearly', () => expect(annualCost(sub({ frequency: 'yearly', amount: 139 }), TODAY)).toBe(139));
    test('biennial', () => expect(annualCost(sub({ frequency: 'biennial', amount: 100 }), TODAY)).toBe(50));
    test("uses today's effective-dated amount", () => {
        expect(annualCost(sub({ amount: 15.49, amountChanges: [{ from: '2026-09-01', amount: 17.99 }] }), TODAY)).toBe(215.88);
    });
    test('a future change is not applied yet', () => {
        expect(annualCost(sub({ amount: 10, amountChanges: [{ from: '2027-01-01', amount: 20 }] }), TODAY)).toBe(120);
    });
});

describe('nextCharge', () => {
    test('monthly: the next day-of-month on or after today', () => {
        expect(nextCharge(sub(), TODAY)).toEqual({ date: '2027-01-09', amount: 10 });
        expect(nextCharge(sub({ dayOfMonth: 22 }), TODAY)).toEqual({ date: '2026-12-22', amount: 10 });
    });
    test('yearly: the start month in the next year that has not passed', () => {
        expect(nextCharge(sub({ frequency: 'yearly', startDate: '2025-03-04', dayOfMonth: 4 }), TODAY).date).toBe('2027-03-04');
    });
    test('biennial: every second year from the start year', () => {
        expect(nextCharge(sub({ frequency: 'biennial', startDate: '2025-06-01', dayOfMonth: 1 }), TODAY).date).toBe('2027-06-01');
        expect(nextCharge(sub({ frequency: 'biennial', startDate: '2024-06-01', dayOfMonth: 1 }), TODAY).date).toBe('2028-06-01');
    });
    test('a skipped month moves to the following real charge', () => {
        const t = sub({ frequency: 'yearly', startDate: '2025-03-04', dayOfMonth: 4, skippedMonths: ['2027-03'] });
        expect(nextCharge(t, TODAY).date).toBe('2028-03-04');
    });
    test('a yearly template without a start date has no next charge', () => {
        expect(nextCharge(sub({ frequency: 'yearly', startDate: null }), TODAY)).toBeNull();
    });
    test('the end date stops it', () => {
        expect(nextCharge(sub({ endDate: '2027-01-05' }), TODAY)).toBeNull();
    });
    test('a pause with a resume date skips to the first charge after it', () => {
        expect(nextCharge(sub({ paused: true, pauseUntil: '2027-02-01' }), TODAY).date).toBe('2027-02-09');
    });
    test('an open-ended pause has no next charge', () => {
        expect(nextCharge(sub({ paused: true }), TODAY)).toBeNull();
    });
    test('the amount is the one in effect on the charge date', () => {
        const t = sub({ amount: 10, amountChanges: [{ from: '2027-01-01', amount: 12 }] });
        expect(nextCharge(t, TODAY)).toEqual({ date: '2027-01-09', amount: 12 });
    });
});

describe('priceChange', () => {
    const netflix = sub({ amount: 15.49, amountChanges: [{ from: '2026-09-01', amount: 17.99 }] });
    test('a rise in the last 12 months', () => {
        expect(priceChange(netflix, TODAY)).toEqual({ from: 15.49, to: 17.99, pct: 16.1, on: '2026-09-01' });
    });
    test('a decrease is not reported', () => {
        expect(priceChange(sub({ amount: 20, amountChanges: [{ from: '2026-09-01', amount: 15 }] }), TODAY)).toBeNull();
    });
    test('a rise more than 365 days ago is not reported', () => {
        expect(priceChange(sub({ amount: 10, amountChanges: [{ from: '2025-11-01', amount: 12 }] }), TODAY)).toBeNull();
    });
    test('a future rise is not reported', () => {
        expect(priceChange(sub({ amount: 10, amountChanges: [{ from: '2027-01-01', amount: 12 }] }), TODAY)).toBeNull();
    });
    test('a rise from $0 has no percentage', () => {
        expect(priceChange(sub({ amount: 0, amountChanges: [{ from: '2026-12-01', amount: 9.99 }] }), TODAY)).toEqual({ from: 0, to: 9.99, pct: null, on: '2026-12-01' });
    });
    test('no changes', () => expect(priceChange(sub(), TODAY)).toBeNull());
});

describe('needsReview', () => {
    test('never reviewed', () => expect(needsReview(sub(), TODAY)).toBe(true));
    test('reviewed this year', () => expect(needsReview(sub({ lastReviewedOn: '2026-01-05' }), TODAY)).toBe(false));
    test('exactly 365 days ago is still fine', () => expect(needsReview(sub({ lastReviewedOn: '2025-12-22' }), TODAY)).toBe(false));
    test('more than 365 days ago', () => expect(needsReview(sub({ lastReviewedOn: '2025-12-21' }), TODAY)).toBe(true));
});

describe('reviewStatus', () => {
    test('cancel planned wins over a trial', () => {
        expect(reviewStatus(sub({ cancelBy: '2027-01-15', trialEndsOn: '2026-12-29' }), TODAY)).toBe('cancelPlanned');
    });
    test('a trial that has not ended', () => expect(reviewStatus(sub({ trialEndsOn: '2026-12-29' }), TODAY)).toBe('trial'));
    test('a trial ending today is still a trial', () => expect(reviewStatus(sub({ trialEndsOn: TODAY }), TODAY)).toBe('trial'));
    test('a past trial is active', () => expect(reviewStatus(sub({ trialEndsOn: '2026-12-01' }), TODAY)).toBe('active'));
    test('paused', () => expect(reviewStatus(sub({ paused: true }), TODAY)).toBe('paused'));
    test('a pause whose resume date has passed is active', () => {
        expect(reviewStatus(sub({ paused: true, pauseUntil: '2026-12-01' }), TODAY)).toBe('active');
    });
    test('active', () => expect(reviewStatus(sub(), TODAY)).toBe('active'));
});

describe('subscriptionReviewRows', () => {
    const templates = [
        sub({ id: 1, name: 'Cheap', amount: 5 }),
        sub({ id: 2, name: 'Dear', amount: 50, lastReviewedOn: '2026-06-01' }),
        sub({ id: 3, name: 'Power', category: 'Utilities', amount: 120 }),
        sub({ id: 4, name: 'Gym', amount: 40, paused: true })
    ];
    const r = subscriptionReviewRows(templates, TODAY);
    test('lists members by annual cost, highest first', () => {
        expect(r.rows.map(x => x.template.name)).toEqual(['Dear', 'Gym', 'Cheap']);
    });
    test('totals leave paused rows out', () => {
        expect(r.count).toBe(3);
        expect(r.annualTotal).toBe(660);
        expect(r.monthlyTotal).toBe(55);
    });
    test('counts the ones needing review', () => expect(r.needsReviewCount).toBe(2));
    test('a paused row with a cancel-by or trial date is still left out of the totals (review #2)', () => {
        const withDates = subscriptionReviewRows([
            ...templates.slice(0, 3),
            sub({ id: 5, name: 'Gym', amount: 40, paused: true, cancelBy: '2026-12-01' }),
            sub({ id: 6, name: 'Box', amount: 30, paused: true, trialEndsOn: '2026-12-30' })
        ], TODAY);
        expect(withDates.annualTotal).toBe(660);
    });
    test('each row carries its figures', () => {
        expect(r.rows[0]).toMatchObject({ annual: 600, monthly: 50, status: 'active', needsReview: false, next: { date: '2027-01-09', amount: 50 }, change: null });
    });
    test('an empty or missing list', () => {
        expect(subscriptionReviewRows(undefined, TODAY)).toEqual({ rows: [], count: 0, annualTotal: 0, monthlyTotal: 0, needsReviewCount: 0 });
    });
});

describe('subscriptionReminderEvents', () => {
    const yearly = over => sub({ id: 7, name: 'Prime', frequency: 'yearly', amount: 139, ...over });
    test('a yearly renewal within 14 days', () => {
        const ev = subscriptionReminderEvents([yearly({ startDate: '2025-01-05', dayOfMonth: 5 })], TODAY);
        expect(ev).toEqual([{
            type: 'subscriptionReminder',
            dedupeKey: 'subscriptionReminder|renewal|7|2027-01-05',
            episodeKey: null,
            params: { reason: 'renewal', templateId: 7, name: 'Prime', date: '2027-01-05', amount: 139, daysUntil: 14 }
        }]);
    });
    test('15 days out is not yet', () => {
        expect(subscriptionReminderEvents([yearly({ startDate: '2025-01-06', dayOfMonth: 6 })], TODAY)).toEqual([]);
    });
    test('a biennial renewal reminds too', () => {
        const ev = subscriptionReminderEvents([yearly({ frequency: 'biennial', startDate: '2024-12-30', dayOfMonth: 30 })], TODAY);
        expect(ev.map(e => e.params.reason)).toEqual(['renewal']);
    });
    test('a monthly charge never sends a renewal reminder', () => {
        expect(subscriptionReminderEvents([sub({ dayOfMonth: 23 })], TODAY)).toEqual([]);
    });
    test('a trial ending within 3 days', () => {
        const ev = subscriptionReminderEvents([sub({ id: 8, name: 'Adobe', amount: 59.99, trialEndsOn: '2026-12-25' })], TODAY);
        expect(ev).toEqual([expect.objectContaining({
            dedupeKey: 'subscriptionReminder|trialEnd|8|2026-12-25',
            params: expect.objectContaining({ reason: 'trialEnd', date: '2026-12-25', amount: 59.99, daysUntil: 3 })
        })]);
    });
    test('a trial 4 days out is not yet', () => {
        expect(subscriptionReminderEvents([sub({ trialEndsOn: '2026-12-26' })], TODAY)).toEqual([]);
    });
    test('a cancel-by date today', () => {
        const ev = subscriptionReminderEvents([sub({ id: 9, cancelBy: TODAY })], TODAY);
        expect(ev.map(e => [e.dedupeKey, e.params.daysUntil])).toEqual([['subscriptionReminder|cancelBy|9|2026-12-22', 0]]);
    });
    test('a cancel-by date in the past does not remind', () => {
        expect(subscriptionReminderEvents([sub({ cancelBy: '2026-12-21' })], TODAY)).toEqual([]);
    });
    test('paused, archived and non-members never remind', () => {
        expect(subscriptionReminderEvents([
            sub({ trialEndsOn: '2026-12-23', paused: true }),
            sub({ trialEndsOn: '2026-12-23', archived: true }),
            sub({ trialEndsOn: '2026-12-23', category: 'Utilities' })
        ], TODAY)).toEqual([]);
    });
});
