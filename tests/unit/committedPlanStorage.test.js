// #853: storing the committed plan and the month a lump sum list starts in.
process.env.TZ = 'UTC';
const { sanitizeCommittedPlan, sanitizeMonth, sanitizeParsedState } = require('../../src/sanitizers.js');
const { buildPlanSettingsPatch, PLAN_SETTINGS_FIELDS } = require('../../src/planSettingsPatch.js');
const { DEFAULT_PLAN_SETTINGS } = require('../../src/planSettingsDefaults.js');
const { runImport } = require('../../src/importCore.js');

const valid = (o = {}) => ({
    strategy: 'avalanche', monthlyPayment: 1200.5, lumpSums: [{ month: '2027-03', amount: 500 }],
    startMonth: '2027-01', committedOn: '2026-12-17', ...o
});

describe('sanitizeMonth', () => {
    test.each(['2026-01', '2026-12', '2199-12'])('keeps %s', m => expect(sanitizeMonth(m)).toBe(m));
    test.each(['2026-13', '2026-00', '2026-1', '2026-01-01', '1899-01', '2200-01', '', null, undefined, 202601, {}, ' 2026-01'])('rejects %j', m => expect(sanitizeMonth(m)).toBeNull());
});

describe('sanitizeCommittedPlan', () => {
    test('keeps a valid plan as it is', () => expect(sanitizeCommittedPlan(valid())).toEqual(valid()));
    test.each(['avalanche', 'snowball', 'priority-lowest', 'priority-highest'])('accepts %s', strategy => {
        expect(sanitizeCommittedPlan(valid({ strategy })).strategy).toBe(strategy);
    });
    test.each([
        ['unknown strategy', { strategy: 'toString' }], ['no strategy', { strategy: undefined }],
        ['zero', { monthlyPayment: 0 }], ['negative', { monthlyPayment: -5 }], ['not a number', { monthlyPayment: 'abc' }], ['infinite', { monthlyPayment: Infinity }],
        ['bad start month', { startMonth: '2026-13' }], ['no commit date', { committedOn: null }], ['bad commit date', { committedOn: '2026-02-30' }],
        ['start before the commit', { startMonth: '2026-11' }], ['start long after the commit', { startMonth: '2027-02' }]
    ])('rejects %s', (_, o) => expect(sanitizeCommittedPlan(valid(o))).toBeNull());
    test.each([null, undefined, [], 'plan', 5, true])('rejects %j', raw => expect(sanitizeCommittedPlan(raw)).toBeNull());
    test('a plan committed in December can start in January or December', () => {
        expect(sanitizeCommittedPlan(valid({ startMonth: '2026-12' }))).not.toBeNull();
    });
    test('drops unknown keys', () => {
        const raw = JSON.parse('{"__proto__":{"x":1},"evil":"<script>"}');
        expect(Object.keys(sanitizeCommittedPlan({ ...valid(), ...raw })).sort()).toEqual(['committedOn', 'lumpSums', 'monthlyPayment', 'startMonth', 'strategy']);
    });
    test('drops bad lump sums and keeps at most 600', () => {
        const lumpSums = [null, 5, { month: '2027-13', amount: 5 }, { month: '2027-02', amount: -1 }, { month: '2027-02', amount: 0 }, { month: '2026-12', amount: 9 }, { month: '2027-02', amount: 10, x: 1 }];
        expect(sanitizeCommittedPlan(valid({ lumpSums })).lumpSums).toEqual([{ month: '2027-02', amount: 10 }]);
        expect(sanitizeCommittedPlan(valid({ lumpSums: 'x' })).lumpSums).toEqual([]);
        expect(sanitizeCommittedPlan(valid({ lumpSums: Array(601).fill({ month: '2027-02', amount: 1 }) })).lumpSums).toHaveLength(600);
    });
});

describe('the whole state', () => {
    test('carries the plan, and warns when one is dropped', () => {
        expect(sanitizeParsedState({ committedPlan: valid() }).committedPlan).toEqual(valid());
        const warnings = [];
        expect(sanitizeParsedState({ committedPlan: valid({ monthlyPayment: 0 }) }, warnings).committedPlan).toBeNull();
        expect(warnings).toMatchObject([{ recordType: 'Committed Plan', kind: 'rejected' }]);
        const none = [];
        expect(sanitizeParsedState({}, none).committedPlan).toBeNull();
        expect(none).toEqual([]);
    });
    test('an older backup\'s lump sums start in the month it was made', () => {
        expect(sanitizeParsedState({ stimulusStartMonth: '2026-10', exportedAt: '2026-11-05T01:00:00Z' }).stimulusStartMonth).toBe('2026-10');
        expect(sanitizeParsedState({ exportedAt: '2026-11-05T01:00:00Z' }).stimulusStartMonth).toBe('2026-11');
        expect(sanitizeParsedState({}).stimulusStartMonth).toBeNull();
    });
});

describe('the plan-settings patch', () => {
    test('sends the plan, or null to clear it', () => {
        expect(PLAN_SETTINGS_FIELDS).toContain('committedPlan');
        expect(buildPlanSettingsPatch({ committedPlan: valid() }, ['committedPlan']).body).toEqual({ committedPlan: valid() });
        expect(buildPlanSettingsPatch({}, ['committedPlan']).body).toEqual({ committedPlan: null });
        expect(DEFAULT_PLAN_SETTINGS.committedPlan).toBeNull();
    });
    test('a lump sum list always travels with the month it starts in', () => {
        expect(buildPlanSettingsPatch({ perMonthStimulus: [5], _stimulusStartMonth: '2026-12' }, ['perMonthStimulus']).body)
            .toEqual({ perMonthStimulus: [5], stimulusStartMonth: '2026-12' });
        expect(buildPlanSettingsPatch({ _stimulusStartMonth: '2026-12' }, ['strategy']).body).not.toHaveProperty('stimulusStartMonth');
    });
});

describe('import', () => {
    const run = async (mode, data, existing) => {
        let patch = null;
        const store = new Proxy({}, { get: (_, name) => async (arg) => { if (name === 'patchPlanSettings') patch = arg; return name === 'then' ? undefined : null; } });
        await runImport({ mode, data: sanitizeParsedState(data), existing, store });
        return patch;
    };
    test('replace restores both, and clears a plan the file does not have', async () => {
        expect(await run('replace', { committedPlan: valid(), stimulusStartMonth: '2026-10', perMonthStimulus: [1] }))
            .toMatchObject({ committedPlan: valid(), stimulusStartMonth: '2026-10', perMonthStimulus: [1] });
        expect((await run('replace', {})).committedPlan).toBeNull();
    });
    test('merge keeps the current plan unless the file has one', async () => {
        const mine = valid({ monthlyPayment: 10 });
        expect((await run('merge', {}, { committedPlan: mine })).committedPlan).toEqual(mine);
        expect((await run('merge', { committedPlan: valid() }, { committedPlan: mine })).committedPlan).toEqual(valid());
        expect((await run('merge', {}, {})).committedPlan).toBeNull();
    });
});
