// #526: the pure ICS helpers shared by the .ics download and the webcal feed.
const {
    icsEscape, icsFold, isoDateStr, nextDayStr, dateStrToIso, buildDesc, vevent, buildIcs, recurringTypeLabel,
} = require('../../src/calendarCore.js');

const NOW = new Date(2026, 10, 24, 12);

test('icsEscape escapes backslash, semicolon, comma and newlines', () => {
    expect(icsEscape('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
    expect(icsEscape('x\r\ny')).toBe('x\\ny');
    expect(icsEscape(undefined)).toBe('');
});

test('icsFold folds at 75 characters and leaves shorter lines alone', () => {
    expect(icsFold('a'.repeat(75))).toBe('a'.repeat(75) + '\r\n');
    const folded = icsFold('a'.repeat(160)).split('\r\n').filter(Boolean);
    expect(folded.map(l => l.length)).toEqual([75, 75, 12]);
    expect(folded[1].startsWith(' ')).toBe(true);
});

test('date helpers', () => {
    expect(isoDateStr(2026, 0, 5)).toBe('20260105');
    expect(nextDayStr('20261231')).toBe('20270101');
    expect(nextDayStr('20240228')).toBe('20240229');
    expect(dateStrToIso('20260105')).toBe('2026-01-05');
});

test('buildDesc and vevent', () => {
    expect(buildDesc(0, null, null, null)).toBe('');
    expect(buildDesc(12.5, 'Food', 'Main', 'http://x', 'Amount')).toBe('Amount: $12.50\nCategory: Food\nAccount: Main\nView in MyFinances: http://x');
    const ev = vevent('u@x', 'A, B', '20260105', '');
    expect(ev).toBe('BEGIN:VEVENT\r\nUID:u@x\r\nDTSTART;VALUE=DATE:20260105\r\nDTEND;VALUE=DATE:20260106\r\nSUMMARY:A\\, B\r\nEND:VEVENT\r\n');
});

test('recurringTypeLabel defaults to Subscription', () => {
    expect(recurringTypeLabel('income')).toBe('Income');
    expect(recurringTypeLabel('reimbursement')).toBe('Reimbursement');
    expect(recurringTypeLabel('transfer')).toBe('Transfer');
    expect(recurringTypeLabel('subscription')).toBe('Subscription');
    expect(recurringTypeLabel(undefined)).toBe('Subscription');
});

test('buildIcs: empty data is a valid empty calendar; archived templates and unshown archived debts are skipped', () => {
    const empty = buildIcs({ now: NOW });
    expect(empty.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(empty.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(empty).not.toContain('BEGIN:VEVENT');

    const data = {
        now: NOW,
        recurringTemplates: [{ id: 1, name: 'Gone', type: 'subscription', amount: 5, frequency: 'monthly', dayOfMonth: 3, archived: true }],
        debts: [{ id: 2, name: 'Old', dueDate: 10, minimumPayment: 5, archived: true }],
    };
    expect(buildIcs(data)).not.toContain('BEGIN:VEVENT');
    expect(buildIcs({ ...data, showArchived: true })).toContain('SUMMARY:Debt (Archived) - Old');
});

test('buildIcs uses a debt\'s typed next-payment date in its month', () => {
    const ics = buildIcs({ now: NOW, debts: [{ id: 9, name: 'D', dueDate: 28, nextPaymentDue: '2026-12-09', minimumPayment: 5, accountBalance: 1000 }] });
    expect(ics).toContain('UID:debt-9-20261209@myfinances');
    expect(ics).toContain('UID:debt-9-20261128@myfinances');
    expect(ics).not.toContain('UID:debt-9-20261228@myfinances');
});

// #854: a debt's events stop at payoff and the last one shows the partial payment.
describe('buildIcs debt payoff schedule', () => {
    const payoffNow = new Date(2026, 11, 10, 12);
    const payoffDebt = (o = {}) => ({
        id: 7, name: 'Card', dueDate: 15, minimumPayment: 75, accountBalance: 300,
        interestRate: 0, balanceAsOf: '2026-12-10', ...o,
    });

    test('events end at payoff', () => {
        const ics = buildIcs({ now: payoffNow, debts: [payoffDebt()] });
        for (const d of ['20261215', '20270115', '20270215', '20270315']) {
            expect(ics).toContain(`UID:debt-7-${d}@myfinances`);
        }
        expect(ics).not.toContain('UID:debt-7-20270415@myfinances');
        expect(ics).not.toContain('UID:debt-7-20271115@myfinances');
        expect(ics).toContain('UID:debt-7-20261115@myfinances');
    });

    test('the last event shows the partial payment', () => {
        const ics = buildIcs({ now: payoffNow, debts: [payoffDebt({ interestRate: 12 })] });
        const block = ics.split('BEGIN:VEVENT').find(b => b.includes('UID:debt-7-20270415@myfinances'));
        expect(block).toContain('Amount Due: $5.15');
        expect(ics).not.toContain('UID:debt-7-20270515@myfinances');
    });

    test('a statement card keeps its events with no balance or minimum', () => {
        const ics = buildIcs({ now: payoffNow, debts: [payoffDebt({ accountBalance: 0, minimumPayment: 0, paymentMethod: 'statement', paymentAmount: 800 })] });
        expect(ics).toContain('UID:debt-7-20271115@myfinances');
        expect(ics).toContain('Amount Due: $800.00');
    });

    test('a recorded statement changes one event, and a $0 one has none (#874)', () => {
        const recorded = { paymentMethod: 'statement', paymentAmount: 800, statementDay: 20, statementClosedOn: '2026-12-20' };
        const eventOn = (statementBalance, day) => buildIcs({ now: payoffNow, debts: [payoffDebt({ ...recorded, statementBalance })] })
            .split('BEGIN:VEVENT').find(b => b.includes(`UID:debt-7-${day}@myfinances`));
        expect(eventOn(812.4, '20270115')).toContain('$812.40');
        expect(eventOn(812.4, '20270215')).toContain('$800.00');
        expect(eventOn(0, '20270115')).toBeUndefined();
        expect(eventOn(0, '20270215')).toContain('$800.00');
    });

    test('a fixed debt with no minimum stops at payoff', () => {
        const ics = buildIcs({ now: payoffNow, debts: [payoffDebt({ minimumPayment: 0, paymentMethod: 'fixed', paymentAmount: 150 })] });
        expect(ics).toContain('UID:debt-7-20270115@myfinances');
        expect(ics).not.toContain('UID:debt-7-20270215@myfinances');
    });
});

describe('statement closing dates (#873)', () => {
    const card = (extra) => ({ id: 7, name: 'Visa', debtType: 'creditCard', accountBalance: 1920, creditLimit: 5000, statementDay: 31, ...extra });
    const closes = (ics) => [...ics.matchAll(/UID:statement-7-(\d{8})@myfinances/g)].map(m => m[1]);

    test('one approximate, amount-free event per month, on the last day of a short month', () => {
        const ics = buildIcs({ now: NOW, debts: [card()], appUrl: 'http://x' });
        expect(closes(ics)).toHaveLength(25);
        expect(closes(ics)).toEqual(expect.arrayContaining(['20261130', '20270228', '20261231']));
        const event = ics.split('BEGIN:VEVENT').find(b => b.includes('UID:statement-7-20261130@'));
        expect(event).toContain('SUMMARY:Statement closes (approx.) - Visa\r\n');
        expect(event.replace(/\r\n /g, '')).toContain('DESCRIPTION:Closing dates can shift by a day or so.\\nView in MyFinances: http://x');
        expect(event).not.toContain('$');
    });

    test('none without a day, for a loan type that has no statement, or for a hidden archived card', () => {
        for (const extra of [{ statementDay: null }, { debtType: 'fixedAmount' }, { debtType: 'retirementLoan' }, { archived: true }]) {
            expect(closes(buildIcs({ now: NOW, debts: [card(extra)] }))).toEqual([]);
        }
        const shown = buildIcs({ now: NOW, showArchived: true, debts: [card({ archived: true })] });
        expect(shown).toContain('SUMMARY:Statement closes (approx.) - Visa (Archived)');
    });
});

// #864: detailed descriptions behind `detailed`; off is byte-identical to before.
describe('buildIcs detailed descriptions', () => {
    const { readFileSync } = require('fs');
    const path = require('path');
    const { STATE, icsData } = require('./fixtures/calendarFixture.js');
    const GOLDEN = path.join(__dirname, 'fixtures', 'calendar-short.ics');
    const unfold = s => s.replace(/\r\n /g, '');
    const block = (ics, uid) => unfold(ics).split('BEGIN:VEVENT').find(b => b.includes(`UID:${uid}@myfinances`));

    test('detailed:false (and the default) is byte-identical to before', () => {
        const golden = readFileSync(GOLDEN, 'utf8');
        expect(buildIcs(icsData({ detailed: false, state: STATE }))).toBe(golden);
        expect(buildIcs(icsData())).toBe(golden);
    });

    test('detailed:true gives each type its own lines and keeps the link last', () => {
        const ics = buildIcs(icsData({ detailed: true, state: STATE }));
        expect(block(ics, 'debt-21-20261212')).toMatch(/DESCRIPTION:Minimum due: \$35\.00\\nBalance today: \$(?:\d|\\,)+\.\d\d\\n/);
        expect(block(ics, 'debt-21-20261212')).toContain('Owners: Alex 70% / Sam 30%');
        expect(block(ics, 'debt-21-20261212')).toContain('Notes: Autopay on\\, 2nd card');
        expect(block(ics, 'bill-11-20261215')).toContain('DESCRIPTION:Amount due: $80.00\\nDue: day 15 of each month\\nPaid from: Checking\\; main\\, joint');
        expect(block(ics, 'bill-11-20261215')).toMatch(/Checking\\; main\\, joint after this bill: \$(?:\d|\\,)+\.\d\d/); // RFC 5545 escapes the thousands comma
        expect(block(ics, 'recurring-41-20261205')).toContain('Changes to: $18.00 from 2027-01-01');
        expect(block(ics, 'recurring-42-20261220')).toContain('From: Checking\\; main\\, joint\\nTo: Savings');
        expect(block(ics, 'expense-51-20261210')).toContain('Budget: $250.00\\nDate: 2026-12-10');
        const payday = unfold(ics).split('BEGIN:VEVENT').find(b => /UID:income-31-202612\d\d@/.test(b));
        expect(payday).toContain('Net pay: $1\\,600.00\\nGross pay: $2\\,000.00');
        const loan = unfold(ics).split('BEGIN:VEVENT').find(b => /UID:debt-22-202612\d\d@/.test(b));
        expect(loan).toContain('Payment: $100.00');
        expect(loan).toContain('Deducted from: Salary');
        for (const b of unfold(ics).split('BEGIN:VEVENT').slice(1)) {
            expect(b).toMatch(/\\nView in MyFinances: https:\/\/finances\.example\r\nEND:VEVENT/);
        }
        expect(ics).not.toMatch(/undefined|NaN|null/);
    });

    test('detailed:true without a state still builds (no balances after)', () => {
        const ics = buildIcs(icsData({ detailed: true }));
        expect(ics).toContain('Minimum due: $35.00');
        expect(ics).not.toContain('after this bill');
        expect(ics).not.toMatch(/undefined|NaN/);
    });

    test('UIDs, titles and dates do not change with detail', () => {
        const pick = s => s.split('\r\n').filter(l => /^(UID|SUMMARY|DTSTART|DTEND):?/.test(l) || l.startsWith('DTSTART') || l.startsWith('DTEND')).join('\n');
        expect(pick(buildIcs(icsData({ detailed: true, state: STATE })))).toBe(pick(buildIcs(icsData())));
    });

    test('icsFold never splits a surrogate pair', () => {
        for (let pad = 0; pad < 4; pad++) {
            const folded = icsFold('DESCRIPTION:' + 'a'.repeat(60 + pad) + '😀'.repeat(40));
            for (const part of folded.split('\r\n')) {
                expect(part).not.toMatch(/[\uD800-\uDBFF]$/);
                expect(part).not.toMatch(/^ ?[\uDC00-\uDFFF]/);
            }
            expect(folded.replace(/\r\n /g, '').replace(/\r\n$/, '')).toBe('DESCRIPTION:' + 'a'.repeat(60 + pad) + '😀'.repeat(40));
        }
    });
});
