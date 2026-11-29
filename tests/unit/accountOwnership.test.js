const {
    sanitizeAccount,
    sanitizeIncome,
    isSingleOwnerAccount,
    isValidIncomeAccountLink,
    withValidIncomeAccountLink,
    sanitizeParsedState,
} = require('../../src/sanitizers.js');

const acct = (extra = {}) => ({ id: 10, name: 'Plan', type: 'Retirement', retirementSubtype: '401k', ...extra });

describe('isSingleOwnerAccount', () => {
    test('only Retirement accounts are single-owner', () => {
        expect(isSingleOwnerAccount({ type: 'Retirement' })).toBe(true);
        expect(isSingleOwnerAccount({ type: 'Checking' })).toBe(false);
        expect(isSingleOwnerAccount(null)).toBe(false);
    });
});

describe('sanitizeAccount owners', () => {
    test('retirement account keeps first of two owners and reports coerced', () => {
        const raw = { id: 1, name: 'Plan', type: 'Retirement', personIds: [2, 3], ownershipSplit: { 2: 0.5, 3: 0.5 } };
        const clean = sanitizeAccount(raw, 1);
        expect(clean.personIds).toEqual([2]);
        expect(clean.ownershipSplit).toBeNull();

        const warnings = [];
        const state = sanitizeParsedState({ accounts: [raw] }, warnings);
        expect(state.accounts[0].personIds).toEqual([2]);
        const w = warnings.find(x => x.recordType === 'Account' && x.field === 'personIds');
        expect(w).toMatchObject({ kind: 'coerced', from: [2, 3], to: [2] });
    });

    test('non-retirement account keeps all owners and an equal split is null', () => {
        const clean = sanitizeAccount({ id: 1, name: 'Joint', type: 'Checking', personIds: [2, 3] }, 1);
        expect(clean.personIds).toEqual([2, 3]);
        expect(clean.ownershipSplit).toBeNull();
    });

    test('non-retirement account reconciles an uneven split', () => {
        const clean = sanitizeAccount({ id: 1, name: 'Joint', type: 'Checking', personIds: [2, 3], ownershipSplit: { 2: 3, 3: 1 } }, 1);
        // fractions are clamped to 0..1, then renormalised over the owners
        expect(clean.ownershipSplit[2] + clean.ownershipSplit[3]).toBeCloseTo(1, 6);
        const uneven = sanitizeAccount({ id: 1, name: 'Joint', type: 'Checking', personIds: [2, 3], ownershipSplit: { 2: 0.6, 3: 0.2 } }, 1);
        expect(uneven.ownershipSplit[2]).toBeCloseTo(0.75, 6);
        expect(uneven.ownershipSplit[3]).toBeCloseTo(0.25, 6);
    });

    test('account personIds ignores non-integers', () => {
        const clean = sanitizeAccount({ id: 1, name: 'Joint', type: 'Checking', personIds: [2, 'x', null, {}, undefined, 4] }, 1);
        expect(clean.personIds).toEqual([2, 4]);
    });

    test('account personIds removes duplicates', () => {
        const clean = sanitizeAccount({ id: 1, name: 'Joint', type: 'Checking', personIds: [2, 2, 3, 2] }, 1);
        expect(clean.personIds).toEqual([2, 3]);
    });

    test('non-array personIds becomes an empty list', () => {
        expect(sanitizeAccount({ personIds: 'nope' }, 1).personIds).toEqual([]);
    });
});

describe('sanitizeIncome retirementAccountId', () => {
    test('keeps an integer, nulls anything else', () => {
        expect(sanitizeIncome({ retirementAccountId: 7 }, 1).retirementAccountId).toBe(7);
        expect(sanitizeIncome({ retirementAccountId: '7' }, 1).retirementAccountId).toBe(7);
        expect(sanitizeIncome({ retirementAccountId: 'abc' }, 1).retirementAccountId).toBeNull();
        expect(sanitizeIncome({}, 1).retirementAccountId).toBeNull();
    });
});

