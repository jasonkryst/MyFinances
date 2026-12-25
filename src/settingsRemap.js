// Remap the settings that hold an account id when a backup is imported (#651).
//
// Pure: imports only constants from the leaf settingsSchema.js. Account ids are
// new after an import, so a stored id would match nothing, or worse, a
// different account.
import { SURPLUS_ACCOUNT_ID, NOTIFY_FILTER_ACCOUNT, RETIREMENT_AGE_PERSON_ID } from './settingsSchema.js';

function resolveAccountId(value, accountIdMap) {
    if (value == null || !accountIdMap) return null;
    const key = String(value);
    if (!Object.prototype.hasOwnProperty.call(accountIdMap, key)) return null;
    const mapped = accountIdMap[key];
    return mapped == null ? null : mapped;
}

// settings: array of { key, value }. accountIdMap: { [oldId]: newId }.
// Returns { settings, changes }; the input is never mutated. A change has
// kind 'remapped' (new id) or 'rejected' (entry dropped, so
// a merge keeps the existing value and a replace falls back to the default 0), and is recorded only when the value actually changes.
export function remapAccountSettings(settings, accountIdMap) {
    const out = [];
    const changes = [];
    for (const entry of Array.isArray(settings) ? settings : []) {
        if (entry && entry.key === SURPLUS_ACCOUNT_ID) {
            const to = resolveAccountId(entry.value, accountIdMap);
            if (to == null) {
                changes.push({ key: entry.key, from: entry.value, to: null, kind: 'rejected' });
                continue;
            }
            if (to !== entry.value) changes.push({ key: entry.key, from: entry.value, to, kind: 'remapped' });
            out.push({ ...entry, value: to });
        } else if (entry && entry.key === NOTIFY_FILTER_ACCOUNT) {
            if (entry.value === 0) { out.push({ ...entry }); continue; }
            const to = resolveAccountId(entry.value, accountIdMap);
            if (to == null) {
                changes.push({ key: entry.key, from: entry.value, to: null, kind: 'rejected' });
                continue;
            }
            if (to !== entry.value) changes.push({ key: entry.key, from: entry.value, to, kind: 'remapped' });
            out.push({ ...entry, value: to });
        } else {
            out.push(entry && typeof entry === 'object' ? { ...entry } : entry);
        }
    }
    return { settings: out, changes };
}

// #971: the settings that hold a person id, remapped through the person id map
// the same way. 0 means automatic and stays as it is. Same result shape.
export function remapPersonSettings(settings, personIdMap) {
    const out = [];
    const changes = [];
    for (const entry of Array.isArray(settings) ? settings : []) {
        if (entry && entry.key === RETIREMENT_AGE_PERSON_ID) {
            if (entry.value === 0) { out.push({ ...entry }); continue; }
            const to = resolveAccountId(entry.value, personIdMap);
            if (to == null) {
                changes.push({ key: entry.key, from: entry.value, to: null, kind: 'rejected' });
                continue;
            }
            if (to !== entry.value) changes.push({ key: entry.key, from: entry.value, to, kind: 'remapped' });
            out.push({ ...entry, value: to });
        } else if (entry) {
            out.push({ ...entry });
        }
    }
    return { settings: out, changes };
}
