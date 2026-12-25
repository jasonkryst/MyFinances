// #929: retirement income streams on the Retirement page: the Income streams
// card, its form, the claiming comparison for Social Security, and the
// "Retirement income at {date}" block in the projection panel. Every amount
// shown goes through forView (dollarsView.js): today's money or face value.
import { formatCurrency, formatShortDate, escapeHtml, todayISO, sanitizeDateISO, withBusy, markFieldInvalid, clearFieldInvalid } from './utils.js';
import { sanitizeRetirementIncome, RETIREMENT_INCOME_KINDS, RETIREMENT_INCOME_MAX_OPTIONS, RETIREMENT_INCOME_NAME_MAX, RETIREMENT_INCOME_AMOUNT_MAX } from './sanitizers.js';
import { pgCreate, pgPatch, pgDelete } from './postgresSync.js';
import { showDeleteConfirmModal } from './ui.js';
import { offerUndo, restoreDeletedRecord } from './undo.js';
import { makeBackgroundInert, rememberFocus, restoreFocus, focusSoon } from './overlayFocus.js';
import { forView, getInflationRate, getDollarsView } from './dollarsView.js';
import { inflationFactor } from './inflation.js';
import { monthsBetween, chosenStart, streamFaceValueOn, guaranteedFaceValueOn, claimingComparison } from './retirementIncomeCore.js';
import { t } from './i18n.js';
import { ageOnDate, dateAtAge, MAX_AGE } from './birthMonth.js';

const COLLECTION = 'retirementIncomes';
const BASE = '/api/retirement-incomes';
const PATH = id => `${BASE}/${encodeURIComponent(id)}`;

const kindLabel = kind => t(`retireIncome.kind.${RETIREMENT_INCOME_KINDS.includes(kind) ? kind : 'other'}`);
const findStream = (app, id) => (app.retirementIncomes || []).find(s => String(s.id) === String(id));
const personById = (app, id) => (id == null || id === '' ? null : (app.persons || []).find(p => String(p.id) === String(id)) || null);
const ownerName = (app, stream) => {
    const person = personById(app, stream.personId);
    return person ? person.name : t('retireIncome.noOwner');
};
// #971: the stream's person's age on `iso`, or null (no owner, or no birth month).
const ownerAgeOn = (app, stream, iso) => ageOnDate(personById(app, stream.personId)?.birthMonth, iso);
const dateWithAge = (app, stream, iso) => {
    const age = ownerAgeOn(app, stream, iso);
    return age == null ? formatShortDate(iso) : t('retireIncome.dateAtAge', { date: formatShortDate(iso), age });
};

// An amount paid on `iso`, in the view the user chose.
function shown(app, faceValue, iso, view) {
    return forView(app, faceValue, monthsBetween(todayISO(), iso), view);
}

function comparisonHtml(app, stream, view) {
    if (stream.kind !== 'socialSecurity' || (stream.options || []).length < 2) return '';
    const today = todayISO();
    const rate = getInflationRate(app);
    const rows = claimingComparison(stream, today, rate).map(r => {
        const monthly = view === 'real' ? r.monthlyAtStartToday : streamFaceValueOn(stream, r.startDate, today, rate, r.index);
        const breakeven = r.index === 0 ? '—' : (r.breakevenISO ? formatShortDate(r.breakevenISO) : t('retireIncome.never'));
        const chosen = r.index === stream.chosenOption ? ` <span class="retire-income-chosen">${escapeHtml(t('retireIncome.inPlan'))}</span>` : '';
        return `<tr data-breakeven="${escapeHtml(r.breakevenISO || '')}"><td>${escapeHtml(dateWithAge(app, stream, r.startDate))}${chosen}</td><td>${formatCurrency(monthly)}</td><td>${escapeHtml(breakeven)}</td></tr>`;
    }).join('');
    return `<div class="table-wrapper"><table class="retire-income-compare" id="retireIncomeCompare-${escapeHtml(String(stream.id))}">
        <caption>${escapeHtml(t('retireIncome.compareCaption'))}</caption>
        <thead><tr><th scope="col">${escapeHtml(t('retireIncome.compareStart'))}</th><th scope="col">${escapeHtml(t('retireIncome.compareMonthly'))}</th><th scope="col">${escapeHtml(t('retireIncome.compareBreakeven'))}</th></tr></thead>
        <tbody>${rows}</tbody>
    </table></div>`;
}

