import { createCrudResource } from '../crudRouter.js';
import { sanitizeScenario, isValidScenario } from '../sanitizers/index.js';
import { validatedSanitizer } from '../validity.js';

// #957: saved scenarios. The ids inside `adjustments` are not foreign keys:
// they are only read by the user's own browser, which shows a change whose
// record is gone (or is someone else's id) as one that can't apply.
export default createCrudResource({
    table: 'scenarios',
    sanitize: validatedSanitizer(sanitizeScenario, isValidScenario, ['name']),
    requiredFields: ['name'],
    jsonColumns: ['adjustments'],
    columns: {
        id: 'id',
        name: 'name',
        adjustments: 'adjustments',
        horizon: 'horizon'
    }
});
