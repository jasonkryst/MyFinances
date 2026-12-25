// Ledger logic: rendering, amount overrides

import { formatCurrency, escapeHtml, formatShortDate, buildPersonPillsHtml, isCollapsibleOpen, buildFiltersLabel, todayISO } from './utils.js';
import { t, plural, categoryLabel, accountTypeLabel, getIntlLocale } from './i18n.js';
import { getSetting, setSetting, RECONCILIATION_ADJUSTS_BALANCE, LEDGER_TABLE_COLUMNS, LEDGER_HIDDEN_COLUMNS, isValidLedgerHiddenColumns } from './settings.js';
import { getFilteredSortedLedgerTransactions, getLedgerTransactions } from './ledgerTransactions.js';
import { clearLedgerAmountOverride, openLedgerOverrideModal } from './ledgerOverrides.js';
import { setLedgerCleared, getPostedDate, isCleared } from './ledgerCleared.js';
import { otherTransferLegKey } from './postedTransactions.js';
import { confirmAutoPosted } from './postedSync.js';
import { ledgerBalanceState } from './ledgerStateCore.js';
import { navigateToRecordCard } from './recordNavigation.js';
import { openPostedDateModal } from './ledgerPostedDateModal.js';
import { LEDGER_EXPORT_COLUMN_KEYS } from './dataExport.js';
import { sanitizeLedgerSettings } from './sanitizers.js';
import { transactionCategories } from './manualSplits.js';
import { collectTags, tagChipsHtml } from './tags.js';
import { focusSoon } from './overlayFocus.js';
import { attachmentButtonHtml } from './attachments.js';

// #688: the badge of a split manual transaction. The visible text is "Split
// (n)"; the categories follow in screen-reader-only text so the accessible
// name still starts with what is shown.
function splitBadgeHtml(tx) {
    if (!Array.isArray(tx.splits) || tx.splits.length === 0) return '';
    const list = transactionCategories(tx).map(c => categoryLabel(c)).join(', ');
    return `<span class="ledger-split-badge" title="${escapeHtml(list)}">${escapeHtml(t('ledger.splitBadge', { count: tx.splits.length }))}<span class="sr-only"> ${escapeHtml(t('ledger.splitCategories', { list }))}</span></span>`;
}

const LEDGER_ALL_COLS = LEDGER_TABLE_COLUMNS;
const LEDGER_COL_LABEL_KEYS = { date: 'ledger.colDate', account: 'ledger.colAccount', name: 'ledger.colTransaction', amount: 'ledger.colAmount', balance: 'ledger.colBalance', cleared: 'ledger.colCleared' };
const ledgerColLabel = col => t(LEDGER_COL_LABEL_KEYS[col]);
// #587: hidden columns are the ledgerHiddenColumns setting (server-side, so
// they follow the user across devices). Before #587 they were kept in this
// browser under the same name; the first read migrates that copy once (only
// when the server has no value yet), then removes the key.
const LEGACY_LEDGER_COLS_KEY = 'ledgerHiddenColumns';

export function migrateLegacyHiddenCols(app) {
    if (app._ledgerColsMigrated) return false;
    app._ledgerColsMigrated = true;
    let raw = null;
    try {
        raw = localStorage.getItem(LEGACY_LEDGER_COLS_KEY);
        localStorage.removeItem(LEGACY_LEDGER_COLS_KEY);
    } catch (_) { return false; }
    if (!raw || getSetting(app, LEDGER_HIDDEN_COLUMNS, undefined) !== undefined) return false;
    const value = LEDGER_ALL_COLS.filter(c => raw.split(',').includes(c)).join(',');
    if (!value || !isValidLedgerHiddenColumns(value)) return false;
    setSetting(app, LEDGER_HIDDEN_COLUMNS, value);
    return true;
}

export function loadHiddenCols(app) {
    migrateLegacyHiddenCols(app);
    const raw = getSetting(app, LEDGER_HIDDEN_COLUMNS, '');
    if (!isValidLedgerHiddenColumns(raw)) return new Set();
    return new Set(raw ? raw.split(',') : []);
}

function saveHiddenCols(app, hidden) {
    setSetting(app, LEDGER_HIDDEN_COLUMNS, LEDGER_ALL_COLS.filter(c => hidden.has(c)).join(','));
}

function openLedgerExportModal(app) {
    const modal = document.getElementById('ledgerExportModal');
    const confirmBtn = document.getElementById('ledgerExportConfirmBtn');
    const cancelBtn = document.getElementById('ledgerExportCancelBtn');
    const closeBtn = document.getElementById('ledgerExportCloseBtn');
    const warning = document.getElementById('ledgerExportEmptyWarning');
    if (!modal || !confirmBtn || !cancelBtn || !closeBtn || !warning) return;

    const savedColumns = (getSetting(app, 'ledgerExportColumns', LEDGER_EXPORT_COLUMN_KEYS.join(',')) || '')
        .split(',')
        .filter(c => LEDGER_EXPORT_COLUMN_KEYS.includes(c));
    const activeColumns = savedColumns.length > 0 ? savedColumns : LEDGER_EXPORT_COLUMN_KEYS;
    for (const key of LEDGER_EXPORT_COLUMN_KEYS) {
        const checkbox = document.getElementById(`ledgerExportCol-${key}`);
        if (checkbox) checkbox.checked = activeColumns.includes(key);
    }

    const hasRows = getFilteredSortedLedgerTransactions(app).length > 0;
    warning.hidden = hasRows;
    confirmBtn.disabled = !hasRows;

    const lastFocused = document.activeElement;
    const close = () => {
        modal.classList.add('hidden'); modal.classList.remove('flex-visible');
        modal.onkeydown = null;
        if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
    };

    confirmBtn.onclick = () => {
        const columns = LEDGER_EXPORT_COLUMN_KEYS.filter(key => document.getElementById(`ledgerExportCol-${key}`)?.checked);
        if (columns.length === 0) return;
        setSetting(app, 'ledgerExportColumns', columns.join(','));
        app.exportLedgerToCSV(columns);
        close();
    };
    cancelBtn.onclick = close;
    closeBtn.onclick = close;
    modal.onclick = (event) => { if (event.target === modal) close(); };
    modal.onkeydown = (event) => {
        if (event.key === 'Escape') { event.preventDefault(); close(); return; }
        if (event.key === 'Tab') {
            const focusable = modal.querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])');
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (!first || !last) return;
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
    };

    modal.classList.add('flex-visible'); modal.classList.remove('hidden');
    modal.focus();
    focusSoon(() => closeBtn, 30);
}

// Posted date a bulk clear (no prompt) saves for a row: the one it already
// has, else today for a slipped (overdue) row so it stays on the day it was
// shown on instead of jumping back to its due date, else none (posted on its
// scheduled date).
function bulkPostedDate(app, tx, today) {
    const existing = tx?.transactionId ? getPostedDate(app, tx.transactionId) : null;
    if (existing) return existing;
    return tx?.slipped ? today : null;
}

