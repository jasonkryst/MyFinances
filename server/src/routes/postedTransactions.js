import { createCrudResource } from '../crudRouter.js';
import { sanitizePostedTransaction, isValidPostedTransaction } from '../sanitizers/index.js';
import { validatedSanitizer } from '../validity.js';

// Posted transactions (#690, #810): stored rows for Ledger occurrences that
// actually happened. The same validity rule as import: a record with no
// account, an unknown source type, an impossible date, no name or a
// zero/non-finite amount is a 400, never stored (crudRouter rejects a null
// sanitize result). sourceId is not a foreign key (it spans several tables), so
// it is stored as an opaque number and never trusted to reach another table.
const sanitizeOrReject = validatedSanitizer(sanitizePostedTransaction, isValidPostedTransaction,
    ['accountId', 'sourceType', 'occurrenceDate', 'postedDate', 'amount', 'name']);

export default createCrudResource({
    table: 'posted_transactions',
    sanitize: sanitizeOrReject,
    requiredFields: ['accountId'],
    foreignKeys: { accountId: 'accounts' },
    conflictMessage: 'That occurrence is already posted',
    columns: {
        id: 'id',
        accountId: 'account_id',
        sourceType: 'source_type',
        sourceId: 'source_id',
        occurrenceDate: 'occurrence_date',
        postedDate: 'posted_date',
        amount: 'amount',
        name: 'name',
        category: 'category',
        memo: 'memo',
        clearedAt: 'cleared_at',
        transferGroupId: 'transfer_group_id',
        autoPosted: 'auto_posted',
        bankRef: 'bank_ref',
        counterpartAccountId: 'counterpart_account_id',
        createdAt: 'created_at'
    }
});
