// Attachments (#934): the "Files" button on a debt, an account, a Ledger row
// (a manual or posted transaction) and a reconciliation, and the dialog that
// lists, previews, adds and deletes that record's files.
//
// The files are on the server (routes/attachments.js); the page holds only the
// per-record counts from GET /api/attachments/summary (app.attachmentCounts,
// loaded with everything else) and, while the dialog is open, blob: URLs for
// the previews, revoked when it closes. Nothing goes in browser storage.
//
// Only page modules import this file (debts.js, accounts.js, ledger.js,
// reconciliation.js, setupWizard.js), so it stays off the first paint.

import { t } from './i18n.js';
import { escapeHtml, formatShortDate, withBusy, discardBody } from './utils.js';
import { getCsrfCookie } from './storage.js';
import { trackWrite, DATA_WRITTEN_EVENT } from './postgresSync.js';
import { requestLogin } from './loginGate.js';
import { makeBackgroundInert, rememberFocus, restoreFocus, focusSoon } from './overlayFocus.js';
import { formatBytes } from './backupStatusSection.js';

export const OWNER_TYPES = ['debt', 'account', 'manualTransaction', 'postedTransaction', 'reconciliation'];
const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.heic,application/pdf,image/jpeg,image/png,image/webp,image/heic';
// The server's answer codes that have their own message (anything else is attach.error.generic).
const ERROR_CODES = ['FILE_TOO_LARGE', 'QUOTA_EXCEEDED', 'UNSUPPORTED_FILE_TYPE', 'UNPARSABLE_IMAGE', 'NOT_FOUND', 'RATE_LIMITED'];

/** How many files the record has, from the counts loaded at boot (and kept current here). */
export function attachmentCount(app, ownerType, ownerId) {
    const n = app?.attachmentCounts?.[ownerType]?.[String(ownerId)];
    return Number.isInteger(n) && n > 0 ? n : 0;
}

function buttonText(count) {
    return count > 0 ? t('attach.buttonCount', { count }) : t('attach.button');
}

/**
 * The record's "Files" button. `name` is the record's name, for the
 * accessible label and the dialog's title. Nothing for a record with no id.
 */
export function attachmentButtonHtml(app, ownerType, ownerId, name, className = 'btn btn-secondary btn-small') {
    if (!OWNER_TYPES.includes(ownerType) || !Number.isInteger(Number(ownerId)) || Number(ownerId) <= 0) return '';
    const text = buttonText(attachmentCount(app, ownerType, ownerId));
    return `<button type="button" class="${className} attach-btn" data-attach-owner-type="${ownerType}" data-attach-owner-id="${Number(ownerId)}" data-attach-owner-name="${escapeHtml(name || '')}" aria-label="${escapeHtml(t('attach.buttonAria', { label: text, name: name || '' }))}">${escapeHtml(text)}</button>`;
}

// Every button for the record shows the new count (the Ledger can show a record twice).
function refreshButtons(app, ownerType, ownerId) {
    const text = buttonText(attachmentCount(app, ownerType, ownerId));
    for (const btn of document.querySelectorAll(`[data-attach-owner-type="${ownerType}"][data-attach-owner-id="${Number(ownerId)}"]`)) {
        btn.textContent = text;
        btn.setAttribute('aria-label', t('attach.buttonAria', { label: text, name: btn.dataset.attachOwnerName || '' }));
    }
}

function setCount(app, ownerType, ownerId, count) {
    if (!app) return;
    const counts = app.attachmentCounts && typeof app.attachmentCounts === 'object' ? app.attachmentCounts : {};
    const forType = { ...(counts[ownerType] || {}) };
    if (count > 0) forType[String(ownerId)] = count; else delete forType[String(ownerId)];
    app.attachmentCounts = { ...counts, [ownerType]: forType };
}

// Other tabs refresh on this, as they do after any write (liveRefresh.js).
function announceWrite(method, path) {
    window.dispatchEvent(new CustomEvent(DATA_WRITTEN_EVENT, { detail: { method, path } }));
}

// One request, sent again once after a sign-in if the session had expired.
async function send(app, makeRequest) {
    let res = await makeRequest();
    if (res.status === 401) {
        await discardBody(res);
        await requestLogin(app);
        res = await makeRequest();
    }
    return res;
}