// When the row moved to another page of the Ledger and neither of its controls
// exists any more, focus lands on the page heading so it never drops to <body>.
function ledgerHeadingFallback() {
    const heading = document.querySelector('#ledgerSection h2');
    if (heading && !heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
    return heading;
}

// Ticking Cleared on one row (or its edit-date button) asks when it posted;
// confirming saves the Cleared entry with that date and re-renders, so the
// row moves to it and every balance after it updates.
function promptPostedDate(app, tx, focusAttr) {
    const txId = tx.transactionId;
    openPostedDateModal(app, tx, {
        onConfirm: (iso) => {
            setLedgerCleared(app, txId, true, iso);
            app.syncRecurringPaidFromLedger([txId]);
            renderLedgerPage(app);
        },
        focusAfter: () => document.querySelector(`[${focusAttr}="${CSS.escape(txId)}"]`)
            || document.querySelector(`[data-ledger-cleared="${CSS.escape(txId)}"]`)
            || ledgerHeadingFallback()
    });
}

function openLedgerMarkAllClearedModal(app, clearableTxs, onComplete) {
    const modal = document.getElementById('ledgerMarkAllClearedModal');
    if (!modal) return;
    const desc = document.getElementById('ledgerMarkAllClearedDesc');
    const confirmBtn = document.getElementById('ledgerMarkAllClearedConfirmBtn');
    const cancelBtn = document.getElementById('ledgerMarkAllClearedCancelBtn');
    const closeBtn = document.getElementById('ledgerMarkAllClearedCloseBtn');
    if (!desc || !confirmBtn || !cancelBtn || !closeBtn) return;

    const count = clearableTxs.length;
    desc.textContent = plural('ledger.markAllDesc', count);

    const lastFocused = document.activeElement;
    const close = () => {
        modal.classList.add('hidden');
        modal.classList.remove('flex-visible');
        modal.onkeydown = null;
        if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
    };

    confirmBtn.onclick = () => {
        const today = todayISO();
        for (const tx of clearableTxs) {
            setLedgerCleared(app, tx.transactionId, true, bulkPostedDate(app, tx, today));
        }
        app.syncRecurringPaidFromLedger(clearableTxs.map(tx => tx.transactionId));
        close();
        onComplete();
    };
    cancelBtn.onclick = close;
    closeBtn.onclick = close;
    modal.onclick = (event) => { if (event.target === modal) close(); };
    modal.onkeydown = (event) => {
        if (event.key === 'Escape') { event.preventDefault(); close(); return; }
        if (event.key === 'Tab') {
            const focusable = modal.querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])');
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (!first || !last) return;
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        }
    };

    modal.classList.add('flex-visible');
    modal.classList.remove('hidden');
    modal.focus();
    focusSoon(() => closeBtn, 30);
}

// Read-only since #571: Ledger filters live on the server (plan_settings
// ledger_settings). The device copy is only read once, to migrate it, then removed.
export function loadLedgerFilters() {
    try {
        return JSON.parse(localStorage.getItem('debtTrackerLedgerFilters') || 'null');
    } catch (_) { return null; }
}

function removeLegacyLedgerFilters() {
    try { localStorage.removeItem('debtTrackerLedgerFilters'); } catch (_) {}
}

// The one table of saved Ledger filters: saved-blob key -> app field.
const SAVED_LEDGER_FILTER_FIELDS = [
    ['accountFilter', '_ledgerAccountFilter'],
    ['dateRange', '_ledgerDateRange'],
    ['clearedFilter', '_ledgerClearedFilter'],
    ['pageSize', '_ledgerPageSize'],
    ['categoryFilter', '_ledgerCategoryFilter'],
    ['tagFilter', '_ledgerTagFilter'] // #932
];

// The server copy of the filters is already in app (loadFromPostgres, #571).
// The first time the Ledger needs them this migrates a pre-#571 device copy
// (debtTrackerLedgerFilters): its sanitized values are applied, sent to the
// server once, and the key is removed, so the device never holds filters again.
// It then marks them restored and returns true when it ran. Shared by
// renderLedgerPage and every caller that sets a Ledger filter before the
// first visit (Notifications View #643, Accounts and Spending View in Ledger
// #645), so a newly persisted filter only needs adding to the table above.
// options.skip lists saved-blob keys (e.g. 'clearedFilter', 'pageSize') the
// caller deliberately does not apply; they keep the server value, and the
// device value for them is discarded with the key.
export function restoreSavedLedgerFiltersOnce(app, options) {
    if (app._ledgerFiltersRestored) return false;
    const skip = (options && options.skip) || [];
    const saved = loadLedgerFilters();
    if (saved && typeof saved === 'object') {
        const clean = sanitizeLedgerSettings(saved);
        let applied = false;
        for (const [key, field] of SAVED_LEDGER_FILTER_FIELDS) {
            if (skip.includes(key) || saved[key] === undefined || saved[key] === null) continue;
            app[field] = clean[key];
            applied = true;
        }
        if (applied && typeof app.saveToStorage === 'function') app.saveToStorage(['ledgerSettings']);
    }
    removeLegacyLedgerFilters();
    app._ledgerFiltersRestored = true;
    return true;
}

// Sends the current filter state to the server, except while a Spending cross-nav
// (#315) is active: its account/date-range reset to 'all' is a transient
// view override, not a preference the user chose, so touching an unrelated
// control (e.g. page size) while viewing it must not overwrite whatever
// account/date the user had deliberately saved before cross-navigating —
// those are restored from app._ledgerPreCrossNavAccount/-DateRange, set by
// spending.js's "View in Ledger" handler.
function persistLedgerFilters(app) {
    // The body (including the cross-nav handling above) is built by
    // buildPlanSettingsPatch. The server copy follows explicit filter changes
    // only (#564): record saves no longer carry the whole plan-settings row.
    app.saveToStorage(['ledgerSettings']);
}

// Search input debounce (#586); the timer survives re-renders of the markup.
const LEDGER_SEARCH_DEBOUNCE_MS = 200;
let ledgerSearchTimer = null;

// Render the Ledger page
function readLedgerViewState(app) {
    const accounts = app.accounts || [];
    let selectedAccount = app._ledgerAccountFilter || 'all';
    let selectedDateRange = app._ledgerDateRange || 'around7';
    let selectedClearedFilter = app._ledgerClearedFilter || 'all';
    let selectedCategory = app._ledgerCategoryFilter || 'all';
    let selectedTag = app._ledgerTagFilter || 'all';
    let selectedPageSize = parseInt(app._ledgerPageSize, 10);
    if (![10, 25, 50, 100].includes(selectedPageSize)) {
        selectedPageSize = 25;
    }
    if (restoreSavedLedgerFiltersOnce(app)) {
        selectedAccount = app._ledgerAccountFilter || 'all';
        selectedDateRange = app._ledgerDateRange || 'around7';
        selectedClearedFilter = app._ledgerClearedFilter || 'all';
        selectedCategory = app._ledgerCategoryFilter || 'all';
        selectedTag = app._ledgerTagFilter || 'all';
        selectedPageSize = parseInt(app._ledgerPageSize, 10);
        if (![10, 25, 50, 100].includes(selectedPageSize)) selectedPageSize = 25;
    }
    let currentPage = parseInt(app._ledgerPage, 10);
    if (isNaN(currentPage) || currentPage < 1) {
        currentPage = 1;
    }
    let transactions = getFilteredSortedLedgerTransactions(app);
    const clearableUncleared = transactions.filter(tx => tx.transactionId && !tx.cleared);
    let activeFilterCount = 0;
    if (selectedAccount !== 'all') activeFilterCount++;
    if (selectedDateRange !== 'around7') activeFilterCount++;
    if (selectedClearedFilter !== 'all') activeFilterCount++;
    if (selectedCategory !== 'all') activeFilterCount++;
    if (selectedTag !== 'all') activeFilterCount++;
    // #586: the search term (session-only) counts as an active filter.
    const searchTerm = typeof app._ledgerSearch === 'string' ? app._ledgerSearch : '';
    if (searchTerm.trim()) activeFilterCount++;

    // #315: category options come from the full unfiltered transaction set,
    // same convention as the Account <select> (built from app.accounts, not
    // from whatever the other active filters currently show) — otherwise
    // picking an account filter first could make a category disappear from
    // its own dropdown.
    const allCategories = [...new Set(getLedgerTransactions(app).flatMap(tx => transactionCategories(tx)))].sort();

    return { accounts, selectedAccount, selectedDateRange, selectedClearedFilter, selectedCategory, selectedTag, selectedPageSize, currentPage, transactions, clearableUncleared, activeFilterCount, searchTerm, allCategories };
}

