import { createCrudResource } from '../crudRouter.js';
import { sanitizeRetirementIncome, isValidRetirementIncome } from '../sanitizers/index.js';
import { validatedSanitizer } from '../validity.js';

// #929: retirement income streams. personId is the owner (SET NULL when the
// person is deleted); the claiming options are JSON.
export default createCrudResource({
    table: 'retirement_incomes',
    sanitize: validatedSanitizer(sanitizeRetirementIncome, isValidRetirementIncome, ['name']),
    requiredFields: ['name'],
    jsonColumns: ['options'],
    foreignKeys: { personId: 'persons' },
    columns: {
        id: 'id',
        name: 'name',
        kind: 'kind',
        personId: 'person_id',
        basis: 'basis',
        colaPct: 'cola_pct',
        survivorPct: 'survivor_pct',
        options: 'options',
        chosenOption: 'chosen_option',
        archived: 'archived'
    }
});
