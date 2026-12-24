// Physical assets (#936): the Property section on the Accounts page. A home,
// vehicle, land or valuables, valued by netWorthCore.js (pure, shared with the
// server). Lazy: reached only through appFeatures.js, never at first paint.
// Nothing here touches accounts, the Ledger or any cash figure.

import { formatCurrency, formatShortDate, escapeHtml, todayISO, sanitizeDateISO, withBusy, markFieldInvalid, clearFieldInvalid, renderChartDataTable, formatCurrencyAxis } from './utils.js';
import { assetValueOn, assetEquity } from './netWorthCore.js';
import { sanitizeAsset, ASSET_SUBTYPES } from './sanitizers.js';
import { pgCreate, pgPatch, pgDelete } from './postgresSync.js';
import { showDeleteConfirmModal } from './ui.js';
import { settleDebtAtSale, restoreSettledDebt, moveSettledDebtDate } from './debts.js';
import { makeBackgroundInert, rememberFocus, restoreFocus } from './overlayFocus.js';
import { t } from './i18n.js';

const ICONS = { home: '🏠', vehicle: '🚗', land: '🌳', valuables: '💎', other: '📦' };
const DEFAULTS = { home: ['appreciate', 3], vehicle: ['depreciate', 15] };
const PATH = id => `/api/assets/${id}`;
const CHART_KEY = '_assetValueChart';

function findAsset(app, id) {
    return (app.assets || []).find(a => String(a.id) === String(id)) || null;
}

function isSoldBy(asset, iso) {
    return !!asset.soldOn && asset.soldOn <= iso;
}

function subtypeLabel(subtype) {
    return t(`assets.subtype.${ASSET_SUBTYPES.includes(subtype) ? subtype : 'other'}`);
}

function modelText(asset) {
    const rate = String(Number(asset.annualRatePct) || 0);
    if (asset.valueModel === 'appreciate') return t('assets.modelAppreciates', { rate });
    if (asset.valueModel === 'depreciate') return t('assets.modelDepreciates', { rate });
    return t('assets.modelManual');
}

// Debts an asset may link: active, not a 401(k) loan, and not already linked
// to another unsold asset (a loan counts toward one asset's equity only).
function linkableDebts(app, assetId) {
    const today = todayISO();
    const taken = new Set();
    for (const a of app.assets || []) {
        if (String(a.id) === String(assetId) || isSoldBy(a, today)) continue;
        for (const id of a.linkedDebtIds || []) taken.add(String(id));
    }
    return (app.debts || []).filter(d => !d.archived && d.debtType !== 'retirementLoan' && !taken.has(String(d.id)));
}

function linkedDebts(app, asset) {
    const ids = new Set((asset.linkedDebtIds || []).map(String));
    return (app.debts || []).filter(d => ids.has(String(d.id)));
}

function debtBalance(debt) {
    return Math.max(0, Number(debt.debtType === 'fixedAmount' ? debt.fixedAmount : debt.accountBalance) || 0);
}