function buildLedgerFilterHtml(app, s) {
    const { accounts, selectedAccount, selectedDateRange, selectedClearedFilter, selectedCategory, selectedTag, selectedPageSize, clearableUncleared, activeFilterCount, searchTerm, allCategories } = s;
    let filterHtml = '';
    const filtersOpen = isCollapsibleOpen('ledgerFiltersBody');
    filterHtml += `<div class="filter-controls">`;
    filterHtml += `<button type="button" class="filters-disclosure-toggle${activeFilterCount > 0 ? ' filters-disclosure-toggle--active' : ''}${filtersOpen ? ' is-open' : ''}" id="ledgerFiltersToggle" data-collapse-toggle="ledgerFiltersBody" data-filters-count="server" aria-expanded="${filtersOpen}" aria-controls="ledgerFiltersBody">${buildFiltersLabel(activeFilterCount)}</button>`;
    filterHtml += `<div class="filters-disclosure-body${filtersOpen ? ' is-open' : ''}" id="ledgerFiltersBody">`;
    filterHtml += `<div class="fd-field fd-field--wide"><label for="ledgerSearchInput" class="filter-label">${escapeHtml(t('ledger.searchLabel'))}</label>
        <input type="search" id="ledgerSearchInput" class="ledger-search-input" maxlength="100" autocomplete="off" value="${escapeHtml(searchTerm)}" placeholder="${escapeHtml(t('ledger.searchPlaceholder'))}"></div>`;
    if (accounts.length > 0) {
        filterHtml += `<div class="fd-field"><label for="ledgerAccountFilter" class="filter-label">${escapeHtml(t('filters.account'))}</label>
            <select id="ledgerAccountFilter" class="select-styled">
                <option value="all">${escapeHtml(t('ledger.allAccounts'))}</option>`;
        for (const acct of accounts) {
            filterHtml += `<option value="${acct.id}"${selectedAccount == acct.id ? ' selected' : ''}>${escapeHtml(acct.name)} (${escapeHtml(accountTypeLabel(acct.type))})</option>`;
        }
        filterHtml += `</select></div>`;
    }
    if (allCategories.length > 0) {
        filterHtml += `<div class="fd-field"><label for="ledgerCategoryFilter" class="filter-label">${escapeHtml(t('filters.category'))}</label>
            <select id="ledgerCategoryFilter" class="select-styled">
                <option value="all">${escapeHtml(t('ledger.allCategories'))}</option>`;
        for (const cat of allCategories) {
            filterHtml += `<option value="${escapeHtml(cat)}"${selectedCategory === cat ? ' selected' : ''}>${escapeHtml(categoryLabel(cat))}</option>`;
        }
        filterHtml += `</select></div>`;
    }
    // #932: shown once any record has a tag, or while a saved tag filter is set.
    const allTags = collectTags(app);
    if (selectedTag !== 'all' && !allTags.some(tag => tag.toLowerCase() === selectedTag.toLowerCase())) allTags.push(selectedTag);
    if (allTags.length > 0) {
        filterHtml += `<div class="fd-field"><label for="ledgerTagFilter" class="filter-label">${escapeHtml(t('filters.tag'))}</label>
            <select id="ledgerTagFilter" class="select-styled">
                <option value="all">${escapeHtml(t('ledger.allTags'))}</option>`;
        for (const tag of allTags) {
            filterHtml += `<option value="${escapeHtml(tag)}"${selectedTag.toLowerCase() === tag.toLowerCase() ? ' selected' : ''}>${escapeHtml(tag)}</option>`;
        }
        filterHtml += `</select></div>`;
    }
    filterHtml += `<div class="fd-field"><label for="ledgerDateRange" class="filter-label">${escapeHtml(t('ledger.showLabel'))}</label>
        <select id="ledgerDateRange" class="select-styled">
            <option value="around7"${selectedDateRange==='around7'?' selected':''}>${escapeHtml(t('ledger.rangeAround7'))}</option>
            <option value="all"${selectedDateRange==='all'?' selected':''}>${escapeHtml(t('filters.all'))}</option>
            <option value="past"${selectedDateRange==='past'?' selected':''}>${escapeHtml(t('ledger.rangePast'))}</option>
            <option value="30"${selectedDateRange==='30'?' selected':''}>${escapeHtml(t('ledger.range30'))}</option>
            <option value="month"${selectedDateRange==='month'?' selected':''}>${escapeHtml(t('ledger.rangeMonth'))}</option>
            <option value="60"${selectedDateRange==='60'?' selected':''}>${escapeHtml(t('ledger.range60'))}</option>
            <option value="90"${selectedDateRange==='90'?' selected':''}>${escapeHtml(t('ledger.range90'))}</option>
        </select></div>`;
    filterHtml += `<div class="fd-field"><label for="ledgerClearedFilter" class="filter-label">${escapeHtml(t('ledger.statusLabel'))}</label>
        <select id="ledgerClearedFilter" class="select-styled">
            <option value="all"${selectedClearedFilter==='all'?' selected':''}>${escapeHtml(t('filters.all'))}</option>
            <option value="uncleared"${selectedClearedFilter==='uncleared'?' selected':''}>${escapeHtml(t('ledger.statusUncleared'))}</option>
            <option value="cleared"${selectedClearedFilter==='cleared'?' selected':''}>${escapeHtml(t('ledger.statusCleared'))}</option>
        </select></div>`;
    filterHtml += `<div class="fd-field"><label for="ledgerPageSize" class="filter-label">${escapeHtml(t('ledger.rowsLabel'))}</label>
        <select id="ledgerPageSize" class="select-styled">
            <option value="10"${selectedPageSize===10?' selected':''}>10</option>
            <option value="25"${selectedPageSize===25?' selected':''}>25</option>
            <option value="50"${selectedPageSize===50?' selected':''}>50</option>
            <option value="100"${selectedPageSize===100?' selected':''}>100</option>
        </select></div>`;
    filterHtml += `<div class="fd-field fd-field--wide"><label for="ledgerColsSelect" class="filter-label">${escapeHtml(t('ledger.columnsLabel'))}</label>
        <select id="ledgerColsSelect" class="ledger-cols-select" multiple size="${LEDGER_ALL_COLS.length}" aria-label="${escapeHtml(t('ledger.visibleColumnsAria'))}">
            ${LEDGER_ALL_COLS.map(col => `<option value="${col}">${escapeHtml(ledgerColLabel(col))}</option>`).join('')}
        </select></div>`;
    filterHtml += `</div>`;
    filterHtml += `<button id="ledgerExportCsvBtn" class="btn btn-secondary btn-small" type="button">⬇️ ${escapeHtml(t('ledger.exportCsv'))}</button>`;
    filterHtml += `<button id="ledgerAddTransactionBtn" class="btn btn-secondary btn-small" type="button">＋ ${escapeHtml(t('ledger.addTransactionBtn'))}</button>`;
    filterHtml += `<button id="ledgerBankImportBtn" class="btn btn-secondary btn-small" type="button">⬆ ${escapeHtml(t('ledger.bankImportBtn'))}</button>`;
    filterHtml += `<button id="ledgerTransferBtn" class="btn btn-secondary btn-small" type="button">⇄ ${escapeHtml(t('ledger.transferBtn'))}</button>`;
    if (selectedAccount !== 'all') {
        filterHtml += `<button id="reconcileFromLedgerBtn" class="btn btn-secondary btn-small" data-ledger-reconcile="${escapeHtml(String(selectedAccount))}">🔄 ${escapeHtml(t('ledger.reconcileAccount'))}</button>`;
    }
    if (clearableUncleared.length > 0) {
        filterHtml += `<button id="ledgerMarkAllClearedBtn" class="btn btn-secondary btn-small" type="button">✓ ${escapeHtml(t('ledger.markAllClearedBtn', { count: clearableUncleared.length }))}</button>`;
    }
    if (activeFilterCount > 0) {
        filterHtml += `<button id="ledgerClearFiltersBtn" class="btn btn-secondary btn-small" type="button">✕ ${escapeHtml(t('ledger.clearFilters'))}</button>`;
        filterHtml += `<span class="filter-active-badge">${escapeHtml(plural('ledger.filtersActive', activeFilterCount))}</span>`;
    }
    filterHtml += `</div>`;
    return filterHtml;
}

function paginateLedgerRows(app, s) {
    const { selectedPageSize, transactions } = s;
    let currentPage = s.currentPage;
    const totalRows = transactions.length;
    const totalPages = Math.max(1, Math.ceil(totalRows / selectedPageSize));
    if (currentPage > totalPages) {
        currentPage = totalPages;
    }
    app._ledgerPageSize = selectedPageSize;
    app._ledgerPage = currentPage;

    const startIndex = (currentPage - 1) * selectedPageSize;
    const endIndex = startIndex + selectedPageSize;
    const pagedTransactions = transactions.slice(startIndex, endIndex);
    const startItem = totalRows === 0 ? 0 : startIndex + 1;
    const endItem = Math.min(endIndex, totalRows);
    return { totalRows, totalPages, startIndex, endIndex, pagedTransactions, startItem, endItem, currentPage };
}

