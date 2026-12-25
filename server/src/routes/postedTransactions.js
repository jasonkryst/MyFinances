import { createCrudResource } from '../crudRouter.js';
import { detachAttachmentsFor } from '../attachments/store.js';
import { sanitizePostedTransaction, isValidPostedTransaction } from '../sanitizers/index.js';
import { validatedSanitizer } from '../validity.js';
import { query } from '../db.js';

// Posted transactions (#690, #810): stored rows for Ledger occurrences that
// actually happened. The same validity rule as import: a record with no
// account, an unknown source type, an impossible date, no name or a
// zero/non-finite amount is a 400, never stored (crudRouter rejects a null
// sanitize result). sourceId is not a foreign key (it spans several tables), so
// it is stored as an opaque number and never trusted to reach another table.
const sanitizeOrReject = validatedSanitizer(sanitizePostedTransaction, isValidPostedTransaction,
    ['accountId', 'sourceType', 'occurrenceDate', 'postedDate', 'amount', 'name']);

// A row a bank import matched (#814) cannot be un-posted until the match is
// removed (PATCH bankRef to null), so a bank line never points at a deleted row.
async function bankMatchedGuard(userId, id) {
    const { rows } = await query(
        'SELECT 1 FROM posted_transactions WHERE user_id = $1 AND id = $2 AND bank_ref IS NOT NULL', [userId, id]);
    return rows.length > 0 ? 'This was matched to a bank transaction. Remove the match first.' : null;
}

export default createCrudResource({
    afterDelete: (userId, ids) => detachAttachmentsFor(userId, 'postedTransaction', ids), // #934
    table: 'posted_transactions',
    sanitize: sanitizeOrReject,
    requiredFields: ['accountId'],
    foreignKeys: { accountId: 'accounts' },
    deleteGuard: bankMatchedGuard,
    conflictMessage: 'That occurrence is already posted',
    columns: {
        id: 'id',
        tags: 'tags', // #932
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