function cardHtml(app, asset, today) {
    const { value, equity, ltv } = assetEquity(app, asset, today);
    const name = escapeHtml(asset.name);
    const loans = linkedDebts(app, asset).filter(d => !d.archived);
    const loansHtml = loans.length
        ? loans.map(d => `<li>${escapeHtml(d.name)} — ${formatCurrency(debtBalance(d))}</li>`).join('')
        : `<li>${escapeHtml(t('assets.noLoans'))}</li>`;
    const ltvText = ltv === null ? '—' : `${Math.round(ltv * 100)}%`;
    const sellsOn = asset.soldOn && asset.soldOn > today
        ? `<p class="asset-note">${escapeHtml(t('assets.sellsOn', { date: formatShortDate(asset.soldOn) }))}</p>` : '';
    const soldNote = asset.soldOn && asset.soldOn <= today
        ? `<p class="asset-note">${escapeHtml(t('assets.soldOnNote', { date: formatShortDate(asset.soldOn) }))}</p>` : '';
    const action = (key, label) => `<button type="button" class="btn btn-secondary btn-small" data-asset-action="${key}" data-asset-id="${escapeHtml(String(asset.id))}" aria-label="${escapeHtml(t(`assets.aria.${key}`, { name: asset.name }))}">${escapeHtml(label)}</button>`;
    const sold = isSoldBy(asset, today);
    // A sale dated ahead settled nothing: once it closes, its loans are settled here.
    const unsettled = sold && loans.length > 0;
    return `<article class="asset-card" data-asset-card="${escapeHtml(String(asset.id))}">
        <div class="asset-card-head">
            <h4 class="asset-name"><span aria-hidden="true">${ICONS[asset.subtype] || ICONS.other}</span> ${name}</h4>
            <span class="asset-model">${escapeHtml(subtypeLabel(asset.subtype))} · ${escapeHtml(modelText(asset))}</span>
        </div>
        <dl class="asset-figures">
            <div><dt>${escapeHtml(t('assets.valueToday'))}</dt><dd>${formatCurrency(value)} <small>${escapeHtml(t('assets.entered', { amount: formatCurrency(Number(asset.value) || 0), date: formatShortDate(asset.valueAsOf) }))}</small></dd></div>
            <div><dt>${escapeHtml(t('assets.linkedLoans'))}</dt><dd><ul class="asset-loans">${loansHtml}</ul></dd></div>
            ${sold ? '' : `<div><dt>${escapeHtml(t('assets.equity'))}</dt><dd class="asset-equity">${escapeHtml(t('assets.equityLine', { equity: formatCurrency(equity), ltv: ltvText }))}</dd></div>`}
        </dl>
        ${sellsOn}${soldNote}
        <div class="asset-actions">
            ${sold ? '' : action('update', t('assets.updateValue'))}
            ${action('history', t('assets.valueHistory'))}
            ${action('edit', t('common.edit'))}
            ${sold ? '' : action('sold', t('assets.sold'))}
            ${unsettled ? action('settle', t('assets.settleLoans')) : ''}
            ${asset.soldOn ? action('unsell', t('assets.undoSale')) : ''}
            ${action('delete', t('common.delete'))}
        </div>
    </article>`;
}

export function renderAssetsSection(app) {
    const host = document.getElementById('assetsSection');
    if (!host) return;
    const today = todayISO();
    const assets = [...(app.assets || [])].sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const held = assets.filter(a => !isSoldBy(a, today));
    const sold = assets.filter(a => isSoldBy(a, today));
    host.innerHTML = `
        <div class="assets-header">
            <h3 id="assetsSectionTitle">🏠 ${escapeHtml(t('assets.title'))}</h3>
            <button type="button" class="btn btn-primary" id="addAssetBtn">${escapeHtml(t('assets.add'))}</button>
        </div>
        <p class="assets-intro">${escapeHtml(t('assets.intro'))}</p>
        <div class="assets-list">${held.length ? held.map(a => cardHtml(app, a, today)).join('') : `<p class="assets-empty">${escapeHtml(t('assets.empty'))}</p>`}</div>
        ${sold.length ? `<details class="assets-sold"><summary>${escapeHtml(t('assets.soldList', { count: String(sold.length) }))}</summary><div class="assets-list">${sold.map(a => cardHtml(app, a, today)).join('')}</div></details>` : ''}`;
    // Named by its heading only once the heading exists (lazy render).
    host.setAttribute('aria-labelledby', 'assetsSectionTitle');
    if (!host.dataset.wired) {
        host.dataset.wired = 'true';
        host.addEventListener('click', e => {
            if (e.target.closest('#addAssetBtn')) { openAssetForm(app, null); return; }
            const btn = e.target.closest('[data-asset-action]');
            if (!btn) return;
            const id = btn.dataset.assetId;
            const act = btn.dataset.assetAction;
            if (act === 'update') openUpdateValueModal(app, id);
            else if (act === 'history') openValueHistoryModal(app, id);
            else if (act === 'edit') openAssetForm(app, id);
            else if (act === 'sold' || act === 'settle') openSoldModal(app, id);
            else if (act === 'unsell') openUndoSaleModal(app, id);
            else if (act === 'delete') deleteAsset(app, id);
        });
    }
}

function refreshAfterChange(app) {
    renderAssetsSection(app);
    app.renderNetWorthWidget?.();
}

