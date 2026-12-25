// The import algorithm (#529), shared by the browser tests and the server's
// POST /api/import. It decides what to create, in which order, and how every
// foreign key, Ledger key and account-id setting is remapped; the `store`
// argument is the only thing that touches storage. The server passes a store
// backed by one database transaction, the Jest tests an in-memory fake.
//
// Pure: it may import only other pure modules. The server imports this file by
// relative path, so it must never import ui.js, postgresSync.js, storage.js,
// settings.js or any DOM/network module.
//
// store (every call is awaited one at a time):
//   deleteAll()                          replace only: wipe the user's data
//   create(field, record, index)         accounts, persons, a CRUD_RESOURCES field or
//                                        balanceHistory; returns the stored row (has .id)
//   putKeyed(kind, key, value)           kind: ledgerOverride | ledgerCleared |
//                                        netWorthSnapshot | setting
//   addMilestone(milestone)
//   patchPlanSettings(patch)
// `index` is the record's position in the incoming array, for error messages.
// A store reports a record it rejects by throwing; runImport lets that
// propagate, so there is never a partial "success".

import { sanitizeFiniteNumber, normalizeText, dateToISO } from './utils.js';
import { remapHistoryOwners, excludeExistingHistory } from './balanceHistoryCore.js';
import { planMerge } from './mergeDedupe.js';
import { remapLedgerEntries, remapLedgerKey, ledgerKeyDropWarning, moveSlippedDebtDates } from './ledgerKeyRemap.js';
import { isAllowedSetting } from './settingsSchema.js';
import { remapAccountSettings, remapPersonSettings } from './settingsRemap.js';
import { remapDebtPersonRefs, remapAccountPersonRefs, remapIncomePersonRef, isValidIncomeAccountLink, isValidRetirementLoan, asPlainDebt, withLoanOwner } from './sanitizers.js';
import { remapPlanHistoryDebtIds } from './planHistoryCompare.js';

// The CRUD collections that carry account / person foreign keys, in the order
// they are created. `path` is the REST collection (kept for the lists that
// cross-check it). Accounts, persons and balance history are handled by their
// own steps. A new CRUD resource needs an entry here.
export const CRUD_RESOURCES = [
    // Incomes precede debts: a 401(k) loan's incomeId needs the income's new id.
    { field: 'incomes',            path: '/api/incomes' },
    { field: 'debts',              path: '/api/debts' },
    // After debts: an asset's linkedDebtIds need the debts' new ids (#936).
    { field: 'assets',             path: '/api/assets' },
    { field: 'bonuses',            path: '/api/bonuses' },
    { field: 'bills',              path: '/api/bills' },
    { field: 'expenses',           path: '/api/expenses' },
    { field: 'recurringTemplates', path: '/api/recurring-templates' },
    { field: 'emergencyFunds',     path: '/api/emergency-funds' },
    { field: 'sinkingFunds',       path: '/api/sinking-funds' },
    { field: 'reconciliations',    path: '/api/reconciliations' },
    { field: 'planHistory',        path: '/api/plan-history' },
    { field: 'retirementSnapshots', path: '/api/retirement-snapshots' },
    { field: 'transfers',           path: '/api/transfers' },
    { field: 'manualTransactions',  path: '/api/manual-transactions' },
    // After accounts, incomes and debts: a saved scenario's changes name them (#957).
    { field: 'scenarios',           path: '/api/scenarios' },
    // After persons: a stream's owner needs the person's new id (#929).
    { field: 'retirementIncomes',   path: '/api/retirement-incomes' },
    // Last: a posted row's sourceId points at a row of any earlier collection (#810).
    { field: 'postedTransactions',  path: '/api/posted-transactions' },
];

// JSON for an import body or for records handed to the per-record sanitizers.
// The sanitizers turn an expense's date into a local-midnight Date object;
// JSON.stringify would write it as a UTC instant, which is the previous day
// anywhere east of Greenwich. A Date at local midnight is written as its
// calendar date instead, so the date means the same on both sides.
export function toWireJson(value) {
    return JSON.stringify(value, function replacer(key, converted) {
        const raw = this[key];
        if (raw instanceof Date && !Number.isNaN(raw.getTime())
            && raw.getHours() === 0 && raw.getMinutes() === 0 && raw.getSeconds() === 0 && raw.getMilliseconds() === 0) {
            return dateToISO(raw);
        }
        return converted;
    });
}

