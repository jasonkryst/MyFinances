// Bank CSV import (#269, #814): POST /api/bank-import, the fingerprint table and
// the rule that a bank-matched posted row cannot be un-posted.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { pool } from '../src/db.js';
import { parseBankImportBody } from '../src/routes/bankImport.js';
import { resetDb, createTestUser, loginTestUser } from './helpers/testDb.js';

const KEY = 'test-bank-import-key-0123456789abcdef0123';
let server, baseUrl, cookies, accountId, otherCookies;

before(() => {
    process.env.BANK_IMPORT_KEY = KEY;
    server = createApp().listen(0);
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { delete process.env.BANK_IMPORT_KEY; server.close(); await pool.end(); });

const headersFor = c => ({ 'Content-Type': 'application/json', Cookie: c, 'X-CSRF-Token': c.match(/csrf=([^;]+)/)[1] });

async function signIn(email, password = 'correct horse battery staple') {
    const res = await loginTestUser(baseUrl, email, password);
    return res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
}
const api = (method, path, body, c = cookies) => fetch(`${baseUrl}/api${path}`, {
    method, headers: headersFor(c), body: body === undefined ? undefined : JSON.stringify(body)
});
const get = (path, c = cookies) => fetch(`${baseUrl}/api${path}`, { headers: { Cookie: c } }).then(r => r.json());

const pad = n => String(n).padStart(2, '0');
// A date in last month (always a closed, past month): the day-of-month given.
function lastMonth(day) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - 1);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(day)}`;
}
const digest = c => c.repeat(32);
const bankRow = (date, cents, c = 'a', n = 0) => ({ date, cents, digest: digest(c), n });

beforeEach(async () => {
    await resetDb();
    const user = await createTestUser();
    cookies = await signIn(user.email, user.password);
    accountId = (await (await api('POST', '/accounts', { name: 'Checking', type: 'checking' })).json()).id;
    // Rent: 1200 due on the 15th, every month.
    const bill = await api('POST', '/bills', { name: 'Rent', amount: 1200, dueDay: 15, accountId, category: 'Housing' });
    assert.equal(bill.status, 201);
});

const importRows = (rows, extra = {}, c = cookies) => api('POST', '/bank-import', { accountId, rows, ...extra }, c);
const fingerprintRows = () => pool.query('SELECT * FROM bank_import_fingerprints ORDER BY id').then(r => r.rows);

test('without a key the import is off and says how to turn it on', async () => {
    delete process.env.BANK_IMPORT_KEY;
    try {
        const res = await importRows([bankRow(lastMonth(10), -450)]);
        assert.equal(res.status, 503);
        const body = await res.json();
        assert.equal(body.error.code, 'NOT_CONFIGURED');
        assert.match(body.error.message, /BANK_IMPORT_KEY/);
        process.env.BANK_IMPORT_KEY = 'too-short';
        assert.equal((await importRows([bankRow(lastMonth(10), -450)])).status, 503);
    } finally {
        process.env.BANK_IMPORT_KEY = KEY;
    }
});

test('a dry run answers with the plan and writes nothing', async () => {
    const rows = [bankRow(lastMonth(16), -120000, 'a'), bankRow(lastMonth(10), -450, 'b')];
    const res = await importRows(rows, { dryRun: true });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.dryRun, true);
    assert.deepEqual(body.counts, { duplicate: 0, excluded: 0, matched: 1, review: 0, new: 1, dismissed: 0 });
    assert.equal(body.results[0].status, 'matched');
    assert.equal(body.results[0].occurrence.name, 'Rent');
    assert.deepEqual(body.created, { posted: 0, manual: 0, dismissed: 0 });
    assert.equal((await get('/posted-transactions')).length, 0);
    assert.equal((await get('/manual-transactions')).length, 0);
    assert.equal((await fingerprintRows()).length, 0);
});

test('an import posts the matched occurrence with bankRef and records the rest as manual transactions', async () => {
    const rows = [bankRow(lastMonth(16), -120000, 'a'), bankRow(lastMonth(10), -450, 'b')];
    const res = await importRows(rows);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.created, { posted: 1, manual: 1, dismissed: 0 });

    const posted = await get('/posted-transactions');
    assert.equal(posted.length, 1);
    assert.equal(posted[0].name, 'Rent');
    assert.equal(posted[0].amount, -1200);
    assert.equal(posted[0].postedDate, lastMonth(16));
    assert.equal(posted[0].occurrenceDate, lastMonth(15));
    assert.match(posted[0].bankRef, /^[0-9a-f]{64}$/);

    const manual = await get('/manual-transactions');
    assert.equal(manual.length, 1);
    assert.equal(manual[0].name, 'Checking bank import');
    assert.equal(manual[0].amount, -4.5);
    assert.equal(manual[0].date, lastMonth(10));
    assert.equal(manual[0].memo, '');

    const stored = await fingerprintRows();
    assert.deepEqual(stored.map(r => r.outcome).sort(), ['manual', 'posted']);
    assert.ok(stored.every(r => /^[0-9a-f]{64}$/.test(r.fingerprint)));
});

test('importing the same file again skips every row and changes nothing', async () => {
    const rows = [bankRow(lastMonth(16), -120000, 'a'), bankRow(lastMonth(10), -450, 'b')];
    await importRows(rows);
    const again = await (await importRows(rows)).json();
    assert.deepEqual(again.counts, { duplicate: 2, excluded: 0, matched: 0, review: 0, new: 0, dismissed: 0 });
    assert.deepEqual(again.created, { posted: 0, manual: 0, dismissed: 0 });
    assert.equal((await get('/posted-transactions')).length, 1);
    assert.equal((await get('/manual-transactions')).length, 1);
    assert.equal((await fingerprintRows()).length, 2);
});

test('two identical real transactions both import; a different account with the same row is not a duplicate', async () => {
    const rows = [bankRow(lastMonth(10), -450, 'b', 0), bankRow(lastMonth(10), -450, 'b', 1)];
    const first = await (await importRows(rows)).json();
    assert.equal(first.created.manual, 2);
    const other = (await (await api('POST', '/accounts', { name: 'Savings', type: 'savings' })).json()).id;
    const res = await api('POST', '/bank-import', { accountId: other, rows });
    assert.equal((await res.json()).created.manual, 2);
});

test('the database, the audit log and the response never hold description text', async () => {
    const res = await importRows([bankRow(lastMonth(10), -450, 'c')]);
    const text = JSON.stringify(await res.json());
    assert.ok(!/coffee/i.test(text));
    const audit = JSON.stringify((await pool.query('SELECT before, after FROM audit_log')).rows);
    assert.ok(audit.includes('Checking bank import'));
    assert.ok(!audit.includes(digest('c')));
    const fp = await fingerprintRows();
    assert.ok(!JSON.stringify(fp).includes(digest('c')));
    assert.deepEqual(Object.keys(fp[0]).sort(), ['account_id', 'fingerprint', 'id', 'imported_at', 'outcome', 'target_id', 'user_id']);
});

test('an unticked row and an undecided ambiguous row are not imported (negative)', async () => {
    const rows = [bankRow(lastMonth(16), -120000, 'a'), bankRow(lastMonth(17), -120000, 'b'), bankRow(lastMonth(10), -450, 'c')];
    const res = await (await importRows(rows, { excluded: [2] })).json();
    assert.deepEqual(res.counts, { duplicate: 0, excluded: 1, matched: 0, review: 2, new: 0, dismissed: 0 });
    assert.deepEqual(res.created, { posted: 0, manual: 0, dismissed: 0 });
    assert.equal((await fingerprintRows()).length, 0);
    const decided = await (await importRows(rows, { excluded: [2], decisions: { 0: 'new', 1: 'skip' } })).json();
    assert.deepEqual(decided.created, { posted: 0, manual: 1, dismissed: 0 });
});

test('a bank-matched posted row cannot be un-posted until the match is removed', async () => {
    await importRows([bankRow(lastMonth(16), -120000, 'a')]);
    const [row] = await get('/posted-transactions');
    const blocked = await api('DELETE', `/posted-transactions/${row.id}`);
    assert.equal(blocked.status, 409);
    const body = await blocked.json();
    assert.equal(body.error.code, 'IN_USE');
    assert.match(body.error.message, /bank/i);
    assert.equal((await get('/posted-transactions')).length, 1);

    const unmatch = await api('PATCH', `/posted-transactions/${row.id}`, { bankRef: null, rowVersion: row.rowVersion });
    assert.equal(unmatch.status, 200);
    assert.equal((await unmatch.json()).bankRef, null);
    assert.equal((await api('DELETE', `/posted-transactions/${row.id}`)).status, 204);
    // The fingerprint stays, so the bank row does not come back.
    const again = await (await importRows([bankRow(lastMonth(16), -120000, 'a')])).json();
    assert.equal(again.counts.duplicate, 1);
});

test('a posted row with no bank match is deleted as before', async () => {
    const created = await api('POST', '/posted-transactions', {
        accountId, sourceType: 'bill', sourceId: 7, occurrenceDate: lastMonth(1), postedDate: lastMonth(1), amount: -5, name: 'X', category: 'Other'
    });
    const { id } = await created.json();
    assert.equal((await api('DELETE', `/posted-transactions/${id}`)).status, 204);
});

test('deleting the account deletes its fingerprints', async () => {
    await importRows([bankRow(lastMonth(10), -450, 'b')]);
    assert.equal((await fingerprintRows()).length, 1);
    assert.equal((await api('DELETE', `/accounts/${accountId}`)).status, 204);
    assert.equal((await fingerprintRows()).length, 0);
});

test("another user's account is a 404 and nothing is written (negative)", async () => {
    await createTestUser('other@example.com');
    otherCookies = await signIn('other@example.com');
    const res = await importRows([bankRow(lastMonth(10), -450)], {}, otherCookies);
    assert.equal(res.status, 404);
    assert.equal((await fingerprintRows()).length, 0);
});

test('an unauthenticated request is refused', async () => {
    const anon = await fetch(`${baseUrl}/api/bank-import`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    assert.equal(anon.status, 401);
});

test('a statement spanning too many months is refused', async () => {
    const res = await importRows([bankRow('2020-01-10', -1, 'a'), bankRow(lastMonth(10), -1, 'b')]);
    assert.equal(res.status, 400);
    assert.match((await res.json()).error.message, /too many months/);
});

test('an unusable request is a 400 and nothing is written (negative)', async () => {
    const bad = [
        {},
        { accountId, rows: [] },
        { accountId, rows: 'x' },
        { accountId: 'x', rows: [bankRow(lastMonth(10), -1)] },
        { accountId, rows: [{ ...bankRow(lastMonth(10), -1), digest: 'nope' }] },
        { accountId, rows: [{ ...bankRow(lastMonth(10), -1), cents: 1.5 }] },
        { accountId, rows: [{ ...bankRow(lastMonth(10), -1), cents: 0 }] },
        { accountId, rows: [{ ...bankRow('2026-02-30', -1) }] },
        { accountId, rows: [bankRow(lastMonth(10), -1)], excluded: [5] },
        { accountId, rows: [bankRow(lastMonth(10), -1)], decisions: { 0: 'maybe' } },
        { accountId, rows: [bankRow(lastMonth(10), -1)], decisions: { 0: { link: 5 } } },
        { accountId, rows: [bankRow(lastMonth(10), -1)], decisions: { 0: { link: '' } } },
        { accountId, rows: [bankRow(lastMonth(10), -1)], decisions: { 0: { link: 'x'.repeat(201) } } },
        { accountId, rows: [bankRow(lastMonth(10), -1)], dryRun: 'yes' }
    ];
    for (const body of bad) {
        const res = await api('POST', '/bank-import', body);
        assert.equal(res.status, 400, JSON.stringify(body).slice(0, 80));
    }
    assert.equal((await fingerprintRows()).length, 0);
});

test('parseBankImportBody rebuilds rows and keeps only the known fields', () => {
    const out = parseBankImportBody({
        accountId: 3, dryRun: true, excluded: [0], decisions: { 1: 'new' },
        rows: [{ ...bankRow('2026-03-01', -5), description: 'SECRET', extra: 1 }, bankRow('2026-03-02', 7, 'b', 2)]
    });
    assert.deepEqual(out.rows, [
        { date: '2026-03-01', cents: -5, digest: digest('a'), n: 0 },
        { date: '2026-03-02', cents: 7, digest: digest('b'), n: 2 }
    ]);
    assert.equal(out.accountId, 3);
    assert.equal(out.dryRun, true);
    assert.deepEqual(out.excluded, [0]);
    assert.deepEqual(out.decisions, { 1: 'new' });
    assert.ok(!JSON.stringify(out).includes('SECRET'));
    assert.equal(parseBankImportBody({ accountId: 1, rows: new Array(5001).fill(bankRow('2026-03-01', 1)) }).error, 'at most 5000 rows per import');
});

test('an account stores a saved column mapping, cleaned, and drops anything else (#269)', async () => {
    const profile = { dateHeader: 'Date', descHeader: 'Description', amountHeader: 'Amount', dateFormat: 'mdy', invertSign: true, skipLines: 1, secret: 'x' };
    const res = await api('PATCH', `/accounts/${accountId}`, { bankImportProfile: profile });
    assert.equal(res.status, 200);
    const saved = (await get('/accounts')).find(a => a.id === accountId).bankImportProfile;
    assert.deepEqual(saved, {
        dateHeader: 'Date', descHeader: 'Description', amountHeader: 'Amount', debitHeader: '', creditHeader: '',
        dateFormat: 'mdy', invertSign: true, skipLines: 1
    });
    // A profile that cannot map a date and an amount is stored as nothing.
    await api('PATCH', `/accounts/${accountId}`, { bankImportProfile: { dateHeader: 'Date' } });
    assert.equal((await get('/accounts')).find(a => a.id === accountId).bankImportProfile, null);
});

test('an account created without a mapping has none', async () => {
    assert.equal((await get('/accounts')).find(a => a.id === accountId).bankImportProfile, null);
});

async function addParking() {
    const res = await api('POST', '/bills', { name: 'Parking', amount: 1200, dueDay: 16, accountId, category: 'Housing' });
    assert.equal(res.status, 201);
}

const heldRows = () => [bankRow(lastMonth(15), -120000, 'a')];

test('a held row can be linked to one of its candidates, which posts it with bankRef (#269)', async () => {
    await addParking();
    const preview = await (await importRows(heldRows(), { dryRun: true })).json();
    assert.equal(preview.results[0].status, 'review');
    const parking = preview.results[0].candidates.find(c => c.name === 'Parking');
    assert.ok(parking);
    const res = await importRows(heldRows(), { decisions: { 0: { link: parking.key } } });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).created, { posted: 1, manual: 0, dismissed: 0 });
    const posted = await get('/posted-transactions');
    assert.equal(posted.length, 1);
    assert.equal(posted[0].name, 'Parking');
    assert.equal(posted[0].postedDate, lastMonth(15));
    assert.match(posted[0].bankRef, /^[0-9a-f]{64}$/);
    assert.equal((await fingerprintRows())[0].outcome, 'posted');
});

test('a link to something that is not a candidate is a 400 and nothing is written (negative)', async () => {
    await addParking();
    const res = await importRows(heldRows(), { decisions: { 0: { link: 'bill|999999|1|2026-01-01' } } });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error.code, 'LINK_INVALID');
    assert.equal((await get('/posted-transactions')).length, 0);
    assert.equal((await fingerprintRows()).length, 0);
});

test('a dismissed row is stored as dismissed and never offered again (#269)', async () => {
    await addParking();
    const res = await importRows(heldRows(), { decisions: { 0: 'dismiss' } });
    assert.deepEqual((await res.json()).created, { posted: 0, manual: 0, dismissed: 1 });
    const stored = await fingerprintRows();
    assert.equal(stored.length, 1);
    assert.equal(stored[0].outcome, 'dismissed');
    assert.equal(stored[0].target_id, null);
    assert.equal((await get('/posted-transactions')).length, 0);
    assert.equal((await get('/manual-transactions')).length, 0);

    const again = await (await importRows(heldRows(), { dryRun: true })).json();
    assert.equal(again.results[0].status, 'duplicate');
    assert.equal(again.results[0].outcome, 'dismissed');
    assert.equal(again.counts.duplicate, 1);
});

test('a dry run never stores a dismissal or a link (negative)', async () => {
    await addParking();
    await importRows(heldRows(), { dryRun: true, decisions: { 0: 'dismiss' } });
    assert.equal((await fingerprintRows()).length, 0);
});