// One modal shell for the four dialogs: closes on Escape, the backdrop and
// Cancel (not while saving), keeps Tab inside, makes the page behind inert.
function openModal({ id, title, bodyHtml, saveLabel, onSave, focusSelector, onClose, returnSelector }) {
    document.getElementById(id)?.remove();
    const modal = document.createElement('div');
    modal.id = id;
    modal.className = 'modal-overlay flex-visible';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-labelledby', `${id}Title`);
    modal.setAttribute('tabindex', '-1');
    modal.innerHTML = `<div class="modal-content asset-modal">
        <h3 class="modal-subtitle" id="${id}Title">${escapeHtml(title)}</h3>
        ${bodyHtml}
        <div class="modal-actions">
            ${onSave ? `<button type="button" class="btn btn-primary" data-modal-save>${escapeHtml(saveLabel || t('common.save'))}</button>` : ''}
            <button type="button" class="btn btn-secondary" data-modal-cancel>${escapeHtml(onSave ? t('common.cancel') : t('common.close'))}</button>
        </div>
    </div>`;
    document.body.appendChild(modal);
    const returnTo = rememberFocus(modal);
    const releaseInert = makeBackgroundInert(modal);
    let closed = false;
    const busy = () => modal.getAttribute('aria-busy') === 'true';
    const close = () => {
        if (closed) return;
        closed = true;
        onClose?.();
        releaseInert();
        modal.remove();
        const target = returnTo && returnTo.isConnected ? returnTo : (returnSelector ? document.querySelector(returnSelector) : null);
        if (target) restoreFocus(target);
    };
    if (onSave) modal.querySelector('[data-modal-save]').onclick = () => withBusy(modal, async () => { if (await onSave(modal)) close(); });
    modal.querySelector('[data-modal-cancel]').onclick = () => { if (!busy()) close(); };
    modal.onclick = e => { if (e.target === modal && !busy()) close(); };
    modal.onkeydown = e => {
        if (e.key === 'Escape') { e.preventDefault(); if (!busy()) close(); return; }
        if (e.key === 'Tab') {
            const focusable = modal.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), summary');
            const first = focusable[0], last = focusable[focusable.length - 1];
            if (!first || !last) return;
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        }
    };
    modal.focus();
    // Only while focus is still on the dialog itself: never pull it from a field already in use.
    setTimeout(() => { if (document.activeElement === modal) modal.querySelector(focusSelector || 'input, select')?.focus(); }, 30);
    return modal;
}

function field(id, label, inputHtml, errorText = '') {
    return `<div class="form-group modal-form-group">
        <label for="${id}">${escapeHtml(label)}</label>
        ${inputHtml}
        ${errorText !== null ? `<p class="field-error hidden" id="${id}Error" role="alert">${escapeHtml(errorText)}</p>` : ''}
    </div>`;
}

function numberInput(id, value, attrs = '') {
    const v = value === null || value === undefined ? '' : String(value);
    return `<input type="number" id="${id}" class="form-control" step="0.01" min="0" ${attrs} value="${escapeHtml(v)}">`;
}

function dateInput(id, value) {
    return `<input type="date" id="${id}" class="form-control" value="${escapeHtml(value || '')}">`;
}

// Reads a required number >= 0, or marks the field. Returns null when invalid.
function readAmount(modal, id) {
    const input = modal.querySelector(`#${id}`);
    const err = modal.querySelector(`#${id}Error`);
    const n = Number(input.value);
    if (input.value.trim() === '' || !Number.isFinite(n) || n < 0) { markFieldInvalid(input, err); err?.classList.remove('hidden'); return null; }
    clearFieldInvalid(input, err); err?.classList.add('hidden');
    return n;
}

function readDate(modal, id) {
    const input = modal.querySelector(`#${id}`);
    const err = modal.querySelector(`#${id}Error`);
    const iso = sanitizeDateISO(input.value);
    if (!iso) { markFieldInvalid(input, err); err?.classList.remove('hidden'); return null; }
    clearFieldInvalid(input, err); err?.classList.add('hidden');
    return iso;
}

function optionalNumber(modal, id) {
    const raw = modal.querySelector(`#${id}`).value.trim();
    if (raw === '') return null;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n : null;
}

