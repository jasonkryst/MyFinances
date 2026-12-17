import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildIcs } from '../../src/calendarCore.js';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { generateIcsFromDbRows } from '../src/calendarGenerator.js';
import { loadUserState } from '../src/jobs/loadUserState.js';
import { getRecurringOccurrencesInMonth } from '../../src/recurringOccurrences.js';
import { getIncomePaydaysInMonth, dateToISO } from '../../src/utils.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

// #579 / part of #526: the webcal feed takes recurring occurrences and income
// paydays from the browser's own pure functions instead of server copies.

let server, baseUrl, cookies, userId, accountId;

before(() => {
    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    server.close();
    await pool.end();
});

function headers() {
    const csrf = cookies.match(/csrf=([^;]+)/)[1];
    return { 'Content-Type': 'application/json', Cookie: cookies, 'X-CSRF-Token': csrf };
}

async function post(path, body) {
    const res = await fetch(`${baseUrl}${path}`, { method: 'POST', headers: headers(), body: JSON.stringify(body) });
    assert.equal(res.status, 201);
    return res.json();
}

beforeEach(async () => {
    await resetDb();
    const user = await createTestUser();
    userId = user.id;
    const login = await loginTestUser(baseUrl, user.email, user.password);
    cookies = login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    accountId = (await post('/api/accounts', { name: 'Checking', type: 'Checking', startingBalance: 0, interestRate: 0 })).id;
});

async function setDetailed(value) {
    const res = await fetch(`${baseUrl}/api/settings/calendarDetailedDescriptions`, { method: 'PUT', headers: headers(), body: JSON.stringify({ value }) });
    await res.text();
    assert.equal(res.status, 200);
}

const compact = d => dateToISO(d).replace(/-/g, '');

function eventDates(ics, uidPrefix) {
    return [...ics.matchAll(new RegExp(`UID:${uidPrefix}-(\\d{8})@myfinances`, 'g'))].map(m => m[1]).sort();
}

// Every month of the feed's window (12 back, 12 ahead).
function windowMonths() {
    const now = new Date();
    const out = [];
    for (let delta = -12; delta <= 12; delta++) {
        const ref = new Date(now.getFullYear(), now.getMonth() + delta, 1);
        out.push([ref.getFullYear(), ref.getMonth()]);
    }
    return out;
}

test('the server no longer carries its own occurrence or payday engine', () => {
    const src = readFileSync(new URL('../../src/calendarCore.js', import.meta.url), 'utf8');
    assert.doesNotMatch(src, /function (getOccurrences|getPaydays|isEffectivelyPaused)\b/);
    assert.match(src, /from '\.\/recurringOccurrences\.js'/);
});

test('recurring events in the feed are exactly the shared occurrence dates', async () => {
    const today = new Date();
    const past = dateToISO(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 3));
    const future = dateToISO(new Date(today.getFullYear(), today.getMonth() + 2, 1));
    const templates = [
        { name: 'Weekly', type: 'subscription', amount: 5, frequency: 'weekly', startDate: '2025-06-04', dayOfMonth: 1, accountId },
        { name: 'Quarterly', type: 'subscription', amount: 50, frequency: 'quarterly', startDate: '2025-02-28', dayOfMonth: 31, weekendRule: 'before', accountId },
        { name: 'Resumed', type: 'subscription', amount: 9, frequency: 'monthly', dayOfMonth: 12, paused: true, pauseUntil: past, accountId },
        { name: 'Still paused', type: 'subscription', amount: 9, frequency: 'monthly', dayOfMonth: 12, paused: true, pauseUntil: future, accountId },
    ];
    const created = [];
    for (const t of templates) created.push(await post('/api/recurring-templates', t));

    const ics = await generateIcsFromDbRows(userId, null);
    for (const tmpl of created) {
        const expected = windowMonths()
            .flatMap(([y, m]) => getRecurringOccurrencesInMonth(tmpl, y, m))
            .map(compact).sort();
        assert.deepEqual(eventDates(ics, `recurring-${tmpl.id}`), expected, tmpl.name);
    }
    assert.ok(eventDates(ics, `recurring-${created[0].id}`).length > 50, 'weekly occurs in every month');
    assert.ok(eventDates(ics, `recurring-${created[2].id}`).length > 0, 'a pause that ended shows events');
    assert.deepEqual(eventDates(ics, `recurring-${created[3].id}`), [], 'an active pause shows none');
});

