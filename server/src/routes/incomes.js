import { createCrudResource } from '../crudRouter.js';
import { sanitizeIncome, isValidIncomeAccountLink } from '../sanitizers/index.js';

// The 401(k) link depends on the account row, so it is checked against the
// database (same pure rule as import). A PATCH that touches neither the link
// nor the person cannot change its validity and is let through.
async function validateAccountLink(userId, clean, db, patchedFields) {
    if (clean.retirementAccountId === null || clean.retirementAccountId === undefined) return null;
    if (patchedFields && !patchedFields.some(f => f === 'retirementAccountId' || f === 'personId')) return null;
    const { rows } = await db.query(
        'SELECT id, type, retirement_subtype, person_ids FROM accounts WHERE id = $1 AND user_id = $2',
        [clean.retirementAccountId, userId]
    );
    const accounts = rows.map(r => ({
        id: Number(r.id),
        type: r.type,
        retirementSubtype: r.retirement_subtype,
        personIds: (r.person_ids || []).map(Number)
    }));
    if (isValidIncomeAccountLink(clean, accounts)) return null;
    return 'retirementAccountId must be a 401(k) account that belongs to this income\'s person';
}

export default createCrudResource({
    table: 'incomes',
    sanitize: sanitizeIncome,
    validateRecord: validateAccountLink,
    requiredFields: ['name', 'firstPayDate'],
    foreignKeys: { accountId: 'accounts', personId: 'persons', retirementAccountId: 'accounts' },
    jsonColumns: ['amountChanges'],
    columns: {
        id: 'id',
        name: 'name',
        amount: 'amount',
        firstPayDate: 'first_pay_date',
        endDate: 'end_date',
        frequency: 'frequency',
        accountId: 'account_id',
        personId: 'person_id',
        retirementAccountId: 'retirement_account_id',
        category: 'category',
        isVariable: 'is_variable',
        withholdingPercent: 'withholding_percent',
        amountChanges: 'amount_changes',
        updatedAt: 'updated_at'
    }
});
