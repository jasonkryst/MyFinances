// Balance History modal — chart + delete-only entry table for one debt or
// Credit Card / Loan account. All user data is rendered via textContent.

import { formatCurrency, formatCurrencyAxis, formatShortDate, renderChartDataTable } from './utils.js';
import { getBalanceHistory, deleteBalanceHistoryEntry } from './balanceHistory.js';
import { computeHistoryDeltas, MINIMUM_PAYMENT_ACCOUNT_TYPES } from './balanceHistoryCore.js';
import { t } from './i18n.js';

const CHART_KEY = '_balanceHistoryChart';

function destroyHistoryChart(app) {
    if (app[CHART_KEY]) { app[CHART_KEY].destroy(); app[CHART_KEY] = null; }
}

function findOwnerRecord(app, owner) {
    return owner.kind === 'debt'
        ? (app.debts || []).find(d => Number(d.id) === Number(owner.id))
        : (app.accounts || []).find(a => Number(a.id) === Number(owner.id));
}

function formatDelta(value) {
    if (value === null) return '—';
    return value > 0 ? `+${formatCurrency(value)}` : formatCurrency(value);
}

// Debts and Credit Card / Loan accounts have a minimum payment; Savings,
// Checking and the other balance accounts do not, so their history is balance only.
function hasMinimumPayment(owner, record) {
    return owner.kind === 'debt' || MINIMUM_PAYMENT_ACCOUNT_TYPES.includes(record.type);
}