function accountIdMapFrom(idMap) {
    return new Map(Object.entries(idMap).map(([localId, serverId]) => [Number(localId), serverId]));
}

export function remapFk(record, idMap, personIdMap = {}) {
    let r = { ...record };
    if (r.accountId != null && idMap[r.accountId] != null) r.accountId = idMap[r.accountId];
    if (r.targetAccountId != null && idMap[r.targetAccountId] != null) r.targetAccountId = idMap[r.targetAccountId];
    // A posted transfer leg's other account (#811).
    if (r.counterpartAccountId != null && idMap[r.counterpartAccountId] != null) r.counterpartAccountId = idMap[r.counterpartAccountId];
    // Transfers (#248) carry two account FKs instead of one.
    if (r.fromAccountId != null && idMap[r.fromAccountId] != null) r.fromAccountId = idMap[r.fromAccountId];
    if (r.toAccountId != null && idMap[r.toAccountId] != null) r.toAccountId = idMap[r.toAccountId];
    // Person references (#421, #471): the pure sanitizers.js helpers are the
    // one implementation. An unresolved id becomes null (income) or is dropped
    // (debt personIds, and its #272 ownershipSplit keys, renormalized).
    if (r.personId != null) r = remapIncomePersonRef(r, personIdMap);
    if (Array.isArray(r.personIds)) r = remapDebtPersonRefs(r, personIdMap);
    return r;
}

// An income's 401(k) link (retirementAccountId) goes through the account id
// map. A link whose account is not in the import, or that is invalid once the
// owners are remapped, is cleared with a warning: the income always imports
// (the server validates the link against the stored owner). `linkAccounts` are
// the accounts as they now exist (new ids, remapped owners).
function remapIncomeAccountLink(income, idMap, linkAccounts, warnings) {
    const from = income.retirementAccountId;
    if (from === null || from === undefined) return income;
    const mapped = Object.prototype.hasOwnProperty.call(idMap, from) ? idMap[from] : null;
    const out = { ...income, retirementAccountId: mapped ?? null };
    if (mapped != null && isValidIncomeAccountLink(out, linkAccounts)) return out;
    warnings.push({ recordType: 'Income', recordName: income.name, kind: 'coerced', field: 'retirementAccountId', from, to: null });
    return { ...out, retirementAccountId: null };
}

// A 401(k) loan's links go through the account and income id maps. A loan whose
// account or income cannot be resolved, or that is invalid once resolved, is
// imported as a plain credit card with a warning: the debt is never dropped.
// `incomeIdMap` is a Map(String(oldId) -> newId); `linkAccounts` and
// `linkIncomes` are the accounts / incomes as they now exist (new ids).
function remapRetirementLoan(debt, idMap, incomeIdMap, linkAccounts, linkIncomes, warnings) {
    if (debt.debtType !== 'retirementLoan') return debt;
    const hasAccount = debt.retirementAccountId != null && Object.prototype.hasOwnProperty.call(idMap, debt.retirementAccountId);
    const out = {
        ...debt,
        retirementAccountId: hasAccount ? idMap[debt.retirementAccountId] : null,
        incomeId: debt.incomeId != null && incomeIdMap.has(String(debt.incomeId)) ? incomeIdMap.get(String(debt.incomeId)) : null,
    };
    if (isValidRetirementLoan(out, linkAccounts, linkIncomes)) {
        return withLoanOwner(out, linkAccounts.find(a => a.id === out.retirementAccountId));
    }
    warnings.push({ recordType: 'Debt', recordName: debt.name, kind: 'coerced', field: 'debtType', from: 'retirementLoan', to: 'creditCard' });
    return asPlainDebt(debt);
}

// Map(String(oldId) -> newId) from records zipped with their created rows.
// #936: an asset's linked debts, mapped to their new ids; an id with no
// mapping (a debt that was not imported) is dropped.
export function remapAssetDebtIds(asset, debtIdMap) {
    if (!asset || typeof asset !== 'object') return asset;
    const map = debtIdMap instanceof Map ? debtIdMap : new Map();
    const mapId = id => map.get(String(id));
    const out = { ...asset };
    if (Array.isArray(asset.linkedDebtIds)) {
        const ids = asset.linkedDebtIds.map(mapId).filter(id => id !== undefined && id !== null);
        out.linkedDebtIds = [...new Set(ids)];
    }
    // #946: a sale's settled loans follow their debts too; one not imported is dropped.
    if (Array.isArray(asset.settledLoans)) {
        out.settledLoans = asset.settledLoans
            .map(e => ({ ...e, debtId: mapId(e?.debtId) }))
            .filter(e => e.debtId !== undefined && e.debtId !== null);
    }
    return out;
}