export function openAssetForm(app, id) {
    const existing = id == null ? null : findAsset(app, id);
    if (id != null && !existing) return;
    const a = existing || { subtype: 'home', valueModel: 'appreciate', annualRatePct: 3, valueAsOf: todayISO(), linkedDebtIds: [] };
    const linked = new Set((a.linkedDebtIds || []).map(String));
    const debts = linkableDebts(app, existing?.id);
    const subtypeOptions = ASSET_SUBTYPES.map(s => `<option value="${s}"${s === a.subtype ? ' selected' : ''}>${escapeHtml(subtypeLabel(s))}</option>`).join('');
    const modelOptions = ['manual', 'appreciate', 'depreciate'].map(m => `<option value="${m}"${m === a.valueModel ? ' selected' : ''}>${escapeHtml(t(`assets.model.${m}`))}</option>`).join('');
    const loanBoxes = debts.length
        ? debts.map(d => `<label class="asset-loan-option"><input type="checkbox" value="${escapeHtml(String(d.id))}"${linked.has(String(d.id)) ? ' checked' : ''}> ${escapeHtml(d.name)} — ${formatCurrency(debtBalance(d))}</label>`).join('')
        : `<p class="asset-note">${escapeHtml(t('assets.noLinkableLoans'))}</p>`;
    const body = `
        ${field('assetName', t('assets.nameLabel'), `<input type="text" id="assetName" class="form-control" maxlength="60" value="${escapeHtml(a.name || '')}">`, t('assets.errName'))}
        ${field('assetSubtype', t('assets.subtypeLabel'), `<select id="assetSubtype" class="form-control">${subtypeOptions}</select>`, null)}
        ${field('assetValue', t('assets.valueLabel'), numberInput('assetValue', existing ? a.value : ''), t('assets.errValue'))}
        ${field('assetValueAsOf', t('assets.asOfLabel'), dateInput('assetValueAsOf', a.valueAsOf), t('assets.errDate'))}
        ${field('assetModel', t('assets.modelLabel'), `<select id="assetModel" class="form-control">${modelOptions}</select>`, null)}
        <div class="asset-rate-group">${field('assetRate', t('assets.rateLabel'), numberInput('assetRate', a.annualRatePct, 'max="50"'), null)}</div>
        <div class="asset-salvage-group">${field('assetSalvage', t('assets.salvageLabel'), numberInput('assetSalvage', a.salvageValue), null)}</div>
        ${field('assetPurchasePrice', t('assets.purchasePriceLabel'), numberInput('assetPurchasePrice', a.purchasePrice), null)}
        ${field('assetPurchaseDate', t('assets.purchaseDateLabel'), dateInput('assetPurchaseDate', a.purchaseDate), null)}
        ${existing?.soldOn ? field('assetSoldOn', t('assets.soldOnLabel'), dateInput('assetSoldOn', existing.soldOn), t('assets.errSoldOn')) : ''}
        <fieldset class="asset-loans-field"><legend>${escapeHtml(t('assets.linkLoansLabel'))}</legend>${loanBoxes}</fieldset>`;
    const modal = openModal({
        id: 'assetFormModal',
        title: existing ? t('assets.editTitle', { name: existing.name }) : t('assets.addTitle'),
        bodyHtml: body,
        returnSelector: '#addAssetBtn',
        onSave: async m => {
            const name = m.querySelector('#assetName').value.trim();
            const nameInput = m.querySelector('#assetName');
            const nameErr = m.querySelector('#assetNameError');
            if (!name) { markFieldInvalid(nameInput, nameErr); nameErr.classList.remove('hidden'); }
            else { clearFieldInvalid(nameInput, nameErr); nameErr.classList.add('hidden'); }
            const value = readAmount(m, 'assetValue');
            const valueAsOf = readDate(m, 'assetValueAsOf');
            // #946: a sold property's date can be corrected, not cleared (that is Undo sale).
            const soldOn = existing?.soldOn ? readDate(m, 'assetSoldOn') : null;
            if (!name || value === null || !valueAsOf || (existing?.soldOn && !soldOn)) return false;
            // Only debts that still exist: a deleted debt's id would be refused.
            const debtIds = new Set((app.debts || []).map(d => String(d.id)));
            const checked = [...m.querySelectorAll('.asset-loans-field input:checked')].map(i => i.value).filter(v => debtIds.has(v)).map(Number);
            // #948: links the form does not offer (an archived loan, one another
            // property counts) are kept, as long as the debt still exists.
            const offered = new Set(debts.map(d => String(d.id)));
            const kept = (existing?.linkedDebtIds || []).filter(i => debtIds.has(String(i)) && !offered.has(String(i))).map(Number);
            const model = m.querySelector('#assetModel').value;
            const fields = sanitizeAsset({
                ...(existing || {}),
                name, subtype: m.querySelector('#assetSubtype').value, value, valueAsOf,
                valueModel: model,
                annualRatePct: model === 'manual' ? 0 : (optionalNumber(m, 'assetRate') ?? 0),
                salvageValue: model === 'depreciate' ? optionalNumber(m, 'assetSalvage') : null,
                purchasePrice: optionalNumber(m, 'assetPurchasePrice'),
                purchaseDate: sanitizeDateISO(m.querySelector('#assetPurchaseDate').value) || null,
                linkedDebtIds: [...kept, ...checked],
                ...(existing?.soldOn ? { soldOn } : {})
            }, existing?.id);
            delete fields.id;
            if (existing?.soldOn && soldOn !== existing.soldOn) {
                for (const e of existing.settledLoans || []) moveSettledDebtDate(app, e.debtId, existing.soldOn, soldOn);
            }
            if (existing) {
                Object.assign(existing, fields);
                await pgPatch(app, PATH(existing.id), fields);
            } else {
                const created = await pgCreate(app, 'assets', '/api/assets', fields);
                if (!created) return false;
            }
            refreshAfterChange(app);
            return true;
        }
    });
    const syncModel = () => {
        const model = modal.querySelector('#assetModel').value;
        modal.querySelector('.asset-rate-group').classList.toggle('hidden', model === 'manual');
        modal.querySelector('.asset-salvage-group').classList.toggle('hidden', model !== 'depreciate');
    };
    modal.querySelector('#assetSubtype').addEventListener('change', e => {
        const [model, rate] = DEFAULTS[e.target.value] || ['manual', 0];
        modal.querySelector('#assetModel').value = model;
        modal.querySelector('#assetRate').value = String(rate);
        syncModel();
    });
    modal.querySelector('#assetModel').addEventListener('change', syncModel);
    syncModel();
}

