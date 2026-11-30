// #767: the local CI runner's workflow parser. It reads .github/workflows/ci.yml into a job
// catalogue the bash runner turns into container runs. Every step kind the runner can handle is
// recognised here; anything else is {kind:'unknown'} so the runner reports CANNOT RUN instead of
// skipping it silently.
const fs = require('fs');
const path = require('path');
const { parseWorkflow, selectJobs, pytestFiles } = require('../../tools/ci-local/parseWorkflow.cjs');

const ROOT = path.resolve(__dirname, '../..');
const MINI = fs.readFileSync(path.join(__dirname, 'fixtures/ci-local/mini.yml'), 'utf8');
const REAL = fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8');

describe('parseWorkflow (fixture)', () => {
    const cat = parseWorkflow(MINI);

    test('every job is catalogued with its needs as a list', () => {
        expect(Object.keys(cat.jobs)).toEqual(
            ['build-images', 'test-features-a', 'test-server', 'weird', 'mutation-testing', 'ci-complete']);
        expect(cat.jobs['build-images'].needs).toEqual([]);
        expect(cat.jobs['test-features-a'].needs).toEqual(['build-images']);
        expect(cat.jobs['ci-complete'].needs).toEqual(['build-images', 'test-features-a', 'test-server']);
        expect(cat.ciCompleteNeeds).toEqual(['build-images', 'test-features-a', 'test-server']);
    });

    test('a single-string needs becomes a one-item list', () => {
        const one = parseWorkflow('jobs:\n  a:\n    steps: []\n  b:\n    needs: a\n    steps: []\n');
        expect(one.jobs.b.needs).toEqual(['a']);
    });

    test('steps are classified into kinds with their parameters', () => {
        const kinds = cat.jobs['test-features-a'].steps.map(s => s.kind);
        expect(kinds).toEqual(['checkout', 'setup-python', 'cache', 'run', 'composite', 'composite', 'run']);
        const [, py, , pip, ip, ss, pytest] = cat.jobs['test-features-a'].steps;
        expect(py.version).toBe('3.14');
        expect(pip.script).toBe('pip install -r tests/requirements.txt');
        expect(ip.action).toBe('install-playwright');
        expect(ss.action).toBe('start-stack');
        expect(pytest.script).toBe('pytest tests/features/test_a.py tests/features/test_b.py --maxfail=15 -v');
        expect(pytest.name).toBe('Run feature tests');
        expect(pytest.env).toEqual({ FOO: 'bar' });
    });

    test('build-images keeps its multi-line run script intact and recognises the artifact step', () => {
        const [, build, artifact] = cat.jobs['build-images'].steps;
        expect(build.script).toContain('echo "POSTGRES_PASSWORD=ci-db-password" > .env');
        expect(build.script).toContain('docker compose build');
        expect(artifact.kind).toBe('artifact');
    });

    test('job env, services, working directory, timeout and step conditions are captured', () => {
        const s = cat.jobs['test-server'];
        expect(s.env).toEqual({ DATABASE_URL: 'postgres://u:p@localhost:5432/d' });
        expect(s.services.postgres.image).toBe('postgres:16-alpine');
        expect(s.workingDirectory).toBe('server');
        expect(s.timeoutMinutes).toBe(15);
        const node = s.steps.find(x => x.kind === 'setup-node');
        expect(node.version).toBe('26');
        const pr = s.steps.find(x => x.name === 'Only on PRs');
        expect(pr.condition).toBe("github.event_name == 'pull_request'");
        expect(pr.workingDirectory).toBe('.');
    });

    test('an unrecognised action is {kind:"unknown"} (never silently dropped)', () => {
        const weird = cat.jobs.weird.steps;
        expect(weird[0].kind).toBe('unknown');
        expect(weird[0].raw.uses).toBe('some-org/unknown-action@v1');
        expect(weird[1]).toMatchObject({ kind: 'run', script: 'echo hi' });
    });

    test('malformed input is an error, not an empty catalogue', () => {
        expect(() => parseWorkflow('not: a workflow')).toThrow(/jobs/);
        expect(() => parseWorkflow('')).toThrow();
    });
});

describe('selectJobs', () => {
    const cat = parseWorkflow(MINI);

    test('an exact name selects only that job', () => {
        expect(selectJobs(cat, { names: ['test-server'] })).toEqual(['test-server']);
    });

    test('a prefix selects every job that starts with it', () => {
        expect(selectJobs(cat, { names: ['test-features'] })).toEqual(['test-features-a']);
    });

    test('test-unit-style names never match mutation-testing', () => {
        const real = parseWorkflow(REAL);
        expect(selectJobs(real, { names: ['test-unit'] })).toEqual(['test-unit']);
        expect(selectJobs(real, { names: ['mutation'] })).toEqual(['mutation-testing', 'mutation-testing-pr']);
    });

    test('an unknown name selects nothing (the caller reports it)', () => {
        expect(selectJobs(cat, { names: ['nope'] })).toEqual([]);
    });

    test('the default selection is every gating job, without mutation-testing or ci-complete', () => {
        const sel = selectJobs(cat, {});
        expect(sel).toEqual(['build-images', 'test-features-a', 'test-server']);
    });

    test('withMutation adds the mutation jobs to the default selection', () => {
        const sel = selectJobs(cat, { withMutation: true });
        expect(sel).toContain('mutation-testing');
    });
});

describe('the real .github/workflows/ci.yml', () => {
    const cat = parseWorkflow(REAL);

    test('parses with zero unknown steps (the runner can read every job)', () => {
        const unknown = [];
        for (const [name, job] of Object.entries(cat.jobs)) {
            job.steps.forEach(s => { if (s.kind === 'unknown') unknown.push(`${name}: ${s.raw.uses}`); });
        }
        expect(unknown).toEqual([]);
    });

    test('every ci-complete need exists as a job', () => {
        expect(cat.ciCompleteNeeds.length).toBeGreaterThan(15);
        for (const n of cat.ciCompleteNeeds) expect(cat.jobs[n]).toBeDefined();
    });

    test('the Playwright shards expose their pytest commands', () => {
        const k = cat.jobs['test-features-k'];
        const pytest = k.steps.find(s => s.kind === 'run' && /^pytest /.test(s.script));
        expect(pytest.script).toContain('tests/features/test_ci_shard_coverage.py');
    });

    test('python and node versions come from the workflow', () => {
        const py = cat.jobs['test-features-a'].steps.find(s => s.kind === 'setup-python');
        const nd = cat.jobs['test-unit'].steps.find(s => s.kind === 'setup-node');
        expect(py.version).toMatch(/^3\.\d+$/);
        expect(nd.version).toMatch(/^\d+$/);
    });

    test('quick selects unit, server, the static-guards shard and the shortest other feature shard', () => {
        const sel = selectJobs(cat, { quick: true });
        expect(sel).toContain('test-unit');
        expect(sel).toContain('test-server');
        expect(sel).toContain('test-features-k');
        expect(sel).not.toContain('lighthouse');
        expect(sel).not.toContain('mutation-testing-pr');
        expect(sel.filter(n => n.startsWith('test-features')).length).toBe(2);
    });

    test('quick never picks a shard that runs the slow i18n render guard', () => {
        const sel = selectJobs(cat, { quick: true });
        const heavy = Object.keys(cat.jobs).filter(n => n.startsWith('test-features-')
            && [...pytestFiles(cat.jobs[n])].some(f => /test_i18n_render_guard\.py$/.test(f)));
        expect(heavy.length).toBeGreaterThan(0);
        heavy.forEach(n => expect(sel).not.toContain(n));
    });
});
