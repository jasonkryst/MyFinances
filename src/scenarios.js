// #930: Plan > Scenarios. A sandbox: the user lists changes
// (an income change, a new recurring cost or income, a one-off, an extra debt
// payment, a refinance) and sees Baseline beside Scenario. A saved scenario
// (#957) stores only its changes; no financial record is ever written:
// scenarioCore.js works on a copy of the state.
import { t, plural } from './i18n.js';
import {
    withBusy, escapeHtml, formatCurrency, formatCurrencyAxis, formatShortDate, formatMonthYear, renderChartDataTable,
    markFieldInvalid, clearFieldInvalid, todayISO
} from './utils.js';
import { compareScenario, adjustmentError, ADJUSTMENT_KINDS, MAX_ADJUSTMENTS, HORIZONS } from './scenarioCore.js';
import { isRetirementLoan } from './retirementLoan.js';
import { isStatementPaid } from './debtPayoffSchedule.js';
import { recordView } from './router.js';
import { sanitizeAdjustments, adjustmentsForJson, SCENARIO_NAME_MAX } from './sanitizers.js';
import { pgCreate, pgPatch, pgDelete } from './postgresSync.js';
import { showDeleteConfirmModal } from './ui.js';

const FREQUENCIES = ['weekly', 'biweekly', 'monthly', 'yearly'];
// The field each rejection points at, per kind.
const ERROR_FIELD = {
    income: 'scnIncome', date: null, amount: 'scnAmount', account: 'scnAccount', frequency: 'scnFrequency', debt: 'scnDebt', rate: 'scnRate'
};
const DATE_FIELD = { incomeChange: 'scnFrom', newRecurring: 'scnStart', oneOff: 'scnDate', refinance: 'scnFrom' };

function session(app) {
    // savedId/name: the saved scenario on screen (#957), if one was opened or saved.
    if (!app._scenario || !Array.isArray(app._scenario.adjustments)) {
        app._scenario = { adjustments: [], horizon: 12, kind: 'incomeChange', savedId: null, name: '' };
    }
    return app._scenario;
}

