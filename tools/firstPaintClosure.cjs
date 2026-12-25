// The first page's JavaScript (#713, #965): src/app.js and every module it
// imports statically, measured the same way on every checkout. Sizes count
// bytes with LF line endings, so a Windows checkout (CRLF) and CI agree.
//
// Used by tests/unit/firstPaintModules.test.js (the budget) and by CI, which
// runs `node tools/firstPaintClosure.cjs` and appends its Markdown to the job
// summary so growth shows on every PR.
const fs = require('fs');
const path = require('path');

const SRC = path.resolve(__dirname, '..', 'src');
const IMPORT_RE = /(?:^|\n)\s*(?:import|export)\s[^;]*?from\s*['"](\.[^'"]+)['"]|(?:^|\n)\s*import\s*['"](\.[^'"]+)['"]/g;

// Module paths relative to src/, with forward slashes, in discovery order.
function staticClosure(entry, root = SRC) {
    const seen = new Set([path.resolve(root, entry)]);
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
    return [...seen].map(f => path.relative(root, f).split(path.sep).join('/'));
}

function lfBytes(file) {
    return Buffer.byteLength(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'), 'utf8');
}

// { modules: [{ name, bytes }] largest first, totalBytes }
function measure(entry = 'app.js', root = SRC) {
    const modules = staticClosure(entry, root)
        .map(name => ({ name, bytes: lfBytes(path.join(root, name)) }))
        .sort((a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name));
    return { modules, totalBytes: modules.reduce((n, m) => n + m.bytes, 0) };
}

const kb = bytes => (bytes / 1024).toFixed(1);

function summaryMarkdown({ modules, totalBytes }, { maxModules, maxKb }, top = 10) {
    const lines = [
        '### First-page JavaScript (#965)',
        '',
        `**${kb(totalBytes)} KB** in **${modules.length} modules** (budget ${maxKb} KB, ${maxModules} modules; `
            + `${kb(maxKb * 1024 - totalBytes)} KB to spare). Source bytes with LF line endings; the image serves them minified.`,
        '',
        '| Module | KB |',
        '| --- | ---: |',
        ...modules.slice(0, top).map(m => `| \`${m.name}\` | ${kb(m.bytes)} |`),
    ];
    const rest = modules.slice(top);
    if (rest.length) lines.push(`| ${rest.length} more | ${kb(rest.reduce((n, m) => n + m.bytes, 0))} |`);
    return lines.join('\n') + '\n';
}

// The budget lives in the test; read it from there so the summary never drifts.
function budget() {
    const test = fs.readFileSync(path.resolve(__dirname, '..', 'tests', 'unit', 'firstPaintModules.test.js'), 'utf8');
    const num = name => Number((test.match(new RegExp(`const ${name} = (\\d+);`)) || [])[1]);
    return { maxModules: num('MAX_MODULES'), maxKb: num('MAX_RAW_KB') };
}

module.exports = { staticClosure, lfBytes, measure, summaryMarkdown, budget, SRC };

if (require.main === module) {
    process.stdout.write(summaryMarkdown(measure(), budget()));
}