test('payday events in the feed are exactly the shared payday dates', async () => {
    const incomes = [
        await post('/api/incomes', { name: 'Biweekly', amount: 1000, frequency: 'biweekly', firstPayDate: '2025-01-03', accountId }),
        await post('/api/incomes', { name: 'Twice', amount: 1000, frequency: 'twice_monthly', firstPayDate: '2025-03-15', accountId }),
        await post('/api/incomes', { name: 'Monthly', amount: 1000, frequency: 'monthly', firstPayDate: '2025-01-31', accountId }),
    ];
    const ics = await generateIcsFromDbRows(userId, null);
    for (const inc of incomes) {
        const expected = windowMonths()
            .flatMap(([y, m]) => getIncomePaydaysInMonth(inc, y, m))
            .map(compact).sort();
        assert.ok(expected.length > 0);
        assert.deepEqual(eventDates(ics, `income-${inc.id}`), expected, inc.name);
    }
});

test('a 401(k) loan is one event per payday of its income with a stable UID and the installment', async () => {
    await setDetailed(false); // pins the short description (#864)
    const retAccount = await post('/api/accounts', { name: 'Work 401k', type: 'Retirement', retirementSubtype: '401k', startingBalance: 1000, interestRate: 0 });
    const income = await post('/api/incomes', { name: 'Job', amount: 2000, frequency: 'biweekly', firstPayDate: '2025-01-03', accountId });
    const debt = await post('/api/debts', {
        name: 'Work Loan', debtType: 'retirementLoan', accountBalance: 5200, originalBalance: 5200, interestRate: 0,
        retirementAccountId: retAccount.id, incomeId: income.id, loanPayments: 52, paycheckPayment: 100, debtStartDate: '2025-11-01',
    });

    const ics = await generateIcsFromDbRows(userId, null);
    // Independent expectation: walk the biweekly series from its first pay date. The loan starts
    // on 2025-11-01 and takes 52 deductions, so the first is the first payday on/after that date.
    const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
    const toCompact = d => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    const series = [];
    for (let d = new Date(2025, 0, 3); series.length < 120; d = addDays(d, 14)) {
        if (toCompact(d) >= '20251101') series.push(toCompact(d));
    }
    const termDates = series.slice(0, 52);
    const now = new Date();
    const windowStart = toCompact(new Date(now.getFullYear(), now.getMonth() - 12, 1));
    const windowEnd = toCompact(new Date(now.getFullYear(), now.getMonth() + 13, 0));
    const expected = termDates.filter(d => d >= windowStart && d <= windowEnd);
    const got = eventDates(ics, `debt-${debt.id}`);
    assert.ok(expected.length > 20, 'the window holds most of the term');
    assert.deepEqual(got, expected, 'exactly one event per payday of the term inside the window');
    const again = await generateIcsFromDbRows(userId, null);
    assert.deepEqual(eventDates(again, `debt-${debt.id}`), got, 'stable across runs');
    assert.match(ics, /SUMMARY:Debt - Work Loan/);
    assert.match(ics, /Amount Due: \$100\.00/);
});

test('a debt that pays off stops its events, and the server feed equals the browser builder (#854)', async () => {
    await setDetailed(false); // pins the short description (#864)
    const now = new Date(2026, 11, 10, 12);
    const debt = await post('/api/debts', {
        name: 'Payoff Card', accountBalance: 300, originalBalance: 300, minimumPayment: 75,
        interestRate: 12, dueDate: 15, balanceAsOf: '2026-12-10', accountId,
    });
    const server = await generateIcsFromDbRows(userId, null, now);
    const browser = buildIcs({
        now,
        accounts: [{ id: accountId, name: 'Checking' }],
        debts: [{
            id: debt.id, name: 'Payoff Card', accountBalance: 300, originalBalance: 300, minimumPayment: 75,
            interestRate: 12, dueDate: 15, balanceAsOf: '2026-12-10', accountId,
            category: debt.category, archived: false, weekendRule: debt.weekendRule,
            nextPaymentDue: debt.nextPaymentDue ?? null, promoRate: debt.promoRate ?? null,
            promoEndDate: debt.promoEndDate ?? null, deferredInterest: debt.deferredInterest ?? false,
            deferredInterestAccrued: debt.deferredInterestAccrued ?? 0, updatedAt: debt.updatedAt,
        }],
    });
    assert.deepEqual(eventDates(server, `debt-${debt.id}`).filter(d => d >= '20261201'), ['20261215', '20270115', '20270215', '20270315', '20270415']);
    assert.match(server, /Amount Due: \$5\.15/);
    assert.equal(server, browser);
});

