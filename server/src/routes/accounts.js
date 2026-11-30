import { createCrudResource } from '../crudRouter.js';
import { sanitizeAccount } from '../sanitizers/index.js';

export default createCrudResource({
    table: 'accounts',
    sanitize: sanitizeAccount,
    requiredFields: ['name'],
    // A 401(k) loan borrows from its account (ON DELETE NO ACTION).
    deleteBlockedBy: {
        constraint: 'debts_retirement_account_id_fkey',
        message: 'This account has a 401(k) loan. Delete or change the loan first.'
    },
    foreignKeyArrays: { personIds: 'persons' },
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
        archived: 'archived'
    }
});
