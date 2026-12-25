import { createCrudResource } from '../crudRouter.js';
import { deleteAttachmentsFor, deleteOrphanAttachments } from '../attachments/store.js';
import { sanitizeAccount } from '../sanitizers/index.js';

// A 401(k) loan borrows from a 401(k) account, so an account a loan references
// cannot be retyped (type or retirementSubtype) away from 401(k): the client
// blocks it too, this stops a stale second tab. Only a PATCH of one of those two
// fields is checked; an import creates accounts before debts, so a create (or any
// call without patchedFields) never has a loan to protect.
async function validateLoanBorrowsFrom401k(userId, clean, db, patchedFields) {
    if (!patchedFields || !patchedFields.some(f => f === 'type' || f === 'retirementSubtype')) return null;
    if (clean.type === 'Retirement' && clean.retirementSubtype === '401k') return null;
    const { rows } = await db.query(
        `SELECT 1 FROM debts WHERE user_id = $1 AND retirement_account_id = $2 AND debt_type = 'retirementLoan' LIMIT 1`,
        [userId, clean.id]
    );
    return rows.length > 0 ? 'This account has a 401(k) loan, so it must stay a 401(k) account. Delete or change the loan first.' : null;
}

export default createCrudResource({
    // #934: its own attachments, and those of the posted rows the database
    // deleted with it (ON DELETE CASCADE).
    afterDelete: async (userId, ids) => {
        await deleteAttachmentsFor(userId, 'account', ids);
        await deleteOrphanAttachments(userId);
    },
    table: 'accounts',
    sanitize: sanitizeAccount,
    validateRecord: validateLoanBorrowsFrom401k,
    requiredFields: ['name'],
    // A 401(k) loan borrows from its account (ON DELETE NO ACTION).
    deleteBlockedBy: {
        constraint: 'debts_retirement_account_id_fkey',
        message: 'This account has a 401(k) loan. Delete or change the loan first.'
    },
    foreignKeyArrays: { personIds: 'persons' },
    jsonColumns: ['bankImportProfile'],
    columns: {
        id: 'id',
        name: 'name',
        type: 'type',
        startingBalance: 'starting_balance',
        interestRate: 'interest_rate',
        retirementSubtype: 'retirement_subtype',
        rateOfReturn: 'rate_of_return',
        employerMatchPercent: 'employer_match_percent',
        pensionAnnualSalary: 'pension_annual_salary',
        pensionContributionRatePct: 'pension_contribution_rate_pct',
        pensionVestingYears: 'pension_vesting_years',
        pensionEstimatedMonthlyBenefit: 'pension_estimated_monthly_benefit',
        pensionYearsOfService: 'pension_years_of_service',
        minimumPayment: 'minimum_payment',
        catchUpEligible: 'catch_up_eligible',
        hsaCoverageType: 'hsa_coverage_type',
        notes: 'notes',
        lowBalanceThreshold: 'low_balance_threshold',
        muteBalanceAlerts: 'mute_balance_alerts',
        personIds: 'person_ids',
        ownershipSplit: 'ownership_split',
        archived: 'archived',
        bankImportProfile: 'bank_import_profile'
    }
});
