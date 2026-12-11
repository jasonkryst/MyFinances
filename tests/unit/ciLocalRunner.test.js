// #767 whole-branch review findings: each test pins a failure the first tests did not exercise.
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const SCRIPT = path.join(ROOT, 'tools/ci-local.sh');
const LIB = fs.readFileSync(path.join(ROOT, 'tools/ci-local/lib.sh'), 'utf8');
const { parseWorkflow, selectJobs } = require('../../tools/ci-local/parseWorkflow.cjs');
const cat = parseWorkflow(fs.readFileSync(path.join(ROOT, '.github/workflows/ci.yml'), 'utf8'));
const DEFAULT_JOBS = selectJobs(cat, {});

// Runs bash code with lib.sh sourced and the parser on the local Node.
function lib(code, env = {}) {
    return spawnSync('bash', ['-c', `REPO="$PWD"; RUN_ID=rv; RUN_DIR=$(mktemp -d); CI_LOCAL_NODE=node
        source tools/ci-local/lib.sh
        docker() { echo "docker $*"; }
        ${code}`], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, ...env } });
}

// Runs bash with positional arguments, so values are never interpolated into the script text.
function libArgs(code, ...args) {
    return spawnSync('bash', ['-c', `source tools/ci-local/lib.sh; ${code}`, '_', ...args], { cwd: ROOT, encoding: 'utf8' });
}