const opt = (value, label, selected = false) => `<option value="${escapeHtml(String(value))}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
const field = (id, label, control, note = '') => `<div class="form-group scn-field"><label for="${id}">${escapeHtml(label)}</label>${control}${note}</div>`;
const dateInput = (id, value = '') => `<input type="date" id="${id}" value="${escapeHtml(value)}">`;
const amountInput = (id, step = '0.01') => `<input type="number" id="${id}" min="0" step="${step}" inputmode="decimal">`;

function activeAccounts(app) {
    return (app.accounts || []).filter(a => !a.archived && a.type !== 'Credit Card' && a.type !== 'Loan');
}

function extraDebts(app) {
    return (app.debts || []).filter(d => !d.archived && d.debtType !== 'fixedAmount' && !isRetirementLoan(d) && !isStatementPaid(d));
}

function refiDebts(app) {
    return (app.debts || []).filter(d => !d.archived && d.debtType !== 'fixedAmount' && !isRetirementLoan(d));
}

function accountSelect(app) {
    return `<select id="scnAccount">${activeAccounts(app).map(a => opt(a.id, a.name)).join('')}</select>`;
}

function directionSelect() {
    return `<select id="scnDirection">${opt('cost', t('scenarios.cost'), true)}${opt('income', t('scenarios.incomeDir'))}</select>`;
}

function kindFields(app, kind) {
    switch (kind) {
    case 'incomeChange':
        return field('scnIncome', t('scenarios.fieldIncome'), `<select id="scnIncome">${(app.incomes || []).map(i => opt(i.id, i.name || t('scenarios.unnamed'))).join('')}</select>`)
            + field('scnFrom', t('scenarios.fieldFrom'), dateInput('scnFrom'))
            + `<div class="form-group scn-field scn-check"><label class="scn-check-label" for="scnEnds"><input type="checkbox" id="scnEnds"> <span>${escapeHtml(t('scenarios.fieldEnds'))}</span></label></div>`
            + field('scnAmount', t('scenarios.fieldNewAmount'), amountInput('scnAmount'), `<p class="scn-hint">${escapeHtml(t('scenarios.grossHint'))}</p>`);
    case 'newRecurring':
        return field('scnName', t('scenarios.fieldName'), '<input type="text" id="scnName" maxlength="80">')
            + field('scnDirection', t('scenarios.fieldDirection'), directionSelect())
            + field('scnAmount', t('scenarios.fieldAmount'), amountInput('scnAmount'))
            + field('scnFrequency', t('scenarios.fieldFrequency'), `<select id="scnFrequency">${FREQUENCIES.map(f => opt(f, t(`scenarios.freq.${f}`), f === 'monthly')).join('')}</select>`)
            + field('scnStart', t('scenarios.fieldStart'), dateInput('scnStart'))
            + field('scnEnd', t('scenarios.fieldEndOptional'), dateInput('scnEnd'))
            + field('scnAccount', t('scenarios.fieldAccount'), accountSelect(app));
    case 'oneOff':
        return field('scnName', t('scenarios.fieldName'), '<input type="text" id="scnName" maxlength="80">')
            + field('scnDirection', t('scenarios.fieldDirection'), directionSelect())
            + field('scnAmount', t('scenarios.fieldAmount'), amountInput('scnAmount'))
            + field('scnDate', t('scenarios.fieldDate'), dateInput('scnDate'))
            + field('scnAccount', t('scenarios.fieldAccount'), accountSelect(app));
    case 'debtExtra':
        return field('scnDebt', t('scenarios.fieldDebt'), `<select id="scnDebt">${extraDebts(app).map(d => opt(d.id, d.name)).join('')}</select>`)
            + field('scnAmount', t('scenarios.fieldExtra'), amountInput('scnAmount'),
                app.committedPlan ? `<p class="scn-hint">${escapeHtml(t('scenarios.planHint'))}</p>` : '');
    case 'refinance':
        return field('scnDebt', t('scenarios.fieldDebt'), `<select id="scnDebt">${refiDebts(app).map(d => opt(d.id, d.name)).join('')}</select>`)
            + field('scnFrom', t('scenarios.fieldFrom'), dateInput('scnFrom', todayISO()))
            + field('scnRate', t('scenarios.fieldRate'), amountInput('scnRate', '0.001'));
    default:
        return '';
    }
}

const val = id => document.getElementById(id)?.value ?? '';
const num = id => { const raw = String(val(id)).trim(); return raw === '' ? NaN : Number(raw); };

// The adjustment the form describes (validated by scenarioCore).
function readForm(kind) {
    const signed = n => (val('scnDirection') === 'income' ? n : -n);
    switch (kind) {
    case 'incomeChange': {
        const ends = document.getElementById('scnEnds')?.checked === true;
        return ends ? { kind, incomeId: Number(val('scnIncome')), from: val('scnFrom'), ends: true }
            : { kind, incomeId: Number(val('scnIncome')), from: val('scnFrom'), amount: num('scnAmount') };
    }
    case 'newRecurring':
        return {
            kind, name: val('scnName').trim(), isIncome: val('scnDirection') === 'income', amount: num('scnAmount'),
            frequency: val('scnFrequency'), start: val('scnStart'), end: val('scnEnd') || null, accountId: Number(val('scnAccount'))
        };
    case 'oneOff':
        return { kind, name: val('scnName').trim(), date: val('scnDate'), amount: signed(num('scnAmount')), accountId: Number(val('scnAccount')) };
    case 'debtExtra':
        return { kind, debtId: Number(val('scnDebt')), amount: num('scnAmount') };
    case 'refinance':
        return { kind, debtId: Number(val('scnDebt')), from: val('scnFrom'), ratePct: num('scnRate') };
    default:
        return { kind };
    }
}

const nameOf = (list, id) => (list || []).find(r => String(r.id) === String(id))?.name || t('scenarios.unnamed');

// One line describing an adjustment (data only, escaped by the caller).
export function describeAdjustment(app, adj) {
    switch (adj.kind) {
    case 'incomeChange':
        return adj.ends
            ? t('scenarios.descIncomeEnds', { income: nameOf(app.incomes, adj.incomeId), date: formatShortDate(adj.from) })
            : t('scenarios.descIncomeAmount', { income: nameOf(app.incomes, adj.incomeId), amount: formatCurrency(adj.amount), date: formatShortDate(adj.from) });
    case 'newRecurring': {
        const vars = { name: adj.name || t('scenarios.unnamed'), amount: formatCurrency(adj.amount), frequency: t(`scenarios.freq.${adj.frequency}`), date: formatShortDate(adj.start) };
        const key = adj.isIncome ? 'scenarios.descNewIncome' : 'scenarios.descNewCost';
        return adj.end ? t(`${key}Until`, { ...vars, end: formatShortDate(adj.end) }) : t(key, vars);
    }
    case 'oneOff':
        return t(adj.amount > 0 ? 'scenarios.descOneOffIn' : 'scenarios.descOneOffOut',
            { name: adj.name || t('scenarios.unnamed'), amount: formatCurrency(Math.abs(adj.amount)), date: formatShortDate(adj.date) });
    case 'debtExtra':
        return t('scenarios.descExtra', { debt: nameOf(app.debts, adj.debtId), amount: formatCurrency(adj.amount) });
    case 'refinance':
        return t('scenarios.descRefi', { debt: nameOf(app.debts, adj.debtId), rate: String(adj.ratePct), date: formatShortDate(adj.from) });
    default:
        return '';
    }
}

const monthText = m => (m ? formatMonthYear(new Date(m.year, m.month0 ?? m.month, 1)) : '');
const monthOfIso = iso => (iso ? formatMonthYear(new Date(`${iso}T00:00:00`)) : '');

function changeCell(base, scen, better) {
    if (!(Number.isFinite(base) && Number.isFinite(scen))) return '<td></td>';
    const d = Math.round((scen - base) * 100) / 100;
    if (d === 0) return `<td class="scn-change">${escapeHtml(t('scenarios.noChange'))}</td>`;
    const good = better === 'higher' ? d > 0 : d < 0;
    return `<td class="scn-change ${good ? 'scn-good' : 'scn-bad'}">${escapeHtml((d > 0 ? '+' : '−') + formatCurrency(Math.abs(d)))}</td>`;
}

function row(label, baseText, scenText, change = '<td></td>') {
    return `<tr><th scope="row">${escapeHtml(label)}</th><td>${escapeHtml(baseText)}</td><td>${escapeHtml(scenText)}</td>${change}</tr>`;
}

function resultsHtml(app, r) {
    const rows = [];
    for (const low of r.baseline.lowest) {
        const s = r.scenario.lowest.find(x => String(x.accountId) === String(low.accountId)) || low;
        const text = l => (l.date ? t('scenarios.amountOn', { amount: formatCurrency(l.balance), date: formatShortDate(l.date) }) : formatCurrency(l.balance));
        rows.push(row(t('scenarios.rowLowest', { account: low.name }), text(low), text(s), changeCell(low.balance, s.balance, 'higher')));
    }
    const runway = side => (side.runway ? monthText(side.runway) : t('scenarios.runwayNone', { years: 5 }));
    rows.push(row(t('scenarios.rowRunway'), runway(r.baseline), runway(r.scenario)));
    if (r.baseline.hasDebts || r.scenario.hasDebts) {
        const free = side => (side.neverPaysOff ? t('scenarios.neverPaysOff') : side.debtFree ? monthOfIso(side.debtFree) : t('scenarios.noDebts'));
        rows.push(row(t('scenarios.rowDebtFree'), free(r.baseline), free(r.scenario)));
        rows.push(row(t('scenarios.rowInterest'), formatCurrency(r.baseline.interest), formatCurrency(r.scenario.interest),
            changeCell(r.baseline.interest, r.scenario.interest, 'lower')));
    }
    for (const nw of r.netWorth) {
        if (nw.baseline === null) continue;
        rows.push(row(t(nw.months === 12 ? 'scenarios.rowNetWorth12' : 'scenarios.rowNetWorth60'),
            formatCurrency(nw.baseline), formatCurrency(nw.scenario), changeCell(nw.baseline, nw.scenario, 'higher')));
    }
    return `<div class="table-wrapper"><table class="scn-results" id="scnResults">
        <caption>${escapeHtml(t('scenarios.resultsCaption'))}</caption>
        <thead><tr><th scope="col">${escapeHtml(t('scenarios.colMeasure'))}</th><th scope="col">${escapeHtml(t('scenarios.colBaseline'))}</th><th scope="col">${escapeHtml(t('scenarios.colScenario'))}</th><th scope="col">${escapeHtml(t('scenarios.colChange'))}</th></tr></thead>
        <tbody>${rows.join('')}</tbody></table></div>`;
}

function drawChart(app, r) {
    const canvas = document.getElementById('scnCashChart');
    if (!canvas) return;
    if (app._scenarioChart) { app._scenarioChart.destroy(); app._scenarioChart = null; }
    const isDark = document.body.classList.contains('dark-mode');
    const gridColor = isDark ? '#374151' : '#e5e7eb';
    const labelColor = isDark ? '#d1d5db' : '#374151';
    const labels = r.labels.map((m, i) => (i === 0 ? t('scenarios.now') : monthText(m)));
    app._scenarioChart = new Chart(canvas, {
        type: 'line',
        data: {
            labels,
            datasets: [
                { label: t('scenarios.colBaseline'), data: r.baseline.cash, borderColor: '#64748b', borderDash: [6, 4], pointRadius: 2, tension: 0.2, fill: false },
                { label: t('scenarios.colScenario'), data: r.scenario.cash, borderColor: '#2563eb', pointRadius: 2, tension: 0.2, fill: false }
            ]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
                legend: { labels: { color: labelColor } },
                tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}` } }
            },
            scales: {
                x: { ticks: { color: labelColor }, grid: { color: gridColor } },
                y: { ticks: { color: labelColor, callback: v => formatCurrencyAxis(v) }, grid: { color: gridColor } }
            }
        }
    });
    renderChartDataTable('scnCashChart', {
        caption: t('scenarios.chartCaption'),
        columns: [t('scenarios.colMonth'), t('scenarios.colBaseline'), t('scenarios.colScenario')],
        rows: labels.map((label, i) => [label, formatCurrency(r.baseline.cash[i]), formatCurrency(r.scenario.cash[i])])
    });
}

