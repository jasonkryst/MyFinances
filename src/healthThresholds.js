// Health's budget category thresholds dialog (#250). It opens only from the
// Budget card's button, so it loads on first use (#965).
import { t } from './i18n.js';
import { escapeHtml } from './utils.js';
import { focusSoon } from './overlayFocus.js';
import { setSetting, budgetThresholdKey } from './settings.js';
import { defaultCategoryThresholds, getCategoryThresholds } from './health.js';

// #250: one row of the budget thresholds modal — a category name plus its
// healthy/warn % inputs, prefilled from the persisted or default thresholds.
function buildBudgetThresholdRowHtml(app, cat) {
    const { healthy, warn } = getCategoryThresholds(app, cat);
    const safeId = cat.replace(/[^a-zA-Z0-9]/g, '_');
    return `
        <div class="health-threshold-row" data-category="${escapeHtml(cat)}">
            <span class="health-threshold-cat-name">${escapeHtml(cat)}</span>
            <div class="health-threshold-field">
                <label class="health-threshold-label" for="bctHealthy_${safeId}">${t('health.thresholdHealthyLabel')}</label>
                <input type="number" class="health-threshold-input" id="bctHealthy_${safeId}" min="0" max="100" step="0.5" value="${(healthy * 100).toFixed(1)}">
            </div>
            <div class="health-threshold-field">
                <label class="health-threshold-label" for="bctWarn_${safeId}">${t('health.thresholdWarnLabel')}</label>
                <input type="number" class="health-threshold-input" id="bctWarn_${safeId}" min="0" max="100" step="0.5" value="${(warn * 100).toFixed(1)}">
            </div>
        </div>`;
}

// #250: opens the budget category thresholds modal for the given detected
// (non-debt) budget categories, following the open/close/focus-trap idiom
// shared by reconcileModal/retirementSnapshotModal.
export function openBudgetThresholdsModal(app, categories) {
    const modal = document.getElementById('budgetThresholdsModal');
    const body = document.getElementById('budgetThresholdsModalBody');
    const saveBtn = document.getElementById('budgetThresholdsModalSaveBtn');
    const resetBtn = document.getElementById('budgetThresholdsModalResetBtn');
    const cancelBtn = document.getElementById('budgetThresholdsModalCancelBtn');
    const closeBtn = document.getElementById('budgetThresholdsModalCloseBtn');
    if (!modal || !body || !saveBtn || !resetBtn || !cancelBtn || !closeBtn) return;

    const cats = categories.map(c => c.cat);
    const renderRows = () => { body.innerHTML = cats.map(cat => buildBudgetThresholdRowHtml(app, cat)).join(''); };
    renderRows();

    const lastFocused = document.activeElement;
    const close = () => {
        modal.classList.add('hidden'); modal.classList.remove('flex-visible');
        modal.onkeydown = null;
        if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
    };

    saveBtn.onclick = () => {
        cats.forEach(cat => {
            const safeId = cat.replace(/[^a-zA-Z0-9]/g, '_');
            const healthyInput = document.getElementById(`bctHealthy_${safeId}`);
            const warnInput = document.getElementById(`bctWarn_${safeId}`);
            const healthyPct = Math.max(0, Math.min(100, parseFloat(healthyInput?.value) || 0));
            let warnPct = Math.max(0, Math.min(100, parseFloat(warnInput?.value) || 0));
            if (warnPct < healthyPct) warnPct = healthyPct;
            setSetting(app, budgetThresholdKey(cat, 'healthy'), healthyPct);
            setSetting(app, budgetThresholdKey(cat, 'warn'), warnPct);
        });
        close();
        app.renderHealthDashboard();
    };

    resetBtn.onclick = () => {
        cats.forEach(cat => {
            const d = defaultCategoryThresholds(cat);
            setSetting(app, budgetThresholdKey(cat, 'healthy'), d.healthy * 100);
            setSetting(app, budgetThresholdKey(cat, 'warn'), d.warn * 100);
        });
        renderRows();
    };

    cancelBtn.onclick = close;
    closeBtn.onclick = close;
    modal.onclick = (event) => { if (event.target === modal) close(); };
    modal.onkeydown = (event) => {
        if (event.key === 'Escape') { event.preventDefault(); close(); return; }
        if (event.key === 'Tab') {
            const focusable = modal.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])');
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (!first || !last) return;
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault(); last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault(); first.focus();
            }
        }
    };

    modal.classList.add('flex-visible'); modal.classList.remove('hidden');
    focusSoon(() => closeBtn, 30);
}