function rowHtml(app, stream, view) {
    const id = escapeHtml(String(stream.id));
    const name = escapeHtml(stream.name);
    const start = chosenStart(stream);
    const monthly = start ? shown(app, streamFaceValueOn(stream, start, todayISO(), getInflationRate(app)), start, view) : 0;
    const action = (act, label) => `<button type="button" class="btn btn-secondary btn-small" data-retire-income-action="${act}" data-retire-income-id="${id}" aria-label="${escapeHtml(`${label}: ${stream.name}`)}">${escapeHtml(label)}</button>`;
    return `<div class="retire-income-row${stream.archived ? ' retire-income-row--archived' : ''}" id="retireIncome-${id}">
        <div class="retire-income-head">
            <span class="retire-income-name">${name}</span>
            <span class="retire-income-meta">${escapeHtml(kindLabel(stream.kind))} · ${escapeHtml(ownerName(app, stream))}${stream.archived ? ` · ${escapeHtml(t('retireIncome.archived'))}` : ''}</span>
        </div>
        <p class="retire-income-detail">${start ? `<span data-retire-income-start="${escapeHtml(start)}">${escapeHtml(t('retireIncome.startsOn', { date: dateWithAge(app, stream, start) }))}</span> · ` : ''}${escapeHtml(t('retireIncome.monthlyAtStart', { amount: formatCurrency(monthly) }))}</p>
        ${stream.archived ? '' : comparisonHtml(app, stream, view)}
        <div class="retire-income-actions">
            ${action('edit', t('common.edit'))}
            ${action('archive', stream.archived ? t('retireIncome.unarchive') : t('retireIncome.archive'))}
            ${action('delete', t('common.delete'))}
        </div>
    </div>`;
}

/** The Income streams card. */
export function renderRetirementIncomeCard(app) {
    const view = getDollarsView();
    const streams = app.retirementIncomes || [];
    const list = streams.length
        ? streams.map(s => rowHtml(app, s, view)).join('')
        : `<p class="retire-empty-msg">${escapeHtml(t('retireIncome.empty'))}</p>`;
    return `<div class="retire-card" id="retireIncomeCard">
        <h4 class="rpt-chart-title">${escapeHtml(t('retireIncome.title'))}</h4>
        <p class="rpt-chart-sub">${escapeHtml(t('retireIncome.sub'))}</p>
        <div class="retire-income-list">${list}</div>
        <button type="button" class="btn btn-primary" id="retireIncomeAdd">${escapeHtml(t('retireIncome.add'))}</button>
    </div>`;
}

/** Clicks on the card: add, edit, archive, delete. */
export function bindRetirementIncomeCard(app, root, rerender) {
    const card = root?.querySelector('#retireIncomeCard');
    if (!card) return;
    card.onclick = event => {
        if (event.target.closest('#retireIncomeAdd')) { openRetirementIncomeForm(app, null, rerender); return; }
        const btn = event.target.closest('[data-retire-income-action]');
        if (!btn) return;
        const id = btn.getAttribute('data-retire-income-id');
        const act = btn.getAttribute('data-retire-income-action');
        if (act === 'edit') openRetirementIncomeForm(app, id, rerender);
        else if (act === 'delete') deleteRetirementIncome(app, id, rerender);
        else if (act === 'archive') toggleArchived(app, id, rerender);
    };
}

function monthlySpendingToday(app) {
    const bills = (app.bills || []).reduce((s, b) => s + (Number(b?.amount) || 0), 0);
    const expenses = (app.expenses || []).reduce((s, e) => s + (Number(e?.budgetAmount) || 0), 0);
    return bills + expenses;
}

function gapHtml(gap) {
    return gap <= 0.005
        ? { text: t('retireIncome.covered'), covered: 'true' }
        : { text: formatCurrency(gap), covered: 'false' };
}

/**
 * "Retirement income at {date}": guaranteed, withdrawal, total, and the gap
 * against today's monthly spending, in the view. Empty without streams or a
 * target date. `withdrawalMonthly` is already in the view.
 */
