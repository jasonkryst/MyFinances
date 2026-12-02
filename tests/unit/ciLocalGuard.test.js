// #767 guard: the local CI runner reads .github/workflows/ci.yml and the start-stack composite
// action instead of keeping its own copy. These tests fail when CI changes in a way the runner
// cannot follow (a new kind of step, a job missing from ci-complete's needs, different exported
// test variables), so the two cannot drift apart silently.
const fs = require('fs');
const path = require('path');
const { parseWorkflow, selectJobs, cliMain, pytestFiles } = require('../../tools/ci-local/parseWorkflow.cjs');
const { CI_ONLY, NOT_GATING } = require('../../tools/ci-local/catalogue.cjs');
const { exportedEnvNames, testEnvironment, stackEnvironment, testUser } = require('../../tools/ci-local/env.cjs');

const ROOT = path.resolve(__dirname, '../..');
const CI_YML = path.join(ROOT, '.github/workflows/ci.yml');
const ACTION = path.join(ROOT, '.github/actions/start-stack/action.yml');
const cat = parseWorkflow(fs.readFileSync(CI_YML, 'utf8'));

describe('every CI job is runnable or explicitly CI-only', () => {
    test('no job has a step the runner does not understand, unless it is listed in CI_ONLY', () => {
        const stuck = [];
        for (const [name, job] of Object.entries(cat.jobs)) {
            if (CI_ONLY.includes(name)) continue;
            job.steps.filter(s => s.kind === 'unknown').forEach(s => stuck.push(`${name}: ${s.raw.uses || s.raw.name}`));
        }
        expect(stuck).toEqual([]);
    });

    test('CI_ONLY names real jobs (a stale entry would hide a runnable job)', () => {
        CI_ONLY.forEach(n => expect(cat.jobs[n]).toBeDefined());
    });
});

