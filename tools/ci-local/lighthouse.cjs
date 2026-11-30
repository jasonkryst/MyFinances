'use strict';
// Local CI runner (#767): decides what to do with a failed `lhci autorun`. The Lighthouse
// performance score moves a few hundredths between runs (CI itself saw 0.78 against a 0.80
// threshold and passed on a rerun), so a run whose ONLY failures are performance scores within
// BORDERLINE_MARGIN of the threshold is "borderline": the runner retries once and, if the retry
// passes, reports PASS (BORDERLINE). Any other failure, or a crash, is a plain failure.

const BORDERLINE_MARGIN = 0.05;

// Returns 'pass' | 'borderline' | 'fail' for lhci's output text and exit code.
function classifyLighthouse(output, exitCode) {
    if (exitCode === 0) return 'pass';
    const blocks = [...String(output).matchAll(/✘\s+(\S+)\s+failure for (\S+) assertion([\s\S]*?)(?=\n\s*✘|\n\s*\n|$)/g)];
    if (blocks.length === 0) return 'fail';
    for (const [, name, kind, body] of blocks) {
        if (!/^categories[.:]performance$/.test(name) || kind !== 'minScore') return 'fail';
        const expected = body.match(/expected:\s*>=\s*([0-9.]+)/);
        const found = body.match(/found:\s*([0-9.]+)/);
        if (!expected || !found) return 'fail';
        // Round to cents before comparing: 0.8 - 0.75 is 0.05000000000000004 in floating point.
        const gap = Math.round((Number(expected[1]) - Number(found[1])) * 100) / 100;
        if (gap > BORDERLINE_MARGIN) return 'fail';
    }
    return 'borderline';
}

module.exports = { classifyLighthouse, BORDERLINE_MARGIN };

// Read by tools/ci-local/lib.sh: classify <exit code> < lhci-output  ->  pass|borderline|fail
if (require.main === module) {
    const chunks = [];
    process.stdin.on('data', c => chunks.push(c));
    process.stdin.on('end', () => {
        process.stdout.write(classifyLighthouse(Buffer.concat(chunks).toString('utf8'), Number(process.argv[2])) + '\n');
    });
}