describe('lib.sh is not corrupted by shell quoting', () => {
    test('every `tr -d` strips an explicit carriage return (a bare quote swallows the next line)', () => {
        const bad = LIB.split('\n').filter(l => l.includes('tr -d') && !/tr -d ['"]\\r['"]/.test(l));
        expect(bad).toEqual([]);
    });

    test('lib.sh and ci-local.sh contain no stray control characters', () => {
        for (const file of ['tools/ci-local/lib.sh', 'tools/ci-local.sh']) {
            expect(/[\x00-\x08\x0b-\x1f]/.test(fs.readFileSync(path.join(ROOT, file), 'utf8'))).toBe(false);
        }
    });
});

describe('every job of a default run is one the runner can run', () => {
    const kinds = Object.fromEntries(DEFAULT_JOBS.map(j => [j, lib(`emit_job ${j}; job_kind ${j}`).stdout.trim()]));

    test('no default job is of unknown kind (build-images used to be)', () => {
        expect(Object.entries(kinds).filter(([, k]) => !k || k === 'unknown')).toEqual([]);
    });

    test('build-images is its own kind', () => {
        expect(kinds['build-images']).toBe('build-images');
    });

    test('every step condition in a default job is one eval_condition understands', () => {
        const bad = [];
        for (const j of DEFAULT_JOBS) {
            for (const s of cat.jobs[j].steps) {
                if (!s.condition) continue;
                const rc = libArgs('eval_condition "$1"; echo $?', s.condition).stdout.trim();
                if (rc === '2') bad.push(`${j}: ${s.condition}`);
            }
        }
        expect(bad).toEqual([]);
    });

    test('executed scripts hold no ${{ }} expression except github.base_ref', () => {
        const bad = [];
        for (const j of DEFAULT_JOBS) {
            for (const s of cat.jobs[j].steps) {
                if (s.kind !== 'run') continue;
                const left = (s.script.match(/\$\{\{[^}]*\}\}/g) || []).filter(e => !/github\.base_ref/.test(e));
                if (left.length) bad.push(`${j}: ${left.join(' ')}`);
            }
        }
        expect(bad).toEqual([]);
    });

    test('a job with the backup check is told apart, so its stack starts the backup service', () => {
        expect(lib('emit_job test-integration; job_needs_backup test-integration && echo yes || echo no').stdout.trim()).toBe('yes');
        expect(lib('emit_job test-features-k; job_needs_backup test-features-k && echo yes || echo no').stdout.trim()).toBe('no');
    });

    // Backup verification part A: the restore drill wipes and restores its stack's database.
    test('the restore drill job is a stack job that starts the backup service', () => {
        expect(kinds['test-backup-restore']).toBe('stack');
        expect(lib('emit_job test-backup-restore; job_needs_backup test-backup-restore && echo yes || echo no').stdout.trim()).toBe('yes');
    });

    test('the drill step runs on the host against the job stack, other steps do not', () => {
        const hostSteps = job => lib(`emit_job ${job}
            for f in "$RUN_DIR/jobs/${job}"/step-*.sh; do step_runs_on_host "$f" && echo "host: $(grep -o 'tools/[a-z-]*\\.sh' "$f")"; done; true`).stdout.trim();
        expect(hostSteps('test-backup-restore')).toBe('host: tools/backup-drill.sh');
        expect(hostSteps('test-integration')).toBe('host: tools/check-backup-service.sh');
        expect(hostSteps('test-features-k')).toBe('');
    });
});

describe('the override can never silently be empty (it protects the developer images)', () => {
    test('a run id that is not simple is refused before anything is built', () => {
        expect(libArgs('validate_run_id "$1"; echo $?', 'a b').stdout.trim()).toBe('1');
        expect(libArgs('validate_run_id "$1"; echo $?', '20261130-1-2').stdout.trim()).toBe('0');
    });

    test('gen_override fails, and leaves no override file, when generation fails', () => {
        const res = lib('RUN_ID="a b"; gen_override; echo "rc=$?"; test -s "$RUN_DIR/override.yml" && echo has-file || echo no-file');
        expect(res.stdout).toMatch(/rc=[1-9]/);
        expect(res.stdout).toContain('no-file');
    });

    test('a generated override is checked for the reset markers', () => {
        const res = lib('gen_override; echo "rc=$?"; grep -c "!reset" "$RUN_DIR/override.yml"');
        expect(res.stdout).toContain('rc=0');
        expect(Number(res.stdout.trim().split('\n').pop())).toBeGreaterThanOrEqual(4);
    });
});

describe('the stack never reads the developer .env', () => {
    test('write_stack_env writes only the run own variables into the run tree', () => {
        const res = lib('CI_LOCAL_DB_PASSWORD=pw; write_stack_env; cat "$RUN_DIR/tree/.env"');
        expect(res.stdout).toContain('POSTGRES_PASSWORD=pw');
        expect(res.stdout).toContain('JOBS_ENABLED=false');
        expect(res.stdout).toMatch(/API_RATE_LIMIT_PER_MINUTE=\d+/);
        expect(res.stdout).not.toMatch(/SMTP|GA_MEASUREMENT/);
    });

    test('compose runs from the run tree, not the repository checkout', () => {
        const res = lib('write_stack_env; : > "$RUN_DIR/override.yml"; job_compose test-unit ps');
        expect(res.stdout).toMatch(/--project-directory \S*\/tree /);
        expect(res.stdout).not.toMatch(/--project-directory \S*MyFinances /);
    });
});

describe('the migration-order step', () => {
    test('a base ref is validated before it reaches sed', () => {
        expect(libArgs('safe_base_ref "$1"; echo $?', 'main').stdout.trim()).toBe('0');
        expect(libArgs('safe_base_ref "$1"; echo $?', 'release/1.0').stdout.trim()).toBe('0');
        for (const bad of ['a&b', 'x;y', '$(id)', 'a b', '']) {
            expect(libArgs('safe_base_ref "$1"; echo $?', bad).stdout.trim()).toBe('1');
        }
    });

    test('the host-run script never fetches (it must not move the developer refs)', () => {
        const res = lib('printf "%s\\n" "git fetch --no-tags --depth=1 origin x" "sh server/scripts/check-migration-order.sh origin/x" > "$RUN_DIR/s.sh"; drop_fetch "$RUN_DIR/s.sh"; cat "$RUN_DIR/s.sh"');
        expect(res.stdout).toBe('sh server/scripts/check-migration-order.sh origin/x\n');
    });
});

describe('the tool images follow the repo Dockerfile rules (Trivy DS-0002 and DS-0026)', () => {
    const images = ['tools', 'python', 'lighthouse'];
    const dockerfile = n => fs.readFileSync(path.join(ROOT, `tools/ci-local/images/${n}.Dockerfile`), 'utf8');

    test.each(images)('%s.Dockerfile ends as a non-root user', name => {
        const users = dockerfile(name).split(/\r?\n/).filter(l => /^USER\s/i.test(l));
        expect(users.length).toBeGreaterThan(0);
        const last = users[users.length - 1].replace(/^USER\s+/i, '').trim();
        expect(last).not.toMatch(/^(root|0)(:|$)/);
    });

    test.each(images)('%s.Dockerfile declares a health check decision', name => {
        expect(dockerfile(name)).toMatch(/^HEALTHCHECK\s/im);
    });

    test('the job volume is handed to the image user, so non-root step containers can write it', () => {
        expect(LIB).toMatch(/chown -R 1000:1000 \/to/);
    });

    test('cached images are keyed by their Dockerfile, so an edited Dockerfile is rebuilt', () => {
        const hashes = LIB.match(/sha256sum "\$REPO\/tools\/ci-local\/images\/\w+\.Dockerfile"/g) || [];
        expect(hashes.length).toBeGreaterThanOrEqual(3);
    });
});

describe('a job removes its own resources when it finishes (Docker has few address pools)', () => {
    function teardown(extra = '') {
        return spawnSync('bash', ['-c', `source tools/ci-local/lib.sh
            CI_LOCAL_STATE_DIR=$(mktemp -d); RUN_DIR=$CI_LOCAL_STATE_DIR/r; RUN_ID=td; mkdir -p "$RUN_DIR/registry"
            docker() { echo "docker $*" >> "$RUN_DIR/calls"; }
            ${extra || ':'}; teardown_job test-ui-a; touch "$RUN_DIR/calls"; cat "$RUN_DIR/calls"`], { cwd: ROOT, encoding: 'utf8' });
    }

    test('the compose project, work volume, network and database container of the job are removed', () => {
        const res = teardown();
        expect(res.stdout).toContain('docker compose -p cil-td-test-ui-a down -v --remove-orphans');
        expect(res.stdout).toContain('docker volume rm ci-local-td-test-ui-a-work');
        expect(res.stdout).toContain('docker network rm cil-td-test-ui-a-net');
        expect(res.stdout).toContain('docker rm -f cil-td-test-ui-a-pg');
    });

    test('--keep leaves them for debugging', () => {
        const res = teardown('KEEP=1');
        expect(res.stdout).not.toContain('down -v');
        expect(res.stdout).not.toContain('docker volume rm');
    });

    test('it never touches another job or the shared repo volume', () => {
        const res = teardown();
        expect(res.stdout).not.toMatch(/test-ui-b|-repo\b/);
    });

    test('cleanup_run does not complain about resources a job already removed', () => {
        const res = spawnSync('bash', ['-c', `source tools/ci-local/lib.sh
            CI_LOCAL_STATE_DIR=$(mktemp -d); RUN_DIR=$CI_LOCAL_STATE_DIR/r; RUN_ID=td; mkdir -p "$RUN_DIR/registry"
            docker() { case "$*" in "volume inspect"*|"network inspect"*|"image inspect"*|"container inspect"*) return 1;; esac; echo "docker $*"; }
            register_volume gone-vol; register_network gone-net; cleanup_run`], { cwd: ROOT, encoding: 'utf8' });
        expect(res.stdout).not.toContain('docker volume rm gone-vol');
        expect(res.stderr).not.toContain('could not remove');
    });
});

describe('cleanup sweeps by label', () => {
    test('containers carrying the run label are removed even when nothing was registered', () => {
        const res = spawnSync('bash', ['-c', `source tools/ci-local/lib.sh
            CI_LOCAL_STATE_DIR=$(mktemp -d); RUN_DIR=$CI_LOCAL_STATE_DIR/r; RUN_ID=lbl; mkdir -p "$RUN_DIR/registry"
            docker() { echo "docker $*" >> "$RUN_DIR/calls"; case "$*" in "ps -aq"*) echo c-stray;; esac; }
            cleanup_run; cat "$RUN_DIR/calls"`], { cwd: ROOT, encoding: 'utf8' });
        expect(res.stdout).toContain('docker ps -aq --filter label=ci-local.run=lbl');
        expect(res.stdout).toContain('docker rm -f c-stray');
    });

    test('the label array exists for docker run / volume create / network create to use', () => {
        expect(LIB).toMatch(/LABEL=\(--label "ci-local\.run=/);
    });
});

describe('options that cannot work are not offered', () => {
    const run = args => spawnSync('bash', [SCRIPT, ...args], {
        cwd: ROOT, encoding: 'utf8',
        env: { ...process.env, CI_LOCAL_NODE: 'node', CI_LOCAL_STATE_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'cil-')) },
    });

    test('--with-mutation is gone (the mutation jobs need CI artifacts and a PR base)', () => {
        const res = run(['--with-mutation', '--dry-run']);
        expect(res.status).toBe(2);
        expect(res.stderr).toContain('unknown option: --with-mutation');
    });

    test('naming a mutation job explains that it runs in CI only', () => {
        const res = run(['--job', 'mutation-testing', '--dry-run']);
        expect(res.status).toBe(2);
        expect(res.stderr).toMatch(/CI only/);
    });
});

describe('Lighthouse reports never leave the machine', () => {
    test('the upload target is forced through the environment as well as the command line', () => {
        expect(LIB).toContain('LHCI_UPLOAD__TARGET=filesystem');
    });
});

describe('PowerShell wrapper exit codes', () => {
    test('errors exit 2 without Write-Error (which would end the script with 1 first)', () => {
        expect(fs.readFileSync(path.join(ROOT, 'tools/ci-local.ps1'), 'utf8')).not.toMatch(/Write-Error/);
    });
});
