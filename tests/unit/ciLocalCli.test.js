// #767: the local CI runner's command line (tools/ci-local.sh). These tests run the real script
// with --dry-run and CI_LOCAL_NODE=node (the parser on the local Node instead of in a container),
// so they need bash and Node but no Docker. The Docker parts are exercised by hand (see the PR).
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const SCRIPT = path.join(ROOT, 'tools/ci-local.sh');

function run(args, extraEnv = {}) {
    const state = fs.mkdtempSync(path.join(os.tmpdir(), 'ci-local-'));
    const res = spawnSync('bash', [SCRIPT, ...args], {
        cwd: ROOT,
        encoding: 'utf8',
        env: { ...process.env, CI_LOCAL_NODE: 'node', CI_LOCAL_STATE_DIR: state, CI_LOCAL_RUN_ID: 'testrun', ...extraEnv },
    });
    return { ...res, state };
}

describe('--list', () => {
    const res = run(['--list']);

    test('prints every job with its gating flag and shard files', () => {
        expect(res.status).toBe(0);
        expect(res.stdout).toMatch(/test-unit\s+gating/);
        expect(res.stdout).toMatch(/lighthouse\s+gating/);
        expect(res.stdout).toMatch(/mutation-testing\s+optional/);
        expect(res.stdout).toContain('tests/features/test_ci_shard_coverage.py');
    });

    test('creates nothing and needs no Docker', () => {
        expect(fs.readdirSync(res.state)).toEqual([]);
    });
});

describe('argument handling', () => {
    test('an unknown job name exits 2 and names it', () => {
        const res = run(['--job', 'nope', '--dry-run']);
        expect(res.status).toBe(2);
        expect(res.stderr).toContain('unknown job: nope');
    });

    test('an unknown option exits 2', () => {
        const res = run(['--wat']);
        expect(res.status).toBe(2);
        expect(res.stderr).toContain('unknown option: --wat');
    });

    test('--job without a value exits 2', () => {
        const res = run(['--job']);
        expect(res.status).toBe(2);
        expect(res.stderr).toContain('--job needs a value');
    });

    test('--jobs must be a positive whole number', () => {
        for (const bad of ['0', '-1', 'x', '1.5']) {
            const res = run(['--jobs', bad, '--dry-run', '--job', 'test-unit']);
            expect(res.status).toBe(2);
            expect(res.stderr).toContain('--jobs needs a positive whole number');
        }
    });

    test('--help prints usage and exits 0', () => {
        const res = run(['--help']);
        expect(res.status).toBe(0);
        expect(res.stdout).toContain('Usage: tools/ci-local.sh');
    });
});

describe('--dry-run', () => {
    test('--quick selects the spec\'s four jobs and prints a summary table', () => {
        const res = run(['--quick', '--dry-run']);
        expect(res.status).toBe(0);
        for (const job of ['test-unit', 'test-server', 'test-features-k']) {
            expect(res.stdout).toMatch(new RegExp(`${job}\\s+DRY-RUN`));
        }
        expect(res.stdout).not.toMatch(/lighthouse\s+DRY-RUN/);
        expect(res.stdout).toContain('Summary');
    });

    test('a single job emits its steps under the run directory', () => {
        const res = run(['--job', 'test-unit', '--dry-run']);
        expect(res.status).toBe(0);
        const dir = path.join(res.state, 'testrun', 'jobs', 'test-unit');
        const tsv = fs.readFileSync(path.join(dir, 'steps.tsv'), 'utf8');
        expect(tsv).toContain('run\t');
        expect(tsv).toMatch(/npm ci|step-\d+\.sh/);
        const scripts = fs.readdirSync(dir).filter(f => /^step-\d+\.sh$/.test(f));
        expect(scripts.length).toBeGreaterThan(1);
        expect(fs.readFileSync(path.join(dir, scripts[scripts.length - 1]), 'utf8')).toContain('failed to exit gracefully');
    });

    test('with no selection the default is every gating job and not the mutation jobs', () => {
        const res = run(['--dry-run']);
        expect(res.status).toBe(0);
        expect(res.stdout).toMatch(/lighthouse\s+DRY-RUN/);
        expect(res.stdout).toMatch(/test-unit\s+DRY-RUN/);
        expect(res.stdout).not.toMatch(/mutation-testing\S*\s+DRY-RUN/);
    });

    test('--with-mutation adds the mutation jobs', () => {
        const res = run(['--dry-run', '--with-mutation', '--job', 'mutation']);
        expect(res.status).toBe(0);
        expect(res.stdout).toMatch(/mutation-testing-pr\s+DRY-RUN/);
    });

    test('a dry run touches no containers: cleanup has nothing to remove', () => {
        const res = run(['--job', 'test-unit', '--dry-run']);
        expect(res.stdout).toContain('cleanup: nothing to remove');
    });
});