function renderHistoryChart(app, entries, isFixed, minLabel, showMin) {
    destroyHistoryChart(app);
    const canvas = document.getElementById('balanceHistoryChart');
    if (!canvas) return;
    // Hide the wrapper, not the canvas: Chart.js sets inline display styles on
    // the canvas itself that would override the .hidden class.
    document.getElementById('balanceHistoryChartWrap')?.classList.toggle('hidden', entries.length === 0);
    const staleTable = document.getElementById('balanceHistoryChart-sr-table');
    if (entries.length === 0) {
        if (staleTable) staleTable.remove();
        return;
    }
    if (typeof Chart === 'undefined') return;

    const dark = document.body.classList.contains('dark-mode');
    const grid = dark ? '#374151' : '#e5e7eb';
    const label = dark ? '#d1d5db' : '#374151';

    const datasets = [];
    if (!isFixed) {
        datasets.push({ label: t('balanceHistory.colBalance'), data: entries.map(e => e.balance), borderColor: '#dc2626', yAxisID: 'y', tension: 0.3, pointRadius: 3 });
    }
    if (showMin) datasets.push({ label: minLabel, data: entries.map(e => e.minimumPayment), borderColor: '#2563eb', yAxisID: isFixed ? 'y' : 'y1', tension: 0.3, pointRadius: 3 });

    const scales = {
        x: { ticks: { color: label }, grid: { color: grid } },
        y: { position: 'left', ticks: { color: label, callback: formatCurrencyAxis }, grid: { color: grid } }
    };
    if (!isFixed && showMin) scales.y1 = { position: 'right', ticks: { color: label, callback: formatCurrencyAxis }, grid: { drawOnChartArea: false } };

    app[CHART_KEY] = new Chart(canvas, {
        type: 'line',
        data: { labels: entries.map(e => e.date), datasets },
        options: {
            responsive: true, maintainAspectRatio: false,
            plugins: {
                legend: { position: 'top', labels: { color: label } },
                tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}` } }
            },
            scales
        }
    });

    renderChartDataTable('balanceHistoryChart', {
        caption: isFixed ? t('balanceHistory.captionFixed') : t('balanceHistory.captionBalance'),
        columns: isFixed ? [t('balanceHistory.colDate'), minLabel]
            : showMin ? [t('balanceHistory.colDate'), t('balanceHistory.colBalance'), minLabel]
                : [t('balanceHistory.colDate'), t('balanceHistory.colBalance')],
        rows: entries.map(e => isFixed
            ? [e.date, formatCurrency(e.minimumPayment)]
            : showMin
                ? [e.date, formatCurrency(e.balance), formatCurrency(e.minimumPayment)]
                : [e.date, formatCurrency(e.balance)])
    });
}

function makeCell(text, labelText, className) {
    const td = document.createElement('td');
    td.textContent = text;
    td.dataset.label = labelText;
    if (className) td.className = className;
    return td;
}

function renderHistoryRows(app, owner, entries, isFixed, minLabel, showMin) {
    const tbody = document.getElementById('balanceHistoryRows');
    tbody.replaceChildren();
    const withDeltas = computeHistoryDeltas(entries);
    for (const entry of [...withDeltas].reverse()) {
        const tr = document.createElement('tr');
        tr.appendChild(makeCell(formatShortDate(entry.date), t('balanceHistory.colDate')));
        tr.appendChild(makeCell(entry.balance === null ? '—' : formatCurrency(entry.balance), t('balanceHistory.colBalance'), 'bh-col-balance'));
        tr.appendChild(makeCell(formatCurrency(entry.minimumPayment), minLabel, 'bh-col-min'));
        const change = entry.minimumPaymentDelta === null
            ? '—'
            : isFixed
                ? formatDelta(entry.minimumPaymentDelta)
                : showMin
                    ? t('balanceHistory.changeBalMin', { balance: formatDelta(entry.balanceDelta), min: formatDelta(entry.minimumPaymentDelta) })
                    : formatDelta(entry.balanceDelta);
        tr.appendChild(makeCell(change, t('balanceHistory.colChange')));

        const actionTd = makeCell('', '');
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'btn btn-secondary btn-small';
        btn.textContent = t('common.delete');
        btn.dataset.bhDelete = String(entry.id);
        btn.setAttribute('aria-label', t('balanceHistory.deleteEntryAria', { date: entry.date }));
        btn.onclick = () => {
            if (btn.dataset.armed !== 'true') {
                btn.dataset.armed = 'true';
                btn.textContent = t('balanceHistory.confirmBtn');
                btn.classList.remove('btn-secondary');
                btn.classList.add('btn-danger');
                btn.setAttribute('aria-label', t('balanceHistory.confirmDeleteEntryAria', { date: entry.date }));
                return;
            }
            deleteBalanceHistoryEntry(app, entry.id);
            renderBalanceHistoryContent(app, owner);
        };
        actionTd.appendChild(btn);
        tr.appendChild(actionTd);
        tbody.appendChild(tr);
    }
}

function renderBalanceHistoryContent(app, owner) {
    const record = findOwnerRecord(app, owner);
    if (!record) return;
    const isFixed = owner.kind === 'debt' && record.debtType === 'fixedAmount';
    const minLabel = isFixed ? t('balanceHistory.colMonthlyAmount') : t('balanceHistory.colMinPayment');
    const showMin = hasMinimumPayment(owner, record);
    const entries = getBalanceHistory(app, owner);

    document.getElementById('balanceHistoryName').textContent = record.name;
    document.getElementById('bhColMin').textContent = minLabel;
    const table = document.querySelector('#balanceHistoryModal .bh-table');
    table.classList.toggle('bh-table--fixed', isFixed);
    table.classList.toggle('bh-table--no-min', !showMin);
    document.getElementById('balanceHistoryEmpty').classList.toggle('hidden', entries.length > 1);

    renderHistoryChart(app, entries, isFixed, minLabel, showMin);
    renderHistoryRows(app, owner, entries, isFixed, minLabel, showMin);
}

export function showBalanceHistoryModal(app, owner) {
    const modal = document.getElementById('balanceHistoryModal');
    if (!modal || !findOwnerRecord(app, owner)) return;

    // A prior open's keydown listener may still be registered on `document`
    // (e.g. History clicked again for another row before the first close) --
    // drop it before attaching a new one so Escape/Tab never double-fire.
    // (Capture-phase, matching how it's (re-)added below.)
    if (modal._bhKeydownHandler) document.removeEventListener('keydown', modal._bhKeydownHandler, true);

    const lastFocused = document.activeElement;

    // True when some other overlay (currently: the command palette) is showing
    // on top of this modal. commandPalette.js has its own document-level
    // Escape/Ctrl+K handler (bubble-phase), so this modal's listener must defer
    // to it rather than also closing itself on the same keypress.
    function anotherOverlayIsOnTop() {
        const palette = document.getElementById('commandPaletteOverlay');
        return !!(palette && !palette.classList.contains('hidden'));
    }

    // Listens on `document` in the CAPTURE phase, not the modal element:
    // right after opening, focus is still on the button that was clicked
    // (outside the modal's subtree) until the setTimeout below lands it on the
    // Close button, so a bubble-phase listener scoped to the modal would miss
    // an Escape pressed in that window. Capture (rather than bubble) also
    // guarantees this runs *before* commandPalette.js's own bubble-phase
    // document listener, so `anotherOverlayIsOnTop()` observes the palette's
    // state prior to that handler reacting to the same keypress and closing it.
    function onKeydown(e) {
        if (!modal.classList.contains('flex-visible')) return;
        if (anotherOverlayIsOnTop()) return;
        // Also defer when the key event's own target lives inside a different
        // dialog than this one (covers overlays besides the command palette).
        const targetDialog = e.target.closest && e.target.closest('[role="dialog"]');
        if (targetDialog && targetDialog !== modal) return;

        if (e.key === 'Escape') { close(); return; }
        if (e.key === 'Tab') {
            const focusable = modal.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])');
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (!first || !last) return;
            if (e.shiftKey && document.activeElement === first) {
                e.preventDefault(); last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
                e.preventDefault(); first.focus();
            }
        }
    }

    function close() {
        destroyHistoryChart(app);
        modal.classList.add('hidden'); modal.classList.remove('flex-visible');
        document.removeEventListener('keydown', onKeydown, true);
        modal._bhKeydownHandler = null;
        if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
    }

    modal.classList.add('flex-visible'); modal.classList.remove('hidden');
    renderBalanceHistoryContent(app, owner);
    setTimeout(() => document.getElementById('balanceHistoryCloseBtn')?.focus(), 50);

    document.getElementById('balanceHistoryClose').onclick = close;
    document.getElementById('balanceHistoryCloseBtn').onclick = close;
    modal.onclick = (e) => { if (e.target === modal) close(); };
    modal._bhKeydownHandler = onKeydown;
    document.addEventListener('keydown', onKeydown, true);
}