// #957: the record ids a saved scenario's changes point at, moved to an import's
// new ids. An id that was not imported becomes null: the change stays, shown
// as one that can't apply.
export function remapScenarioIds(scenario, { accounts, incomes, debts } = {}) {
    if (!scenario || typeof scenario !== 'object' || !Array.isArray(scenario.adjustments)) return scenario;
    const via = (map, id) => {
        if (id === null || id === undefined) return null;
        const next = map instanceof Map ? map.get(String(id)) : undefined;
        return next === undefined || next === null ? null : next;
    };
    return {
        ...scenario,
        adjustments: scenario.adjustments.map(a => {
            if (!a || typeof a !== 'object') return a;
            const out = { ...a };
            if ('incomeId' in a) out.incomeId = via(incomes, a.incomeId);
            if ('debtId' in a) out.debtId = via(debts, a.debtId);
            if ('accountId' in a) out.accountId = via(accounts, a.accountId);
            return out;
        })
    };
}

export function idPairs(records, results) {
    const m = new Map();
    (records || []).forEach((r, i) => {
        const rec = results?.[i];
        if (rec && r?.id != null) m.set(String(r.id), rec.id);
    });
    return m;
}

// #934: where each imported record that can hold attachments ended up, by the
// id it had in the file (a string) -> its id now. An attachments zip names a
// file's record by that old id.
function attachmentIdMaps(ledgerIdMaps) {
    const plain = m => (m instanceof Map ? Object.fromEntries(m) : {});
    return {
        account: plain(ledgerIdMaps.accounts),
        debt: plain(ledgerIdMaps.debts),
        manualTransaction: plain(ledgerIdMaps.manualTransactions),
        postedTransaction: plain(ledgerIdMaps.postedTransactions),
        reconciliation: plain(ledgerIdMaps.reconciliations),
    };
}

// Savings rows (#520) need each fund's export-time account to disambiguate
// emergency vs sinking fund ids; see ledgerKeyRemap.js.
export function savingsPairs(records, results) {
    const out = [];
    (records || []).forEach((r, i) => {
        const rec = results?.[i];
        if (rec && r?.id != null) out.push({ oldId: r.id, newId: rec.id, oldAccountId: r.accountId ?? null });
    });
    return out;
}

// Posted transactions (#810): `sourceId` is an opaque id into the collection
// that `sourceType` names, so it is remapped with the same per-type id maps as a
// Ledger key (the row's old account id breaks a savings id tie). A source that
// is not in the import keeps the row with a null sourceId and a warning: the
// history is kept, and the old id never survives to point at an unrelated new
// record. Call this BEFORE remapFk, while accountId is still the old id.
// `groupIds` (a Map) regenerates each transfer group id once per import so a
// merge can never join legs of two different transfers.
export function remapPostedSource(row, idMaps, warnings, groupIds) {
    let out = row;
    if (row.sourceId != null) {
        const mapped = remapLedgerKey(`${row.sourceType}|${row.sourceId}|${row.accountId}|${row.occurrenceDate}`, idMaps);
        const newId = mapped == null ? null : Number(mapped.split('|')[1]);
        if (newId == null) {
            warnings.push({ recordType: 'Posted transaction', recordName: row.name, kind: 'coerced', field: 'sourceId', from: row.sourceId, to: null });
        }
        out = { ...row, sourceId: newId };
    }
    if (out.transferGroupId != null && groupIds) {
        if (!groupIds.has(out.transferGroupId)) {
            groupIds.set(out.transferGroupId, `imp${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}${groupIds.size}`);
        }
        out = { ...out, transferGroupId: groupIds.get(out.transferGroupId) };
    }
    return out;
}