export function renderScenarios(app) {
    const root = document.getElementById('scenariosRoot');
    if (!root) return;
    const s = session(app);
    const kinds = ADJUSTMENT_KINDS.filter(k => (k !== 'incomeChange' || (app.incomes || []).length)
        && ((k !== 'newRecurring' && k !== 'oneOff') || activeAccounts(app).length)
        && (k !== 'debtExtra' || extraDebts(app).length) && (k !== 'refinance' || refiDebts(app).length));
    if (!kinds.includes(s.kind)) s.kind = kinds[0] || null;
    const result = compareScenario(app, s.adjustments, { horizon: s.horizon });

    const list = s.adjustments.length
        ? `<ul class="scn-list" id="scnList">${s.adjustments.map((adj, i) => {
            const text = describeAdjustment(app, adj);
            const skipped = result.skipped.some(x => x.index === i);
            return `<li class="scn-item${skipped ? ' scn-skipped' : ''}"><span>${escapeHtml(text)}</span>${skipped ? `<span class="scn-tag">${escapeHtml(t('scenarios.skipped'))}</span>` : ''}
                <button type="button" class="btn btn-small btn-secondary scn-remove" data-scn-remove="${i}" aria-label="${escapeHtml(t('scenarios.removeAria', { item: text }))}">${escapeHtml(t('scenarios.remove'))}</button></li>`;
        }).join('')}</ul>
           <button type="button" class="btn btn-small btn-secondary" id="scnClear">${escapeHtml(t('scenarios.clear'))}</button>`
        : `<p class="scn-empty" id="scnEmpty">${escapeHtml(t('scenarios.empty'))}</p>`;

    const form = kinds.length
        ? `<form class="scn-form" id="scnForm" novalidate>
            ${field('scnKind', t('scenarios.fieldKind'), `<select id="scnKind">${kinds.map(k => opt(k, t(`scenarios.kind.${k}`), k === s.kind)).join('')}</select>`)}
            <div class="scn-fields" id="scnFields">${kindFields(app, s.kind)}</div>
            <p class="field-error hidden" id="scnError" role="alert"></p>
            <button type="submit" class="btn btn-primary" id="scnAdd"${s.adjustments.length >= MAX_ADJUSTMENTS ? ' disabled' : ''}>${escapeHtml(t('scenarios.add'))}</button>
          </form>`
        : `<p class="scn-empty">${escapeHtml(t('scenarios.nothingToChange'))}</p>`;

    root.innerHTML = `
        <p class="scn-intro">${escapeHtml(t('scenarios.intro'))}</p>
        <div class="scn-layout">
            <section class="scn-panel" aria-labelledby="scnChangesTitle">
                ${savedHtml(app, s)}
                <h3 id="scnChangesTitle">${escapeHtml(t('scenarios.changesTitle'))}</h3>
                ${list}
                ${form}
            </section>
            <section class="scn-panel scn-panel--results" aria-labelledby="scnResultsTitle">
                <div class="scn-results-head">
                    <h3 id="scnResultsTitle">${escapeHtml(t('scenarios.resultsTitle'))}</h3>
                    <label class="scn-horizon" for="scnHorizon"><span>${escapeHtml(t('scenarios.horizon'))}</span>
                        <select id="scnHorizon">${HORIZONS.map(h => opt(h, t('scenarios.horizonMonths', { months: h }), h === result.horizon)).join('')}</select></label>
                </div>
                ${resultsHtml(app, result)}
                <div class="chart-container scn-chart"><canvas id="scnCashChart" role="img" aria-label="${escapeHtml(t('scenarios.chartCaption'))}"></canvas></div>
                <p class="scn-note">${escapeHtml(t('scenarios.note'))}</p>
            </section>
        </div>`;

    drawChart(app, result);
    wire(app, root);
}

