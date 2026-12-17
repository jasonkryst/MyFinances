// Minifies the frontend for the published image (#881): every src/**/*.js and the
// app's stylesheets, in place. Only the Dockerfile's build stage runs this; the
// source stays plain ES modules, one file each, so imports, the service worker's
// list and debugging against the repository work the same.
// Usage: node minify.mjs <dir> (a copy, never the checkout).
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { transformSync } from 'esbuild';

const root = process.argv[2];
if (!root) throw new Error('usage: minify.mjs <dir>');

const files = [
    ...readdirSync(join(root, 'src'), { recursive: true }).filter(f => f.endsWith('.js')).map(f => join('src', f)),
    'styles.css', 'styles-pages.css', 'styles-csp-classes.css', 'guide.css'
];
let before = 0;
let after = 0;
for (const file of files) {
    const source = readFileSync(join(root, file), 'utf8');
    // A syntax error throws and fails the image build.
    const { code } = transformSync(source, {
        loader: file.endsWith('.css') ? 'css' : 'js', sourcefile: file,
        minify: true, legalComments: 'none', charset: 'utf8'
    });
    writeFileSync(join(root, file), code);
    before += source.length;
    after += code.length;
}
console.log(`minified ${files.length} files: ${Math.round(before / 1024)} KB -> ${Math.round(after / 1024)} KB`);
