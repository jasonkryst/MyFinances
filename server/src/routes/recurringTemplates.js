import { createCrudResource } from '../crudRouter.js';
import { sanitizeRecurringTemplate, isValidRecurringTemplate } from '../sanitizers/index.js';
import { validatedSanitizer } from '../validity.js';

export default createCrudResource({
    table: 'recurring_templates',
    // #569: a transfer template needs a distinct target and a positive amount.
    sanitize: validatedSanitizer(sanitizeRecurringTemplate, isValidRecurringTemplate, ['name', 'type', 'amount', 'accountId', 'targetAccountId', 'amountChanges']),
    requiredFields: ['name'],
    foreignKeys: { accountId: 'accounts', targetAccountId: 'accounts' },
    jsonColumns: ['amountChanges'],
    columns: {
        id: 'id',
        tags: 'tags', // #932
        name: 'name',
        type: 'type',
        amount: 'amount',
        frequency: 'frequency',
        dayOfMonth: 'day_of_month',
        weekendRule: 'weekend_rule',
        category: 'category',
        accountId: 'account_id',
        targetAccountId: 'target_account_id',
        startDate: 'start_date',
        endDate: 'end_date',
        paused: 'paused',
        archived: 'archived',
        pauseUntil: 'pause_until',
        skippedMonths: 'skipped_months',
        paidMonths: 'paid_months',
        amountChanges: 'amount_changes',
        subscriptionReview: 'subscription_review',
        lastReviewedOn: 'last_reviewed_on',
        trialEndsOn: 'trial_ends_on',
        cancelBy: 'cancel_by'
    }
});
