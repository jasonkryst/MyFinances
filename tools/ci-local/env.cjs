'use strict';
// Local CI runner (#767): the environment a CI job sees, read from the start-stack composite
// action (.github/actions/start-stack/action.yml) rather than copied, so a changed variable in CI
// is followed here (tests/unit/ciLocalGuard.test.js compares the two).

const fs = require('fs');
const path = require('path');
const yaml = require('js-yaml');

const ACTION = path.resolve(__dirname, '../../.github/actions/start-stack/action.yml');

function loadAction() {
    return yaml.load(fs.readFileSync(ACTION, 'utf8'));
}

function stepNamed(action, name) {
    const step = action.runs.steps.find(s => s.name === name);
    if (!step) throw new Error(`start-stack has no step named "${name}"`);
    return step;
}

// NAME=value pairs the action appends to $GITHUB_ENV for the later steps.
function exportedEnv() {
    const script = stepNamed(loadAction(), 'Export test environment').run;
    const out = {};
    for (const m of script.matchAll(/echo '([A-Z_]+)=([^']*)'/g)) out[m[1]] = m[2];
    return out;
}

function exportedEnvNames() {
    return Object.keys(exportedEnv());
}

// The test user the action creates (its "Create test user" step env).
function testUser() {
    const env = stepNamed(loadAction(), 'Create test user').env;
    return { email: env.TEST_EMAIL, password: env.TEST_PASSWORD };
}

// Variables for the stack's own containers (the action's "Start stack" step env).
function stackEnvironment() {
    return { ...stepNamed(loadAction(), 'Start stack').env };
}

// The exported test variables with the stack's CI address replaced by `baseUrl` (for example
// http://myfinances/ on the run's network). A value that ends in a slash keeps one; the Postgres
// variable has none, exactly as in CI.
function testEnvironment(baseUrl) {
    const origin = baseUrl.replace(/\/+$/, '');
    const out = {};
    for (const [name, value] of Object.entries(exportedEnv())) {
        out[name] = /^https?:\/\//.test(value) ? origin + (value.endsWith('/') ? '/' : '') : value;
    }
    return out;
}

module.exports = { exportedEnv, exportedEnvNames, testUser, stackEnvironment, testEnvironment };

// Read by tools/ci-local/lib.sh: NAME=value lines on stdout.
//   --test <baseUrl>   the exported TEST_* / POSTGRES_TEST_* variables for that stack address
//   --stack            the stack's own variables (JOBS_ENABLED, API_RATE_LIMIT_PER_MINUTE)
//   --user             the test user: email, then password
if (require.main === module) {
    const [flag, arg] = process.argv.slice(2);
    const lines = o => Object.entries(o).map(([k, v]) => `${k}=${v}`).join('\n');
    if (flag === '--test' && arg) process.stdout.write(lines(testEnvironment(arg)) + '\n');
    else if (flag === '--stack') process.stdout.write(lines(stackEnvironment()) + '\n');
    else if (flag === '--user') process.stdout.write(`${testUser().email}\n${testUser().password}\n`);
    else {
        process.stderr.write('usage: env.cjs --test <baseUrl> | --stack | --user\n');
        process.exit(2);
    }
}