function buildLedgerTableContext(app) {
    // Sort header names come from ledgerColLabel().
    const sortThAttrs = key => {
        const active = app._ledgerSortKey === key;
        const dirWord = app._ledgerSortDir === 'asc' ? 'ascending' : 'descending';
        const name = ledgerColLabel(key);
        const label = !active ? t('strategy.sortBy', { name })
            : t(app._ledgerSortDir === 'asc' ? 'strategy.sortByAsc' : 'strategy.sortByDesc', { name });
        return ` tabindex="0" aria-label="${escapeHtml(label)}"${active ? ` aria-sort="${dirWord}"` : ''}`;
    };
    const sortIcon = key => {
        if (app._ledgerSortKey !== key) return '<span class="sort-icon">⇅</span>';
        return app._ledgerSortDir === 'asc' ? '<span class="sort-icon">↑</span>' : '<span class="sort-icon">↓</span>';
    };
    const reconAdjusts = getSetting(app, RECONCILIATION_ADJUSTS_BALANCE, false);

    const hiddenCols = loadHiddenCols(app);
    // ch: a whole class attribute, for cells that have no other class. hid: just the
    // class name, for cells that do (a second `class` attribute would be dropped by the
    // parser, leaving the cell visible under a hidden header).
    const ch = col => hiddenCols.has(col) ? ' class="ledger-col-hidden"' : '';
    const hid = col => hiddenCols.has(col) ? ' ledger-col-hidden' : '';
    // Accounts by id, looked up once per render for the running-balance
    // colouring (each row uses its own account's type and threshold).
    const accountById = new Map((app.accounts || []).map(a => [String(a.id), a]));
    return { sortThAttrs, sortIcon, reconAdjusts, hiddenCols, ch, hid, accountById };
}

function buildLedgerCrossNavBanner(app) {
    const crossNavBanner = app._ledgerCrossNavLabel ? `
        <div class="ledger-crossnav-banner">
            <span>${escapeHtml(t('ledger.viewing', { label: app._ledgerCrossNavLabel }))}</span>
            <button id="ledgerCrossNavBackBtn" class="btn btn-secondary btn-small" type="button">&larr; ${escapeHtml(t('ledger.backToSpending'))}</button>
        </div>` : '';
    return crossNavBanner;
}

function buildLedgerTableHeadHtml(s) {
    const { sortThAttrs, sortIcon, hiddenCols, ch } = s;
    let html = '';
    html += `<div id="ledgerBulkBar" class="ledger-bulk-bar">
        <span id="ledgerBulkCount" class="ledger-bulk-count" aria-live="polite"></span>
        <button id="ledgerBulkClearBtn" class="btn btn-secondary btn-small" type="button">✓ ${escapeHtml(t('ledger.bulkMarkCleared'))}</button>
        <button id="ledgerBulkUnclearBtn" class="btn btn-secondary btn-small" type="button">✕ ${escapeHtml(t('ledger.bulkMarkUncleared'))}</button>
    </div>`;
    html += `<div class="table-wrapper"><table class="ledger-table">
        <thead><tr>
            <th data-col="select" class="ledger-select-col${hiddenCols.has('cleared') ? ' ledger-col-hidden' : ''}"><input type="checkbox" id="ledgerSelectAll" aria-label="${escapeHtml(t('ledger.selectAllAria'))}"></th>
            <th data-key="date" data-col="date"${ch('date')}${sortThAttrs('date')}>${escapeHtml(ledgerColLabel('date'))} ${sortIcon('date')}</th>
            <th data-key="account" data-col="account"${ch('account')}${sortThAttrs('account')}>${escapeHtml(ledgerColLabel('account'))} ${sortIcon('account')}</th>
            <th data-key="name" data-col="name"${ch('name')}${sortThAttrs('name')}>${escapeHtml(ledgerColLabel('name'))} ${sortIcon('name')}</th>
            <th data-key="amount" data-col="amount"${ch('amount')}${sortThAttrs('amount')}>${escapeHtml(ledgerColLabel('amount'))} ${sortIcon('amount')}</th>
            <th data-key="balance" data-col="balance"${ch('balance')}${sortThAttrs('balance')}>${escapeHtml(ledgerColLabel('balance'))} ${sortIcon('balance')}</th>
            <th data-col="cleared"${ch('cleared')}>${escapeHtml(ledgerColLabel('cleared'))}</th>
        </tr></thead>
        <tbody>`;
    return html;
}

function buildLedgerEmptyRowHtml(app, s) {
    const { accounts, activeFilterCount, hiddenCols } = s;
    let html = '';
    const visibleColCount = LEDGER_ALL_COLS.length - hiddenCols.size + (hiddenCols.has('cleared') ? 0 : 1);
    let emptyIcon, emptyHeading, emptyBody;
    if (activeFilterCount > 0) {
        emptyIcon = '🔍'; emptyHeading = t('ledger.emptyFilteredHeading');
        emptyBody = t('ledger.emptyFilteredBody');
    } else if ((app.accounts || []).length === 0) {
        emptyIcon = '🏦'; emptyHeading = t('ledger.emptyNoAccountsHeading');
        emptyBody = t('ledger.emptyNoAccountsBody');
    } else {
        emptyIcon = '📋'; emptyHeading = t('ledger.emptyNoTxHeading');
        emptyBody = t('ledger.emptyNoTxBody');
    }
    html += `<tr><td colspan="${visibleColCount}" class="ledger-empty-cell">
        <div class="empty-state empty-state--compact">
            <div class="empty-state__icon">${emptyIcon}</div>
            <h3 class="empty-state__heading">${escapeHtml(emptyHeading)}</h3>
            <p class="empty-state__body">${escapeHtml(emptyBody)}</p>
        </div>
    </td></tr>`;
    return html;
}

function ledgerRowFlags(app, tx, s) {
    const { transactions } = s;
    const isReconciliation = tx.type === 'reconciliation';
    // Transfers (#248) can be marked cleared per leg (informational,
    // like any other row) but never overridden -- overriding one leg's
    // amount independently of the other would break the record's
    // zero-sum guarantee, since both legs always come from the one
    // `amount` field on the underlying transfer record.
    const isTransfer = tx.type === 'transfer';
    // Manual transactions (#584) are actuals: edit the record itself
    // rather than overriding it, so there is one way to change it.
    const isManual = tx.type === 'manual';
    const canClear = !tx.isRollover && !isReconciliation && !!tx.transactionId;
    const canOverride = canClear && !isTransfer && !isManual;
    const amountColorClass = isReconciliation ? '' : (tx.amount < 0 ? 'text-expense' : 'text-income');
    const reconDiffClass = isReconciliation && tx.meta
        ? (tx.meta.difference > 0 ? 'recon-diff--pos' : tx.meta.difference < 0 ? 'recon-diff--neg' : 'recon-diff--zero')
        : '';
    const isVariableIncome = tx.type === 'income' && (() => {
        const inc = (app.incomes || []).find(i => i.id === tx.sourceId);
        return inc?.isVariable === true;
    })();
    return { isReconciliation, isTransfer, isManual, canClear, canOverride, amountColorClass, reconDiffClass, isVariableIncome };
}

function ledgerRowAmountCell(app, tx, r, s) {
    const { isReconciliation, reconDiffClass, isVariableIncome } = r;
    const amountCell = isReconciliation
        ? `<span class="ledger-recon-diff ${reconDiffClass}">${tx.meta ? formatCurrency(tx.meta.difference) : formatCurrency(tx.amount)}</span>`
        : tx.hasOverride
            ? (() => {
                const overrideMemo = (app.ledgerAmountOverrides || {})[tx.transactionId]?.memo;
                const original = formatCurrency(tx.originalAmount);
                const overrideTitle = overrideMemo
                    ? t('ledger.overriddenTitleMemo', { original, memo: overrideMemo })
                    : t('ledger.overriddenTitle', { original });
                const overrideAriaLabel = overrideMemo
                    ? t('ledger.overriddenAriaMemo', { original, memo: overrideMemo })
                    : t('ledger.overriddenAria', { original });
                return `<div class="ledger-amount-stack"><span class="ledger-amount-effective">${formatCurrency(tx.amount)}</span><span class="ledger-override-icon" data-ledger-edit-icon="${escapeHtml(tx.transactionId)}" title="${escapeHtml(overrideTitle)}" aria-label="${escapeHtml(overrideAriaLabel)}" role="button" tabindex="0">✎</span><span class="ledger-amount-original">${escapeHtml(t('ledger.originalAmount', { amount: formatCurrency(tx.originalAmount) }))}</span></div>`;
            })()
            : isVariableIncome
                ? `<span>${formatCurrency(tx.amount)}</span><span class="ledger-est-badge" title="${escapeHtml(t('ledger.estTitle'))}">${escapeHtml(t('income.estBadge'))}</span>`
                : `<span>${formatCurrency(tx.amount)}</span>`;
    return { amountCell };
}