export function openUpdateValueModal(app, id) {
    const asset = findAsset(app, id);
    if (!asset) return;
    const today = todayISO();
    openModal({
        id: 'assetUpdateValueModal',
        title: t('assets.updateTitle', { name: asset.name }),
        bodyHtml: `<p class="modal-description">${escapeHtml(t('assets.updateDesc', { amount: formatCurrency(assetValueOn(asset, today)) }))}</p>
            ${field('assetNewValue', t('assets.valueLabel'), numberInput('assetNewValue', ''), t('assets.errValue'))}
            ${field('assetNewValueDate', t('assets.asOfLabel'), dateInput('assetNewValueDate', today), t('assets.errDate'))}`,
        returnSelector: `[data-asset-action="update"][data-asset-id="${CSS.escape(String(asset.id))}"]`,
        onSave: async m => {
            const value = readAmount(m, 'assetNewValue');
            const date = readDate(m, 'assetNewValueDate');
            if (value === null || !date) return false;
            const cur = findAsset(app, id);
            if (!cur) return true;
            const history = [...(cur.valueHistory || [])];
            let next;
            if (date === cur.valueAsOf) next = { value, valueAsOf: date };
            else if (date > cur.valueAsOf) {
                history.push({ date: cur.valueAsOf, value: Number(cur.value) || 0 });
                next = { value, valueAsOf: date };
            } else {
                history.push({ date, value }); // an older reading: history only
                next = {};
            }
            const clean = sanitizeAsset({ ...cur, ...next, valueHistory: history }, cur.id);
            const fields = { value: clean.value, valueAsOf: clean.valueAsOf, valueHistory: clean.valueHistory };
            Object.assign(cur, fields);
            await pgPatch(app, PATH(cur.id), fields);
            refreshAfterChange(app);
            return true;
        }
    });
}