describe('the default selection is exactly the gating jobs', () => {
    test("ci-complete's needs minus the mutation jobs is what a default run selects", () => {
        const expected = cat.ciCompleteNeeds.filter(n => !n.startsWith('mutation'));
        expect(selectJobs(cat, {})).toEqual(Object.keys(cat.jobs).filter(n => expected.includes(n)));
    });

    test('NOT_GATING jobs are not in ci-complete needs (mirrors test_ci_shard_coverage.py)', () => {
        NOT_GATING.forEach(n => {
            expect(cat.jobs[n]).toBeDefined();
            expect(cat.ciCompleteNeeds).not.toContain(n);
        });
    });

    test('lighthouse gates ci-complete, so a default run includes it (owner decision)', () => {
        expect(cat.ciCompleteNeeds).toContain('lighthouse');
        expect(selectJobs(cat, {})).toContain('lighthouse');
    });

    test('NOT_GATING matches the list in tests/features/test_ci_shard_coverage.py', () => {
        const py = fs.readFileSync(path.join(ROOT, 'tests/features/test_ci_shard_coverage.py'), 'utf8');
        const m = py.match(/NOT_GATING\s*=\s*\{([^}]*)\}/);
        expect(m).not.toBeNull();
        const names = [...m[1].matchAll(/['"]([\w-]+)['"]/g)].map(x => x[1]);
        expect(names.sort()).toEqual([...NOT_GATING].sort());
    });
});

describe('the exported test environment follows the start-stack action', () => {
    const exported = exportedEnvNames();

    test('the runner sets exactly the variables the action exports to later steps', () => {
        const set = Object.keys(testEnvironment('http://myfinances/'));
        expect(set.sort()).toEqual([...exported].sort());
        expect(exported).toEqual(expect.arrayContaining(['TEST_BASE_URL', 'TEST_EMAIL', 'TEST_PASSWORD', 'POSTGRES_TEST_BASE_URL']));
    });

    test('the base URL is swapped for the stack\'s service URL, keeping the trailing-slash shape', () => {
        const env = testEnvironment('http://myfinances/');
        expect(env.TEST_BASE_URL).toBe('http://myfinances/');
        expect(env.POSTGRES_TEST_BASE_URL).toBe('http://myfinances');
    });

    test('the test user and credentials come from the action, not from this repo copy', () => {
        const user = testUser();
        const action = fs.readFileSync(ACTION, 'utf8');
        expect(action).toContain(user.email);
        expect(action).toContain(user.password);
        const env = testEnvironment('http://x/');
        expect(env.TEST_EMAIL).toBe(user.email);
        expect(env.TEST_PASSWORD).toBe(user.password);
    });

    test('the stack environment carries the action\'s Start stack variables (jobs off, API limit raised)', () => {
        const env = stackEnvironment();
        expect(env.JOBS_ENABLED).toBe('false');
        expect(Number(env.API_RATE_LIMIT_PER_MINUTE)).toBeGreaterThanOrEqual(100000);
    });
});

describe('env.cjs command line (read by the bash runner)', () => {
    const { spawnSync } = require('child_process');
    const run = args => spawnSync('node', ['tools/ci-local/env.cjs', ...args], { cwd: ROOT, encoding: 'utf8' });

    test('--test prints the exported test variables for the given base URL, one NAME=value per line', () => {
        const res = run(['--test', 'http://myfinances/']);
        expect(res.status).toBe(0);
        const lines = res.stdout.trim().split('\n');
        expect(lines).toContain('TEST_BASE_URL=http://myfinances/');
        expect(lines).toContain('POSTGRES_TEST_BASE_URL=http://myfinances');
        expect(lines.length).toBe(exportedEnvNames().length);
    });

    test('--stack prints the Start stack variables', () => {
        const res = run(['--stack']);
        expect(res.status).toBe(0);
        expect(res.stdout).toContain('JOBS_ENABLED=false');
        expect(res.stdout).toMatch(/API_RATE_LIMIT_PER_MINUTE=\d{5,}/);
    });

    test('--user prints email and password on two lines', () => {
        const res = run(['--user']);
        expect(res.status).toBe(0);
        const [email, password] = res.stdout.trim().split('\n');
        expect(email).toBe(testUser().email);
        expect(password).toBe(testUser().password);
    });

    test('an unknown option exits 2', () => {
        expect(run(['--nope']).status).toBe(2);
        expect(run([]).status).toBe(2);
    });
});

describe('the Python tests reach the stack through environment variables', () => {
    // The runner publishes no host ports: tests find the stack at TEST_BASE_URL (and mailpit at
    // MAILPIT_URL). A test that hardcodes http://localhost:<port> would only work against a stack
    // on the host's ports, so it could not run in the isolated runner.
    function pyFiles(dir) {
        return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) return e.name === '__pycache__' ? [] : pyFiles(p);
            return e.name.endsWith('.py') ? [p] : [];
        });
    }

    test('no test file USES a hardcoded localhost:32900 or localhost:8025 URL (an env override is required)', () => {
        // Many files keep an unused `BASE_URL = "http://localhost:32900/"` leftover: harmless, so only
        // an assignment whose name is referenced again in the same file counts.
        const bad = [];
        for (const file of pyFiles(path.join(ROOT, 'tests'))) {
            const text = fs.readFileSync(file, 'utf8');
            const lines = text.split('\n');
            lines.forEach((line, i) => {
                const m = line.match(/^\s*([A-Z_]+)\s*=\s*['"]http:\/\/localhost:(32900|8025)/);
                if (!m) return;
                const uses = text.match(new RegExp(`\\b${m[1]}\\b`, 'g')).length - 1;
                if (uses > 0) bad.push(`${path.relative(ROOT, file)}:${i + 1}: ${line.trim()} (used ${uses}x)`);
            });
        }
        expect(bad).toEqual([]);
    });

    test('the defaults that remain read the environment first', () => {
        const conftest = fs.readFileSync(path.join(ROOT, 'tests/conftest.py'), 'utf8');
        expect(conftest).toMatch(/TEST_BASE_URL/);
        const notif = fs.readFileSync(path.join(ROOT, 'tests/postgres/test_postgres_notifications.py'), 'utf8');
        expect(notif).toMatch(/MAILPIT_URL/);
        const smoke = fs.readFileSync(path.join(ROOT, 'tests/integration/test_smoke.py'), 'utf8');
        expect(smoke).toMatch(/TEST_BASE_URL/);
    });
});

describe('--list reports the shard files straight from the workflow', () => {
    test('every pytest file a job runs is in its --list entry, and nothing else is invented', () => {
        const listed = cliMain([CI_YML, '--list']);
        const text = fs.readFileSync(CI_YML, 'utf8').split('\n')
            .map(l => l.replace(/(^|\s)#.*$/, '')).join('\n');
        const fromText = new Set(text.match(/tests\/[\w/]+\.py/g) || []);
        const fromList = new Set(Object.values(listed).flatMap(j => j.files));
        expect([...fromList].sort()).toEqual([...fromText].sort());
        for (const [name, job] of Object.entries(cat.jobs)) {
            expect(new Set(listed[name].files)).toEqual(pytestFiles(job));
        }
    });

    test('gating flags in --list equal ci-complete needs', () => {
        const listed = cliMain([CI_YML, '--list']);
        const gating = Object.keys(listed).filter(n => listed[n].gating).sort();
        expect(gating).toEqual([...cat.ciCompleteNeeds].sort());
    });
});