function savedScenarios(app) {
    return [...(app.scenarios || [])].sort((a, b) => String(a.name).localeCompare(String(b.name)));
}

// #957: the saved scenarios and the save form. Saving stores only the
// changes; opening one recomputes it against the data as it is now.
function savedHtml(app, s) {
    const saved = savedScenarios(app);
    if (s.savedId !== null && !saved.some(x => String(x.id) === String(s.savedId))) s.savedId = null;
    const items = saved.length
        ? `<ul class="scn-saved-list" id="scnSavedList">${saved.map(x => {
            const name = escapeHtml(x.name);
            const count = plural('scenarios.changeCount', (x.adjustments || []).length);
            const current = String(x.id) === String(s.savedId);
            return `<li class="scn-saved-item${current ? ' scn-saved-current' : ''}" data-scn-saved="${escapeHtml(String(x.id))}">
                <span class="scn-saved-name">${name}</span> <span class="scn-saved-count">${escapeHtml(count)}</span>
                <button type="button" class="btn btn-small btn-secondary" data-scn-open="${escapeHtml(String(x.id))}" aria-label="${escapeHtml(t('scenarios.openAria', { name: x.name }))}"${current ? ' aria-current="true"' : ''}>${escapeHtml(t('scenarios.open'))}</button>
                <button type="button" class="btn btn-small btn-danger" data-scn-delete="${escapeHtml(String(x.id))}" aria-label="${escapeHtml(t('scenarios.deleteAria', { name: x.name }))}">${escapeHtml(t('common.delete'))}</button></li>`;
        }).join('')}</ul>`
        : `<p class="scn-empty" id="scnSavedEmpty">${escapeHtml(t('scenarios.savedEmpty'))}</p>`;
    const editing = s.savedId !== null;
    return `<div class="scn-saved" id="scnSaved">
            <h3 id="scnSavedTitle">${escapeHtml(t('scenarios.savedTitle'))}</h3>
            ${items}
            <form class="scn-save-form" id="scnSaveForm" novalidate>
                ${field('scnSaveName', t('scenarios.fieldSaveName'), `<input type="text" id="scnSaveName" maxlength="${SCENARIO_NAME_MAX}" value="${escapeHtml(s.name || '')}" autocomplete="off">`)}
                <p class="field-error hidden" id="scnSaveError" role="alert"></p>
                <div class="scn-save-actions">
                    <button type="submit" class="btn btn-primary" id="scnSave">${escapeHtml(t(editing ? 'scenarios.saveChanges' : 'scenarios.save'))}</button>
                    ${editing ? `<button type="button" class="btn btn-secondary" id="scnSaveNew">${escapeHtml(t('scenarios.saveAsNew'))}</button>` : ''}
                </div>
            </form>
        </div>`;
}

