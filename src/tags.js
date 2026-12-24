// #932: tags on manual transactions, recurring templates, debts and posted
// rows. The rules for one tag (and the cap of 10) are sanitizeTag/sanitizeTags
// in sanitizers.js; this module is the UI: the list of tags in use, the chips
// a Ledger row shows, and the chip editor on the record forms. It loads with
// the pages that use it, never on the first page.
import { escapeHtml } from './utils.js';
import { t } from './i18n.js';
import { sanitizeTag, sanitizeTags, TAG_MAX_COUNT, TAG_MAX_LENGTH } from './sanitizers.js';

const TAGGED_COLLECTIONS = ['manualTransactions', 'recurringTemplates', 'debts', 'postedTransactions'];
const OPTIONS_ID = 'tagOptions';

/** Every tag in use, case-insensitively unique (the first spelling seen), sorted. */
export function collectTags(app) {
    const byKey = new Map();
    for (const field of TAGGED_COLLECTIONS) {
        for (const record of Array.isArray(app?.[field]) ? app[field] : []) {
            for (const tag of Array.isArray(record?.tags) ? record.tags : []) {
                const key = String(tag).toLowerCase();
                if (tag && !byKey.has(key)) byKey.set(key, tag);
            }
        }
    }
    return [...byKey.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

/** A row's tags as read-only chips (no markup when it has none). */
export function tagChipsHtml(tags) {
    if (!Array.isArray(tags) || !tags.length) return '';
    return ` <span class="tag-chips" role="list" aria-label="${escapeHtml(t('tags.listAria'))}">${
        tags.map(tag => `<span class="tag-chip" role="listitem">${escapeHtml(tag)}</span>`).join('')}</span>`;
}

// One datalist for every tag field, refreshed when a field is shown.
function refreshTagOptions(app) {
    let list = document.getElementById(OPTIONS_ID);
    if (!list) {
        list = document.createElement('datalist');
        list.id = OPTIONS_ID;
        document.body.appendChild(list);
    }
    list.replaceChildren(...collectTags(app).map(tag => {
        const opt = document.createElement('option');
        opt.value = tag;
        return opt;
    }));
}

// The editor's tags live with its element, so a re-render that keeps the
// element keeps them.
const state = new WeakMap();

function renderChips(root) {
    const tags = state.get(root) || [];
    const id = root.id;
    const chips = root.querySelector('.tag-chips--edit');
    chips.innerHTML = tags.map((tag, i) => `<li class="tag-chip">${escapeHtml(tag)}<button type="button" class="tag-chip-remove" data-tag-remove="${i}" aria-label="${escapeHtml(t('tags.removeAria', { tag }))}">×</button></li>`).join('');
    chips.classList.toggle('hidden', !tags.length);
    const input = root.querySelector(`#${id}Input`);
    if (input) input.disabled = tags.length >= TAG_MAX_COUNT;
}

function showError(root, message) {
    const el = root.querySelector('.field-error');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('hidden', !message);
}

function addPending(root) {
    const input = root.querySelector(`#${root.id}Input`);
    const parts = String(input?.value || '').split(/[,;]/).map(sanitizeTag).filter(Boolean);
    if (!parts.length) { if (input) input.value = ''; return false; }
    const before = state.get(root) || [];
    const next = sanitizeTags([...before, ...parts]);
    const dropped = before.length + parts.length - next.length;
    state.set(root, next);
    input.value = '';
    renderChips(root);
    // A repeat is silently merged; only running out of room is reported.
    const repeats = parts.filter(p => before.some(b => b.toLowerCase() === p.toLowerCase())).length;
    showError(root, dropped > repeats ? t('tags.errMax', { count: TAG_MAX_COUNT }) : '');
    return true;
}

/**
 * Turns `<div class="tag-field" id="…"></div>` into a tag editor, once; later
 * calls only refresh the suggestions, so a re-render keeps what was entered.
 * The input is `#<id>Input`.
 */
export function ensureTagField(app, root) {
    if (!root) return null;
    refreshTagOptions(app);
    if (root.dataset.tagMounted !== 'true') {
        const id = root.id;
        root.innerHTML = `<label for="${id}Input">${escapeHtml(t('tags.label'))}</label>
            <ul class="tag-chips tag-chips--edit hidden" aria-label="${escapeHtml(t('tags.listAria'))}"></ul>
            <input type="text" id="${id}Input" list="${OPTIONS_ID}" maxlength="${TAG_MAX_LENGTH * 3}" autocomplete="off" aria-describedby="${id}Hint">
            <p class="form-hint" id="${id}Hint">${escapeHtml(t('tags.hint', { count: TAG_MAX_COUNT }))}</p>
            <p class="field-error hidden" role="alert"></p>`;
        root.dataset.tagMounted = 'true';
        const input = root.querySelector(`#${id}Input`);
        input.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
                // Enter with text adds the tag and goes no further (a dialog's
                // Enter-to-save must not fire); Enter in an empty box submits.
                if (e.key !== 'Enter' || input.value.trim()) { e.preventDefault(); e.stopPropagation(); }
                addPending(root);
            } else if (e.key === 'Backspace' && !input.value) {
                const list = state.get(root) || [];
                if (list.length) { state.set(root, list.slice(0, -1)); renderChips(root); }
            }
        });
        // A suggestion picked from the list adds at once. Leaving the box does
        // not: the chips would grow under the pointer and swallow a click on
        // Save. Text still in the box is added when the form reads the field.
        input.addEventListener('input', e => {
            if (e.inputType === 'insertReplacementText' || e.inputType === undefined) addPending(root);
        });
        root.addEventListener('click', e => {
            const btn = e.target.closest('[data-tag-remove]');
            if (!btn) return;
            const list = [...(state.get(root) || [])];
            list.splice(Number(btn.dataset.tagRemove), 1);
            state.set(root, list);
            renderChips(root);
            showError(root, '');
            input.disabled = false;
            input.focus();
        });
    }
    if (!state.has(root)) { state.set(root, []); renderChips(root); }
    return root;
}

/** Sets the editor's tags (an edit opening, or [] after a save), mounting it if needed. */
export function setTagField(app, root, tags = []) {
    if (!ensureTagField(app, root)) return null;
    const input = root.querySelector(`#${root.id}Input`);
    if (input) input.value = '';
    state.set(root, sanitizeTags(tags));
    showError(root, '');
    renderChips(root);
    return root;
}

/** The editor's tags, with any text still in its input added. */
export function readTagField(root) {
    if (!root || root.dataset.tagMounted !== 'true') return null;
    addPending(root);
    return [...(state.get(root) || [])];
}