export function renderRetirementIncomeSummary(app, targetISO, withdrawalMonthly, view = getDollarsView()) {
    const streams = (app.retirementIncomes || []).filter(s => !s.archived);
    if (!targetISO || streams.length === 0) return '';
    const today = todayISO();
    const rate = getInflationRate(app);
    const months = monthsBetween(today, targetISO);
    const guaranteed = forView(app, guaranteedFaceValueOn(streams, targetISO, today, rate), months, view);
    const spending = view === 'real' ? monthlySpendingToday(app) : monthlySpendingToday(app) * inflationFactor(months, rate);
    const total = guaranteed + withdrawalMonthly;
    const gap = gapHtml(spending - total);
    const later = streams.filter(s => { const start = chosenStart(s); return start && start > targetISO; })
        .map(s => t('retireIncome.startsLater', { name: s.name, date: formatShortDate(chosenStart(s)) }));
    const item = (id, label, value, extra = '') => `<div class="acct-balance-item"><span class="acct-balance-label">${escapeHtml(label)}</span><span class="acct-balance-value" id="${id}"${extra}>${escapeHtml(value)}</span></div>`;
    return `<div class="retire-income-summary" id="retireIncomeSummary" data-guaranteed="${guaranteed}" data-spending="${spending}">
        <h5 class="retire-income-summary-title">${escapeHtml(t('retireIncome.summaryTitle', { date: formatShortDate(targetISO) }))}</h5>
        <div class="acct-balances">
            ${item('retireIncomeGuaranteedVal', t('retireIncome.guaranteed'), formatCurrency(guaranteed))}
            ${item('retireIncomeWithdrawalVal', t('retireIncome.withdrawal'), formatCurrency(withdrawalMonthly))}
            ${item('retireIncomeTotalVal', t('retireIncome.total'), formatCurrency(total))}
            ${item('retireIncomeGapVal', t('retireIncome.gap'), gap.text, ` data-covered="${gap.covered}"`)}
        </div>
        ${later.length ? `<p class="rpt-chart-sub" id="retireIncomeLater">${escapeHtml(later.join(' '))}</p>` : ''}
        <p class="rpt-chart-sub">${escapeHtml(t('retireIncome.gapNote'))}</p>
    </div>`;
}

/** The withdrawal slider moved: refresh the block's withdrawal, total and gap. */
export function updateRetirementIncomeSummary(root, withdrawalMonthly) {
    const block = root?.querySelector('#retireIncomeSummary');
    if (!block) return;
    const total = Number(block.dataset.guaranteed) + withdrawalMonthly;
    const gap = gapHtml(Number(block.dataset.spending) - total);
    block.querySelector('#retireIncomeWithdrawalVal').textContent = formatCurrency(withdrawalMonthly);
    block.querySelector('#retireIncomeTotalVal').textContent = formatCurrency(total);
    const gapEl = block.querySelector('#retireIncomeGapVal');
    gapEl.textContent = gap.text;
    gapEl.dataset.covered = gap.covered;
}

async function toggleArchived(app, id, rerender) {
    const stream = findStream(app, id);
    if (!stream) return;
    stream.archived = !stream.archived;
    await pgPatch(app, PATH(stream.id), { archived: stream.archived });
    rerender();
}

export async function deleteRetirementIncome(app, id, rerender) {
    const index = (app.retirementIncomes || []).findIndex(s => String(s.id) === String(id));
    const record = app.retirementIncomes?.[index];
    if (!record) return;
    const ok = await showDeleteConfirmModal(t('retireIncome.confirmDelete', { name: record.name }));
    if (!ok) return;
    app.retirementIncomes = app.retirementIncomes.filter(s => s !== record);
    const deletion = pgDelete(app, PATH(record.id));
    rerender();
    offerUndo(t('undo.deleted', { name: record.name || t('undo.unnamed') }), async () => {
        // The owner may have been deleted since: the server refuses a person id it no longer holds.
        if (record.personId != null && !(app.persons || []).some(p => String(p.id) === String(record.personId))) record.personId = null;
        const restored = await restoreDeletedRecord(app, { collection: COLLECTION, path: BASE, record, index, deletion, ledgerType: null });
        if (!restored) return false;
        rerender();
        return true;
    });
}

// ── Form ────────────────────────────────────────────────────────────────────
// The same dialog shape as assets.js (a copy: assets.js is on the first page).