// #864: detailed descriptions, on unless the user turned them off.
test('the feed has detailed descriptions by default', async () => {
    await post('/api/debts', { name: 'Card', accountBalance: 900, originalBalance: 1200, minimumPayment: 35, interestRate: 20, dueDate: 15, accountId, notes: 'Autopay, on' });
    const ics = (await generateIcsFromDbRows(userId, 'https://f.example')).replace(/\r\n /g, '');
    assert.match(ics, /DESCRIPTION:Minimum due: \$35\.00\\n/);
    assert.match(ics, /Paid from: Checking/);
    assert.match(ics, /Notes: Autopay\\, on/);
    assert.match(ics, /\\nView in MyFinances: https:\/\/f\.example\r\n/);
    assert.doesNotMatch(ics, /Amount Due/);
});

test('turning the setting off restores the short descriptions', async () => {
    await post('/api/debts', { name: 'Card', accountBalance: 900, minimumPayment: 35, interestRate: 20, dueDate: 15, accountId });
    await setDetailed(false);
    const ics = await generateIcsFromDbRows(userId, null);
    assert.match(ics, /Amount Due: \$35\.00/);
    assert.doesNotMatch(ics, /Minimum due/);
    await setDetailed(true);
    assert.match(await generateIcsFromDbRows(userId, null), /Minimum due: \$35\.00/);
});

test('the feed equals buildIcs over the loaded state (both feeds read the same inputs)', async () => {
    const person = await post('/api/persons', { name: 'Alex' });
    await post('/api/debts', { name: 'Card', accountBalance: 900, originalBalance: 1200, minimumPayment: 35, interestRate: 20, dueDate: 15, accountId, personIds: [person.id] });
    await post('/api/debts', { name: 'Fixed', accountBalance: 900, minimumPayment: 35, interestRate: 20, dueDate: 16, accountId, paymentMethod: 'fixed', paymentAmount: 150 });
    await post('/api/debts', { name: 'Full', accountBalance: 0, minimumPayment: 0, interestRate: 20, dueDate: 17, accountId, paymentMethod: 'statement', paymentAmount: 800 });
    await post('/api/bills', { name: 'Power', amount: 80, dueDay: 20, category: 'Utilities', accountId });
    await post('/api/incomes', { name: 'Salary', amount: 2000, frequency: 'biweekly', firstPayDate: '2026-01-02', accountId, personId: person.id, withholdingPercent: 20 });
    const now = new Date(2026, 11, 10, 12);
    const state = await loadUserState(userId);
    const expected = buildIcs({
        accounts: state.accounts, bills: state.bills, debts: state.debts, recurringTemplates: state.recurringTemplates,
        incomes: state.incomes, expenses: state.expenses, showArchived: false, appUrl: 'https://f.example', now,
        detailed: true, state,
    });
    const ics = await generateIcsFromDbRows(userId, 'https://f.example', now);
    assert.equal(ics, expected);
    const flat = ics.replace(/\r\n /g, '');
    assert.match(flat, /Owner: Alex/);
    assert.match(flat, /Planned payment: \$150\.00\\nMinimum due: \$35\.00/);
    assert.match(flat, /Planned payment: \$800\.00 \(estimate\)/);
    assert.match(flat, /Checking after this bill: /);
    assert.match(flat, /Net pay: \$1\\,600\.00\\nGross pay: \$2\\,000\.00/);
});

test('the feed follows the committed plan and equals the browser download (#853, #865)', async () => {
    const day = n => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n); };
    await post('/api/debts', { name: 'Low rate', category: 'Credit Card', debtType: 'creditCard', accountBalance: 5000, minimumPayment: 100, interestRate: 0, dueDate: 15, accountId });
    await post('/api/debts', { name: 'High rate', category: 'Credit Card', debtType: 'creditCard', accountBalance: 5000, minimumPayment: 100, interestRate: 20, dueDate: 15, accountId });
    const before = await generateIcsFromDbRows(userId, null);
    assert.doesNotMatch(before, /Planned payment|your plan/);

    const next = dateToISO(new Date(day(0).getFullYear(), day(0).getMonth() + 1, 1)).slice(0, 7);
    const committedPlan = { strategy: 'avalanche', monthlyPayment: 900, lumpSums: [], startMonth: next, committedOn: dateToISO(day(0)) };
    const res = await fetch(`${baseUrl}/api/plan-settings`, { method: 'PATCH', headers: headers(), body: JSON.stringify({ committedPlan }) });
    assert.equal(res.status, 200);
    await res.text();

    const now = new Date();
    const feed = await generateIcsFromDbRows(userId, null, now);
    const unfolded = feed.replace(/\r\n /g, '');
    assert.match(unfolded, /SUMMARY:Debt - High rate[\s\S]*?Planned payment: \$800\.00/);
    assert.match(unfolded, /Est\. payoff \(your plan\)/);
    const state = await loadUserState(userId);
    assert.equal(feed, buildIcs({ ...state, state, detailed: true, appUrl: null, now }));
});
