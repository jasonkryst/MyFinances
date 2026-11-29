import { createCrudResource } from '../crudRouter.js';
import { sanitizeIncome } from '../sanitizers/index.js';

export default createCrudResource({
    table: 'incomes',
    sanitize: sanitizeIncome,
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