function openModal({ id, title, bodyHtml, onSave, returnSelector }) {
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
            <button type="button" class="btn btn-primary" data-modal-save>${escapeHtml(t('common.save'))}</button>
            <button type="button" class="btn btn-secondary" data-modal-cancel>${escapeHtml(t('common.cancel'))}</button>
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
        releaseInert();
        modal.remove();
        const target = returnTo && returnTo.isConnected ? returnTo : (returnSelector ? document.querySelector(returnSelector) : null);
        if (target) restoreFocus(target);
    };
    modal.querySelector('[data-modal-save]').onclick = () => withBusy(modal, async () => { if (await onSave(modal)) close(); });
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
    focusSoon(() => modal.querySelector('input, select'), 30);
    return modal;
}

let optionSeq = 0;
function optionRowHtml(option, chosen) {
    const n = ++optionSeq;
    return `<div class="retire-income-option" data-option-row>
        <div class="form-group modal-form-group">
            <label for="retireIncomeOptDate${n}">${escapeHtml(t('retireIncome.startDate'))}</label>
            <input type="date" id="retireIncomeOptDate${n}" class="form-control" data-option-date value="${escapeHtml(option?.startDate || '')}">
            <p class="field-error hidden" id="retireIncomeOptDate${n}Error" role="alert">${escapeHtml(t('retireIncome.dateInvalid'))}</p>
        </div>
        <div class="form-group modal-form-group hidden" data-option-age-group>
            <label for="retireIncomeOptAge${n}">${escapeHtml(t('retireIncome.atAgeLabel'))}</label>
            <input type="number" id="retireIncomeOptAge${n}" class="form-control" data-option-age min="0" max="${MAX_AGE}" step="1" inputmode="numeric">
        </div>
        <div class="form-group modal-form-group">
            <label for="retireIncomeOptAmount${n}">${escapeHtml(t('retireIncome.monthlyAmount'))}</label>
            <input type="number" id="retireIncomeOptAmount${n}" class="form-control" data-option-amount step="0.01" min="0" max="${RETIREMENT_INCOME_AMOUNT_MAX}" inputmode="decimal" value="${escapeHtml(option?.monthlyAmount == null ? '' : String(option.monthlyAmount))}">
            <p class="field-error hidden" id="retireIncomeOptAmount${n}Error" role="alert">${escapeHtml(t('retireIncome.amountInvalid', { max: formatCurrency(RETIREMENT_INCOME_AMOUNT_MAX) }))}</p>
        </div>
        <label class="retire-income-choose" for="retireIncomeChosen${n}"><input type="radio" id="retireIncomeChosen${n}" name="retireIncomeChosen"${chosen ? ' checked' : ''}> <span>${escapeHtml(t('retireIncome.useForPlan'))}</span></label>
        <button type="button" class="btn btn-secondary btn-small" data-option-remove aria-label="${escapeHtml(t('retireIncome.removeOption'))}">${escapeHtml(t('retireIncome.remove'))}</button>
    </div>`;
}

