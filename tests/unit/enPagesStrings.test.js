// #962: English strings that only lazily loaded pages use live in
// src/locales/enPages.js, off the first page. A key may live there only when
// nothing that can run before the lazy loaders (the first-paint closure,
// index.html's data-i18n markup, the server) uses its prefix.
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

const pageKeys = keysOf('enPages.js');
const firstKeys = keysOf('en.js');
const prefixes = [...new Set(pageKeys.map(k => k.split('.')[0]))];
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

describe('page strings (enPages.js)', () => {
    test('hold some keys, none of them also in en.js', () => {
        expect(pageKeys.length).toBeGreaterThan(100);
        const both = pageKeys.filter(k => firstKeys.includes(k));
        expect(both).toEqual([]);
        expect(new Set(pageKeys).size).toBe(pageKeys.length);
    });

    test('es.js and pl.js still hold every page key', () => {
        for (const file of ['es.js', 'pl.js']) {
            const keys = new Set(keysOf(file));
            expect(pageKeys.filter(k => !keys.has(k))).toEqual([]);
        }
    });

    test('no first-paint module uses a page-string prefix', () => {
        const files = staticClosure('app.js').filter(f => !f.includes(`${path.sep}locales${path.sep}`));
        expect(files.length).toBeGreaterThan(20);
        const offenders = [];
        for (const file of files) {
            const source = fs.readFileSync(file, 'utf8');
            for (const p of prefixes) {
                if (new RegExp(`["'\`]${escape(p)}\\.`).test(source)) offenders.push(`${path.relative(SRC, file)}: ${p}.`);
            }
        }
        expect(offenders).toEqual([]);
    });

    test('index.html and the server use none of them', () => {
        const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
        const server = jsFilesUnder(path.join(ROOT, 'server', 'src')).map(f => fs.readFileSync(f, 'utf8')).join('\n');
        const inHtml = prefixes.filter(p => new RegExp(`["':,]${escape(p)}\\.`).test(html));
        const inServer = prefixes.filter(p => new RegExp(`["'\`]${escape(p)}\\.`).test(server));
        expect({ inHtml, inServer }).toEqual({ inHtml: [], inServer: [] });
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