async function saveScenario(app, asNew) {
    const s = session(app);
    const input = document.getElementById('scnSaveName');
    const errorEl = document.getElementById('scnSaveError');
    clearFieldInvalid(input, errorEl);
    const name = String(input?.value || '').trim().slice(0, SCENARIO_NAME_MAX);
    const reason = !name ? 'saveName' : !s.adjustments.length ? 'saveEmpty' : null;
    if (reason) {
        errorEl.textContent = t(`scenarios.error.${reason}`);
        errorEl.classList.remove('hidden');
        if (reason === 'saveName') { markFieldInvalid(input, errorEl); input.focus(); }
        return;
    }
    const fields = { name, adjustments: adjustmentsForJson(s.adjustments), horizon: s.horizon };
    const existing = !asNew && s.savedId !== null ? (app.scenarios || []).find(x => String(x.id) === String(s.savedId)) : null;
    const root = document.getElementById('scenariosRoot');
    const ok = await withBusy(root, async () => {
        if (existing) {
            Object.assign(existing, fields);
            await pgPatch(app, `/api/scenarios/${existing.id}`, fields);
            return true;
        }
        const created = await pgCreate(app, 'scenarios', '/api/scenarios', { ...fields });
        if (!created) return false;
        s.savedId = created.id;
        return true;
    });
    if (!ok) return;
    s.name = name;
    rerender(app, t('scenarios.saved', { name }));
    document.getElementById('scnSaveName')?.focus();
}

