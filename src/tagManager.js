// #932: Settings > Advanced > Tags. Lists every tag in use with how many
// records hold it, and renames one everywhere (renaming it to a tag already in
// use merges the two). The rename is one server request, applied in one
// transaction with an audit row per record (server/src/routes/tags.js); the
// app then reloads its data, because every changed record has a new row version.
import { escapeHtml, withBusy } from './utils.js';
import { t, plural } from './i18n.js';
import { sanitizeTag } from './sanitizers.js';
import { pgPost } from './postgresSync.js';
import { loadFromPostgres } from './storage.js';
import { collectTags } from './tags.js';

const TAGGED_COLLECTIONS = ['manualTransactions', 'recurringTemplates', 'debts', 'postedTransactions'];

/** How many records hold each tag (case aside), keyed by lower case. */
export function countTagUse(app) {
    const counts = new Map();
    for (const field of TAGGED_COLLECTIONS) {
        for (const record of Array.isArray(app?.[field]) ? app[field] : []) {
            const seen = new Set();
            for (const tag of Array.isArray(record?.tags) ? record.tags : []) {
                const key = String(tag).toLowerCase();
                if (seen.has(key)) continue;
                seen.add(key);
                counts.set(key, (counts.get(key) || 0) + 1);
            }
        }
    }
    return counts;
}

function rowHtml(tag, count) {
    return `<li class="tag-manager-row" data-tag="${escapeHtml(tag)}">
        <span class="tag-chip">${escapeHtml(tag)}</span>
        <span class="tag-manager-count">${escapeHtml(plural('tags.recordCount', count))}</span>
        <button type="button" class="btn btn-secondary btn-small" data-tag-rename aria-label="${escapeHtml(t('tags.renameAria', { tag }))}">${escapeHtml(t('tags.rename'))}</button>
    </li>`;
}

function formHtml(tag) {
    return `<form class="tag-manager-form" data-tag-form novalidate>
        <label for="tagRenameInput">${escapeHtml(t('tags.renameLabel', { tag }))}</label>
        <input type="text" id="tagRenameInput" class="form-control" maxlength="30" list="tagOptions" autocomplete="off" value="${escapeHtml(tag)}" aria-describedby="tagRenameHint tagRenameError">
        <p class="form-hint" id="tagRenameHint">${escapeHtml(t('tags.renameHint'))}</p>
        <p class="field-error hidden" id="tagRenameError" role="alert"></p>
        <div class="tag-manager-actions">
            <button type="submit" class="btn btn-primary btn-small">${escapeHtml(t('common.save'))}</button>
            <button type="button" class="btn btn-secondary btn-small" data-tag-cancel>${escapeHtml(t('common.cancel'))}</button>
        </div>
    </form>`;
}

export function renderTagManager(app) {
    const list = document.getElementById('tagManagerList');
    const empty = document.getElementById('tagManagerEmpty');
    if (!list) return;
    const counts = countTagUse(app);
    const tags = collectTags(app);
    list.innerHTML = tags.map(tag => rowHtml(tag, counts.get(tag.toLowerCase()) || 0)).join('');
    empty?.classList.toggle('hidden', tags.length > 0);
    if (list.dataset.bound) return;
    list.dataset.bound = '1';
    list.addEventListener('click', e => {
        const renameBtn = e.target.closest('[data-tag-rename]');
        if (renameBtn) { openRename(app, renameBtn.closest('[data-tag]')); return; }
        if (e.target.closest('[data-tag-cancel]')) renderTagManager(app);
    });
    list.addEventListener('submit', e => {
        const form = e.target.closest('[data-tag-form]');
        if (!form) return;
        e.preventDefault();
        submitRename(app, form);
    });
    list.addEventListener('keydown', e => {
        if (e.key === 'Escape' && e.target.closest('[data-tag-form]')) {
            // Closes the form, not the Settings dialog around it.
            e.preventDefault();
            e.stopPropagation();
            const tag = e.target.closest('[data-tag]')?.getAttribute('data-tag');
            renderTagManager(app);
            list.querySelector(`[data-tag="${CSS.escape(tag || '')}"] [data-tag-rename]`)?.focus();
        }
    });
}

function openRename(app, row) {
    if (!row) return;
    renderTagManager(app); // one form at a time
    const fresh = document.querySelector(`#tagManagerList [data-tag="${CSS.escape(row.getAttribute('data-tag'))}"]`);
    if (!fresh) return;
    fresh.innerHTML = formHtml(fresh.getAttribute('data-tag'));
    const input = fresh.querySelector('#tagRenameInput');
    input?.focus();
    input?.select();
}

async function submitRename(app, form) {
    const row = form.closest('[data-tag]');
    const from = row?.getAttribute('data-tag') || '';
    const input = form.querySelector('#tagRenameInput');
    const error = form.querySelector('#tagRenameError');
    const to = sanitizeTag(input?.value);
    const status = document.getElementById('tagManagerStatus');
    const fail = message => {
        if (error) { error.textContent = message; error.classList.remove('hidden'); }
        input?.setAttribute('aria-invalid', 'true');
        input?.focus();
    };
    if (!to) { fail(t('tags.errRenameEmpty')); return; }
    if (to === from) { renderTagManager(app); return; }
    const merging = collectTags(app).some(tag => tag.toLowerCase() === to.toLowerCase() && tag.toLowerCase() !== from.toLowerCase());
    await withBusy(form, async () => {
        try {
            const result = await pgPost(app, '/api/tags/rename', { from, to });
            await loadFromPostgres(app);
            app.refreshCurrentPageData?.();
            renderTagManager(app);
            const changed = Object.values(result?.updated || {}).reduce((sum, n) => sum + (Number(n) || 0), 0);
            if (status) {
                status.textContent = t(merging ? 'tags.mergedStatus' : 'tags.renamedStatus', { from, to, count: changed })
                    + (result?.skipped ? ` ${plural('tags.skippedStatus', result.skipped)}` : '');
            }
            document.querySelector(`#tagManagerList [data-tag="${CSS.escape(to)}"] [data-tag-rename]`)?.focus();
        } catch {
            fail(t('tags.errRename'));
        }
    });
}
