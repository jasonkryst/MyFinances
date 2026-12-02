import { createCrudResource } from '../crudRouter.js';
import { sanitizeIncome, isValidIncomeAccountLink } from '../sanitizers/index.js';

// The 401(k) link depends on the account row, so it is checked against the
// database (same pure rule as import). A PATCH that touches neither the link
// nor the person cannot change its validity and is let through.
async function validateAccountLink(userId, clean, db, patchedFields) {
    const loanConflict = await validateLoanOwner(userId, clean, db, patchedFields);
    if (loanConflict) return loanConflict;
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

// A 401(k) loan is repaid from this income and carries its 401(k)'s owner, so
// a PATCH that moves the income to a person who does not own that 401(k) would
// strand the loan. Refused; a PATCH that does not send personId cannot change it.
async function validateLoanOwner(userId, clean, db, patchedFields) {
    if (!patchedFields || !patchedFields.includes('personId')) return null;
    if (clean.personId === null || clean.personId === undefined) return null;
    const { rows } = await db.query(
        `SELECT 1 FROM debts d JOIN accounts a ON a.id = d.retirement_account_id AND a.user_id = d.user_id
          WHERE d.user_id = $1 AND d.income_id = $2 AND d.debt_type = 'retirementLoan'
            AND cardinality(a.person_ids) > 0 AND NOT ($3::integer = ANY(a.person_ids))
          LIMIT 1`,
        [userId, clean.id, clean.personId]
    );
    return rows.length > 0 ? 'personId cannot change: a 401(k) loan is repaid from this income and belongs to the owner of its 401(k)' : null;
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
