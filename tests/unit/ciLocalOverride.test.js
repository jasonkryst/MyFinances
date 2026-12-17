// #767: the compose override the local CI runner generates per run. It must give every container
// a run-scoped name (the repo's compose files pin container_name, which would collide with the
// developer's own stack), retag the images per run, and publish no host ports.
const yaml = require('js-yaml');
const { genOverride, imageTags, projectName } = require('../../tools/ci-local/genOverride.cjs');

// Compose understands !reset; js-yaml needs to be told so the override can be parsed here.
const reset = (kind) => new yaml.Type('!reset', { kind, construct: v => ({ __reset: v === undefined ? null : v }) });
const SCHEMA = yaml.DEFAULT_SCHEMA.extend([reset('scalar'), reset('sequence')]);
const load = text => yaml.load(text, { schema: SCHEMA });

describe('genOverride', () => {
    const doc = load(genOverride({ runId: 'abc123' }));

    test('every service of docker-compose.yml has its container_name reset', () => {
        for (const svc of ['myfinances', 'postgres', 'server', 'pre-update-backup', 'backup']) {
            expect(doc.services[svc].container_name).toEqual({ __reset: 'null' });
        }
    });

    test('the nginx service publishes no host port (the stack is reached on the run network)', () => {
        expect(doc.services.myfinances.ports).toEqual({ __reset: [] });
    });

    test('the built images are retagged per run so the developer\'s own images are never overwritten', () => {
        expect(doc.services.myfinances.image).toBe('ci-local-abc123-web');
        expect(doc.services.server.image).toBe('ci-local-abc123-server');
        expect(doc.services.backup.image).toBe('ci-local-abc123-backup');
        expect(doc.services['pre-update-backup'].image).toBe('ci-local-abc123-backup');
        expect(imageTags('abc123')).toEqual({
            web: 'ci-local-abc123-web', server: 'ci-local-abc123-server', backup: 'ci-local-abc123-backup',
        });
    });

    test('no host port mapping or fixed container name appears anywhere in the text', () => {
        const text = genOverride({ runId: 'abc123' });
        expect(text).not.toMatch(/\d{2,5}:\d{2,5}/);
        const names = text.split('\n').filter(l => l.includes('container_name:')).map(l => l.trim());
        expect(names.length).toBe(5);
        names.forEach(l => expect(l).toBe('container_name: !reset null'));
    });

    test('two runs get disjoint image tags and project names', () => {
        const a = imageTags('run-a'), b = imageTags('run-b');
        expect(a.web).not.toBe(b.web);
        expect(a.server).not.toBe(b.server);
        expect(a.backup).not.toBe(b.backup);
        expect(projectName('run-a', 'test-features-k')).not.toBe(projectName('run-b', 'test-features-k'));
        expect(projectName('run-a', 'test-features-k')).not.toBe(projectName('run-a', 'test-features-m'));
    });

    test('a project name is a valid compose project name (lower case letters, digits, dashes, underscores)', () => {
        expect(projectName('20261130-140614-17672', 'test-features-K')).toMatch(/^[a-z0-9][a-z0-9_-]*$/);
        expect(projectName('Run One!', 'a b')).toMatch(/^[a-z0-9][a-z0-9_-]*$/);
    });

    test('a run id that is not simple is rejected, not interpolated into the file', () => {
        expect(() => genOverride({ runId: 'x\ny: z' })).toThrow(/run id/);
        expect(() => genOverride({ runId: '' })).toThrow(/run id/);
        expect(() => genOverride({ runId: 'a b' })).toThrow(/run id/);
    });
});

describe('genOverride with mailpit', () => {
    const doc = load(genOverride({ runId: 'abc123', withMailpit: true }));

    test('the mailpit service is run-scoped and publishes nothing', () => {
        expect(doc.services.mailpit.container_name).toEqual({ __reset: 'null' });
        expect(doc.services.mailpit.ports).toEqual({ __reset: [] });
    });

    test('the plain override has no mailpit service', () => {
        expect(load(genOverride({ runId: 'abc123' })).services.mailpit).toBeUndefined();
    });
});