function ledgerRowNameCell(app, tx, r, s) {
    const { isReconciliation, isTransfer, isManual } = r;
    const { reconAdjusts } = s;
    let reconInfoIcon = '';
    if (isReconciliation && tx.meta) {
        const tipText = reconAdjusts
            ? t('ledger.reconTipOn', { balance: formatCurrency(tx.meta.statementBalance) })
            : t('ledger.reconTipOff');
        reconInfoIcon = `<span class="ledger-recon-info${reconAdjusts ? ' ledger-recon-info--active' : ''}" title="${escapeHtml(tipText)}" aria-label="${escapeHtml(t('ledger.reconInfoAria'))}" tabindex="0">ℹ</span>`;
    }

    let txPersonPill = '';
    if (!isReconciliation && tx.sourceId) {
        if (tx.type === 'income') {
            const inc = (app.incomes || []).find(i => i.id === tx.sourceId);
            const person = inc?.personId ? (app.persons || []).find(p => p.id === inc.personId) : null;
            if (person) txPersonPill = `<span class="person-pill">${escapeHtml(person.name)}</span>`;
        } else if (tx.type === 'debt') {
            const debt = (app.debts || []).find(d => d.id === tx.sourceId);
            const pills = debt ? buildPersonPillsHtml(debt.personIds, app.persons) : '';
            if (pills) txPersonPill = `<span class="person-pills">${pills}</span>`;
        }
    }
    const navableTypes = ['debt', 'income', 'recurring'];
    const NAV_TITLE_KEYS = { debt: 'ledger.navDebtTitle', income: 'ledger.navIncomeTitle', recurring: 'ledger.navRecurringTitle' };
    const NAV_ARIA_KEYS = { debt: 'ledger.navDebtAria', income: 'ledger.navIncomeAria', recurring: 'ledger.navRecurringAria' };
    const navIcon = (!isReconciliation && navableTypes.includes(tx.type) && tx.sourceId)
        ? `<button class="ledger-nav-btn" data-ledger-nav-type="${tx.type}" data-ledger-nav-id="${tx.sourceId}" title="${escapeHtml(t(NAV_TITLE_KEYS[tx.type]))}" aria-label="${escapeHtml(t(NAV_ARIA_KEYS[tx.type], { name: tx.name || '' }))}">↗</button>`
        : '';
    // Recurring-template transfer legs (#399) get the same ⇄ prefix as
    // one-off transfers, but stay `type: 'recurring'` rows -- they keep
    // the override/cleared controls (#434's paid sync writes per-leg
    // overrides) and the ↗ link back to the Recurring page.
    const isRecurringTransfer = tx.type === 'recurring' && tx.sourceId
        && (app.recurringTemplates || []).some(r => r.id === tx.sourceId && r.type === 'transfer' && r.targetAccountId);
    const nameCell = isReconciliation && tx.meta
        ? `🔄 ${escapeHtml(tx.name || '')} <span class="text-muted-secondary">(${formatCurrency(tx.meta.previousBalance)} → ${formatCurrency(tx.meta.statementBalance)})</span>${reconInfoIcon}`
        : isTransfer
            ? `⇄ ${escapeHtml(tx.name || '')}`
        : isManual
            ? `${escapeHtml(tx.name || '')} <span class="ledger-manual-badge">${escapeHtml(t('ledger.manualBadge'))}</span>${splitBadgeHtml(tx)}`
            : `${isRecurringTransfer ? '⇄ ' : ''}${escapeHtml(tx.name || '')}${txPersonPill ? `<br>${txPersonPill}` : ''}${navIcon}`;
    return { reconInfoIcon, txPersonPill, navableTypes, NAV_TITLE_KEYS, NAV_ARIA_KEYS, navIcon, isRecurringTransfer, nameCell: nameCell + tagChipsHtml(tx.tags) };
}

function ledgerRowActions(app, tx, r, s) {
    const { isTransfer, isManual, canOverride, isVariableIncome } = r;
    // #816 "Mark both": a one-off transfer whose two legs are not both Cleared
    // yet gets one button that clears the pair (each leg stays its own row).
    const otherLegKey = isTransfer ? otherTransferLegKey(tx.transactionId, tx.counterpartAccountId) : null;
    const markBothBtn = otherLegKey && !(isCleared(app, tx.transactionId) && isCleared(app, otherLegKey))
        ? `<button class="ledger-override-btn" data-ledger-mark-both="${escapeHtml(tx.transactionId)}" data-ledger-mark-both-other="${escapeHtml(otherLegKey)}" aria-label="${escapeHtml(t('ledger.markBothAria', { name: tx.name || '' }))}">${escapeHtml(t('ledger.markBoth'))}</button>`
        : '';
    // #813: a row the month-close job posted shows a marker and a one-click Confirm
    // (the row is cleared either way; Confirm only drops the "auto-posted" flag).
    const autoPostedHtml = tx.autoPosted && tx.transactionId
        ? `<div class="ledger-autoposted"><span class="ledger-autoposted-note">${escapeHtml(t('ledger.autoPostedNote'))}</span> <button type="button" class="ledger-confirm-btn" data-ledger-confirm-auto="${escapeHtml(tx.transactionId)}" aria-label="${escapeHtml(t('ledger.confirmAutoPostedAria', { name: tx.name || '' }))}">${escapeHtml(t('ledger.confirmAutoPosted'))}</button></div>`
        : '';
    const transferActions = isTransfer
        ? `<div class="ledger-override-actions">${markBothBtn}<button class="ledger-override-btn" data-ledger-transfer-edit="${tx.sourceId}" aria-label="${escapeHtml(t('ledger.editTransferAria', { name: tx.name || '' }))}">${escapeHtml(t('common.edit'))}</button><button class="ledger-override-clear-btn" data-ledger-transfer-delete="${tx.sourceId}" aria-label="${escapeHtml(t('ledger.deleteTransferAria', { name: tx.name || '' }))}">${escapeHtml(t('common.delete'))}</button></div>`
        : '';
    const manualActions = isManual
        ? `<div class="ledger-override-actions"><button class="ledger-override-btn" data-ledger-manual-edit="${tx.sourceId}" aria-label="${escapeHtml(t('ledger.editManualAria', { name: tx.name || '' }))}">${escapeHtml(t('common.edit'))}</button><button class="ledger-override-clear-btn" data-ledger-manual-delete="${tx.sourceId}" aria-label="${escapeHtml(t('ledger.deleteManualAria', { name: tx.name || '' }))}">${escapeHtml(t('common.delete'))}</button></div>`
        : '';
    const overrideKeys = isVariableIncome && !tx.hasOverride ? null
        : isVariableIncome && tx.hasOverride ? { text: 'ledger.editActual', aria: 'ledger.editActualAria' }
        : tx.hasOverride ? { text: 'ledger.editOverride', aria: 'ledger.editOverrideAria' }
        : { text: 'ledger.override', aria: 'ledger.overrideAria' };
    const txName = tx.name || '';
    // #934: a manual transaction's or a posted row's files.
    const attachButton = isManual && tx.sourceId != null
        ? attachmentButtonHtml(app, 'manualTransaction', tx.sourceId, txName, 'ledger-override-btn')
        : tx.postedRowId != null ? attachmentButtonHtml(app, 'postedTransaction', tx.postedRowId, txName, 'ledger-override-btn') : '';
    const attachActions = attachButton ? `<div class="ledger-override-actions">${attachButton}</div>` : '';
    const overrideActions = canOverride
        ? `<div class="ledger-override-actions">${overrideKeys === null ? `<button class="ledger-override-btn ledger-enter-actual-btn" data-ledger-override="${escapeHtml(tx.transactionId)}" aria-label="${escapeHtml(t('ledger.enterActualAria', { name: txName }))}">${escapeHtml(t('ledger.enterActual'))}</button>` : `<button class="ledger-override-btn" data-ledger-override="${escapeHtml(tx.transactionId)}" aria-label="${escapeHtml(t(overrideKeys.aria, { name: txName }))}">${escapeHtml(t(overrideKeys.text))}</button>`}${tx.hasOverride ? `<button class="ledger-override-clear-btn" data-ledger-clear-override="${escapeHtml(tx.transactionId)}" aria-label="${escapeHtml(t('ledger.resetAria', { name: txName }))}">${escapeHtml(t('ledger.reset'))}</button>` : ''}</div>`
        : '';
    return { otherLegKey, markBothBtn, autoPostedHtml, transferActions, manualActions, overrideKeys, txName, overrideActions, attachActions };
}

