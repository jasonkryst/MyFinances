// #932: tags on manual transactions, recurring templates, debts and posted rows.
const {
    sanitizeTag, sanitizeTags, sanitizeManualTransaction, sanitizeRecurringTemplate, sanitizeDebt,
    sanitizePostedTransaction, sanitizeLedgerSettings, TAG_MAX_COUNT, TAG_MAX_LENGTH
} = require('../../src/sanitizers.js');
const { buildTagSources, getTransactionTags, transactionHasTag } = require('../../src/ledgerStateCore.js');
const { collectTags, tagChipsHtml } = require('../../src/tags.js');
const { LEDGER_EXPORT_COLUMN_KEYS_COPY } = require('../../src/settingsSchema.js');

describe('sanitizeTag', () => {
    test('trims, collapses inner spaces and drops the CSV separators', () => {
        expect(sanitizeTag('  Denver   trip ')).toBe('Denver trip');
        expect(sanitizeTag('tax;deductible,2026')).toBe('tax deductible 2026');
        expect(sanitizeTag('a\tb\nc')).toBe('a b c');
    });

    test('strips markup characters and caps the length', () => {
        expect(sanitizeTag('<b>"dog"</b>')).toBe('bdog/b');
        expect(sanitizeTag('x'.repeat(TAG_MAX_LENGTH + 9))).toHaveLength(TAG_MAX_LENGTH);
        expect(sanitizeTag(`${'y'.repeat(TAG_MAX_LENGTH - 1)} z`)).toBe('y'.repeat(TAG_MAX_LENGTH - 1));
    });

    test('anything but a string, or only separators, is no tag', () => {
        for (const v of [null, undefined, 5, {}, ['a'], '', '  ', ';,;']) expect(sanitizeTag(v)).toBe('');
    });
});

describe('sanitizeTags', () => {
    test('drops repeats that differ only in case, keeping the first spelling and the order', () => {
        expect(sanitizeTags(['Dog', 'tax', 'DOG', ' dog ', 'Tax'])).toEqual(['Dog', 'tax']);
    });

    test('drops empty entries and keeps at most ten', () => {
        const many = ['', ...Array.from({ length: 14 }, (_, i) => `t${i}`)];
        expect(sanitizeTags(many)).toEqual(Array.from({ length: TAG_MAX_COUNT }, (_, i) => `t${i}`));
        expect(TAG_MAX_COUNT).toBe(10);
    });

    test('a repeat does not use up one of the ten places', () => {
        const list = ['a', 'A', ...Array.from({ length: 10 }, (_, i) => `t${i}`)];
        expect(sanitizeTags(list)).toEqual(['a', ...Array.from({ length: 9 }, (_, i) => `t${i}`)]);
    });

    test('anything but an array is no tags', () => {
        expect(sanitizeTags('dog')).toEqual([]);
        expect(sanitizeTags(null)).toEqual([]);
        expect(sanitizeTags({ 0: 'dog' })).toEqual([]);
    });

    test('every tagged record type keeps its tags, and a record without them has none', () => {
        const tags = ['Trip', 'trip', 'work'];
        expect(sanitizeManualTransaction({ amount: -5, tags }, 1).tags).toEqual(['Trip', 'work']);
        expect(sanitizeRecurringTemplate({ name: 'Gym', tags }, 1).tags).toEqual(['Trip', 'work']);
        expect(sanitizeDebt({ name: 'Card', tags }, 1).tags).toEqual(['Trip', 'work']);
        expect(sanitizePostedTransaction({ amount: -5, tags }, 1).tags).toEqual(['Trip', 'work']);
        expect(sanitizeManualTransaction({ amount: -5 }, 1).tags).toEqual([]);
        expect(sanitizeDebt({ name: 'Card' }, 1).tags).toEqual([]);
    });
});

describe('the saved Ledger tag filter', () => {
    test('defaults to all and keeps a clean tag', () => {
        expect(sanitizeLedgerSettings({}).tagFilter).toBe('all');
        expect(sanitizeLedgerSettings({ tagFilter: 'all' }).tagFilter).toBe('all');
        expect(sanitizeLedgerSettings({ tagFilter: ' Denver  trip ' }).tagFilter).toBe('Denver trip');
        expect(sanitizeLedgerSettings({ tagFilter: ';;' }).tagFilter).toBe('all');
        expect(sanitizeLedgerSettings({ tagFilter: 7 }).tagFilter).toBe('all');
    });

    test('the CSV column list has Tags (the settings copy matches)', () => {
        expect(LEDGER_EXPORT_COLUMN_KEYS_COPY).toContain('tags');
    });
});

