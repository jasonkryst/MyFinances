import { createCrudResource } from '../crudRouter.js';
import { deleteAttachmentsFor } from '../attachments/store.js';
import { sanitizeDebt, isValidRetirementLoan, withLoanOwner } from '../sanitizers/index.js';

const LOAN_FIELDS = ['debtType', 'retirementAccountId', 'incomeId', 'loanPayments', 'paycheckPayment'];
// Owner fields: a PATCH of these on a loan is re-aligned to the 401(k) owner too.
const OWNER_FIELDS = ['personIds', 'ownershipSplit'];

// A 401(k) loan depends on its account and income rows, so the shared pure
// rule (also used by import) runs against the database. A PATCH that sends
// none of the loan or owner fields (a balance update, a note) cannot change validity and
// is let through, so a loan whose income was deleted can still be paid down.
async function validateLoan(userId, clean, db, patchedFields) {
    if (clean.debtType !== 'retirementLoan') return null;
    if (patchedFields && !patchedFields.some(f => LOAN_FIELDS.includes(f) || OWNER_FIELDS.includes(f))) return null;
    const accounts = (await db.query(
        'SELECT id, type, retirement_subtype, person_ids, ownership_split FROM accounts WHERE id = $1 AND user_id = $2',
        [clean.retirementAccountId, userId]
    )).rows.map(r => ({
        id: Number(r.id), type: r.type, retirementSubtype: r.retirement_subtype, personIds: (r.person_ids || []).map(Number), ownershipSplit: r.ownership_split
    }));
    const incomes = (await db.query(
        'SELECT id, person_id FROM incomes WHERE id = $1 AND user_id = $2',
        [clean.incomeId, userId]
    )).rows.map(r => ({ id: Number(r.id), personId: r.person_id === null ? null : Number(r.person_id) }));
    if (isValidRetirementLoan(clean, accounts, incomes)) {
        // The loan belongs to its 401(k)'s owner whatever the request said. The
        // crud router persists `clean` after this hook, so align it in place.
        Object.assign(clean, withLoanOwner(clean, accounts[0]));
        return null;
    }
    return 'A 401(k) loan needs a 401(k) account, an income of the same owner, a term of at least one paycheck and a payment above zero';
}

export default createCrudResource({
    afterDelete: (userId, ids) => deleteAttachmentsFor(userId, 'debt', ids), // #934
    table: 'debts',
    sanitize: sanitizeDebt,
    requiredFields: ['name'],
    validateRecord: validateLoan,
    foreignKeys: { accountId: 'accounts', retirementAccountId: 'accounts', incomeId: 'incomes' },
    foreignKeyArrays: { personIds: 'persons' },
    jsonColumns: ['statements'],
    columns: {
        id: 'id',
        tags: 'tags', // #932
        name: 'name',
        category: 'category',
        debtType: 'debt_type',
        priority: 'priority',
        accountId: 'account_id',
        accountBalance: 'account_balance',
        originalBalance: 'original_balance',
        interestRate: 'interest_rate',
        minimumPayment: 'minimum_payment',
        originalMinimumPayment: 'original_minimum_payment',
        dueDate: 'due_date',
        weekendRule: 'weekend_rule',
        debtStartDate: 'debt_start_date',
        fixedAmount: 'fixed_amount',
        fixedStartDate: 'fixed_start_date',
        fixedEndDate: 'fixed_end_date',
        creditLimit: 'credit_limit',
        retirementAccountId: 'retirement_account_id',
        incomeId: 'income_id',
        loanPayments: 'loan_payments',
        paycheckPayment: 'paycheck_payment',
        paidOffOn: 'paid_off_on',
        balanceAsOf: 'balance_as_of',
        personIds: 'person_ids',
        ownershipSplit: 'ownership_split',
        updatedAt: 'updated_at',
        archived: 'archived',
        addedOn: 'added_on',
        archivedOn: 'archived_on',
        notes: 'notes',
        nextPaymentDue: 'next_payment_due',
        promoRate: 'promo_rate',
        promoEndDate: 'promo_end_date',
        deferredInterest: 'deferred_interest',
        deferredInterestAccrued: 'deferred_interest_accrued',
        paymentMethod: 'payment_method',
        paymentAmount: 'payment_amount',
        statementDay: 'statement_day',
        statements: 'statements'
    }
});
