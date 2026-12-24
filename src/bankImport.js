// Bank CSV import (#269, #814): the import window. Lazy-loaded from the Ledger
// toolbar (lazyModules.js). The file is read in this browser and never uploaded;
// each row goes to POST /api/bank-import as a date, signed cents and a digest of
// its description, so the server never receives the description. Steps: file,
// column mapping, preview (the server's dry run), then the import itself. Nothing
// is written until Import is pressed. Every value is set with textContent.

import { t } from './i18n.js';
import { formatCurrency, formatShortDate, discardBody } from './utils.js';
import { getCsrfCookie, loadFromPostgres } from './storage.js';
import { pgPatch, trackWrite } from './postgresSync.js';
import { requestLogin } from './loginGate.js';
import { makeBackgroundInert, focusSoon } from './overlayFocus.js';
import { buildAccountOptionsHtml } from './accounts.js';
import { showDeleteConfirmModal } from './ui.js';
import { setLedgerCleared } from './ledgerCleared.js';
import {
    BANK_IMPORT_MAX_BYTES, parseCsv, detectDelimiter, guessDateFormat, guessColumns, mapBankRows,
    mappingToProfile, profileToMapping
} from './bankCsvCore.js';
import { withOccurrenceNumbers, descriptionDigest } from './bankMatchCore.js';

const SAMPLE_ROWS = 5;
const STEPS = ['File', 'Map', 'Preview', 'Done'];

function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
}

const byId = id => document.getElementById(id);

// Sends the import (or its dry run). The csrf cookie is re-read per attempt:
// signing in issues a new one. Resolves to { status, body }.
async function postImport(app, payload) {
    const send = () => fetch('/api/bank-import', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrfCookie() },
        body: JSON.stringify(payload)
    });
    let res = await send();
    if (res.status === 401) {
        await discardBody(res);
        await requestLogin(app);
        res = await send();
    }
    let body = null;
    try { body = await res.json(); } catch { /* an empty or non-JSON body */ }
    return { status: res.status, body };
}

function errorText(res) {
    if (res.status === 503 && res.body?.error?.code === 'NOT_CONFIGURED') return t('bankImport.notConfigured');
    if (res.body?.error?.code === 'LINK_INVALID') return t('bankImport.errLink');
    const message = res.body?.error?.message;
    return message ? `${t('bankImport.failed')} (${message})` : t('bankImport.failed');
}

let removeMatchPrompt = false;

// Un-posting a row a bank import matched (#814): the server refuses the delete
// while `bankRef` is set, so ask, clear the match, then un-clear as the owner
// first asked. One prompt at a time (a bulk un-clear would otherwise stack them).
export async function confirmRemoveBankMatch(app, key, row) {
    if (removeMatchPrompt) return;
    removeMatchPrompt = true;
    try {
        const ok = await showDeleteConfirmModal(t('bankImport.removeMatchConfirm'), t('bankImport.removeMatchBtn'));
        if (!ok) return;
        const original = row.bankRef;
        row.bankRef = null;
        const saved = await pgPatch(app, `/api/posted-transactions/${row.id}`, row);
        if (!saved) { row.bankRef = original; return; }
        setLedgerCleared(app, key, false);
    } finally {
        removeMatchPrompt = false;
        if (typeof app.refreshCurrentPageData === 'function') app.refreshCurrentPageData();
    }
}

