// #928: one device preference for the whole app, "today's dollars" (the
// default) or "future dollars", and the toggle, label and explainer the
// long-range figures share (Retirement projection, Coast FIRE, the Net Worth
// projection). The preference changes the view, not the data, so it lives in
// browser storage (on the allowlist); the inflation rate is a plan setting.
import { escapeHtml } from './utils.js';
import { t, getIntlLocale } from './i18n.js';
import { getSetting, setSetting } from './settings.js';
import { INFLATION_RATE } from './settingsSchema.js';
import { sanitizeInflationRate, toRealDollars, INFLATION_RATE_MAX } from './inflation.js';

export const DOLLARS_VIEW_KEY = 'debtTrackerDollarsView';
export const DOLLARS_VIEWS = ['real', 'nominal'];

export function getDollarsView() {
    try {
        const stored = localStorage.getItem(DOLLARS_VIEW_KEY);
        return stored === 'nominal' ? 'nominal' : 'real';
    } catch (_) {
        return 'real';
    }
}

export function setDollarsView(view) {
    const value = view === 'nominal' ? 'nominal' : 'real';
    try {
        localStorage.setItem(DOLLARS_VIEW_KEY, value);
    } catch (_) { /* storage unavailable: the choice lasts this visit */ }
    return value;
}

export function getInflationRate(app) {
    return sanitizeInflationRate(getSetting(app, INFLATION_RATE, undefined));
}

/** `amount` due `months` from now, as the current view shows it. */
export function forView(app, amount, months, view = getDollarsView()) {
    return view === 'real' ? toRealDollars(amount, months, getInflationRate(app)) : amount;
}

const rateFormatters = new Map(); // one per locale, never one per render
function rateText(rate) {
    const locale = getIntlLocale();
    if (!rateFormatters.has(locale)) rateFormatters.set(locale, new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }));
    return rateFormatters.get(locale).format(rate);
}

/**
 * The toggle, the label saying which view is shown, and an explainer holding
 * the inflation rate. `prefix` keeps ids unique per page.
 */
export function dollarsControlsHtml(app, prefix, view = getDollarsView()) {
    const rate = getInflationRate(app);
    const btn = (value, key) => `<button type="button" class="dollars-toggle-btn${view === value ? ' active' : ''}" data-dollars-view="${value}" aria-pressed="${view === value}">${escapeHtml(t(key))}</button>`;
    const label = view === 'real'
        ? t('dollars.realLabel', { rate: rateText(rate) })
        : t('dollars.nominalLabel');
    return `<div class="dollars-controls" data-dollars-controls="${escapeHtml(prefix)}">
        <div class="dollars-toggle" role="group" aria-label="${escapeHtml(t('dollars.groupAria'))}">${btn('real', 'dollars.real')}${btn('nominal', 'dollars.nominal')}</div>
        <p class="dollars-label" id="${escapeHtml(prefix)}DollarsLabel">${escapeHtml(label)}</p>
        <details class="dollars-explainer">
            <summary>${escapeHtml(t('dollars.explainerSummary'))}</summary>
            <p>${escapeHtml(t('dollars.explainer', { rate: rateText(rate) }))}</p>
            <label for="${escapeHtml(prefix)}InflationRate">${escapeHtml(t('dollars.rateLabel'))}</label>
            <input type="number" id="${escapeHtml(prefix)}InflationRate" class="form-control dollars-rate-input" min="0" max="${INFLATION_RATE_MAX}" step="0.1" inputmode="decimal" value="${rate}" aria-describedby="${escapeHtml(prefix)}InflationRateError">
            <p class="field-error hidden" id="${escapeHtml(prefix)}InflationRateError" role="alert"></p>
        </details>
    </div>`;
}

/** Wires the controls rendered by dollarsControlsHtml; `rerender` redraws the page. */
export function bindDollarsControls(app, root, rerender) {
    const controls = root?.querySelector('[data-dollars-controls]');
    if (!controls) return;
    const prefix = controls.getAttribute('data-dollars-controls');
    controls.querySelectorAll('[data-dollars-view]').forEach(button => {
        button.addEventListener('click', () => {
            setDollarsView(button.getAttribute('data-dollars-view'));
            Promise.resolve(rerender()).then(() => {
                document.querySelector(`[data-dollars-controls="${CSS.escape(prefix)}"] [data-dollars-view="${CSS.escape(button.getAttribute('data-dollars-view'))}"]`)?.focus();
            });
        });
    });
    const input = controls.querySelector('.dollars-rate-input');
    const error = controls.querySelector('.field-error');
    input?.addEventListener('change', () => {
        const raw = input.value.trim();
        const n = Number(raw);
        if (raw === '' || !Number.isFinite(n) || n < 0 || n > INFLATION_RATE_MAX) {
            input.value = String(getInflationRate(app));
            if (error) {
                error.textContent = t('dollars.rateInvalid', { max: INFLATION_RATE_MAX });
                error.classList.remove('hidden');
            }
            input.setAttribute('aria-invalid', 'true');
            return;
        }
        setSetting(app, INFLATION_RATE, sanitizeInflationRate(n));
        Promise.resolve(rerender()).then(() => {
            const again = document.getElementById(`${prefix}InflationRate`);
            if (again) {
                again.closest('details')?.setAttribute('open', '');
                again.focus();
            }
        });
    });
}
