'use strict';
// Local CI runner (#767): reads .github/workflows/ci.yml into a job catalogue. The bash runner
// (tools/ci-local.sh) turns each job into container runs; this module is the only place that
// understands the workflow's shape. Anything it does not recognise is {kind:'unknown'} so the
// runner reports CANNOT RUN instead of skipping a step silently.
//
// Plain CommonJS so `node tools/ci-local/parseWorkflow.cjs` works with no build step and Jest can
// load it (like tools/mutationFloors.cjs).

const fs = require('fs');
const yaml = require('js-yaml');

// One data table maps a `uses:` value to a step kind (no scattered conditionals).
const USES_TABLE = [
    [/^actions\/checkout@/, () => ({ kind: 'checkout' })],
    [/^actions\/setup-python@/, s => ({ kind: 'setup-python', version: String(s.with && s.with['python-version']) })],
    [/^actions\/setup-node@/, s => ({ kind: 'setup-node', version: String(s.with && s.with['node-version']) })],
    [/^actions\/cache(\/save|\/restore)?@/, () => ({ kind: 'cache' })],
    [/^actions\/(upload|download)-artifact@/, () => ({ kind: 'artifact' })],
    [/^\.\/\.github\/actions\/start-stack$/, () => ({ kind: 'composite', action: 'start-stack' })],
    [/^\.\/\.github\/actions\/install-playwright$/, () => ({ kind: 'composite', action: 'install-playwright' })],
    [/^browser-actions\/setup-chrome@/, s => ({ kind: 'setup-chrome', channel: String(s.with && s.with['chrome-version'] || 'stable') })],
];

function classifyStep(step) {
    const base = {
        name: step.name || null,
        condition: step.if === undefined ? null : String(step.if),
        workingDirectory: step['working-directory'] || null,
        env: step.env || {},
    };
    if (typeof step.run === 'string') {
        return { ...base, kind: 'run', script: step.run.replace(/\n+$/, '') };
    }
    if (typeof step.uses === 'string') {
        for (const [re, make] of USES_TABLE) {
            if (re.test(step.uses)) return { ...base, ...make(step), id: step.id || null };
        }
    }
    return { ...base, kind: 'unknown', raw: step };
}

function asList(v) {
    if (v === undefined || v === null) return [];
    return Array.isArray(v) ? v.map(String) : [String(v)];
}

function parseWorkflow(text) {
    const doc = yaml.load(text);
    if (!doc || typeof doc !== 'object' || !doc.jobs || typeof doc.jobs !== 'object') {
        throw new Error('workflow has no jobs');
    }
    const jobs = {};
    for (const [name, job] of Object.entries(doc.jobs)) {
        jobs[name] = {
            name,
            needs: asList(job.needs),
            env: job.env || {},
            services: job.services || null,
            workingDirectory: (job.defaults && job.defaults.run && job.defaults.run['working-directory']) || null,
            timeoutMinutes: job['timeout-minutes'] === undefined ? null : job['timeout-minutes'],
            condition: job.if === undefined ? null : String(job.if),
            steps: (job.steps || []).map(classifyStep),
        };
    }
    return { jobs, ciCompleteNeeds: jobs['ci-complete'] ? jobs['ci-complete'].needs : [] };
}

const pytestFiles = job => {
    const out = new Set();
    for (const s of job.steps) {
        if (s.kind === 'run') (s.script.match(/tests\/[\w/]+\.py/g) || []).forEach(f => out.add(f));
    }
    return out;
};
const isFeatureShard = n => n.startsWith('test-features-');
const hasStaticGuards = job => pytestFiles(job).has('tests/features/test_ci_shard_coverage.py');

// names: exact job names or prefixes. No names: every gating job (ci-complete's needs) minus the
// mutation jobs, which run only with withMutation. quick: Jest, server tests, the static-guards
// shard and the feature shard with the fewest test files. Returned in workflow order.
function selectJobs(cat, { names, quick, withMutation } = {}) {
    const all = Object.keys(cat.jobs).filter(n => n !== 'ci-complete');
    let picked;
    if (names && names.length) {
        picked = new Set();
        for (const want of names) {
            if (cat.jobs[want]) { picked.add(want); continue; }
            all.filter(n => n.startsWith(want)).forEach(n => picked.add(n));
        }
    } else if (quick) {
        const shards = all.filter(isFeatureShard);
        const guard = shards.find(n => hasStaticGuards(cat.jobs[n]));
        // The i18n render guard is the slowest file in the suite: a quick run avoids its shards.
        const slow = n => [...pytestFiles(cat.jobs[n])].some(f => /test_i18n_render_guard\.py$/.test(f));
        const others = shards.filter(n => n !== guard && !slow(n))
            .sort((a, b) => pytestFiles(cat.jobs[a]).size - pytestFiles(cat.jobs[b]).size);
        picked = new Set(['test-unit', 'test-server', guard, others[0]].filter(n => n && cat.jobs[n]));
    } else {
        picked = new Set(cat.ciCompleteNeeds.filter(n => cat.jobs[n] && !n.startsWith('mutation')));
        if (withMutation) all.filter(n => n.startsWith('mutation')).forEach(n => picked.add(n));
    }
    return all.filter(n => picked.has(n));
}