export function openSoldModal(app, id) {
    const asset = findAsset(app, id);
    if (!asset) return;
    const loans = linkedDebts(app, asset).filter(d => !d.archived);
    const loanBoxes = loans.map(d => `<label class="asset-loan-option"><input type="checkbox" value="${escapeHtml(String(d.id))}" checked> ${escapeHtml(t('assets.archiveLoan', { name: d.name }))}</label>`).join('');
    const settling = isSoldBy(asset, todayISO());
    const modal = openModal({
        id: 'assetSoldModal',
        title: t(settling ? 'assets.settleTitle' : 'assets.soldTitle', { name: asset.name }),
        saveLabel: t(settling ? 'assets.settleConfirm' : 'assets.soldConfirm'),
        bodyHtml: `${field('assetSoldDate', t('assets.soldDateLabel'), dateInput('assetSoldDate', asset.soldOn || todayISO()), t('assets.errDate'))}
            ${loans.length ? `<fieldset class="asset-loans-field"><legend>${escapeHtml(t('assets.soldLoansLabel'))}</legend>${loanBoxes}<p class="asset-note hidden" id="assetSoldFutureNote">${escapeHtml(t('assets.soldFutureNote'))}</p></fieldset>` : ''}
            <p class="modal-description">${escapeHtml(t('assets.soldMoneyNote'))}</p>`,
        returnSelector: '#addAssetBtn',
        onSave: async m => {
            const soldOn = readDate(m, 'assetSoldDate');
            if (!soldOn) return false;
            const cur = findAsset(app, id);
            if (!cur) return true;
            // A sale still to come pays nothing off yet: its loans stay as they are.
            const ticked = soldOn <= todayISO()
                ? [...m.querySelectorAll('.asset-loans-field input:checked')].map(i => i.value) : [];
            // #946: remember what each loan was, so Undo sale can put it back.
            const settled = [];
            for (const debtId of ticked) {
                const before = await settleDebtAtSale(app, debtId, soldOn);
                if (before) settled.push(before);
            }
            const settledLoans = sanitizeAsset({ ...cur, settledLoans: [...(cur.settledLoans || []), ...settled] }, cur.id).settledLoans;
            Object.assign(cur, { soldOn, settledLoans });
            await pgPatch(app, PATH(cur.id), { soldOn, settledLoans });
            refreshAfterChange(app);
            return true;
        }
    });
    // Loans are settled only by a sale on or before today.
    const soldDate = modal.querySelector('#assetSoldDate');
    const syncFuture = () => {
        const future = (sanitizeDateISO(soldDate.value) || '') > todayISO();
        modal.querySelectorAll('.asset-loans-field input').forEach(i => { i.disabled = future; });
        modal.querySelector('#assetSoldFutureNote')?.classList.toggle('hidden', !future);
    };
    soldDate.addEventListener('input', syncFuture);
    soldDate.addEventListener('change', syncFuture);
}

// #946: Undo sale moves the property back to the main list. Each loan the sale
// settled can be put back as it was, one checkbox each, unticked: it may
// really have been paid off. Loans unarchived or deleted since are not offered.
export function openUndoSaleModal(app, id) {
    const asset = findAsset(app, id);
    if (!asset?.soldOn) return;
    const debtsById = new Map((app.debts || []).map(d => [String(d.id), d]));
    const restorable = (asset.settledLoans || []).filter(e => debtsById.get(String(e.debtId))?.archived);
    const boxes = restorable.map(e => {
        const debt = debtsById.get(String(e.debtId));
        const amount = formatCurrency(Number(debt.debtType === 'fixedAmount' ? e.fixedAmount : e.accountBalance) || 0);
        return `<label class="asset-loan-option"><input type="checkbox" value="${escapeHtml(String(e.debtId))}"> ${escapeHtml(t('assets.restoreLoan', { name: debt.name, amount }))}</label>`;
    }).join('');
    openModal({
        id: 'assetUndoSaleModal',
        title: t('assets.undoSaleTitle', { name: asset.name }),
        saveLabel: t('assets.undoSale'),
        bodyHtml: `<p class="modal-description">${escapeHtml(t('assets.undoSaleDesc', { name: asset.name }))}</p>
            ${restorable.length ? `<fieldset class="asset-loans-field"><legend>${escapeHtml(t('assets.undoSaleLoansLabel'))}</legend>${boxes}</fieldset>` : ''}`,
        focusSelector: '[data-modal-save]',
        returnSelector: '#addAssetBtn',
        onSave: async m => {
            const cur = findAsset(app, id);
            if (!cur) return true;
            const ticked = new Set([...m.querySelectorAll('.asset-loans-field input:checked')].map(i => i.value));
            for (const e of cur.settledLoans || []) {
                if (ticked.has(String(e.debtId))) await restoreSettledDebt(app, e);
            }
            Object.assign(cur, { soldOn: null, settledLoans: [] });
            await pgPatch(app, PATH(cur.id), { soldOn: null, settledLoans: [] });
            refreshAfterChange(app);
            return true;
        }
    });
}