async function errorCode(res) {
    try {
        const body = await res.json();
        return typeof body?.error?.code === 'string' ? body.error.code : null;
    } catch {
        return null;
    }
}

function errorMessage(code, usage) {
    // Without the usage figures there is no limit to quote ("up to 0 B" would be wrong).
    if (code === 'FILE_TOO_LARGE') return usage?.maxFile > 0 ? t('attach.error.FILE_TOO_LARGE', { max: formatBytes(usage.maxFile) }) : t('attach.error.generic');
    return ERROR_CODES.includes(code) ? t(`attach.error.${code}`) : t('attach.error.generic');
}

function usageText(usage) {
    return t('attach.usageDialog', { used: formatBytes(usage.used), quota: formatBytes(usage.quota), max: formatBytes(usage.maxFile) });
}

async function fetchUsage(app) {
    const res = await send(app, () => fetch('/api/attachments/usage', { cache: 'no-store' }));
    if (!res.ok) { await discardBody(res); return null; }
    const u = await res.json();
    return [u?.used, u?.quota, u?.maxFile].every(Number.isFinite) ? u : null;
}

/** Settings > Backup: the space the files use. */
export async function renderAttachmentUsage(app = window.app) {
    const el = document.getElementById('attachmentUsageLine');
    if (!el) return;
    try {
        const usage = await fetchUsage(app);
        el.textContent = usage ? t('attach.usage', { used: formatBytes(usage.used), quota: formatBytes(usage.quota) }) : '';
    } catch {
        el.textContent = '';
    }
}

function itemElement(row, onDelete) {
    const li = document.createElement('li');
    li.className = 'attach-item';
    li.dataset.attachId = String(row.id);
    // The server lists a row whose file is not on its volume (a restore
    // without its files) with exists: false: no preview and no download then.
    const missing = row.exists === false;
    if (missing) li.classList.add('attach-item--missing');
    if (row.hasThumbnail && !missing) {
        const img = document.createElement('img');
        img.className = 'attach-thumb';
        img.alt = ''; // the name is right beside it
        img.width = 48;
        img.height = 48;
        li.appendChild(img);
    } else {
        const icon = document.createElement('span');
        icon.className = 'attach-thumb attach-thumb--none';
        icon.setAttribute('aria-hidden', 'true');
        icon.textContent = row.mime === 'application/pdf' ? 'PDF' : 'IMG';
        li.appendChild(icon);
    }
    const meta = document.createElement('div');
    meta.className = 'attach-meta';
    const name = document.createElement('span');
    name.className = 'attach-name';
    name.textContent = row.fileName;
    const detail = document.createElement('span');
    detail.className = 'attach-detail';
    detail.textContent = t('attach.detail', { size: formatBytes(row.size), date: formatShortDate(row.createdAt) });
    meta.append(name, detail);
    if (missing) {
        const note = document.createElement('span');
        note.className = 'attach-missing';
        note.textContent = t('attach.fileMissing');
        meta.appendChild(note);
    }

    const actions = document.createElement('div');
    actions.className = 'attach-actions';
    const download = document.createElement('a');
    download.className = 'btn btn-secondary btn-small attach-download';
    download.href = `/api/attachments/${Number(row.id)}`;
    download.setAttribute('download', '');
    download.textContent = t('attach.download');
    download.setAttribute('aria-label', t('attach.downloadAria', { name: row.fileName }));
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn btn-danger btn-small';
    del.dataset.attachDelete = '';
    del.textContent = t('common.delete');
    del.setAttribute('aria-label', t('attach.deleteAria', { name: row.fileName }));
    if (missing) actions.append(del);
    else actions.append(download, del);

    // Asked in the row itself: a second dialog over this one would be inert.
    const confirm = document.createElement('div');
    confirm.className = 'attach-confirm hidden';
    const question = document.createElement('span');
    question.textContent = t('attach.deleteConfirm', { name: row.fileName });
    const yes = document.createElement('button');
    yes.type = 'button';
    yes.className = 'btn btn-danger btn-small';
    yes.dataset.attachConfirmDelete = '';
    yes.textContent = t('common.delete');
    yes.setAttribute('aria-label', t('attach.deleteAria', { name: row.fileName }));
    const no = document.createElement('button');
    no.type = 'button';
    no.className = 'btn btn-secondary btn-small';
    no.dataset.attachCancelDelete = '';
    no.textContent = t('common.cancel');
    confirm.append(question, yes, no);

    del.onclick = () => { actions.classList.add('hidden'); confirm.classList.remove('hidden'); no.focus(); };
    no.onclick = () => { confirm.classList.add('hidden'); actions.classList.remove('hidden'); del.focus(); };
    yes.onclick = () => onDelete(row, li);

    li.append(meta, actions, confirm);
    return li;
}