function ledgerRowCells(app, tx, r, s) {
    const { canClear } = r;
    const rowName = tx.name || t('ledger.transactionFallback');
    const editPostedBtn = canClear && tx.cleared
        ? `<button type="button" class="ledger-edit-posted-btn" data-ledger-edit-posted="${escapeHtml(tx.transactionId)}" aria-label="${escapeHtml(t('ledger.editPostedAria', { name: rowName }))}">${escapeHtml(t('ledger.editPosted'))}</button>`
        : '';
    // Visible text, not colour alone: an overdue row shown on today
    // says so with its due date; a row posted on another day than it
    // was due says both.
    const dateNote = tx.slipped && tx.dueDate
        ? ` <span class="ledger-overdue-badge">${escapeHtml(t('ledger.overdueBadge', { date: formatShortDate(tx.dueDate) }))}</span>`
        : (tx.cleared && tx.posted && tx.postedDate && tx.dueDate && tx.postedDate !== tx.dueDate)
            ? ` <span class="ledger-posted-note">${escapeHtml(t('ledger.postedNote', { posted: formatShortDate(tx.postedDate), due: formatShortDate(tx.dueDate) }))}</span>`
            : '';
    const clearedCell = canClear
        ? `<input type="checkbox" class="ledger-cleared-checkbox" data-ledger-cleared="${escapeHtml(tx.transactionId)}"${tx.cleared ? ' checked' : ''}${tx.clearedAt ? ` title="${escapeHtml(t('ledger.clearedTitle', { date: new Date(tx.clearedAt).toLocaleString(getIntlLocale()) }))}"` : ''} aria-label="${escapeHtml(t('ledger.markClearedAria', { name: rowName }))}">${editPostedBtn}`
        : '';
    const selectCell = canClear
        ? `<input type="checkbox" class="ledger-row-select" data-ledger-select="${escapeHtml(tx.transactionId)}" aria-label="${escapeHtml(t('ledger.selectRowAria', { name: tx.name || t('ledger.transactionFallback') }))}">`
        : '';
    return { rowName, editPostedBtn, dateNote, clearedCell, selectCell };
}

function ledgerRowBalance(app, tx, r, s) {
    const { accountById } = s;
    // Balance colour: red below zero, orange below the account's low
    // balance threshold (none set = never orange; credit cards and loans
    // are never flagged). The flag is plain text (the emoji is hidden from
    // assistive tech, the word is read), with the detail in a title, so
    // colour is not the only signal.
    const balanceAccount = accountById.get(String(tx.accountId));
    const balanceState = ledgerBalanceState(tx.balance, balanceAccount?.lowBalanceThreshold, balanceAccount?.type);
    const balanceClass = balanceState === 'ok' ? '' : ` ledger-balance--${balanceState}`;
    const balanceFlag = balanceState === 'ok' ? '' : (() => {
        const isNegative = balanceState === 'negative';
        const title = isNegative
            ? t('ledger.balanceNegativeAria')
            : t('ledger.balanceLowAria', { threshold: formatCurrency(Number(balanceAccount.lowBalanceThreshold)) });
        return `<span class="ledger-balance-flag" title="${escapeHtml(title)}"><span aria-hidden="true">${isNegative ? '⛔' : '⚠'}</span> <span class="ledger-balance-flag-word">${escapeHtml(t(isNegative ? 'ledger.balanceNegative' : 'ledger.balanceLow'))}</span></span>`;
    })();
    return { balanceAccount, balanceState, balanceClass, balanceFlag };
}

function ledgerRowHtml(tx, r, s) {
    const { isReconciliation, amountColorClass, amountCell, nameCell, autoPostedHtml, transferActions, manualActions, overrideActions, attachActions, dateNote, clearedCell, selectCell, balanceClass, balanceFlag } = r;
    const { hiddenCols, ch, hid } = s;
    return `<tr${isReconciliation ? ' class="ledger-row--reconciliation"' : ''}>
        <td data-col="select" class="ledger-select-col${hiddenCols.has('cleared') ? ' ledger-col-hidden' : ''}">${selectCell}</td>
        <td data-col="date"${ch('date')}>${tx.date ? formatShortDate(tx.date) : ''}${dateNote}</td>
        <td data-col="account"${ch('account')}>${escapeHtml(tx.account || '')}</td>
        <td data-col="name"${ch('name')}>${nameCell}${autoPostedHtml}</td>
        <td data-col="amount" class="text-right ${amountColorClass}${hid('amount')}">${amountCell}${overrideActions}${transferActions}${manualActions}${attachActions}</td>
        <td data-col="balance" class="text-right${balanceClass}${hid('balance')}">${balanceFlag}${formatCurrency(tx.balance)}</td>
        <td data-col="cleared" class="text-center${hid('cleared')}">${clearedCell}</td>
    </tr>`;
}

function buildLedgerRowHtml(app, tx, s) {
    const r = ledgerRowFlags(app, tx, s);
    Object.assign(r, ledgerRowAmountCell(app, tx, r, s));
    Object.assign(r, ledgerRowNameCell(app, tx, r, s));
    Object.assign(r, ledgerRowActions(app, tx, r, s));
    Object.assign(r, ledgerRowCells(app, tx, r, s));
    Object.assign(r, ledgerRowBalance(app, tx, r, s));
    return ledgerRowHtml(tx, r, s);
}

function buildLedgerPaginationHtml(s) {
    const { currentPage, totalRows, totalPages, startItem, endItem } = s;
    return `<div class="ledger-pagination">
        <div class="ledger-page-summary">${escapeHtml(t('ledger.showingRange', { start: startItem, end: endItem, total: totalRows }))}</div>
        <div class="ledger-page-controls">
            <button id="ledgerPrevPage" class="ledger-page-btn" ${currentPage <= 1 ? 'disabled' : ''}>${escapeHtml(t('ledger.prevPage'))}</button>
            <span class="ledger-page-info">${escapeHtml(t('ledger.pageInfo', { page: currentPage, pages: totalPages }))}</span>
            <button id="ledgerNextPage" class="ledger-page-btn" ${currentPage >= totalPages ? 'disabled' : ''}>${escapeHtml(t('ledger.nextPage'))}</button>
        </div>
    </div>`;
}

function wireLedgerSortHeaders(app, container, s) {
    const table = container.querySelector('.ledger-table');
    if (table) {
        table.querySelectorAll('th[data-key]').forEach(th => {
            th.classList.add('cursor-pointer');
            th.onkeydown = e => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); th.click(); }
            };
            th.onclick = () => {
                const key = th.getAttribute('data-key');
                if (app._ledgerSortKey === key) {
                    app._ledgerSortDir = app._ledgerSortDir === 'asc' ? 'desc' : 'asc';
                } else {
                    app._ledgerSortKey = key;
                    app._ledgerSortDir = key === 'amount' || key === 'balance' ? 'desc' : 'asc';
                }
                app.saveToStorage(['ledgerSettings']);
                app._ledgerPage = 1;
                renderLedgerPage(app);
            };
        });
    }
}