// Month starts from the earliest anchor (or purchase) to today, plus today.
function curvePoints(asset, today) {
    const first = [asset.purchaseDate, ...(asset.valueHistory || []).map(e => e.date), asset.valueAsOf].filter(Boolean).sort()[0] || today;
    const end = asset.soldOn && asset.soldOn < today ? asset.soldOn : today;
    const points = [];
    let [y, m] = first.split('-').map(Number);
    for (let i = 0; i < 600; i++) {
        const iso = `${y}-${String(m).padStart(2, '0')}-01`;
        if (iso > end) break;
        if (iso >= first) points.push(iso);
        m += 1; if (m > 12) { m = 1; y += 1; }
    }
    if (points[points.length - 1] !== end) points.push(end);
    return points;
}

export function openValueHistoryModal(app, id) {
    const asset = findAsset(app, id);
    if (!asset) return;
    const today = todayISO();
    const entered = [...(asset.valueHistory || []), { date: asset.valueAsOf, value: Number(asset.value) || 0 }]
        .sort((a, b) => a.date.localeCompare(b.date));
    const listHtml = entered.slice().reverse().map(e => `<li>${escapeHtml(formatShortDate(e.date))}: ${formatCurrency(e.value)}</li>`).join('');
    openModal({
        id: 'assetHistoryModal',
        title: t('assets.historyTitle', { name: asset.name }),
        bodyHtml: `<div class="asset-chart-wrap"><canvas id="assetValueChart"></canvas></div>
            <h4 class="asset-history-heading">${escapeHtml(t('assets.enteredValues'))}</h4>
            <ul class="asset-history-list">${listHtml}</ul>`,
        focusSelector: '[data-modal-cancel]',
        returnSelector: `[data-asset-action="history"][data-asset-id="${CSS.escape(String(asset.id))}"]`,
        onClose: () => { app[CHART_KEY]?.destroy?.(); app[CHART_KEY] = null; }
    });
    const dates = curvePoints(asset, today);
    const enteredByDate = new Map(entered.map(e => [e.date, e.value]));
    const labels = [...new Set([...dates, ...entered.map(e => e.date)])].sort();
    const dark = document.body.classList.contains('dark-mode');
    const grid = dark ? '#374151' : '#e5e7eb';
    const label = dark ? '#d1d5db' : '#374151';
    if (typeof Chart !== 'undefined') {
        app[CHART_KEY] = new Chart(document.getElementById('assetValueChart'), {
            type: 'line',
            data: {
                labels: labels.map(d => formatShortDate(d)),
                datasets: [
                    { label: t('assets.chartModel'), data: labels.map(d => assetValueOn({ ...asset, soldOn: null }, d)), borderColor: '#2563eb', tension: 0.2, pointRadius: 0 },
                    { label: t('assets.chartEntered'), data: labels.map(d => enteredByDate.has(d) ? enteredByDate.get(d) : null), borderColor: '#16a34a', backgroundColor: '#16a34a', showLine: false, pointRadius: 4 }
                ]
            },
            options: {
                responsive: true, maintainAspectRatio: false,
                plugins: { legend: { position: 'top', labels: { color: label } },
                    tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}` } } },
                scales: { x: { ticks: { color: label }, grid: { color: grid } }, y: { ticks: { color: label, callback: formatCurrencyAxis }, grid: { color: grid } } }
            }
        });
    }
    renderChartDataTable('assetValueChart', {
        caption: t('assets.historyTitle', { name: asset.name }),
        columns: [t('assets.colDate'), t('assets.chartModel'), t('assets.chartEntered')],
        rows: labels.map(d => [formatShortDate(d), formatCurrency(assetValueOn({ ...asset, soldOn: null }, d)), enteredByDate.has(d) ? formatCurrency(enteredByDate.get(d)) : '—'])
    });
}

export async function deleteAsset(app, id) {
    const asset = findAsset(app, id);
    if (!asset) return;
    const ok = await showDeleteConfirmModal(t('assets.confirmDelete', { name: asset.name }));
    if (!ok) return;
    app.assets = (app.assets || []).filter(a => String(a.id) !== String(id));
    await pgDelete(app, PATH(asset.id));
    refreshAfterChange(app);
}