// Rewrite the override/cleared keys (`type|sourceId|accountId|date`) to the
// new ids (#520). Keys whose record or account isn't in the import are
// dropped, with one summary warning per map.
function remapKeyedEntries(src, ledgerIdMaps, warnings) {
    const o = remapLedgerEntries(Object.entries(src.ledgerAmountOverrides || {}), ledgerIdMaps);
    const c = remapLedgerEntries(Object.entries(src.ledgerClearedTransactions || {}), ledgerIdMaps);
    for (const w of [ledgerKeyDropWarning('Ledger Override', o.dropped), ledgerKeyDropWarning('Ledger Cleared Flag', c.dropped)]) {
        if (w) warnings.push(w);
    }
    return { overrideEntries: o.entries, clearedEntries: c.entries };
}

// Remap the settings that hold an account id through the finished account id
// map (#651), and those that hold a person id through the person id map
// (#971). A dropped value is reported as an import warning; a plain remap to
// the new id is not.
function remapSettingsForImport(settings, idMap, personIdMap, warnings) {
    const byAccount = remapAccountSettings(settings, idMap);
    const byPerson = remapPersonSettings(byAccount.settings, personIdMap);
    const reject = reason => c => {
        if (c.kind === 'rejected') warnings.push({ recordType: 'Setting', recordName: c.key, kind: 'rejected', reason });
    };
    byAccount.changes.forEach(reject('account not in import'));
    byPerson.changes.forEach(reject('person not in import'));
    return byPerson.settings;
}

// The keyed upserts (idempotent, so safe in replace and merge), in order.
async function putKeyedEntries(store, src, overrideEntries, clearedEntries, idMap, personIdMap, settings) {
    for (const [key, val] of overrideEntries) {
        await store.putKeyed('ledgerOverride', key, remapFk(val, idMap, personIdMap));
    }
    for (const [key, val] of clearedEntries) await store.putKeyed('ledgerCleared', key, val);
    for (const s of (src.monthlySnapshots || [])) await store.putKeyed('netWorthSnapshot', s.date, s);
    for (const s of (settings || []).filter(x => isAllowedSetting(x.key, x.value))) {
        await store.putKeyed('setting', s.key, s);
    }
}

// The server feeds this user-supplied JSON (#529): iterate only real arrays,
// never an object's own `length`.
const asArray = v => (Array.isArray(v) ? v : []);

async function createAll(store, field, records) {
    const out = [];
    let i = 0;
    for (const record of asArray(records)) out.push(await store.create(field, record, i++));
    return out;
}

// Where each record sits in the incoming array, for error messages.
function indexById(records) {
    const m = new Map();
    (records || []).forEach((r, i) => { if (r?.id != null && !m.has(r.id)) m.set(r.id, i); });
    return m;
}

async function createPlanned(store, field, toPost, incomingRecords) {
    const idx = indexById(incomingRecords);
    const out = [];
    let i = 0;
    for (const record of asArray(toPost)) {
        out.push(await store.create(field, record, idx.get(record?.id) ?? i));
        i++;
    }
    return out;
}

function milestonesOf(data) {
    return data.netWorthMilestonesAwarded || [];
}