// Writes a job's steps where bash can read them without parsing JSON: steps.tsv (one line per
// step: index, kind, name, working directory, condition, script file, extra JSON), one
// step-N.sh per `run` step, step-N.env for a step's own env, job-env.tsv, services.json, job.json.
const clean = v => String(v === null || v === undefined || v === '' ? '-' : v).replace(/[\t\r\n]+/g, ' ');
function emitJob(job, dir) {
    fs.mkdirSync(dir, { recursive: true });
    const rows = [];
    job.steps.forEach((s, i) => {
        const n = i + 1;
        let scriptFile = '-';
        if (s.kind === 'run') {
            scriptFile = `step-${n}.sh`;
            fs.writeFileSync(`${dir}/${scriptFile}`, s.script + '\n');
        }
        if (Object.keys(s.env || {}).length) {
            fs.writeFileSync(`${dir}/step-${n}.env`,
                Object.entries(s.env).map(([k, v]) => `${k}=${v}`).join('\n') + '\n');
        }
        const extra = {};
        for (const k of ['version', 'action', 'channel', 'id']) if (s[k]) extra[k] = s[k];
        if (s.kind === 'unknown') extra.uses = s.raw.uses || '';
        rows.push([n, s.kind, clean(s.name), clean(s.workingDirectory), clean(s.condition), scriptFile,
            Object.keys(extra).length ? JSON.stringify(extra) : '-'].join('\t'));
    });
    fs.writeFileSync(`${dir}/steps.tsv`, rows.join('\n') + (rows.length ? '\n' : ''));
    const envLines = Object.entries(job.env || {}).map(([k, v]) => `${k}\t${v}`);
    fs.writeFileSync(`${dir}/job-env.tsv`, envLines.join('\n') + (envLines.length ? '\n' : ''));
    fs.writeFileSync(`${dir}/services.json`, JSON.stringify(job.services || {}, null, 2) + '\n');
    fs.writeFileSync(`${dir}/job.json`, JSON.stringify({
        name: job.name, needs: job.needs, workingDirectory: job.workingDirectory, timeoutMinutes: job.timeoutMinutes,
    }, null, 2) + '\n');
}

function cliMain(argv) {
    const file = argv[0];
    const flag = argv[1];
    const cat = parseWorkflow(fs.readFileSync(file, 'utf8'));
    if (flag === '--list') {
        const out = {};
        for (const [n, j] of Object.entries(cat.jobs)) {
            out[n] = { needs: j.needs, gating: cat.ciCompleteNeeds.includes(n), files: [...pytestFiles(j)] };
        }
        return out;
    }
    if (flag === '--job-json') {
        const j = cat.jobs[argv[2]];
        if (!j) throw new Error(`unknown job ${argv[2]}`);
        return j;
    }
    if (flag === '--list-text') {
        return Object.entries(cliMain([file, '--list'])).map(([n, j]) =>
            `${n}\t${j.gating ? 'gating' : 'optional'}\t${j.files.join(' ')}`).join('\n');
    }
    if (flag === '--emit-job') {
        const j = cat.jobs[argv[2]];
        if (!j) throw new Error(`unknown job ${argv[2]}`);
        emitJob(j, argv[3]);
        return '';
    }
    if (flag === '--select' || flag === '--select-text') {
        const rest = argv.slice(2);
        const names = [];
        for (let i = 0; i < rest.length; i++) if (rest[i] === '--job') names.push(rest[++i]);
        const picked = selectJobs(cat, { names, quick: rest.includes('--quick'), withMutation: rest.includes('--with-mutation') });
        return flag === '--select-text' ? picked.join('\n') : picked;
    }
    throw new Error('usage: parseWorkflow.cjs <ci.yml> --list | --list-text | --job-json NAME | --emit-job NAME DIR | --select|--select-text [--job N]... [--quick] [--with-mutation]');
}

module.exports = { parseWorkflow, selectJobs, classifyStep, pytestFiles, emitJob, cliMain };

if (require.main === module) {
    try {
        const out = cliMain(process.argv.slice(2));
        process.stdout.write(typeof out === 'string' ? (out === '' ? '' : out + '\n') : JSON.stringify(out, null, 2) + '\n');
    } catch (err) {
        process.stderr.write(`${err.message}\n`);
        process.exit(2);
    }
}