describe('bash helpers agree with the Node ones', () => {
    const { projectName } = require('../../tools/ci-local/genOverride.cjs');
    const bashProject = (runId, job) => spawnSync('bash', ['-c',
        `source tools/ci-local/lib.sh; project_name "$1" "$2"`, '_', runId, job], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();

    test('project_name equals genOverride.projectName for ordinary and awkward inputs', () => {
        const cases = [['20261130-140614-17672', 'test-features-k'], ['Run One!', 'a b'], ['abc123', 'test-ui-a'],
            ['x'.repeat(40), 'test-features-m-with-a-long-name-that-goes-on']];
        for (const [run, job] of cases) expect(bashProject(run, job)).toBe(projectName(run, job));
    });

    test('step conditions: the supported expressions are true/false, anything else is unsupported', () => {
        const cond = c => spawnSync('bash', ['-c', `source tools/ci-local/lib.sh; eval_condition "$1"; echo $?`, '_', c],
            { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
        expect(cond('-')).toBe('0');
        expect(cond('${{ !cancelled() }}')).toBe('0');
        expect(cond('always()')).toBe('0');
        expect(cond("github.event_name == 'pull_request'")).toBe('0');
        expect(cond("github.event_name == 'push'")).toBe('1');
        expect(cond("github.ref == 'refs/heads/main'")).toBe('2');
    });
});

describe('PowerShell wrapper (tools/ci-local.ps1)', () => {
    const ps = () => fs.readFileSync(path.join(ROOT, 'tools/ci-local.ps1'), 'utf8');

    test('exists, runs the bash script with the caller arguments and returns its exit code', () => {
        const text = ps();
        expect(text).toContain('ci-local.sh');
        expect(text).toMatch(/@args|\$args/);
        expect(text).toMatch(/exit\s+\$LASTEXITCODE/);
    });

    test('finds Git Bash from the standard install locations and says how to get it when missing', () => {
        const text = ps();
        expect(text).toMatch(/ProgramFiles/);
        expect(text).toMatch(/bash\.exe/);
        expect(text).toMatch(/git-scm\.com|Git for Windows/);
    });

    test('stops MSYS from rewriting container paths', () => {
        expect(ps()).toContain('MSYS_NO_PATHCONV');
    });

    test('never builds a command from text (no Invoke-Expression / iex)', () => {
        expect(ps()).not.toMatch(/Invoke-Expression|iex/i);
    });
});

describe('scheduling', () => {
    const planLine = args => run(args).stdout.split(/\r?\n/).find(l => l.startsWith('ci-local: plan:'));

    test('Lighthouse is planned last and alone; everything else is limited to --jobs at a time', () => {
        const plan = planLine(['--dry-run']);
        expect(plan).toMatch(/\| then alone: lighthouse \| up to 2 at a time$/);
        expect(plan.split('|')[0]).not.toContain('lighthouse');
        expect(plan.split('|')[0]).toContain('test-unit');
    });

    test('--jobs N changes the limit', () => {
        const plan = planLine(['--dry-run', '--jobs', '3', '--job', 'test-unit']);
        expect(plan).toContain('up to 3 at a time');
        expect(plan).toContain('then alone: (none)');
    });

    test('--quick never plans Lighthouse', () => {
        const plan = planLine(['--dry-run', '--quick']);
        expect(plan).toContain('then alone: (none)');
    });

    test('overlapping stack jobs get different compose projects, and two runs differ too', () => {
        const proj = (run, job) => spawnSync('bash', ['-c', 'source tools/ci-local/lib.sh; project_name "$1" "$2"', '_', run, job], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();
        expect(proj('r1', 'test-features-a')).not.toBe(proj('r1', 'test-features-b'));
        expect(proj('r1', 'test-features-a')).not.toBe(proj('r2', 'test-features-a'));
    });
});

describe('job kinds', () => {
    const kind = job => spawnSync('bash', ['-c', `REPO="$PWD"; RUN_ID=k; RUN_DIR=$(mktemp -d); CI_LOCAL_NODE=node
        source tools/ci-local/lib.sh; emit_job "$1"; job_kind "$1"`, '_', job], { cwd: ROOT, encoding: 'utf8' }).stdout.trim();

    test('Playwright shards, Jest, the server suite, docker-build and Lighthouse are told apart from the steps', () => {
        expect(kind('test-features-k')).toBe('stack');
        expect(kind('test-postgres')).toBe('stack');
        expect(kind('test-unit')).toBe('node');
        expect(kind('test-server')).toBe('node');
        expect(kind('docker-build')).toBe('docker-build');
        expect(kind('lighthouse')).toBe('lighthouse');
        expect(kind('mutation-testing')).toBe('node');
    });
});

describe('cleanup', () => {
    function lib(script) {
        const res = spawnSync('bash', ['-c', `source tools/ci-local/lib.sh
            CI_LOCAL_STATE_DIR=$(mktemp -d); RUN_DIR=$CI_LOCAL_STATE_DIR/r; mkdir -p "$RUN_DIR"
            docker() { echo "docker $*"; }
            ${script}`], { cwd: ROOT, encoding: 'utf8' });
        return res;
    }

    test('removes every registered project, volume, network and image', () => {
        const res = lib(`register_project p1; register_project p2; register_volume v1; register_network n1; register_image i1; cleanup_run`);
        expect(res.stdout).toContain('docker compose -p p1 down -v');
        expect(res.stdout).toContain('docker compose -p p2 down -v');
        expect(res.stdout).toContain('docker volume rm v1');
        expect(res.stdout).toContain('docker network rm n1');
        expect(res.stdout).toContain('docker rmi i1');
    });

    test('registered containers are force-removed before their networks', () => {
        const res = lib(`register_network n1; register_container c1; cleanup_run`);
        expect(res.stdout).toContain('docker rm -f c1');
        expect(res.stdout.indexOf('docker rm -f c1')).toBeLessThan(res.stdout.indexOf('docker network rm n1'));
    });

    test('--keep leaves everything and says so', () => {
        const res = lib(`KEEP=1; register_project p1; cleanup_run`);
        expect(res.stdout).not.toContain('down -v');
        expect(res.stdout).toContain('cleanup: --keep, leaving');
    });

    test('a failing removal does not stop the rest', () => {
        const res = lib(`docker() { echo "docker $*"; case "$*" in *p1*) return 1;; esac; }
            register_project p1; register_project p2; cleanup_run`);
        expect(res.stdout).toContain('docker compose -p p2 down -v');
    });

    test('cleanup is idempotent: a second call removes nothing', () => {
        const res = lib(`register_project p1; cleanup_run; echo ---; cleanup_run`);
        const [first, second] = res.stdout.split('---');
        expect(first).toContain('down -v');
        expect(second).not.toContain('down -v');
    });
});