// Replace: the server collection is wiped, then everything is created from
// clean, with the new ids remapped into every reference.
async function replaceAll(data, store, warnings) {
    await store.deleteAll();

    // Persons first (they reference nothing): their ids remap the owners of
    // accounts and personId/personIds on debts and incomes.
    const personResults = await createAll(store, 'persons', data.persons || []);
    const personIdMap = {};
    (data.persons || []).forEach((p, i) => {
        if (personResults[i]) personIdMap[p.id] = personResults[i].id;
    });

    // Accounts second, with remapped owners -- the server assigns the ids we
    // need for FK remapping, and validates an income's 401(k) link against the
    // stored owner, so accounts must exist with their owners before incomes.
    const remappedAccounts = asArray(data.accounts).map(a => remapAccountPersonRefs(a, personIdMap));
    const accountResults = await createAll(store, 'accounts', remappedAccounts);
    const idMap = {};
    const linkAccounts = [];
    (data.accounts || []).forEach((acc, i) => {
        if (!accountResults[i]) return;
        idMap[acc.id] = accountResults[i].id;
        linkAccounts.push({ ...remappedAccounts[i], id: accountResults[i].id });
    });

    const resourceResults = [];
    let debtIds = new Map();
    let incomeIds = new Map();
    const linkIncomes = [];
    // Where every incoming id ended up (#520), built as each collection is
    // created so a later one (posted transactions, #810) can resolve its sources.
    const ledgerIdMaps = { accounts: new Map(Object.entries(idMap).map(([k, v]) => [String(k), v])), savings: [] };
    const postedGroupIds = new Map();
    for (const { field } of CRUD_RESOURCES) {
        // #312: Plan History entries name debts by id inside their per-debt list.
        let remap = field === 'planHistory'
            ? record => remapPlanHistoryDebtIds(remapFk(record, idMap, personIdMap), debtIds)
            : record => remapFk(record, idMap, personIdMap);
        if (field === 'postedTransactions') {
            remap = record => remapFk(remapPostedSource(record, ledgerIdMaps, warnings, postedGroupIds), idMap, personIdMap);
        }
        if (field === 'assets') remap = record => remapAssetDebtIds(record, debtIds);
        if (field === 'scenarios') {
            remap = record => remapScenarioIds(record, { accounts: ledgerIdMaps.accounts, incomes: incomeIds, debts: debtIds });
        }
        if (field === 'incomes') {
            const base = remap;
            remap = record => remapIncomeAccountLink(base(record), idMap, linkAccounts, warnings);
        }
        if (field === 'debts') {
            const base = remap;
            remap = record => remapRetirementLoan(base(record), idMap, incomeIds, linkAccounts, linkIncomes, warnings);
        }
        const results = [];
        let i = 0;
        for (const record of asArray(data[field])) {
            const sent = remap(record);
            const created = await store.create(field, sent, i++);
            results.push(created);
            if (field === 'incomes' && created) linkIncomes.push({ ...sent, id: created.id });
        }
        resourceResults.push(results);
        if (field === 'incomes') incomeIds = idPairs(data.incomes, results);
        if (field === 'debts') debtIds = idPairs(data.debts, results);
        ledgerIdMaps[field] = idPairs(data[field], results);
        if (field === 'emergencyFunds' || field === 'sinkingFunds') {
            ledgerIdMaps.savings.push(...savingsPairs(data[field], results));
        }
    }

    // Keyed resources: their keys embed record and account ids, so remap them
    // first (#520).
    const { overrideEntries, clearedEntries } = remapKeyedEntries(data, ledgerIdMaps, warnings);
    const settings = remapSettingsForImport(data.settings, idMap, personIdMap, warnings);
    await putKeyedEntries(store, data, overrideEntries, clearedEntries, idMap, personIdMap, settings);

    // Milestones are ON CONFLICT DO NOTHING in the store, safe in both modes.
    for (const m of milestonesOf(data)) await store.addMilestone(m);

    await store.patchPlanSettings({
        strategy:        data.strategy        ?? null,
        monthlyPayment:  data.monthlyPayment  ?? null,
        perMonthStimulus: data.perMonthStimulus || [],
        ledgerSettings:   data.ledgerSettings,
        forecastSettings: data.forecastSettings,
        retirementTargetDate: data.retirementTargetDate ?? null,
        homePurchasePlan: data.homePurchasePlan ?? null,
        budgetCategories: data.budgetCategories ?? {},
        stimulusStartMonth: data.stimulusStartMonth ?? null,
        committedPlan: data.committedPlan ?? null
    });

    // Balance history references debts (which remapFk doesn't handle), so it
    // is created after debts exist, remapping debtId through the created rows.
    const debtsIndex = CRUD_RESOURCES.findIndex(r => r.field === 'debts');
    const debtIdMap = new Map();
    (data.debts || []).forEach((d, i) => {
        const rec = resourceResults[debtsIndex][i];
        if (rec) debtIdMap.set(d.id, rec.id);
    });
    await createAll(store, 'balanceHistory',
        remapHistoryOwners(data.balanceHistory || [], debtIdMap, accountIdMapFrom(idMap)));

    return { idMaps: attachmentIdMaps(ledgerIdMaps) };
}