function wireLedgerFilterControls(app, container, s) {
    const crossNavBackBtn = container.querySelector('#ledgerCrossNavBackBtn');
    if (crossNavBackBtn) {
        crossNavBackBtn.onclick = () => {
            app._ledgerCategoryFilter = 'all';
            app._ledgerTagFilter = 'all';
            // switchPage() restores the pre-cross-nav account/date filters
            // and clears _ledgerCrossNavLabel — see ui.js.
            app.switchPage('reports', { subTab: 'spending' });
        };
    }
    const searchEl = container.querySelector('#ledgerSearchInput');
    if (searchEl) {
        // The page re-renders its markup, so put focus and caret back after a
        // render the search itself caused.
        if (app._ledgerSearchRefocus) {
            const caret = app._ledgerSearchRefocus.caret;
            app._ledgerSearchRefocus = null;
            searchEl.focus();
            try { searchEl.setSelectionRange(caret, caret); } catch (_) { /* not supported for this input */ }
        }
        searchEl.oninput = () => {
            clearTimeout(ledgerSearchTimer);
            ledgerSearchTimer = setTimeout(() => {
                const el = document.getElementById('ledgerSearchInput');
                if (!el) return;
                app._ledgerSearch = el.value;
                app._ledgerPage = 1;
                app._ledgerSearchRefocus = document.activeElement === el ? { caret: el.selectionStart ?? el.value.length } : null;
                renderLedgerPage(app);
            }, LEDGER_SEARCH_DEBOUNCE_MS);
        };
    }
    const acctFilter = container.querySelector('#ledgerAccountFilter');
    if (acctFilter) {
        acctFilter.onchange = (e) => {
            app._ledgerAccountFilter = e.target.value;
            app._ledgerPage = 1;
            persistLedgerFilters(app);
            renderLedgerPage(app);
        };
    }
    const tagFilterEl = container.querySelector('#ledgerTagFilter');
    if (tagFilterEl) {
        tagFilterEl.onchange = (e) => {
            app._ledgerTagFilter = e.target.value;
            app._ledgerPage = 1;
            persistLedgerFilters(app);
            renderLedgerPage(app);
        };
    }
    const categoryFilterEl = container.querySelector('#ledgerCategoryFilter');
    if (categoryFilterEl) {
        categoryFilterEl.onchange = (e) => {
            app._ledgerCategoryFilter = e.target.value;
            app._ledgerPage = 1;
            persistLedgerFilters(app);
            renderLedgerPage(app);
        };
    }
    const dateRangeFilter = container.querySelector('#ledgerDateRange');
    if (dateRangeFilter) {
        dateRangeFilter.onchange = (e) => {
            app._ledgerDateRange = e.target.value;
            app._ledgerPage = 1;
            persistLedgerFilters(app);
            renderLedgerPage(app);
        };
    }
    const pageSizeFilter = container.querySelector('#ledgerPageSize');
    if (pageSizeFilter) {
        pageSizeFilter.onchange = (e) => {
            const pageSize = parseInt(e.target.value, 10);
            app._ledgerPageSize = [10, 25, 50, 100].includes(pageSize) ? pageSize : 25;
            app._ledgerPage = 1;
            persistLedgerFilters(app);
            renderLedgerPage(app);
        };
    }
    const clearedFilterEl = container.querySelector('#ledgerClearedFilter');
    if (clearedFilterEl) {
        clearedFilterEl.onchange = (e) => {
            app._ledgerClearedFilter = e.target.value;
            app._ledgerPage = 1;
            persistLedgerFilters(app);
            renderLedgerPage(app);
        };
    }
    const clearFiltersBtn = container.querySelector('#ledgerClearFiltersBtn');
    if (clearFiltersBtn) {
        clearFiltersBtn.onclick = () => {
            app._ledgerAccountFilter = 'all';
            app._ledgerDateRange = 'around7';
            app._ledgerClearedFilter = 'all';
            app._ledgerCategoryFilter = 'all';
            app._ledgerTagFilter = 'all';
            app._ledgerSearch = '';
            // The stored copy (page size included) is removed below, so reset
            // page size too; otherwise it reverted only on the next reload (#544).
            app._ledgerPageSize = 25;
            app._ledgerPage = 1;
            removeLegacyLedgerFilters();
            app._ledgerFiltersRestored = false;
            app.saveToStorage(['ledgerSettings']);
            renderLedgerPage(app);
        };
    }
}

function wireLedgerPaging(app, container, s) {
    const { clearableUncleared, totalPages } = s;
    const markAllClearedBtn = container.querySelector('#ledgerMarkAllClearedBtn');
    if (markAllClearedBtn) {
        markAllClearedBtn.onclick = () => {
            openLedgerMarkAllClearedModal(app, clearableUncleared, () => renderLedgerPage(app));
        };
    }
    const prevBtn = container.querySelector('#ledgerPrevPage');
    if (prevBtn) {
        prevBtn.onclick = () => {
            if ((app._ledgerPage || 1) > 1) {
                app._ledgerPage = (app._ledgerPage || 1) - 1;
                renderLedgerPage(app);
            }
        };
    }
    const nextBtn = container.querySelector('#ledgerNextPage');
    if (nextBtn) {
        nextBtn.onclick = () => {
            const page = app._ledgerPage || 1;
            if (page < totalPages) {
                app._ledgerPage = page + 1;
                renderLedgerPage(app);
            }
        };
    }
}

function wireLedgerRowActions(app, container, s) {
    const { transactions } = s;
    container.querySelectorAll('[data-ledger-override]').forEach(btn => {
        btn.onclick = () => {
            const txId = btn.getAttribute('data-ledger-override');
            const tx = transactions.find(item => item.transactionId === txId);
            if (!tx || tx.isRollover) return;
            openLedgerOverrideModal(app, tx, () => renderLedgerPage(app));
        };
    });

    container.querySelectorAll('[data-ledger-edit-icon]').forEach(icon => {
        icon.onclick = () => {
            const txId = icon.getAttribute('data-ledger-edit-icon');
            const tx = transactions.find(item => item.transactionId === txId);
            if (!tx || tx.isRollover) return;
            openLedgerOverrideModal(app, tx, () => renderLedgerPage(app));
        };
    });

    container.querySelectorAll('[data-ledger-clear-override]').forEach(btn => {
        btn.onclick = () => {
            const txId = btn.getAttribute('data-ledger-clear-override');
            clearLedgerAmountOverride(app, txId);
            renderLedgerPage(app);
            if (typeof app.renderReportsPage === 'function') app.renderReportsPage();
            if (typeof app.renderAccountsList === 'function') app.renderAccountsList();
        };
    });

    container.querySelectorAll('[data-ledger-confirm-auto]').forEach(btn => {
        btn.onclick = () => {
            const key = btn.getAttribute('data-ledger-confirm-auto');
            confirmAutoPosted(app, key);
            renderLedgerPage(app);
            const status = document.getElementById('ledgerAnnounce');
            if (status) status.textContent = t('ledger.confirmedAutoPostedAnnounce');
            // The Confirm button is gone after the re-render: focus goes to the row's Cleared box.
            const box = document.querySelector(`[data-ledger-cleared="${CSS.escape(key)}"]`);
            (box || ledgerHeadingFallback())?.focus();
        };
    });
    container.querySelectorAll('[data-ledger-mark-both]').forEach(btn => {
        btn.onclick = () => {
            const keys = [btn.getAttribute('data-ledger-mark-both'), btn.getAttribute('data-ledger-mark-both-other')];
            const today = todayISO();
            // Each leg gets the posted date a single tick would give it (the
            // bulk action's rule); a leg that is already Cleared is left alone.
            keys.forEach(key => {
                if (isCleared(app, key)) return;
                setLedgerCleared(app, key, true, bulkPostedDate(app, transactions.find(item => item.transactionId === key) || { transactionId: key }, today));
            });
            renderLedgerPage(app);
            const status = document.getElementById('ledgerAnnounce');
            if (status) status.textContent = t('ledger.markedBothAnnounce');
            const first = document.querySelector(`[data-ledger-cleared="${CSS.escape(keys[0])}"]`);
            if (first) first.focus();
        };
    });
    container.querySelectorAll('[data-ledger-transfer-edit]').forEach(btn => {
        btn.onclick = () => {
            const id = parseInt(btn.getAttribute('data-ledger-transfer-edit'), 10);
            if (typeof app.openTransferModal === 'function') app.openTransferModal({ editId: id });
        };
    });
    container.querySelectorAll('[data-ledger-transfer-delete]').forEach(btn => {
        btn.onclick = async () => {
            const id = parseInt(btn.getAttribute('data-ledger-transfer-delete'), 10);
            if (typeof app.deleteTransfer === 'function') await app.deleteTransfer(id);
        };
    });

    container.querySelectorAll('[data-ledger-manual-edit]').forEach(btn => {
        btn.onclick = () => {
            const id = parseInt(btn.getAttribute('data-ledger-manual-edit'), 10);
            app.openManualTransactionModal({ editId: id });
        };
    });
    container.querySelectorAll('[data-ledger-manual-delete]').forEach(btn => {
        btn.onclick = async () => {
            const id = parseInt(btn.getAttribute('data-ledger-manual-delete'), 10);
            await app.deleteManualTransaction(id);
        };
    });

    container.querySelectorAll('[data-ledger-nav-type]').forEach(btn => {
        btn.onclick = (e) => {
            e.stopPropagation();
            navigateToRecordCard(app, btn.dataset.ledgerNavType, parseInt(btn.dataset.ledgerNavId, 10));
        };
    });

    container.querySelectorAll('[data-ledger-cleared]').forEach(checkbox => {
        checkbox.onchange = () => {
            const txId = checkbox.getAttribute('data-ledger-cleared');
            if (!checkbox.checked) {
                setLedgerCleared(app, txId, false);
                app.syncRecurringPaidFromLedger([txId]);
                renderLedgerPage(app);
                return;
            }
            // Not cleared until the prompt is confirmed: Escape/Cancel leave it unticked.
            checkbox.checked = false;
            const tx = transactions.find(item => item.transactionId === txId) || { transactionId: txId };
            promptPostedDate(app, tx, 'data-ledger-cleared');
        };
    });

    container.querySelectorAll('[data-ledger-edit-posted]').forEach(btn => {
        btn.onclick = () => {
            const txId = btn.getAttribute('data-ledger-edit-posted');
            const tx = transactions.find(item => item.transactionId === txId);
            if (!tx) return;
            promptPostedDate(app, tx, 'data-ledger-edit-posted');
        };
    });
}

