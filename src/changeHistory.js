// Settings > Change history (#580): a read-only list of the audit rows the
// server writes for every create, update and delete. Lazy-loaded the first
// time the page opens (lazyModules.js). Reads use plain fetch, not pgFetch, so
// browsing the history never touches the save chip or live refresh. Every
// value is set with textContent; nothing here goes through innerHTML.
import { t } from './i18n.js';
import { formatShortDateTime, formatShortDate, discardBody } from './utils.js';
import {
    AUDIT_TABLE_ORDER, LEDGER_SOURCE_COLLECTIONS, recordName, keyedEntryLabel, humanizeKey, describeChanges, auditQuery,
    planRestore, RESTORABLE_TABLES
} from './changeHistoryCore.js';
import { pgPatch } from './postgresSync.js';
import { restoreDeletedRecord } from './undo.js';
import { showDeleteConfirmModal } from './ui.js';

export const CHANGE_HISTORY_PAGE_SIZE = 50;

const state = { entries: [], hasMore: false, table: 'all', loading: false, generation: 0 };

// Audit entries already re-created in this session: a delete row stays in the
// log after its record comes back (under a new id), so without this a second
// click would create a duplicate.
const recreated = new Set();

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

// Identifiers and stored values are shown as data, not prose.
function code(text) {
    const node = el('code', 'change-history-code', text);
    node.setAttribute('translate', 'no');
    return node;
}

export function tableLabel(table) {
    return t(`history.table.${table}`);
}

// Names for the ids in a Ledger key, read from the loaded app state. A record
// that has since been deleted resolves to nothing and the row falls back to
// the name stored in the audit snapshot.
function labelContext() {
    const app = window.app || {};
    const find = (list, id) => (Array.isArray(list) ? list.find(r => String(r.id) === String(id)) : null);
    return {
        sourceName: (type, id) => {
            const rec = find(app[LEDGER_SOURCE_COLLECTIONS[type]], id);
            return rec ? (rec.name || rec.description || null) : null;
        },
        accountName: id => { const a = find(app.accounts, id); return a ? a.name : null; },
        formatDate: iso => (/^\d{4}-\d{2}-\d{2}/.test(String(iso)) ? formatShortDate(String(iso).slice(0, 10)) : String(iso)),
        settingLabel: key => {
            const translated = t(`history.setting.${key}`);
            return translated === `history.setting.${key}` ? humanizeKey(key) : translated;
        }
    };
}

function fillFilter(select) {
    const current = state.table;
    select.textContent = '';
    const all = el('option', '', t('history.filterAll'));
    all.value = 'all';
    select.appendChild(all);
    for (const table of AUDIT_TABLE_ORDER) {
        const opt = el('option', '', tableLabel(table));
        opt.value = table;
        select.appendChild(opt);
    }
    select.value = current;
}

function renderEntry(entry) {
    const item = el('li', 'change-history-item');
    const head = el('div', 'change-history-head');
    const op = ['create', 'update', 'delete'].includes(entry.op) ? entry.op : 'update';
    head.appendChild(el('span', `change-history-op change-history-op--${op}`, t(`history.op.${op}`)));
    head.appendChild(el('span', 'change-history-type', tableLabel(entry.table)));
    const name = recordName(entry) || keyedEntryLabel(entry, labelContext());
    if (name) head.appendChild(el('span', 'change-history-name', name));
    else if (entry.table !== 'plan_settings') head.appendChild(code(String(entry.rowId)));
    item.appendChild(head);

    const time = el('time', 'change-history-time', formatShortDateTime(entry.at));
    time.setAttribute('datetime', String(entry.at));
    item.appendChild(time);

    const changes = describeChanges(entry);
    if (changes.length) {
        const list = el('ul', 'change-history-fields');
        list.setAttribute('aria-label', t('history.changesAria'));
        for (const change of changes) {
            const row = el('li', 'change-history-field');
            const fieldName = el('span', 'change-history-field-name', humanizeKey(change.field));
            fieldName.setAttribute('translate', 'no'); // a stored field name is data, not UI text
            row.appendChild(fieldName);
            row.appendChild(el('span', 'change-history-sep', ': '));
            if (change.added || change.removed) {
                const bits = [];
                if (change.added.length) bits.push(t('history.added', { items: change.added.join(', ') }));
                if (change.removed.length) bits.push(t('history.removed', { items: change.removed.join(', ') }));
                row.appendChild(el('span', 'change-history-delta', bits.join('; ')));
            } else {
                row.appendChild(code(change.from));
                row.appendChild(el('span', 'change-history-arrow', ' → '));
                row.appendChild(code(change.to));
            }
            list.appendChild(row);
        }
        item.appendChild(list);
    }
    const action = restoreAction(entry, name);
    if (action) item.appendChild(action);
    return item;
}

function findCurrent(entry) {
    const target = RESTORABLE_TABLES[entry.table];
    const list = target ? (window.app || {})[target.collection] : null;
    return Array.isArray(list) ? list.find(r => String(r.id) === String(entry.rowId)) || null : null;
}

// The Restore / Re-create button for an entry, or null when there is nothing to
// restore (see planRestore). It acts on the loaded app state, so a record this
// tab has not loaded yet offers nothing until the next refresh.
// #949: the debts that exist now, so a property's links to deleted ones are left out.
function restoreOptions() {
    return { debtIds: ((window.app || {}).debts || []).map(d => d.id) };
}

