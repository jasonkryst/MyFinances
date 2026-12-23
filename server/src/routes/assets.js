import { createCrudResource } from '../crudRouter.js';
import { sanitizeAsset, isValidAsset } from '../sanitizers/index.js';
import { validatedSanitizer } from '../validity.js';

// #936: physical assets. linkedDebtIds must be the user's own debts.
export default createCrudResource({
    table: 'assets',
    sanitize: validatedSanitizer(sanitizeAsset, isValidAsset, ['name', 'valueAsOf']),
    requiredFields: ['name', 'valueAsOf'],
    foreignKeyArrays: { linkedDebtIds: 'debts' },
    jsonColumns: ['valueHistory', 'settledLoans'],
    columns: {
        id: 'id',
        name: 'name',
        subtype: 'subtype',
        value: 'value',
        valueAsOf: 'value_as_of',
        valueModel: 'value_model',
        annualRatePct: 'annual_rate_pct',
        salvageValue: 'salvage_value',
        purchasePrice: 'purchase_price',
        purchaseDate: 'purchase_date',
        linkedDebtIds: 'linked_debt_ids',
        valueHistory: 'value_history',
        soldOn: 'sold_on',
        settledLoans: 'settled_loans'
    }
});
