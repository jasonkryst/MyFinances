// #962, #965: English strings that only lazily loaded pages use live in
// src/locales/enPages.js, off the first page. The rule is per key, both ways:
//   - a key the first page may use (see earlyKeyMatcher) stays in en.js;
//   - every other key lives in enPages.js, so a new string for a lazy page
//     goes there (this test names the keys to move).
// "May use" over-approximates on purpose: a key is early when anything that
// can run before the lazy loaders (the first-paint closure, the classic
// scripts and data-i18n markup in index.html, the server) quotes it, quotes
// its plural base, or builds keys from a quoted prefix of it
// (`t(\`category.${c}\`)`, `t('health.factor.' + name)`). A key wrongly kept
// costs bytes; a key wrongly moved would show raw on the first page.
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const SRC = path.join(ROOT, 'src');
const IMPORT_RE = /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*['"](\.[^'"]+)['"]|(?:^|\n)\s*import\s*['"](\.[^'"]+)['"]/g;

function staticClosure(entry) {
    const seen = new Set([path.resolve(SRC, entry)]);
    const queue = [...seen];
    while (queue.length) {
        const file = queue.shift();
        const source = fs.readFileSync(file, 'utf8');
        IMPORT_RE.lastIndex = 0;
        let m;
        while ((m = IMPORT_RE.exec(source))) {
            const dep = path.resolve(path.dirname(file), m[1] || m[2]);
            if (!seen.has(dep) && fs.existsSync(dep)) { seen.add(dep); queue.push(dep); }
        }
    }
    return [...seen];
}

function keysOf(file) {
    const source = fs.readFileSync(path.join(SRC, 'locales', file), 'utf8');
    return [...source.matchAll(/^\s+['"]([^'"]+)['"]\s*:/gm)].map(m => m[1]);
}

function jsFilesUnder(dir) {
    return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
        const full = path.join(dir, e.name);
        if (e.isDirectory()) return e.name === 'node_modules' ? [] : jsFilesUnder(full);
        return e.name.endsWith('.js') ? [full] : [];
    });
}

// Everything that can run, or be shown, before ensurePageStrings() resolves.
function earlySources() {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const entries = [...html.matchAll(/<script[^>]*\ssrc="src\/([^"]+\.js)"/g)].map(m => m[1]);
    const files = new Set(entries.flatMap(entry => staticClosure(entry)));
    const modules = [...files].filter(f => !f.includes(`${path.sep}locales${path.sep}`));
    const server = jsFilesUnder(path.join(ROOT, 'server', 'src'));
    return { entries, modules, text: [html, ...modules.map(f => fs.readFileSync(f, 'utf8')), ...server.map(f => fs.readFileSync(f, 'utf8'))].join('\n') };
}

const PLURAL_FORM = /\.(zero|one|two|few|many|other)$/;

function earlyKeyMatcher(text) {
    // Quoted strings, and data-i18n-attr pairs ("title:a.b,aria-label:c.d").
    const quoted = new Set();
    for (const m of text.matchAll(/(["'`])([A-Za-z][\w.-]*)\1/g)) quoted.add(m[2]);
    for (const m of text.matchAll(/data-i18n-attr="([^"]*)"/g)) {
        for (const pair of m[1].split(',')) quoted.add(pair.split(':').pop().trim());
    }
    // Quoted heads keys are built from: 'a.b.' + x, `a.b.${x}`.
    const heads = new Set();
    for (const m of text.matchAll(/(["'])([A-Za-z][\w.-]*[.\-_])\1\s*\+/g)) heads.add(m[2]);
    for (const m of text.matchAll(/`([A-Za-z][\w.-]*[.\-_])\$\{/g)) heads.add(m[1]);
    const headList = [...heads];
    return key => quoted.has(key)
        || (PLURAL_FORM.test(key) && quoted.has(key.replace(PLURAL_FORM, '')))
        || headList.some(h => key.startsWith(h));
}

const pageKeys = keysOf('enPages.js');
const firstKeys = keysOf('en.js');
const early = earlySources();
const isEarly = earlyKeyMatcher(early.text);

describe('the early-key matcher', () => {
    const matcher = earlyKeyMatcher([
        "t('health.title')", 'plural("debts.count", n)', 't(`category.${c}`)',
        "t('factor.' + name)", '<b data-i18n-attr="title:common.printTitle,aria-label:ledger.printAria">'
    ].join('\n'));

    test.each(['health.title', 'debts.count.one', 'debts.count.other', 'category.food',
        'factor.age', 'common.printTitle', 'ledger.printAria'])('counts %s as early', key => {
        expect(matcher(key)).toBe(true);
    });

    test.each(['health.titleLong', 'debts.countAll', 'categoryX.food', 'debts.count.oneMore', 'ledger.print'])(
        'does not count %s', key => {
            expect(matcher(key)).toBe(false);
        });
});

describe('page strings (enPages.js)', () => {
    test('the early sources include the app, the classic scripts and the server', () => {
        expect(early.entries).toEqual(expect.arrayContaining(['app.js', 'debtCalculator.js']));
        expect(early.modules.length).toBeGreaterThan(20);
    });

    test('hold some keys, none of them also in en.js', () => {
        expect(pageKeys.length).toBeGreaterThan(1000);
        const both = pageKeys.filter(k => firstKeys.includes(k));
        expect(both).toEqual([]);
        expect(new Set(pageKeys).size).toBe(pageKeys.length);
        expect(new Set(firstKeys).size).toBe(firstKeys.length);
    });

    test('es.js and pl.js still hold every page key', () => {
        for (const file of ['es.js', 'pl.js']) {
            const keys = new Set(keysOf(file));
            expect(pageKeys.filter(k => !keys.has(k))).toEqual([]);
        }
    });

    test('nothing the first page may use is in enPages.js', () => {
        expect(pageKeys.filter(isEarly)).toEqual([]);
    });

    test('en.js holds only keys the first page may use (move the rest to enPages.js)', () => {
        expect(firstKeys.filter(k => !isEarly(k))).toEqual([]);
    });

    test('every lazy module loader waits for the page strings', () => {
        const source = fs.readFileSync(path.join(SRC, 'lazyModules.js'), 'utf8');
        const loaders = [...source.matchAll(/return (loadOnce|loadModule)\('(\w+)'/g)].map(m => [m[2], m[1]]);
        const plain = loaders.filter(([key, fn]) => fn === 'loadOnce').map(([key]) => key);
        // Only the Chart.js script and the page stylesheet load without them.
        expect(plain.sort()).toEqual(['chart', 'pageStyles']);
        expect(loaders.length).toBeGreaterThan(10);
        expect(source).toMatch(/Promise\.all\(\[importFn\(\), ensurePageStrings\(\)\]\)/);
    });
});