function wireLedgerBulkSelection(app, container, s) {
    const { transactions } = s;
    // Bulk selection
    const bulkBar = container.querySelector('#ledgerBulkBar');
    const bulkCount = container.querySelector('#ledgerBulkCount');
    const selectAll = container.querySelector('#ledgerSelectAll');

    function _updateBulkBar() {
        const checked = container.querySelectorAll('.ledger-row-select:checked');
        const n = checked.length;
        if (bulkBar) bulkBar.classList.toggle('ledger-bulk-bar--visible', n > 0);
        if (bulkCount) bulkCount.textContent = n > 0 ? plural('ledger.rowsSelected', n) : '';
        if (selectAll) {
            const all = container.querySelectorAll('.ledger-row-select');
            selectAll.indeterminate = n > 0 && n < all.length;
            selectAll.checked = all.length > 0 && n === all.length;
        }
    }

    if (selectAll) {
        selectAll.onchange = () => {
            container.querySelectorAll('.ledger-row-select').forEach(cb => { cb.checked = selectAll.checked; });
            _updateBulkBar();
        };
    }

    container.querySelectorAll('.ledger-row-select').forEach(cb => {
        cb.onchange = _updateBulkBar;
    });

    const bulkClearBtn = container.querySelector('#ledgerBulkClearBtn');
    if (bulkClearBtn) {
        bulkClearBtn.onclick = () => {
            const ids = [...container.querySelectorAll('.ledger-row-select:checked')].map(cb => cb.getAttribute('data-ledger-select'));
            const today = todayISO();
            ids.forEach(txId => setLedgerCleared(app, txId, true,
                bulkPostedDate(app, transactions.find(item => item.transactionId === txId) || { transactionId: txId }, today)));
            app.syncRecurringPaidFromLedger(ids);
            renderLedgerPage(app);
        };
    }

    const bulkUnclearBtn = container.querySelector('#ledgerBulkUnclearBtn');
    if (bulkUnclearBtn) {
        bulkUnclearBtn.onclick = () => {
            const ids = [...container.querySelectorAll('.ledger-row-select:checked')].map(cb => cb.getAttribute('data-ledger-select'));
            ids.forEach(txId => setLedgerCleared(app, txId, false));
            app.syncRecurringPaidFromLedger(ids);
            renderLedgerPage(app);
        };
    }
}

function wireLedgerToolbar(app, container, s) {
    const { selectedAccount } = s;
    const reconcileBtn = container.querySelector('#reconcileFromLedgerBtn');
    if (reconcileBtn) {
        reconcileBtn.onclick = () => {
            const accountId = parseInt(reconcileBtn.getAttribute('data-ledger-reconcile'), 10);
            if (typeof app.openReconcileModal === 'function') app.openReconcileModal(accountId);
        };
    }

    const exportCsvBtn = container.querySelector('#ledgerExportCsvBtn');
    if (exportCsvBtn) {
        exportCsvBtn.onclick = () => openLedgerExportModal(app);
    }

    const addTransactionBtn = container.querySelector('#ledgerAddTransactionBtn');
    if (addTransactionBtn) {
        addTransactionBtn.onclick = () => {
            app.openManualTransactionModal(selectedAccount !== 'all' ? { accountId: parseInt(selectedAccount, 10) } : {});
        };
    }

    const bankImportBtn = container.querySelector('#ledgerBankImportBtn');
    if (bankImportBtn) {
        bankImportBtn.onclick = () => {
            app.openBankImportModal(selectedAccount !== 'all' ? { accountId: parseInt(selectedAccount, 10) } : {});
        };
    }

    const transferBtn = container.querySelector('#ledgerTransferBtn');
    if (transferBtn) {
        transferBtn.onclick = () => {
            if (typeof app.openTransferModal === 'function') {
                app.openTransferModal(selectedAccount !== 'all' ? { fromAccountId: parseInt(selectedAccount, 10) } : {});
            }
        };
    }
}

function wireLedgerColumnPicker(app, container, s) {
    const bulkBar = container.querySelector('#ledgerBulkBar');
    // Column visibility multi-select
    const colsSelect = container.querySelector('#ledgerColsSelect');
    if (colsSelect) {
        const saved = loadHiddenCols(app);
        Array.from(colsSelect.options).forEach(opt => {
            opt.selected = !saved.has(opt.value);
        });
        colsSelect.onchange = () => {
            const selected = new Set(Array.from(colsSelect.selectedOptions).map(o => o.value));
            // Require at least one column visible
            if (selected.size === 0) {
                Array.from(colsSelect.options).forEach(opt => { opt.selected = true; });
                return;
            }
            const newHidden = new Set(LEDGER_ALL_COLS.filter(c => !selected.has(c)));
            saveHiddenCols(app, newHidden);
            LEDGER_ALL_COLS.forEach(col => {
                container.querySelectorAll(`[data-col="${col}"]`).forEach(el => {
                    el.classList.toggle('ledger-col-hidden', newHidden.has(col));
                });
            });
            // Select column mirrors the cleared column's visibility
            const selectColHidden = newHidden.has('cleared');
            container.querySelectorAll('[data-col="select"]').forEach(el => {
                el.classList.toggle('ledger-col-hidden', selectColHidden);
            });
            if (bulkBar) bulkBar.classList.toggle('ledger-bulk-bar--hidden', selectColHidden);
        };
    }
}

export function renderLedgerPage(app) {
    const container = document.getElementById('ledgerTableContainer');
    if (!container) return;
    const s = readLedgerViewState(app);
    const filterHtml = buildLedgerFilterHtml(app, s);
    Object.assign(s, paginateLedgerRows(app, s));
    Object.assign(s, buildLedgerTableContext(app));

    let html = buildLedgerCrossNavBanner(app) + filterHtml;
    html += buildLedgerTableHeadHtml(s);
    if (s.pagedTransactions.length === 0) {
        html += buildLedgerEmptyRowHtml(app, s);
    } else {
        for (const tx of s.pagedTransactions) html += buildLedgerRowHtml(app, tx, s);
    }
    html += `</tbody></table></div>`;
    html += buildLedgerPaginationHtml(s);
    container.innerHTML = html;

    wireLedgerSortHeaders(app, container, s);
    wireLedgerFilterControls(app, container, s);
    wireLedgerPaging(app, container, s);
    wireLedgerRowActions(app, container, s);
    wireLedgerBulkSelection(app, container, s);
    wireLedgerToolbar(app, container, s);
    wireLedgerColumnPicker(app, container, s);
}