// Merge: create only the records whose natural key is not already there (or
// repeated earlier in the file), upsert keyed resources, merge plan settings.
// `existing` is the user's current state (browser shape). It is copied, never
// mutated.
async function mergeInto(clean, store, existing, strategy, warnings) {
    const cur = {
        accounts: [...(existing.accounts || [])],
        persons: [...(existing.persons || [])],
        balanceHistory: [...(existing.balanceHistory || [])],
    };
    for (const { field } of CRUD_RESOURCES) cur[field] = [...(existing[field] || [])];

    // Records skipped as duplicates, per collection (#567, #478).
    const skipped = {};
    const noteSkipped = (field, n) => { if (n > 0) skipped[field] = (skipped[field] || 0) + n; };

    // Persons first (accounts reference them as owners), then accounts. Both
    // dedupe by name against existing rows and against earlier repeats in the
    // file (planMerge in mergeDedupe.js).
    const personIdMap = {};
    const personPlan = planMerge('persons', cur.persons, clean.persons || []);
    for (const [inId, existingId] of personPlan.matched) if (inId != null) personIdMap[inId] = existingId;
    noteSkipped('persons', personPlan.skipped);
    const newPersonResults = await createPlanned(store, 'persons', personPlan.toPost, clean.persons);
    personPlan.toPost.forEach((p, i) => {
        const rec = newPersonResults[i];
        if (rec) {
            personIdMap[p.id] = rec.id;
            cur.persons.push(rec);
        }
    });
    for (const [repeatId, firstId] of personPlan.repeats) {
        if (repeatId != null && personIdMap[firstId] != null) personIdMap[repeatId] = personIdMap[firstId];
    }

    // Accounts, with their owners remapped. An account matched to an existing
    // one keeps the existing owners.
    const idMap = {};
    const accPlan = planMerge('accounts', cur.accounts,
        asArray(clean.accounts).map(a => remapAccountPersonRefs(a, personIdMap)));
    for (const [inId, existingId] of accPlan.matched) if (inId != null) idMap[inId] = existingId;
    noteSkipped('accounts', accPlan.skipped);
    const newAccountResults = await createPlanned(store, 'accounts', accPlan.toPost, clean.accounts);
    const linkAccounts = cur.accounts.map(a => ({ ...a }));
    accPlan.toPost.forEach((acc, i) => {
        const rec = newAccountResults[i];
        if (rec) {
            idMap[acc.id] = rec.id;
            cur.accounts.push(rec);
            linkAccounts.push({ ...acc, id: rec.id });
        }
    });
    for (const [repeatId, firstId] of accPlan.repeats) {
        if (repeatId != null && idMap[firstId] != null) idMap[repeatId] = idMap[firstId];
    }

    // New records for each CRUD resource (dedupe by natural key). ledgerIdMaps
    // records where every incoming id ended up (#520): a matched record
    // resolves to the existing one, a created record to its new id, so
    // imported Ledger keys attach to the surviving record.
    const ledgerIdMaps = { accounts: new Map(Object.entries(idMap).map(([k, v]) => [String(k), v])), savings: [] };
    const linkIncomes = (existing.incomes || []).map(i => ({ ...i }));
    const postedGroupIds = new Map();
    for (const { field } of CRUD_RESOURCES) {
        const fieldMap = new Map();
        // FK parts of the natural keys are remapped first, so they compare
        // against the ids the existing records hold.
        const originals = new Map((clean[field] || []).map(r => [r?.id, r]));
        const plan = planMerge(field, cur[field],
            (clean[field] || []).map(r => {
                if (field === 'planHistory') {
                    return remapPlanHistoryDebtIds(remapFk(r, idMap, personIdMap), ledgerIdMaps.debts); // #312
                }
                if (field === 'postedTransactions') {
                    return remapFk(remapPostedSource(r, ledgerIdMaps, warnings, postedGroupIds), idMap, personIdMap);
                }
                if (field === 'assets') return remapAssetDebtIds(r, ledgerIdMaps.debts);
                if (field === 'scenarios') {
                    return remapScenarioIds(r, { accounts: ledgerIdMaps.accounts, incomes: ledgerIdMaps.incomes, debts: ledgerIdMaps.debts });
                }
                const remapped = remapFk(r, idMap, personIdMap);
                if (field === 'debts') return remapRetirementLoan(remapped, idMap, ledgerIdMaps.incomes, linkAccounts, linkIncomes, warnings);
                return field === 'incomes' ? remapIncomeAccountLink(remapped, idMap, linkAccounts, warnings) : remapped;
            }));
        noteSkipped(field, plan.skipped);
        for (const [inId, existingId] of plan.matched) if (inId != null) fieldMap.set(String(inId), existingId);
        const incoming = plan.toPost.map(r => originals.get(r?.id) ?? r);

        const results = await createPlanned(store, field, plan.toPost, clean[field]);
        results.forEach(rec => { if (rec) cur[field].push(rec); });
        if (field === 'incomes') results.forEach((rec, i) => { if (rec) linkIncomes.push({ ...plan.toPost[i], id: rec.id }); });
        for (const [k, v] of idPairs(incoming, results)) fieldMap.set(k, v);
        // In-file repeats resolve to the record that was created for them (#478).
        for (const [repeatId, firstId] of plan.repeats) {
            if (repeatId != null && fieldMap.has(String(firstId))) fieldMap.set(String(repeatId), fieldMap.get(String(firstId)));
        }
        ledgerIdMaps[field] = fieldMap;
        if (field === 'emergencyFunds' || field === 'sinkingFunds') {
            ledgerIdMaps.savings.push(...savingsPairs(incoming, results));
        }
    }

    // Balance history: debts are name-deduped, so resolve each incoming debt
    // to the surviving (existing or newly created) debt by name.
    const debtIdByName = new Map(cur.debts.map(d => [d.name?.toLowerCase(), d.id]));
    const debtIdMap = new Map((clean.debts || []).map(d => [d.id, debtIdByName.get(d.name?.toLowerCase())]));
    const historyToPost = excludeExistingHistory(
        cur.balanceHistory,
        remapHistoryOwners(clean.balanceHistory || [], debtIdMap, accountIdMapFrom(idMap))
    );
    await createAll(store, 'balanceHistory', historyToPost);

    // Keyed resources always upsert (safe merge semantics), keys remapped (#520).
    const { overrideEntries, clearedEntries } = remapKeyedEntries(clean, ledgerIdMaps, warnings);
    const settings = remapSettingsForImport(clean.settings, idMap, personIdMap, warnings);
    await putKeyedEntries(store, clean, overrideEntries, clearedEntries, idMap, personIdMap, settings);

    // Milestones are additive.
    for (const m of milestonesOf(clean)) await store.addMilestone(m);

    // Plan settings: the file's values win, except the optional ones it does
    // not carry; budget categories are merged key by key.
    const retirementTargetDate = clean.retirementTargetDate || existing.retirementTargetDate || null;
    const homePurchasePlan = clean.homePurchasePlan || existing.homePurchasePlan || null;
    const budgetCategories = { ...(existing.budgetCategories || {}), ...(clean.budgetCategories || {}) };
    await store.patchPlanSettings({
        strategy:        strategy.strategy,
        monthlyPayment:  strategy.monthlyPayment,
        perMonthStimulus: clean.perMonthStimulus || [],
        ledgerSettings:   clean.ledgerSettings,
        forecastSettings: clean.forecastSettings,
        retirementTargetDate,
        homePurchasePlan,
        budgetCategories,
        stimulusStartMonth: clean.stimulusStartMonth ?? null,
        committedPlan: clean.committedPlan || existing.committedPlan || null
    });

    return { skipped, idMaps: attachmentIdMaps(ledgerIdMaps) };
}

// `data` is sanitized state (sanitizeParsedState output); `strategy` is the
// file's { paymentStrategy, monthlyPayment } (or null). Resolves to
// { warnings, skipped, idMaps } (idMaps: see attachmentIdMaps); rejects with
// whatever the store threw.
export async function runImport({ mode, data: incoming, strategy, existing, store }) {
    if (mode !== 'replace' && mode !== 'merge') throw new Error(`Unknown import mode: ${mode}`);
    // #876: only a backup from before the marker can hold slipped due dates.
    const data = incoming.monthEndDueDates === true ? incoming : moveSlippedDebtDates(incoming);
    const warnings = [];
    const plan = {
        strategy: normalizeText(strategy?.paymentStrategy, 30) || null,
        monthlyPayment: sanitizeFiniteNumber(strategy?.monthlyPayment, null, { min: 0 }),
    };
    if (mode === 'replace') {
        const { idMaps } = await replaceAll({ ...data, strategy: plan.strategy, monthlyPayment: plan.monthlyPayment }, store, warnings);
        return { warnings, skipped: {}, idMaps };
    }
    const { skipped, idMaps } = await mergeInto(data, store, existing || {}, plan, warnings);
    return { warnings, skipped, idMaps };
}