export function openRetirementIncomeForm(app, id, rerender) {
    const existing = id == null ? null : findStream(app, id);
    const s = existing || { kind: 'socialSecurity', basis: 'today', colaPct: 0, survivorPct: null, personId: null, options: [{}], chosenOption: 0 };
    const kinds = RETIREMENT_INCOME_KINDS.map(k => `<option value="${k}"${k === s.kind ? ' selected' : ''}>${escapeHtml(kindLabel(k))}</option>`).join('');
    const persons = [`<option value="">${escapeHtml(t('retireIncome.noOwner'))}</option>`]
        .concat((app.persons || []).map(p => `<option value="${escapeHtml(String(p.id))}"${String(p.id) === String(s.personId) ? ' selected' : ''}>${escapeHtml(p.name)}</option>`)).join('');
    const basis = (value, label) => `<label class="retire-income-basis" for="retireIncomeBasis-${value}"><input type="radio" id="retireIncomeBasis-${value}" name="retireIncomeBasis" value="${value}"${s.basis === value ? ' checked' : ''}> <span>${escapeHtml(label)}</span></label>`;
    const body = `
        <div class="form-group modal-form-group">
            <label for="retireIncomeName">${escapeHtml(t('retireIncome.name'))}</label>
            <input type="text" id="retireIncomeName" class="form-control" maxlength="${RETIREMENT_INCOME_NAME_MAX}" value="${escapeHtml(s.name || '')}" autocomplete="off">
            <p class="field-error hidden" id="retireIncomeNameError" role="alert">${escapeHtml(t('retireIncome.nameRequired'))}</p>
        </div>
        <div class="form-group modal-form-group">
            <label for="retireIncomeKind">${escapeHtml(t('retireIncome.kindLabel'))}</label>
            <select id="retireIncomeKind" class="form-control">${kinds}</select>
        </div>
        <div class="form-group modal-form-group">
            <label for="retireIncomePerson">${escapeHtml(t('retireIncome.owner'))}</label>
            <select id="retireIncomePerson" class="form-control">${persons}</select>
        </div>
        <fieldset class="retire-income-basis-group">
            <legend>${escapeHtml(t('retireIncome.basisLegend'))}</legend>
            ${basis('today', t('retireIncome.basisToday'))}
            ${basis('start', t('retireIncome.basisStart'))}
        </fieldset>
        <div class="form-group modal-form-group">
            <label for="retireIncomeCola">${escapeHtml(t('retireIncome.cola'))}</label>
            <input type="number" id="retireIncomeCola" class="form-control" step="0.1" min="0" max="10" inputmode="decimal" aria-describedby="retireIncomeColaHint" value="${escapeHtml(String(s.colaPct ?? 0))}">
            <p class="form-hint" id="retireIncomeColaHint">${escapeHtml(t('retireIncome.colaHint'))}</p>
        </div>
        <div class="form-group modal-form-group">
            <label for="retireIncomeSurvivor">${escapeHtml(t('retireIncome.survivor'))}</label>
            <input type="number" id="retireIncomeSurvivor" class="form-control" step="1" min="0" max="100" inputmode="decimal" value="${escapeHtml(s.survivorPct == null ? '' : String(s.survivorPct))}">
        </div>
        <fieldset class="retire-income-options-group">
            <legend>${escapeHtml(t('retireIncome.optionsLegend'))}</legend>
            <p class="form-hint" id="retireIncomeOptionsHint">${escapeHtml(t('retireIncome.optionsHint'))}</p>
            <div class="retire-income-options">${(s.options.length ? s.options : [{}]).map((o, k) => optionRowHtml(o, k === s.chosenOption)).join('')}</div>
            <button type="button" class="btn btn-secondary btn-small" id="retireIncomeAddOption">${escapeHtml(t('retireIncome.addOption'))}</button>
        </fieldset>`;

    const modal = openModal({
        id: 'retireIncomeFormModal',
        title: existing ? t('retireIncome.editTitle', { name: existing.name }) : t('retireIncome.addTitle'),
        bodyHtml: body,
        returnSelector: '#retireIncomeAdd',
        onSave: m => saveForm(app, m, existing, rerender)
    });

    const list = modal.querySelector('.retire-income-options');
    const kindSelect = modal.querySelector('#retireIncomeKind');
    const sync = () => {
        const ss = kindSelect.value === 'socialSecurity';
        const rows = [...list.querySelectorAll('[data-option-row]')];
        if (!ss && rows.length > 1) {
            // Only Social Security has claiming options: keep the chosen one.
            const keep = rows.find(r => r.querySelector('input[name="retireIncomeChosen"]').checked) || rows[0];
            rows.filter(r => r !== keep).forEach(r => r.remove());
        }
        const left = [...list.querySelectorAll('[data-option-row]')];
        if (left.length && !left.some(r => r.querySelector('input[name="retireIncomeChosen"]').checked)) {
            left[0].querySelector('input[name="retireIncomeChosen"]').checked = true;
        }
        left.forEach(r => {
            r.querySelector('.retire-income-choose').classList.toggle('hidden', !ss || left.length < 2);
            r.querySelector('[data-option-remove]').classList.toggle('hidden', left.length < 2);
        });
        const add = modal.querySelector('#retireIncomeAddOption');
        add.classList.toggle('hidden', !ss);
        add.disabled = left.length >= RETIREMENT_INCOME_MAX_OPTIONS;
        modal.querySelector('#retireIncomeOptionsHint').classList.toggle('hidden', !ss);
    };
    kindSelect.addEventListener('change', sync);
    // #971: "or at age" for each start, when the stream's person has a birth month.
    // The age fills the date and the date fills the age; the date is what is saved.
    const personSelect = modal.querySelector('#retireIncomePerson');
    const birthMonth = () => personById(app, personSelect.value)?.birthMonth || null;
    const syncAges = () => {
        const bm = birthMonth();
        list.querySelectorAll('[data-option-row]').forEach(row => {
            row.querySelector('[data-option-age-group]').classList.toggle('hidden', !bm);
            const age = bm ? ageOnDate(bm, sanitizeDateISO(row.querySelector('[data-option-date]').value)) : null;
            row.querySelector('[data-option-age]').value = age == null ? '' : String(age);
        });
    };
    personSelect.addEventListener('change', syncAges);
    list.addEventListener('input', e => {
        const row = e.target.closest('[data-option-row]');
        const bm = birthMonth();
        if (!row || !bm) return;
        if (e.target.matches('[data-option-age]')) {
            const raw = e.target.value.trim();
            const date = /^\d{1,3}$/.test(raw) ? dateAtAge(bm, Number(raw)) : null;
            if (date) row.querySelector('[data-option-date]').value = date;
        } else if (e.target.matches('[data-option-date]')) {
            const age = ageOnDate(bm, sanitizeDateISO(e.target.value));
            row.querySelector('[data-option-age]').value = age == null ? '' : String(age);
        }
    });
    modal.querySelector('#retireIncomeAddOption').addEventListener('click', () => {
        if (list.querySelectorAll('[data-option-row]').length >= RETIREMENT_INCOME_MAX_OPTIONS) return;
        list.insertAdjacentHTML('beforeend', optionRowHtml({}, false));
        sync();
        syncAges();
        list.lastElementChild.querySelector('[data-option-date]').focus();
    });
    list.addEventListener('click', e => {
        const remove = e.target.closest('[data-option-remove]');
        if (!remove) return;
        remove.closest('[data-option-row]').remove();
        sync();
        modal.querySelector('#retireIncomeAddOption').focus();
    });
    sync();
    syncAges();
}