describe('isValidIncomeAccountLink', () => {
    const accounts = [
        acct({ id: 10, personIds: [1] }),
        acct({ id: 11, personIds: [] }),
        acct({ id: 12, type: 'Checking', retirementSubtype: 'Other' }),
        acct({ id: 13, retirementSubtype: 'IRA' }),
    ];

    test('no link is valid', () => {
        expect(isValidIncomeAccountLink({ personId: 1, retirementAccountId: null }, accounts)).toBe(true);
    });

    test('income link with matching owner is valid', () => {
        expect(isValidIncomeAccountLink({ personId: 1, retirementAccountId: 10 }, accounts)).toBe(true);
    });

    test('income link with a different owner is invalid', () => {
        expect(isValidIncomeAccountLink({ personId: 2, retirementAccountId: 10 }, accounts)).toBe(false);
        expect(isValidIncomeAccountLink({ personId: null, retirementAccountId: 10 }, accounts)).toBe(false);
    });

    test('unassigned account never invalidates a link', () => {
        expect(isValidIncomeAccountLink({ personId: 2, retirementAccountId: 11 }, accounts)).toBe(true);
        expect(isValidIncomeAccountLink({ personId: null, retirementAccountId: 11 }, accounts)).toBe(true);
    });

    test('income link to a non-401k account is rejected', () => {
        expect(isValidIncomeAccountLink({ personId: 1, retirementAccountId: 12 }, accounts)).toBe(false);
        expect(isValidIncomeAccountLink({ personId: 1, retirementAccountId: 13 }, accounts)).toBe(false);
    });

    test('a link to a missing account is invalid', () => {
        expect(isValidIncomeAccountLink({ personId: 1, retirementAccountId: 99 }, accounts)).toBe(false);
    });

    test('sanitizeParsedState keeps an income with an invalid link and clears the link', () => {
        const warnings = [];
        const state = sanitizeParsedState({
            accounts: [acct({ id: 10, personIds: [1] })],
            incomes: [
                { id: 1, name: 'Mine', firstPayDate: '2026-01-01', personId: 1, retirementAccountId: 10 },
                { id: 2, name: 'Theirs', firstPayDate: '2026-01-01', personId: 2, retirementAccountId: 10 },
            ],
        }, warnings);
        expect(state.incomes.map(i => i.name)).toEqual(['Mine', 'Theirs']);
        expect(state.incomes[0].retirementAccountId).toBe(10);
        expect(state.incomes[1].retirementAccountId).toBeNull();
        const links = warnings.filter(w => w.field === 'retirementAccountId');
        expect(links).toHaveLength(1);
        expect(links[0]).toMatchObject({ recordType: 'Income', recordName: 'Theirs', kind: 'coerced', from: 10, to: null });
        expect(warnings.some(w => w.kind === 'rejected')).toBe(false);
    });
});

describe('person removal on accounts', () => {
    const { removePersonFromOwned } = require('../../src/debtOwnership.js');
    test('removing the sole owner of a Retirement account leaves it unassigned and still sanitizes', () => {
        const out = removePersonFromOwned(sanitizeAccount(acct({ personIds: [5] }), 1), 5, null);
        expect(out.personIds).toEqual([]);
        expect(sanitizeAccount(out, 1).personIds).toEqual([]);
    });
    test('a replacement becomes the sole owner of a Retirement account', () => {
        const out = removePersonFromOwned(sanitizeAccount(acct({ personIds: [5] }), 1), 5, 6);
        expect(out.personIds).toEqual([6]);
        expect(out.ownershipSplit).toBeNull();
    });
    test('removing one of two owners of a joint account renormalizes to the survivor', () => {
        const joint = sanitizeAccount({ id: 2, name: 'J', type: 'Checking', personIds: [1, 2], ownershipSplit: { 1: 0.6, 2: 0.4 } }, 2);
        const out = removePersonFromOwned(joint, 1, null);
        expect(out.personIds).toEqual([2]);
        expect(out.ownershipSplit).toBeNull();
    });
});

describe('withValidIncomeAccountLink', () => {
    const accounts = [acct({ id: 10, personIds: [1] })];
    test('keeps a valid link (same object)', () => {
        const inc = { personId: 1, retirementAccountId: 10 };
        expect(withValidIncomeAccountLink(inc, accounts)).toBe(inc);
    });
    test('clears a link whose person no longer matches the owner', () => {
        const inc = { personId: 2, retirementAccountId: 10 };
        expect(withValidIncomeAccountLink(inc, accounts)).toEqual({ personId: 2, retirementAccountId: null });
        expect(inc.retirementAccountId).toBe(10);
    });
});
