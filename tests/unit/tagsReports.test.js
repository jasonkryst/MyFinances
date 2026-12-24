// #932 part 2: the tag rename rule, Spending by tag and the tag manager's counts.
import { renameTagInList, sanitizeManualTransaction, sanitizeRecurringTemplate } from '../../src/sanitizers.js';
import { computeSpendingByTagRange, spendingByTag } from '../../src/spending.js';
import { getLedgerTransactionsForMonth } from '../../src/ledgerTransactions.js';
import { getTransactionTags, transactionHasTag, buildTagSources } from '../../src/ledgerStateCore.js';
import { countTagUse } from '../../src/tagManager.js';

describe('renameTagInList', () => {
    test('renames every spelling and keeps the order', () => {
        expect(renameTagInList(['dog', 'Vet'], 'DOG', 'Pets')).toEqual(['Pets', 'Vet']);
    });

    test('merging into a tag already on the record leaves one tag, in the new spelling', () => {
        expect(renameTagInList(['pets', 'dog'], 'dog', 'Pets')).toEqual(['Pets']);
        expect(renameTagInList(['Trip', 'work', 'travel'], 'travel', 'TRIP')).toEqual(['TRIP', 'work']);
    });

    test('a change of case alone is a rename', () => {
        expect(renameTagInList(['dog'], 'dog', 'Dog')).toEqual(['Dog']);
    });

    test('names are cleaned the way tags are', () => {
        expect(renameTagInList(['tax'], ' tax ', '  tax   deductible ')).toEqual(['tax deductible']);
    });

    test('null when the record does not hold the tag, or a name is empty', () => {
        expect(renameTagInList(['a'], 'b', 'c')).toBeNull();
        expect(renameTagInList(['a'], 'a', ';;')).toBeNull();
        expect(renameTagInList(['a'], '', 'b')).toBeNull();
        expect(renameTagInList(null, 'a', 'b')).toBeNull();
        expect(renameTagInList([], 'a', 'b')).toBeNull();
    });
});

function baseApp(extra = {}) {
    return {
        accounts: [{ id: 1, name: 'Checking', type: 'Checking', startingBalance: 1000 }],
        incomes: [], bonuses: [], debts: [], bills: [], expenses: [], transfers: [],
        recurringTemplates: [], emergencyFunds: [], sinkingFunds: [], reconciliations: [],
        manualTransactions: [], postedTransactions: [], ledgerAmountOverrides: {}, ledgerClearedTransactions: {},
        settings: {}, budgetCategories: {},
        ...extra
    };
}

const manual = (id, fields) => sanitizeManualTransaction({ id, accountId: 1, date: '2026-06-10', name: `M${id}`, category: 'Travel', ...fields }, id);

describe('Spending by tag', () => {
    const app = baseApp({
        manualTransactions: [
            manual(1, { amount: -400, tags: ['Denver trip', 'work'] }),
            manual(2, { amount: -100, tags: ['denver TRIP'], splits: [{ category: 'Lodging', amount: -70 }, { category: 'Dining', amount: -30 }] }),
            manual(3, { amount: -50 }),
            manual(4, { amount: 900, category: 'Salary', tags: ['work'] }), // income: never spending
            manual(5, { amount: -20, date: '2026-05-04', tags: ['Denver trip'] })
        ],
        recurringTemplates: [sanitizeRecurringTemplate({
            id: 9, name: 'Vet plan', type: 'subscription', category: 'Pets', amount: 30, frequency: 'monthly',
            dayOfMonth: 16, startDate: '2026-01-16', accountId: 1, tags: ['Dog']
        }, 9)]
    });

    test('a row counts toward each of its tags; a split counts once, whole; income never', () => {
        const { tags, untagged } = computeSpendingByTagRange(app, 2026, 5, 1);
        expect(tags).toEqual([
            { tag: 'Denver trip', total: 500, count: 2 },
            { tag: 'work', total: 400, count: 1 },
            { tag: 'Dog', total: 30, count: 1 }
        ]);
        expect(untagged).toBe(50);
    });

    test('a range adds the months', () => {
        const { tags } = computeSpendingByTagRange(app, 2026, 5, 2);
        expect(tags.find(x => x.tag === 'Denver trip')).toEqual({ tag: 'Denver trip', total: 520, count: 3 });
        expect(tags.find(x => x.tag === 'Dog')).toEqual({ tag: 'Dog', total: 60, count: 2 });
    });

    test('each total equals the Ledger rows the same tag filter shows', () => {
        const rows = getLedgerTransactionsForMonth(app, 2026, 5);
        const sources = buildTagSources(app);
        for (const { tag, total } of computeSpendingByTagRange(app, 2026, 5, 1).tags) {
            const ledgerSpend = rows
                .filter(tx => transactionHasTag(getTransactionTags(app, tx, sources), tag) && tx.amount < 0 && !tx.isTransferLeg)
                .reduce((sum, tx) => sum + Math.abs(tx.amount), 0);
            expect(ledgerSpend).toBe(total);
        }
    });

    test('no rows, no tags', () => {
        expect(spendingByTag(baseApp(), [[], []])).toEqual({ tags: [], untagged: 0 });
        expect(spendingByTag(baseApp(), [undefined])).toEqual({ tags: [], untagged: 0 });
    });
});

describe("the tag manager's counts", () => {
    test('a record counts once per tag, case aside, across every tagged collection', () => {
        const counts = countTagUse({
            manualTransactions: [{ tags: ['Trip', 'trip'] }, { tags: ['Trip'] }, {}],
            recurringTemplates: [{ tags: ['Dog'] }],
            debts: [{ tags: ['dog', 'Rental'] }],
            postedTransactions: [{ tags: ['TRIP'] }],
            incomes: [{ tags: ['ignored'] }]
        });
        expect(Object.fromEntries(counts)).toEqual({ trip: 3, dog: 2, rental: 1 });
    });
});
