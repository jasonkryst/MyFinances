// #767: the local runner retries Lighthouse once when the ONLY failing assertion is the
// performance score and it is within 0.05 of its threshold (the run-to-run noise seen in CI,
// for example 0.78 against 0.80). Anything else fails at once.
const { classifyLighthouse } = require('../../tools/ci-local/lighthouse.cjs');

const fail = (name, found, expected = '>=0.8') => `
  ✘  ${name} failure for minScore assertion
        expected: ${expected}
           found: ${found}
      all values: ${found}, ${found}, ${found}
`;
const header = 'Checking assertions against 2 URL(s), 6 total run(s)\n\n';

describe('classifyLighthouse', () => {
    test('no failing assertion is a pass', () => {
        expect(classifyLighthouse(`${header}All results processed!\n`, 0)).toBe('pass');
    });

    test('exit code 0 is a pass whatever the text says', () => {
        expect(classifyLighthouse(fail('categories.performance', '0.5'), 0)).toBe('pass');
    });

    test('a performance score just under the threshold is borderline (the CI flake: 0.78 vs 0.8)', () => {
        const out = `${header}${fail('categories.performance', '0.78')}`;
        expect(classifyLighthouse(out, 1)).toBe('borderline');
    });

    test('0.75 is the edge: within 0.05 is borderline, beyond it is a failure', () => {
        expect(classifyLighthouse(fail('categories.performance', '0.75'), 1)).toBe('borderline');
        expect(classifyLighthouse(fail('categories.performance', '0.74'), 1)).toBe('fail');
    });

    test('another failing category is a failure even next to a borderline performance score', () => {
        const out = fail('categories.performance', '0.79') + fail('categories.accessibility', '0.79');
        expect(classifyLighthouse(out, 1)).toBe('fail');
    });

    test('two borderline performance failures (both pages) are still borderline', () => {
        const out = fail('categories.performance', '0.79') + fail('categories.performance', '0.77');
        expect(classifyLighthouse(out, 1)).toBe('borderline');
    });

    test('a non-zero exit with no recognizable assertion output is a failure (a crash is not noise)', () => {
        expect(classifyLighthouse('Error: Chrome could not be launched', 1)).toBe('fail');
        expect(classifyLighthouse('', 1)).toBe('fail');
    });

    test('a failing assertion that is not a minScore (for example an audit) is a failure', () => {
        const out = '  ✘  uses-http2 failure for maxNumericValue assertion\n        expected: <=0\n           found: 3\n';
        expect(classifyLighthouse(out, 1)).toBe('fail');
    });

    test('the colon spelling of the category (categories:performance) is recognised too', () => {
        expect(classifyLighthouse(fail('categories:performance', '0.78'), 1)).toBe('borderline');
    });
});
