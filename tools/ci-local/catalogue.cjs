'use strict';
// Local CI runner (#767): the two small lists the runner keeps. Everything else (jobs, shard
// files, versions, exported variables) is read from ci.yml and the composite actions.

// Jobs the runner reports as CANNOT RUN locally instead of running. Empty: the runner covers every
// job in ci.yml (Lighthouse included). Add a name here only with a reason; a guard test
// (tests/unit/ciLocalGuard.test.js) fails if an entry names no real job.
const CI_ONLY = [];

// Jobs that are not in ci-complete's needs: mutation-testing runs only after merge. Mirrors
// NOT_GATING in tests/features/test_ci_shard_coverage.py (the guard test compares the two).
const NOT_GATING = ['mutation-testing'];

module.exports = { CI_ONLY, NOT_GATING };