describe("a Ledger row's tags", () => {
    const app = {
        manualTransactions: [{ id: 1, tags: ['Trip'] }, { id: 2, tags: [] }, { id: 3 }],
        recurringTemplates: [{ id: 1, tags: ['Dog'] }],
        debts: [{ id: 1, tags: ['Rental'] }],
        postedTransactions: [
            { id: 50, accountId: 9, sourceType: 'recurring', sourceId: 1, occurrenceDate: '2027-01-03', tags: ['dog', 'Vet'] },
            { id: 51, accountId: 9, sourceType: 'manual', sourceId: 2, occurrenceDate: '2027-01-04', tags: ['Bank'] }
        ]
    };
    const key = (type, id, date) => `${type}|${id}|9|${date}`;

    test('the sources index only records with tags, by type', () => {
        const s = buildTagSources(app);
        expect([...s.manual.keys()]).toEqual(['1']);
        expect(s.recurring.get('1')).toEqual(['Dog']);
        expect(s.debt.get('1')).toEqual(['Rental']);
        expect(buildTagSources({})).toEqual({ manual: new Map(), recurring: new Map(), debt: new Map() });
    });

    test('a row has its source record\'s tags; a type with no tags has none', () => {
        const s = buildTagSources(app);
        expect(getTransactionTags(app, { type: 'manual', sourceId: 1, transactionId: key('manual', 1, '2027-01-02') }, s)).toEqual(['Trip']);
        expect(getTransactionTags(app, { type: 'debt', sourceId: 1, transactionId: 'x' }, s)).toEqual(['Rental']);
        expect(getTransactionTags(app, { type: 'income', sourceId: 1, transactionId: 'x' }, s)).toEqual([]);
        expect(getTransactionTags(app, { type: 'manual', sourceId: 3, transactionId: 'x' }, s)).toEqual([]);
        expect(getTransactionTags(app, null, s)).toEqual([]);
    });

    test('a posted row adds its own tags after the source\'s, without case repeats', () => {
        const s = buildTagSources(app);
        expect(getTransactionTags(app, { type: 'recurring', sourceId: 1, transactionId: key('recurring', 1, '2027-01-03') }, s))
            .toEqual(['Dog', 'Vet']);
        expect(getTransactionTags(app, { type: 'manual', sourceId: 2, transactionId: key('manual', 2, '2027-01-04') }, s))
            .toEqual(['Bank']);
    });

    test('the sources are built when not passed in', () => {
        expect(getTransactionTags(app, { type: 'manual', sourceId: 1, transactionId: 'x' })).toEqual(['Trip']);
    });

    test('a tag filter matches case-insensitively', () => {
        expect(transactionHasTag(['Denver trip'], 'denver TRIP')).toBe(true);
        expect(transactionHasTag(['Denver trip'], 'Denver')).toBe(false);
        expect(transactionHasTag([], 'x')).toBe(false);
        expect(transactionHasTag(['x'], '')).toBe(false);
        expect(transactionHasTag(undefined, 'x')).toBe(false);
    });
});

describe('tag UI helpers', () => {
    test('collectTags lists every tag once, sorted, across the tagged collections', () => {
        expect(collectTags({
            manualTransactions: [{ tags: ['trip', 'Dog'] }],
            recurringTemplates: [{ tags: ['dog'] }, {}],
            debts: [{ tags: ['Rental'] }],
            postedTransactions: [{ tags: ['bank'] }],
            incomes: [{ tags: ['ignored'] }]
        })).toEqual(['bank', 'Dog', 'Rental', 'trip']);
        expect(collectTags({})).toEqual([]);
    });

    test('chips escape the tag and render nothing for no tags', () => {
        expect(tagChipsHtml([])).toBe('');
        expect(tagChipsHtml(undefined)).toBe('');
        const html = tagChipsHtml(['a&b', 'c']);
        expect(html).toContain('>a&amp;b</span>');
        expect((html.match(/class="tag-chip"/g) || []).length).toBe(2);
    });
});