export function openBankImportModal(app, { accountId = null, csvText = null, fileName = '' } = {}) {
    const modal = byId('bankImportModal');
    if (!modal) return;
    const ui = {
        account: byId('bankImportAccount'), file: byId('bankImportFile'), drop: byId('bankImportDrop'),
        error: byId('bankImportError'), close: byId('bankImportCloseBtn'),
        back: byId('bankImportBackBtn'), next: byId('bankImportNextBtn'), go: byId('bankImportImportBtn'), done: byId('bankImportDoneBtn'),
        hasHeader: byId('bankImportHasHeader'), skip: byId('bankImportSkip'),
        dateCol: byId('bankImportDateCol'), descCol: byId('bankImportDescCol'),
        modeSingle: byId('bankImportModeSingle'), modeSplit: byId('bankImportModeSplit'),
        amountCol: byId('bankImportAmountCol'), debitCol: byId('bankImportDebitCol'), creditCol: byId('bankImportCreditCol'),
        dateFormat: byId('bankImportDateFormat'), formatHint: byId('bankImportFormatHint'),
        invert: byId('bankImportInvert'), remember: byId('bankImportRemember'),
        sample: byId('bankImportSample'), unreadable: byId('bankImportUnreadable'),
        summary: byId('bankImportSummary'), rows: byId('bankImportRows'), doneText: byId('bankImportDoneText')
    };
    if (Object.values(ui).some(x => !x)) return;
    const panels = Object.fromEntries(STEPS.map(s => [s, byId(`bankImportStep${s}`)]));
    if (Object.values(panels).some(x => !x)) return;

    // Everything the steps share. Nothing here is saved anywhere but the page.
    const state = { step: 'File', rows: [], delimiter: ',', parsed: null, plan: null, busy: false, closed: false, fileName };
    const lastFocused = document.activeElement;
    const releaseInert = makeBackgroundInert(modal);

    const setError = message => {
        ui.error.textContent = message || '';
        ui.error.classList.toggle('hidden', !message);
    };

    const showStep = step => {
        state.step = step;
        for (const s of STEPS) panels[s].classList.toggle('hidden', s !== step);
        ui.back.classList.toggle('hidden', step !== 'Map' && step !== 'Preview');
        ui.next.classList.toggle('hidden', step !== 'Map');
        ui.go.classList.toggle('hidden', step !== 'Preview');
        ui.done.classList.toggle('hidden', step !== 'Done');
        setError('');
    };

    const close = () => {
        if (state.closed) return;
        state.closed = true;
        releaseInert();
        modal.classList.add('hidden');
        modal.classList.remove('flex-visible');
        modal.onkeydown = null;
        modal.onclick = null;
        // Drop the file's rows and every parsed value: nothing outlives the window.
        state.rows = []; state.parsed = null; state.plan = null;
        if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
    };

    const selectedAccount = () => (app.accounts || []).find(a => String(a.id) === ui.account.value) || null;

    // --- Step 1: file --------------------------------------------------------

    const handleText = (text, name) => {
        const account = selectedAccount();
        if (!account) { setError(t('bankImport.errAccount')); return; }
        if (text.length > BANK_IMPORT_MAX_BYTES) { setError(t('bankImport.errTooBig')); return; }
        const delimiter = detectDelimiter(text);
        const parsed = parseCsv(text, delimiter);
        if (parsed.error) { setError(t('bankImport.errParse')); return; }
        if (parsed.rows.length === 0) { setError(t('bankImport.errEmpty')); return; }
        state.rows = parsed.rows;
        state.delimiter = delimiter;
        state.fileName = name;
        initMapping(account);
        showStep('Map');
        refreshMapping();
        ui.dateCol.focus();
    };

    const readFile = async file => {
        if (!file) return;
        if (file.size > BANK_IMPORT_MAX_BYTES) { setError(t('bankImport.errTooBig')); return; }
        let text;
        try { text = await file.text(); } catch { setError(t('bankImport.errEmpty')); return; }
        handleText(text, file.name);
    };

    // --- Step 2: mapping -----------------------------------------------------

    const headerRow = () => {
        const skip = Math.max(0, Number(ui.skip.value) || 0);
        return ui.hasHeader.checked ? (state.rows[skip] || []) : [];
    };

    const fillColumnSelect = (select, width, { none = false, value = -1 } = {}) => {
        select.textContent = '';
        if (none) select.appendChild(Object.assign(el('option', '', t('bankImport.noColumn')), { value: '' }));
        else select.appendChild(Object.assign(el('option', '', t('bankImport.chooseFormat')), { value: '' }));
        const header = headerRow();
        for (let i = 0; i < width; i++) {
            const named = Boolean(header[i]);
            const label = named ? `${i + 1}: ${header[i]}` : t('bankImport.columnN', { n: i + 1 });
            const option = Object.assign(el('option', '', label), { value: String(i) });
            // A header is the file's own text, not the app's: it is never translated.
            if (named) option.setAttribute('translate', 'no');
            select.appendChild(option);
        }
        select.value = value >= 0 ? String(value) : '';
    };

    const width = () => state.rows.reduce((n, r) => Math.max(n, r.length), 0);

    const columnValue = select => (select.value === '' ? undefined : Number(select.value));

    const readMapping = () => {
        const split = ui.modeSplit.checked;
        const mapping = {
            dateCol: columnValue(ui.dateCol), descCol: columnValue(ui.descCol),
            dateFormat: ui.dateFormat.value, invertSign: ui.invert.checked,
            hasHeader: ui.hasHeader.checked, skipLines: Math.max(0, Number(ui.skip.value) || 0)
        };
        if (split) { mapping.debitCol = columnValue(ui.debitCol); mapping.creditCol = columnValue(ui.creditCol); }
        else mapping.amountCol = columnValue(ui.amountCol);
        return mapping;
    };

    const applyMappingToControls = (mapping, cols) => {
        const w = width();
        ui.hasHeader.checked = mapping.hasHeader !== false;
        ui.skip.value = String(mapping.skipLines || 0);
        fillColumnSelect(ui.dateCol, w, { value: mapping.dateCol ?? -1 });
        fillColumnSelect(ui.descCol, w, { none: true, value: mapping.descCol ?? -1 });
        const split = Number.isInteger(mapping.debitCol) && Number.isInteger(mapping.creditCol);
        ui.modeSplit.checked = split;
        ui.modeSingle.checked = !split;
        fillColumnSelect(ui.amountCol, w, { value: mapping.amountCol ?? -1 });
        fillColumnSelect(ui.debitCol, w, { value: mapping.debitCol ?? -1 });
        fillColumnSelect(ui.creditCol, w, { value: mapping.creditCol ?? -1 });
        ui.dateFormat.value = mapping.dateFormat || '';
        ui.invert.checked = mapping.invertSign === true;
        ui.remember.checked = cols.remember;
    };

    // Starts from the account's saved mapping when the file still has its columns,
    // else from a guess at the header wording.
    function initMapping(account) {
        const saved = account.bankImportProfile ? profileToMapping(account.bankImportProfile, state.rows[account.bankImportProfile.skipLines || 0]) : null;
        if (saved) { applyMappingToControls(saved, { remember: true }); return; }
        const guessed = guessColumns(state.rows[0]);
        applyMappingToControls({ ...guessed, hasHeader: true, skipLines: 0, dateFormat: '' }, { remember: true });
        const col = columnValue(ui.dateCol);
        if (col !== undefined) {
            const samples = state.rows.slice(1, 40).map(r => r[col]);
            const guess = guessDateFormat(samples);
            ui.dateFormat.value = guess === 'iso' || guess === 'mdy' || guess === 'dmy' ? guess : '';
        }
    }

    // Re-reads the controls, re-parses the file with them and redraws the sample.
    function refreshMapping() {
        const mapping = readMapping();
        ui.amountCol.closest('.bank-import-field').classList.toggle('hidden', ui.modeSplit.checked);
        ui.debitCol.closest('.bank-import-field').classList.toggle('hidden', !ui.modeSplit.checked);
        ui.creditCol.closest('.bank-import-field').classList.toggle('hidden', !ui.modeSplit.checked);
        ui.remember.closest('.bank-import-field').classList.toggle('hidden', !ui.hasHeader.checked);

        const dateOk = mapping.dateCol !== undefined;
        const amountOk = ui.modeSplit.checked
            ? mapping.debitCol !== undefined && mapping.creditCol !== undefined
            : mapping.amountCol !== undefined;
        // An ambiguous date column makes the owner choose; it is never decided silently.
        let hint = '';
        if (dateOk) {
            const first = mapping.hasHeader ? mapping.skipLines + 1 : mapping.skipLines;
            const samples = state.rows.slice(first, first + 60).map(r => r[mapping.dateCol]);
            if (!mapping.dateFormat && guessDateFormat(samples) === 'ambiguous') hint = t('bankImport.formatAmbiguous');
        }
        ui.formatHint.textContent = hint;
        ui.formatHint.classList.toggle('hidden', !hint);

        state.parsed = null;
        ui.sample.textContent = '';
        ui.unreadable.textContent = '';
        ui.unreadable.classList.add('hidden');
        let message = '';
        if (!dateOk || !amountOk) message = t('bankImport.errNeedColumns');
        else if (!mapping.dateFormat) message = t('bankImport.errNeedDateFormat');
        else {
            const out = mapBankRows(state.rows, mapping);
            if (out.tooMany) message = t('bankImport.errTooMany');
            else if (out.rows.length === 0) message = t('bankImport.errNoRows');
            else { state.parsed = out; state.mapping = mapping; renderSample(out); }
        }
        setError(message);
        ui.next.disabled = !state.parsed;
    }

    function renderSample(out) {
        const table = el('table', 'bank-import-table');
        const head = el('tr');
        for (const key of ['colDate', 'colDesc', 'colAmount']) {
            const th = el('th', '', t(`bankImport.${key}`));
            th.scope = 'col';
            head.appendChild(th);
        }
        const thead = el('thead');
        thead.appendChild(head);
        table.appendChild(thead);
        const body = el('tbody');
        for (const row of out.rows.slice(0, SAMPLE_ROWS)) {
            const tr = el('tr');
            tr.appendChild(el('td', '', formatShortDate(row.date)));
            const desc = el('td', 'bank-import-desc', row.description);
            desc.setAttribute('translate', 'no');
            tr.appendChild(desc);
            tr.appendChild(el('td', 'bank-import-amount', formatCurrency(row.cents / 100)));
            body.appendChild(tr);
        }
        table.appendChild(body);
        const caption = el('caption', 'sr-only', t('bankImport.sampleCaption'));
        table.insertBefore(caption, thead);
        ui.sample.appendChild(table);
        if (out.errors.length > 0) {
            ui.unreadable.classList.remove('hidden');
            ui.unreadable.textContent = '';
            ui.unreadable.appendChild(el('summary', '', t('bankImport.unreadable', { count: out.errors.length })));
            const list = el('ul');
            for (const e of out.errors.slice(0, 20)) {
                list.appendChild(el('li', '', t('bankImport.unreadableLine', { line: e.line, reason: t(`bankImport.reason.${e.reason}`) })));
            }
            ui.unreadable.appendChild(list);
        }
    }

    // --- Step 3: preview -----------------------------------------------------

    const buildRequestRows = async () => {
        const numbered = withOccurrenceNumbers(state.parsed.rows);
        const rows = [];
        for (const r of numbered) {
            rows.push({ date: r.date, cents: r.cents, digest: await descriptionDigest(r.description), n: r.n });
        }
        return rows;
    };

    const goPreview = async () => {
        if (state.busy || !state.parsed) return;
        const account = selectedAccount();
        if (!account) { setError(t('bankImport.errAccount')); return; }
        state.busy = true;
        ui.next.disabled = true;
        setError('');
        try {
            let rows;
            try { rows = await buildRequestRows(); } catch { setError(t('bankImport.noCrypto')); return; }
            state.requestRows = rows;
            const res = await postImport(app, { accountId: account.id, rows, dryRun: true });
            if (res.status !== 200) { setError(errorText(res)); return; }
            state.plan = res.body;
            renderPreview();
            showStep('Preview');
            ui.go.focus();
        } finally {
            state.busy = false;
            ui.next.disabled = !state.parsed;
        }
    };

    const STATUS_TEXT = {
        new: () => t('bankImport.statusNew'),
        duplicate: () => t('bankImport.statusDuplicate')
    };

    const statusText = result => {
        if (result.status === 'matched') {
            return t('bankImport.statusMatched', { name: result.occurrence.name, date: formatShortDate(result.occurrence.date) });
        }
        if (result.status === 'review') return t(result.reason === 'transfer' ? 'bankImport.statusTransfer' : 'bankImport.statusAmbiguous');
        if (result.status === 'duplicate' && result.outcome === 'dismissed') return t('bankImport.statusDismissed');
        return (STATUS_TEXT[result.status] || (() => ''))();
    };

    function renderPreview() {
        const { counts, results } = state.plan;
        ui.summary.textContent = '';
        for (const [key, value] of [['summaryMatched', counts.matched], ['summaryNew', counts.new],
            ['summaryReview', counts.review], ['summaryDuplicate', counts.duplicate]]) {
            ui.summary.appendChild(el('li', '', t(`bankImport.${key}`, { count: value })));
        }
        ui.rows.textContent = '';
        const table = el('table', 'bank-import-table');
        table.appendChild(el('caption', 'sr-only', t('bankImport.previewCaption')));
        const head = el('tr');
        for (const key of ['colInclude', 'colDate', 'colDesc', 'colAmount', 'colResult']) {
            const th = el('th', '', t(`bankImport.${key}`));
            th.scope = 'col';
            head.appendChild(th);
        }
        const thead = el('thead');
        thead.appendChild(head);
        table.appendChild(thead);
        const body = el('tbody');
        results.forEach((result, i) => {
            const row = state.parsed.rows[i];
            const tr = el('tr', `bank-import-row bank-import-row--${result.status}`);
            const include = el('td');
            if (result.status === 'matched' || result.status === 'new') {
                const box = el('input');
                box.type = 'checkbox';
                box.checked = true;
                box.dataset.rowIndex = String(i);
                box.setAttribute('aria-label', t('bankImport.includeAria', { line: row.line }));
                include.appendChild(box);
            } else if (result.status === 'review') {
                const select = el('select');
                select.dataset.rowIndex = String(i);
                select.setAttribute('aria-label', t('bankImport.decisionAria', { line: row.line }));
                for (const [value, key] of [['skip', 'decisionSkip'], ['new', 'decisionNew'], ['dismiss', 'decisionDismiss']]) {
                    select.appendChild(Object.assign(el('option', '', t(`bankImport.${key}`)), { value }));
                }
                // A transfer leg is never linked alone (it would unbalance the pair).
                if (result.reason !== 'transfer') {
                    for (const c of result.candidates) {
                        const label = t('bankImport.decisionLink', { name: c.name, date: formatShortDate(c.date) });
                        select.appendChild(Object.assign(el('option', '', label), { value: `link:${c.key}` }));
                    }
                }
                include.appendChild(select);
            }
            tr.appendChild(include);
            tr.appendChild(el('td', '', formatShortDate(row.date)));
            const desc = el('td', 'bank-import-desc', row.description);
            desc.setAttribute('translate', 'no');
            tr.appendChild(desc);
            tr.appendChild(el('td', 'bank-import-amount', formatCurrency(row.cents / 100)));
            tr.appendChild(el('td', '', statusText(result)));
            body.appendChild(tr);
        });
        table.appendChild(body);
        ui.rows.appendChild(table);
    }

    // --- Step 4: import ------------------------------------------------------

    const collectChoices = () => {
        const excluded = [];
        const decisions = {};
        ui.rows.querySelectorAll('input[type="checkbox"][data-row-index]').forEach(box => {
            if (!box.checked) excluded.push(Number(box.dataset.rowIndex));
        });
        ui.rows.querySelectorAll('select[data-row-index]').forEach(select => {
            const index = Number(select.dataset.rowIndex);
            if (select.value === 'new' || select.value === 'dismiss') decisions[index] = select.value;
            else if (select.value.startsWith('link:')) decisions[index] = { link: select.value.slice(5) };
        });
        return { excluded, decisions };
    };

    const rememberMapping = account => {
        if (!ui.remember.checked || !ui.hasHeader.checked) return;
        const profile = mappingToProfile(state.mapping, headerRow());
        if (!profile) return;
        account.bankImportProfile = profile;
        pgPatch(app, `/api/accounts/${account.id}`, account);
    };

    const runImport = async () => {
        if (state.busy || !state.plan) return;
        const account = selectedAccount();
        if (!account) return;
        state.busy = true;
        ui.go.disabled = true;
        setError('');
        try {
            const { excluded, decisions } = collectChoices();
            const res = await trackWrite(() => postImport(app, {
                accountId: account.id, rows: state.requestRows, excluded, decisions, dryRun: false
            }));
            if (res.status !== 200) { setError(errorText(res)); return; }
            rememberMapping(account);
            // Adopt what the server now holds (new posted rows and transactions).
            await loadFromPostgres(app);
            if (typeof app.updateUI === 'function') app.updateUI();
            if (typeof app.refreshCurrentPageData === 'function') app.refreshCurrentPageData();
            const { posted, manual, dismissed } = res.body.created;
            ui.doneText.textContent = '';
            if (posted + manual + dismissed === 0) ui.doneText.appendChild(el('li', '', t('bankImport.doneNothing')));
            else {
                ui.doneText.appendChild(el('li', '', t('bankImport.donePosted', { count: posted })));
                ui.doneText.appendChild(el('li', '', t('bankImport.doneManual', { count: manual })));
                if (dismissed > 0) ui.doneText.appendChild(el('li', '', t('bankImport.doneDismissed', { count: dismissed })));
            }
            showStep('Done');
            ui.done.focus();
        } finally {
            state.busy = false;
            ui.go.disabled = false;
        }
    };

    // --- Wiring --------------------------------------------------------------

    ui.account.innerHTML = buildAccountOptionsHtml(app.accounts, accountId, { emptyLabel: t('bankImport.selectAccount') });
    ui.file.value = '';
    ui.file.onchange = () => readFile(ui.file.files && ui.file.files[0]);
    ui.drop.ondragover = e => { e.preventDefault(); ui.drop.classList.add('bank-import-drop--over'); };
    ui.drop.ondragleave = () => ui.drop.classList.remove('bank-import-drop--over');
    ui.drop.ondrop = e => {
        e.preventDefault();
        ui.drop.classList.remove('bank-import-drop--over');
        readFile(e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]);
    };
    ui.drop.onclick = () => ui.file.click();
    ui.drop.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ui.file.click(); } };
    for (const control of [ui.hasHeader, ui.skip, ui.dateCol, ui.descCol, ui.modeSingle, ui.modeSplit, ui.amountCol,
        ui.debitCol, ui.creditCol, ui.dateFormat, ui.invert]) {
        control.onchange = () => {
            // Changing which line is the header re-labels the column choices.
            if (control === ui.hasHeader || control === ui.skip) applyMappingToControls({ ...readMapping() }, { remember: ui.remember.checked });
            refreshMapping();
        };
    }
    ui.next.onclick = goPreview;
    ui.go.onclick = runImport;
    ui.back.onclick = () => showStep(state.step === 'Preview' ? 'Map' : 'File');
    ui.done.onclick = close;
    ui.close.onclick = close;
    modal.onclick = event => { if (event.target === modal) close(); };
    modal.onkeydown = event => {
        if (event.key === 'Escape') { event.preventDefault(); close(); return; }
        if (event.key === 'Tab') {
            const focusable = [...modal.querySelectorAll('button, input, select, [tabindex]:not([tabindex="-1"])')]
                .filter(f => !f.disabled && f.offsetParent !== null && !(f.type === 'radio' && !f.checked));
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (!first || !last) return;
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
    };

    showStep('File');
    ui.next.disabled = true;
    ui.go.disabled = false;
    modal.classList.add('flex-visible');
    modal.classList.remove('hidden');
    if (csvText !== null) handleText(csvText, fileName);
    else focusSoon(() => (ui.account.value ? ui.drop : ui.account), 30);
}