function openScenario(app, id) {
    const saved = (app.scenarios || []).find(x => String(x.id) === String(id));
    if (!saved) return;
    const s = session(app);
    s.adjustments = sanitizeAdjustments(saved.adjustments);
    s.horizon = HORIZONS.includes(Number(saved.horizon)) ? Number(saved.horizon) : 12;
    s.savedId = saved.id;
    s.name = saved.name;
    rerender(app, t('scenarios.opened', { name: saved.name }));
    document.querySelector(`[data-scn-open="${CSS.escape(String(saved.id))}"]`)?.focus();
}

async function deleteScenario(app, id) {
    const saved = (app.scenarios || []).find(x => String(x.id) === String(id));
    if (!saved) return;
    if (!await showDeleteConfirmModal(t('scenarios.confirmDelete', { name: saved.name }))) return;
    app.scenarios = (app.scenarios || []).filter(x => String(x.id) !== String(id));
    const s = session(app);
    // The changes on screen stay; they are no longer that saved scenario.
    if (String(s.savedId) === String(id)) s.savedId = null;
    await pgDelete(app, `/api/scenarios/${saved.id}`);
    rerender(app, t('scenarios.deleted', { name: saved.name }));
    (document.querySelector('[data-scn-open]') || document.getElementById('scnSaveName'))?.focus();
}

function rerender(app, announce) {
    renderScenarios(app);
    const region = document.getElementById('scenariosAnnounce');
    if (region && announce) region.textContent = announce;
}