function restoreAction(entry, name) {
    const plan = planRestore(entry, findCurrent(entry), restoreOptions());
    if (plan.kind === 'none') return null;
    if (plan.kind === 'recreate' && recreated.has(entry.id)) return null;
    const key = plan.kind === 'update' ? 'history.restoreBtn' : 'history.recreateBtn';
    const ariaKey = plan.kind === 'update' ? 'history.restoreAria' : 'history.recreateAria';
    const btn = el('button', 'btn btn-secondary btn-small change-history-restore', t(key));
    btn.type = 'button';
    btn.setAttribute('aria-label', t(ariaKey, { name: name || tableLabel(entry.table) }));
    btn.addEventListener('click', () => runRestore(entry, btn));
    return btn;
}

// A record with the same name already exists (the delete may have been undone
// from the toast, which re-creates it under a new id).
function hasSameName(app, plan) {
    const list = app[plan.collection];
    if (!plan.name || !Array.isArray(list)) return false;
    return list.some(r => (r.name || r.description) === plan.name);
}

async function runRestore(entry, btn) {
    const app = window.app;
    const plan = planRestore(entry, findCurrent(entry), restoreOptions());
    if (!app || plan.kind === 'none') { await loadChangeHistory(); return; }
    const label = plan.name || tableLabel(entry.table);
    if (plan.kind === 'update' && plan.changedSince) {
        const ok = await showDeleteConfirmModal(t('history.restoreChangedConfirm', { name: label }), t('history.restoreConfirmBtn'));
        if (!ok) return;
    }
    if (plan.kind === 'recreate' && hasSameName(app, plan)) {
        const ok = await showDeleteConfirmModal(t('history.recreateDuplicateConfirm', { name: label }), t('history.recreateConfirmBtn'));
        if (!ok) return;
    }
    btn.disabled = true;
    let done = false;
    try {
        done = plan.kind === 'update' ? await applyUpdate(app, entry, plan) : await applyRecreate(app, entry, plan);
    } finally {
        btn.disabled = false;
    }
    if (done) {
        if (typeof app.updateUI === 'function') app.updateUI();
        if (typeof app.refreshCurrentPageData === 'function') app.refreshCurrentPageData();
    }
    await loadChangeHistory();
    const status = t(done ? (plan.kind === 'update' ? 'history.restored' : 'history.recreated') : 'history.restoreFailed', { name: label });
    setStatus(done && plan.droppedLinks > 0 ? `${status} ${t('history.droppedLinks')}` : status);
}

// Puts the old values back through the normal route (row version and conflict
// prompt included). Reverts the in-memory change when the save fails.
async function applyUpdate(app, entry, plan) {
    const record = findCurrent(entry);
    if (!record) return false;
    const previous = {};
    for (const field of Object.keys(plan.patch)) previous[field] = record[field];
    Object.assign(record, plan.patch);
    const saved = await pgPatch(app, `${plan.path}/${record.id}`, record);
    if (!saved) { Object.assign(record, previous); return false; }
    return true;
}

async function applyRecreate(app, entry, plan) {
    recreated.add(entry.id);
    const created = await restoreDeletedRecord(app, {
        collection: plan.collection, path: plan.path, record: plan.record, deletion: Promise.resolve(), ledgerType: plan.ledgerType
    });
    if (!created) recreated.delete(entry.id);
    return Boolean(created);
}

function setStatus(text) {
    const status = document.getElementById('changeHistoryStatus');
    if (status) status.textContent = text;
}

function render() {
    const list = document.getElementById('changeHistoryList');
    const more = document.getElementById('changeHistoryMoreBtn');
    if (!list) return;
    list.textContent = '';
    state.entries.forEach(entry => list.appendChild(renderEntry(entry)));
    list.classList.toggle('hidden', state.entries.length === 0);
    if (more) more.classList.toggle('hidden', !state.hasMore);
    if (!state.loading) {
        setStatus(state.entries.length === 0
            ? t(state.table === 'all' ? 'history.empty' : 'history.emptyFiltered')
            : '');
    }
}

async function fetchPage(before) {
    const res = await fetch(`/api/audit-log?${auditQuery({ limit: CHANGE_HISTORY_PAGE_SIZE, before, table: state.table })}`,
        { credentials: 'same-origin' });
    if (!res.ok) { await discardBody(res); throw new Error(`audit-log ${res.status}`); }
    return res.json();
}

// Loads the first page (append=false) or the next one. A newer load (a filter
// change or re-open) wins over one still in flight.
export async function loadChangeHistory({ append = false } = {}) {
    const generation = ++state.generation;
    state.loading = true;
    const more = document.getElementById('changeHistoryMoreBtn');
    if (more) more.disabled = true;
    if (!append) setStatus(t('history.loading'));
    try {
        const before = append && state.entries.length ? state.entries[state.entries.length - 1].id : null;
        const body = await fetchPage(before);
        if (generation !== state.generation) return;
        const entries = Array.isArray(body && body.entries) ? body.entries : [];
        state.entries = append ? state.entries.concat(entries) : entries;
        state.hasMore = Boolean(body && body.hasMore);
        state.loading = false;
        render();
    } catch {
        if (generation !== state.generation) return;
        state.loading = false;
        if (!append) state.entries = [];
        render();
        setStatus(t('history.error'));
    } finally {
        if (more) more.disabled = false;
    }
}

let wired = false;

// Called each time the Settings page opens: refreshes the filter labels (the
// language may have changed) and reloads from the newest entry.
export function renderChangeHistory() {
    const select = document.getElementById('changeHistoryFilter');
    if (select) fillFilter(select);
    if (!wired) {
        wired = true;
        if (select) {
            select.addEventListener('change', () => {
                state.table = select.value || 'all';
                loadChangeHistory();
            });
        }
        const more = document.getElementById('changeHistoryMoreBtn');
        if (more) more.addEventListener('click', () => loadChangeHistory({ append: true }));
    }
    return loadChangeHistory();
}
