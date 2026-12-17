// The payoff engine (src/debtCalculator.js) is a classic script with a CommonJS
// export, so ES modules cannot import it. Loading this module hands it to
// src/committedPlan.js, which the calendar feed and the jobs run (#853, #865).

import { createRequire } from 'node:module';
import { registerPlanEngine } from '../../src/committedPlan.js';

registerPlanEngine(createRequire(import.meta.url)('../../src/debtCalculator.js'));