function check(input, ok) {
    const err = input.parentElement.querySelector('.field-error');
    if (ok) { clearFieldInvalid(input, err); err?.classList.add('hidden'); }
    else { markFieldInvalid(input, err); err?.classList.remove('hidden'); }
    return ok;
}

async function saveForm(app, m, existing, rerender) {
    const nameInput = m.querySelector('#retireIncomeName');
    let valid = check(nameInput, nameInput.value.trim() !== '');
    const rows = [...m.querySelectorAll('[data-option-row]')];
    const seen = new Set();
    const options = [];
    let chosenOption = 0;
    rows.forEach((row, k) => {
        const dateInput = row.querySelector('[data-option-date]');
        const amountInput = row.querySelector('[data-option-amount]');
        const date = sanitizeDateISO(dateInput.value);
        const amount = Number(amountInput.value);
        const dateOk = check(dateInput, !!date && !seen.has(date));
        const amountOk = check(amountInput, amountInput.value.trim() !== '' && Number.isFinite(amount) && amount >= 0 && amount <= RETIREMENT_INCOME_AMOUNT_MAX);
        if (date) seen.add(date);
        valid = valid && dateOk && amountOk;
        if (row.querySelector('input[name="retireIncomeChosen"]').checked) chosenOption = k;
        options.push({ startDate: date, monthlyAmount: amount });
    });
    if (!valid) return false;
    // The sanitizer sorts options by date: carry the chosen one across by its date.
    const chosenDate = options[chosenOption]?.startDate;
    const draft = sanitizeRetirementIncome({
        ...(existing || {}),
        name: nameInput.value.trim(),
        kind: m.querySelector('#retireIncomeKind').value,
        personId: m.querySelector('#retireIncomePerson').value || null,
        basis: m.querySelector('input[name="retireIncomeBasis"]:checked')?.value || 'today',
        colaPct: m.querySelector('#retireIncomeCola').value,
        survivorPct: m.querySelector('#retireIncomeSurvivor').value,
        options,
        chosenOption: 0
    }, existing?.id);
    draft.chosenOption = Math.max(0, draft.options.findIndex(o => o.startDate === chosenDate));
    delete draft.id;
    if (!check(nameInput, draft.name !== '')) return false; // e.g. only characters the sanitizer drops
    if (existing) {
        Object.assign(existing, draft);
        await pgPatch(app, PATH(existing.id), draft);
    } else {
        const created = await pgCreate(app, COLLECTION, BASE, draft);
        if (!created) return false;
    }
    rerender();
    return true;
}
