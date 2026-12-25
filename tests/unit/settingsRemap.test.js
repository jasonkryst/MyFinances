// Unit tests for remapping account-id settings on import (issue #651).
const { remapAccountSettings, remapPersonSettings } = require('../../src/settingsRemap.js');

// Object-keyed map: keys are strings, like the idMap built in postgresImport.js.
const MAP = { 5: 105, 6: 106 };
const s = (key, value) => ({ key, value });

describe('remapAccountSettings', () => {
    test('both account settings follow their account', () => {
        const r = remapAccountSettings([s('surplusAccountId', 5), s('notifyFilterAccount', 6)], MAP);
        expect(r.settings).toEqual([s('surplusAccountId', 105), s('notifyFilterAccount', 106)]);
        expect(r.changes).toEqual([
            { key: 'surplusAccountId', from: 5, to: 105, kind: 'remapped' },
            { key: 'notifyFilterAccount', from: 6, to: 106, kind: 'remapped' },
        ]);
    });

    test('an unresolved surplusAccountId is dropped', () => {
        const r = remapAccountSettings([s('surplusAccountId', 99), s('x', 1)], MAP);
        expect(r.settings).toEqual([s('x', 1)]);
        expect(r.changes).toEqual([{ key: 'surplusAccountId', from: 99, to: null, kind: 'rejected' }]);
    });

    test('an unresolved notifyFilterAccount is dropped', () => {
        const r = remapAccountSettings([s('notifyFilterAccount', 99)], MAP);
        expect(r.settings).toEqual([]);
        expect(r.changes).toEqual([{ key: 'notifyFilterAccount', from: 99, to: null, kind: 'rejected' }]);
    });

    test('notifyFilterAccount 0 is untouched with no change recorded', () => {
        const r = remapAccountSettings([s('notifyFilterAccount', 0)], MAP);
        expect(r.settings).toEqual([s('notifyFilterAccount', 0)]);
        expect(r.changes).toEqual([]);
    });

    test('a remap onto the same id records nothing', () => {
        const r = remapAccountSettings([s('surplusAccountId', 5)], { 5: 5 });
        expect(r.settings).toEqual([s('surplusAccountId', 5)]);
        expect(r.changes).toEqual([]);
    });

    test('other keys pass through unchanged, including account-looking values', () => {
        const input = [s('theme', 'dark'), s('somethingElse', 5)];
        const r = remapAccountSettings(input, MAP);
        expect(r.settings).toEqual(input);
        expect(r.changes).toEqual([]);
    });

    test('input array and objects are not mutated', () => {
        const input = [s('surplusAccountId', 5), s('notifyFilterAccount', 99)];
        const copy = JSON.parse(JSON.stringify(input));
        const r = remapAccountSettings(input, MAP);
        expect(input).toEqual(copy);
        expect(r.settings).not.toBe(input);
        expect(r.settings[0]).not.toBe(input[0]);
    });

    test('string and number ids both resolve through a string-keyed map', () => {
        expect(remapAccountSettings([s('surplusAccountId', '5')], MAP).settings).toEqual([s('surplusAccountId', 105)]);
        expect(remapAccountSettings([s('surplusAccountId', 5)], MAP).settings).toEqual([s('surplusAccountId', 105)]);
    });

    test('empty, missing or non-array settings and a missing map', () => {
        expect(remapAccountSettings([], MAP)).toEqual({ settings: [], changes: [] });
        expect(remapAccountSettings(undefined, MAP)).toEqual({ settings: [], changes: [] });
        expect(remapAccountSettings(null, MAP)).toEqual({ settings: [], changes: [] });
        const r = remapAccountSettings([s('surplusAccountId', 5), s('notifyFilterAccount', 5)], undefined);
        expect(r.settings).toEqual([]);
        expect(r.changes.map(c => c.kind)).toEqual(['rejected', 'rejected']);
    });

    test('map lookups ignore inherited properties', () => {
        const r = remapAccountSettings([s('surplusAccountId', 'constructor')], MAP);
        expect(r.settings).toEqual([]);
        expect(r.changes[0].kind).toBe('rejected');
    });
});


// #971: the person Retirement shows ages for follows its person on import.
describe('remapPersonSettings', () => {
    const PMAP = { 7: 107 };
    test('follows its person', () => {
        const r = remapPersonSettings([s('retirementAgePersonId', 7), s('theme', 'dark')], PMAP);
        expect(r.settings).toEqual([s('retirementAgePersonId', 107), s('theme', 'dark')]);
        expect(r.changes).toEqual([{ key: 'retirementAgePersonId', from: 7, to: 107, kind: 'remapped' }]);
    });
    test('0 (automatic) stays 0 with no change', () => {
        const r = remapPersonSettings([s('retirementAgePersonId', 0)], PMAP);
        expect(r.settings).toEqual([s('retirementAgePersonId', 0)]);
        expect(r.changes).toEqual([]);
    });
    test('a person not in the import drops the setting (negative)', () => {
        for (const v of [8, '7x', 'constructor', null]) {
            const r = remapPersonSettings([s('retirementAgePersonId', v)], PMAP);
            expect(r.settings).toEqual([]);
            expect(r.changes).toEqual([{ key: 'retirementAgePersonId', from: v, to: null, kind: 'rejected' }]);
        }
        expect(remapPersonSettings([s('retirementAgePersonId', 7)], null).settings).toEqual([]);
    });
    test('never mutates its input, and ignores non-arrays', () => {
        const input = [s('retirementAgePersonId', 7)];
        remapPersonSettings(input, PMAP);
        expect(input).toEqual([s('retirementAgePersonId', 7)]);
        expect(remapPersonSettings(undefined, PMAP)).toEqual({ settings: [], changes: [] });
    });
});