function wire(app, root) {
    const s = session(app);
    root.querySelector('#scnKind')?.addEventListener('change', e => {
        s.kind = e.target.value;
        document.getElementById('scnFields').innerHTML = kindFields(app, s.kind);
    });
    root.querySelector('#scnHorizon')?.addEventListener('change', e => {
        s.horizon = Number(e.target.value);
        rerender(app, t('scenarios.updated'));
        document.getElementById('scnHorizon')?.focus();
    });
    root.querySelector('#scnForm')?.addEventListener('submit', e => {
        e.preventDefault();
        const errorEl = document.getElementById('scnError');
        for (const el of root.querySelectorAll('#scnFields [aria-invalid]')) clearFieldInvalid(el, errorEl);
        const adj = readForm(s.kind);
        const reason = adjustmentError(app, adj);
        if (reason) {
            errorEl.textContent = t(`scenarios.error.${reason}`);
            errorEl.classList.remove('hidden');
            const fieldId = reason === 'date' ? DATE_FIELD[s.kind] : ERROR_FIELD[reason];
            const fieldEl = fieldId ? document.getElementById(fieldId) : null;
            if (fieldEl) { markFieldInvalid(fieldEl, errorEl); fieldEl.focus(); }
            return;
        }
        s.adjustments.push(adj);
        rerender(app, t('scenarios.added', { item: describeAdjustment(app, adj) }));
        document.getElementById('scnKind')?.focus();
    });
    root.querySelectorAll('[data-scn-remove]').forEach(btn => btn.addEventListener('click', () => {
        const i = Number(btn.dataset.scnRemove);
        const [gone] = s.adjustments.splice(i, 1);
        rerender(app, gone ? t('scenarios.removed', { item: describeAdjustment(app, gone) }) : '');
        (document.querySelector('[data-scn-remove]') || document.getElementById('scnKind'))?.focus();
    }));
    root.querySelector('#scnSaveForm')?.addEventListener('submit', e => { e.preventDefault(); saveScenario(app, false); });
    root.querySelector('#scnSaveNew')?.addEventListener('click', () => saveScenario(app, true));
    root.querySelectorAll('[data-scn-open]').forEach(btn => btn.addEventListener('click', () => openScenario(app, btn.dataset.scnOpen)));
    root.querySelectorAll('[data-scn-delete]').forEach(btn => btn.addEventListener('click', () => deleteScenario(app, btn.dataset.scnDelete)));
    root.querySelector('#scnClear')?.addEventListener('click', () => {
        // A fresh scenario: the saved one, if any, is left as it was saved.
        s.savedId = null;
        s.name = '';
        s.adjustments = [];
        rerender(app, t('scenarios.cleared'));
        document.getElementById('scnKind')?.focus();
    });
}

// Plan > Strategy | Scenarios: the tab buttons and panels. Kept here, off the
// first page, and reached through lazyFeature('showPlanSubTab') from ui.js.
export function switchPlanSubTab(app, subTab) {
    const tab = subTab === 'scenarios' ? 'scenarios' : 'strategy';
    app.planSubTab = tab;
    const section = document.getElementById('strategySection');
    if (!section) return;
    section.querySelectorAll('.plan-subtab-btn').forEach(btn => {
        const on = btn.dataset.planSubtab === tab;
        btn.classList.toggle('active', on);
        btn.setAttribute('aria-pressed', String(on));
    });
    section.querySelectorAll('.plan-subtab-panel').forEach(panel => {
        panel.classList.toggle('hidden', panel.dataset.subtab !== tab);
    });
    if (tab === 'scenarios') renderScenarios(app);
}

// On each Plan render: wire the buttons once, then show `subTab`, or, with
// none (an in-place refresh), redraw Scenarios when it is showing.
export function showPlanSubTab(app, subTab) {
    const section = document.getElementById('strategySection');
    section?.querySelectorAll('.plan-subtab-btn').forEach(btn => {
        if (btn.dataset.subtabWired) return;
        btn.dataset.subtabWired = 'true';
        btn.addEventListener('click', () => {
            const tab = btn.dataset.planSubtab;
            switchPlanSubTab(app, tab);
            recordView(app, { page: 'strategy', subTab: tab }, 'push');
        });
    });
    if (subTab) switchPlanSubTab(app, subTab);
    else if (app.planSubTab === 'scenarios') renderScenarios(app);
}