/**
 * Open the dialog for one record. `opener` is the button that opened it
 * (focus goes back to it, or to the record's button if the page re-rendered).
 */
export async function openAttachmentsDialog(app, ownerType, ownerId, name, opener = null) {
    if (!OWNER_TYPES.includes(ownerType)) return null;
    const id = Number(ownerId);
    document.getElementById('attachmentsModal')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    const modal = document.createElement('div');
    modal.id = 'attachmentsModal';
    modal.className = 'modal-overlay flex-visible';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', 'attachmentsModalTitle');
    modal.setAttribute('tabindex', '-1');
    modal.setAttribute('aria-busy', 'true');
    modal.innerHTML = `<div class="modal-content attach-modal">
        <h3 class="modal-subtitle" id="attachmentsModalTitle">${escapeHtml(t('attach.title', { name: name || '' }))}</h3>
        <p class="modal-helper-text" id="attachUsage"></p>
        <p class="modal-helper-text">${escapeHtml(t('attach.help'))}</p>
        <ul id="attachList" class="attach-list" aria-labelledby="attachmentsModalTitle"></ul>
        <p class="modal-helper-text attach-empty hidden" id="attachEmpty">${escapeHtml(t('attach.empty'))}</p>
        <p class="attach-error" id="attachError" role="alert"></p>
        <div class="modal-actions">
            <button type="button" class="btn btn-primary" id="attachAddBtn">${escapeHtml(t('attach.add'))}</button>
            <input type="file" id="attachFileInput" accept="${ACCEPT}" hidden aria-hidden="true">
            <button type="button" class="btn btn-secondary" data-modal-close>${escapeHtml(t('common.close'))}</button>
        </div>
    </div>`;
    document.body.appendChild(modal);
    const returnTo = opener || rememberFocus(modal);
    const releaseInert = makeBackgroundInert(modal);
    const list = modal.querySelector('#attachList');
    const empty = modal.querySelector('#attachEmpty');
    const errorEl = modal.querySelector('#attachError');
    const usageEl = modal.querySelector('#attachUsage');
    const input = modal.querySelector('#attachFileInput');
    const previews = [];
    let usage = null;
    let closed = false;

    const busy = () => modal.getAttribute('aria-busy') === 'true';
    // The first load only reads: closing then is fine (its answer is ignored).
    // An upload or delete in flight keeps the dialog open until it is done.
    let loading = true;
    const canClose = () => loading || !busy();
    // While busy the buttons are disabled, which drops focus to the page; bring it back
    // into the dialog, or Escape and Tab would no longer reach it.
    const keepFocusInside = () => {
        if (!closed && !modal.contains(document.activeElement)) modal.querySelector('#attachAddBtn')?.focus();
    };
    const showError = (text) => { errorEl.textContent = text || ''; };
    const showUsage = () => { usageEl.textContent = usage ? usageText(usage) : ''; };
    const syncEmpty = () => empty.classList.toggle('hidden', list.children.length > 0);
    const countChanged = () => {
        setCount(app, ownerType, id, list.children.length);
        refreshButtons(app, ownerType, id);
    };

    const close = () => {
        if (closed) return;
        closed = true;
        previews.forEach(url => URL.revokeObjectURL(url));
        releaseInert();
        modal.remove();
        const target = returnTo && returnTo.isConnected
            ? returnTo
            : document.querySelector(`[data-attach-owner-type="${ownerType}"][data-attach-owner-id="${id}"]`);
        if (target) restoreFocus(target);
    };

    const loadPreview = async (row, li) => {
        const img = li.querySelector('img.attach-thumb');
        if (!img) return;
        try {
            const res = await fetch(`/api/attachments/${Number(row.id)}/thumbnail`, { cache: 'no-store' });
            if (!res.ok) { await discardBody(res); return; }
            const blob = await res.blob();
            if (closed) return;
            const url = URL.createObjectURL(blob);
            previews.push(url);
            img.src = url;
        } catch { /* no preview; the file is still listed */ }
    };

    const addRow = (row) => {
        const li = itemElement(row, onDelete);
        list.prepend(li);
        syncEmpty();
        loadPreview(row, li);
        return li;
    };

    async function onDelete(row, li) {
        await withBusy(modal, async () => {
            showError('');
            const res = await trackWrite(() => send(app, () => fetch(`/api/attachments/${Number(row.id)}`, {
                method: 'DELETE', headers: { 'X-CSRF-Token': getCsrfCookie() }
            })));
            if (!res.ok && res.status !== 404) {
                showError(errorMessage(await errorCode(res), usage));
                return;
            }
            await discardBody(res);
            li.remove();
            syncEmpty();
            countChanged();
            if (usage) { usage = { ...usage, used: Math.max(0, usage.used - (Number(row.size) || 0)) }; showUsage(); }
            announceWrite('DELETE', '/api/attachments');
        });
        keepFocusInside();
    }

    const upload = async (file) => {
        showError('');
        if (usage && file.size > usage.maxFile) { showError(errorMessage('FILE_TOO_LARGE', usage)); return; }
        if (usage && usage.used + file.size > usage.quota) { showError(errorMessage('QUOTA_EXCEEDED', usage)); return; }
        await withBusy(modal, async () => {
            const query = `ownerType=${encodeURIComponent(ownerType)}&ownerId=${id}`;
            const res = await trackWrite(() => send(app, () => {
                const body = new FormData();
                body.append('file', file, file.name);
                return fetch(`/api/attachments?${query}`, { method: 'POST', headers: { 'X-CSRF-Token': getCsrfCookie() }, body });
            }));
            if (res.status !== 201) {
                showError(errorMessage(await errorCode(res), usage));
                return;
            }
            const row = await res.json();
            addRow(row);
            countChanged();
            if (usage) { usage = { ...usage, used: usage.used + (Number(row.size) || 0) }; showUsage(); }
            announceWrite('POST', '/api/attachments');
        });
        keepFocusInside();
    };

    modal.querySelector('#attachAddBtn').onclick = () => { if (!busy()) input.click(); };
    input.onchange = () => {
        const [file] = input.files || [];
        input.value = '';
        if (file) upload(file);
    };
    modal.querySelector('[data-modal-close]').onclick = () => { if (canClose()) close(); };
    modal.onclick = e => { if (e.target === modal && canClose()) close(); };
    modal.onkeydown = e => {
        if (e.key === 'Escape') { e.preventDefault(); if (canClose()) close(); return; }
        if (e.key === 'Tab') {
            const focusable = Array.from(modal.querySelectorAll('button:not([disabled]), a[href]'))
                .filter(el => el.getClientRects().length > 0);
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (!first || !last) return;
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
    };
    modal.focus();
    focusSoon(() => modal.querySelector('#attachAddBtn'), 30);

    try {
        const query = `ownerType=${encodeURIComponent(ownerType)}&ownerId=${id}`;
        const [res, u] = await Promise.all([
            send(app, () => fetch(`/api/attachments?${query}`, { cache: 'no-store' })),
            fetchUsage(app).catch(() => null)
        ]);
        usage = u;
        showUsage();
        if (!res.ok) {
            showError(errorMessage(await errorCode(res), usage));
        } else {
            const rows = await res.json();
            if (!closed && Array.isArray(rows)) {
                // Newest first: each row goes to the top.
                [...rows].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)) || a.id - b.id).forEach(addRow);
                // The server's list is the truth: correct a count that was out of date.
                countChanged();
            }
        }
    } catch {
        showError(t('attach.error.generic'));
    } finally {
        loading = false;
        syncEmpty();
        modal.setAttribute('aria-busy', 'false');
    }
    return modal;
}

// One click handler for every "Files" button, wherever a page put it.
function onDocumentClick(e) {
    const btn = e.target?.closest?.('[data-attach-owner-type]');
    if (!btn || !window.app) return;
    e.preventDefault();
    e.stopPropagation();
    openAttachmentsDialog(window.app, btn.dataset.attachOwnerType, Number(btn.dataset.attachOwnerId), btn.dataset.attachOwnerName || '', btn);
}

if (typeof document !== 'undefined' && !window.__attachClickInstalled) {
    window.__attachClickInstalled = true;
    // Capture phase: a row's own click handler (the Ledger's, a card's) never sees it.
    document.addEventListener('click', onDocumentClick, true);
}
