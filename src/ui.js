﻿﻿// UI helpers, event listeners, theming
import { installAmountChangeListeners } from './amountChangeUi.js';
import { lazyFeature, getResolvedModule, loadAppFeatures } from './lazyModules.js';
import { APP_VERSION, renderLazyLoadError, escapeHtml, isCollapsibleOpen, withBusy, setCollapsibleOpen, refreshFilterDisclosureCounts, discardBody, isTextEntryElement, clearFieldInvalid } from './utils.js';
import { getZeroAmountPolicy, THEMES } from './settings.js';
export { THEMES };
import { initCommandPalette } from './commandPalette.js';
import { initSaveStatusChip } from './saveStatusChip.js';
import { initUndoToast } from './undo.js';
import { installOwnershipListeners } from './debtOwnership.js';
import { t } from './i18n.js';
import { withProjectionCache } from './projectionCache.js';
import { recordView, currentSubTab, topOverlay, notePopoverOpened, claimEscape } from './router.js';
import { makeBackgroundInert } from './overlayFocus.js';

// #713: page renderers and forms live in appFeatures.js, loaded after the
// landing page paints. These keep their old call shape.
const renderLedgerPage = lazyFeature('renderLedgerPage');
const refreshAccountSelectors = lazyFeature('refreshAccountSelectors');
const refreshLoanForm = lazyFeature('refreshLoanForm');
const updateAccountFormRetirementVisibility = lazyFeature('updateAccountFormRetirementVisibility');
const refreshPersonSelectors = lazyFeature('refreshPersonSelectors');
const refreshCategoryDatalist = lazyFeature('refreshCategoryDatalist');

const LAST_SEEN_VERSION_KEY = 'debtTrackerLastSeenVersion';

// THEMES (order matters for cycleTheme() in commandPalette.js) lives in
// settings.js and is re-exported above.

// High Contrast is built on top of Dark Mode (both classes applied together)
// so it inherits dark-mode's existing surface colors and the JS chart/gauge
// color logic that already branches on `dark-mode` (forecast.js, health.js,
// reportsCashFlow.js, reportsNetWorth.js), then layers stronger overrides
// via `body.dark-mode.high-contrast-mode` in styles.css.
export function applyTheme(theme) {
    const t = THEMES.includes(theme) ? theme : 'light';
    document.body.classList.toggle('dark-mode', t === 'dark' || t === 'high-contrast');
    document.body.classList.toggle('high-contrast-mode', t === 'high-contrast');
    const themeSwitcher = document.getElementById('themeSwitcher');
    if (themeSwitcher) themeSwitcher.value = t;
    return t;
}

// Delegated in-page anchor jump (#730). Bare href="#" links keep their own handlers.
function handleInPageAnchorClick(e) {
    if (e.defaultPrevented || e.button > 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (!link) return;
    const raw = link.getAttribute('href');
    if (!raw || raw.length < 2 || raw[0] !== '#') return;
    let id = raw.slice(1);
    try { id = decodeURIComponent(id); } catch (err) { /* keep the raw id */ }
    const target = document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    if (!target.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) {
        target.setAttribute('tabindex', '-1');
    }
    target.focus();
    target.scrollIntoView();
}

function initGlobalListeners(app) {
    initCommandPalette(app);
    initSaveStatusChip();
    initUndoToast();
    document.getElementById('syncErrorBannerDismiss')?.addEventListener('click', () => {
        hideBanner(document.getElementById('syncErrorBanner'));
    });
    // #428: mobile collapsibles (add forms, filter disclosures). Delegated so
    // markup that is re-rendered (Ledger filters) keeps working.
    document.addEventListener('click', e => {
        const btn = e.target.closest ? e.target.closest('[data-collapse-toggle]') : null;
        if (!btn) return;
        const bodyId = btn.getAttribute('data-collapse-toggle');
        const bodyEl = document.getElementById(bodyId);
        const open = bodyEl ? bodyEl.classList.contains('is-open') : isCollapsibleOpen(bodyId);
        setCollapsibleOpen(bodyId, !open);
    });
    // #730: with <base href="/"> an in-page link (#main) resolves to /#main, so on a
    // path address (/liabilities/expenses) it would reload the app at /. Jump in page.
    document.addEventListener('click', handleInPageAnchorClick);
    document.addEventListener('change', e => {
        if (e.target.closest && e.target.closest('.filters-disclosure-body')) refreshFilterDisclosureCounts();
    });
    installOwnershipListeners(() => app);
    // #678: the "Applies from" row and the scheduled-change Delete buttons.
    installAmountChangeListeners(() => app);
}

function initThemeSwitcher(app) {
    const themeSwitcher = document.getElementById('themeSwitcher');

    const savedTheme = localStorage.getItem('debtTrackerTheme');
    if (THEMES.includes(savedTheme)) {
        applyTheme(savedTheme);
    }

    if (themeSwitcher) {
        themeSwitcher.addEventListener('change', () => {
            const applied = applyTheme(themeSwitcher.value);
            localStorage.setItem('debtTrackerTheme', applied);
        });
    }
}

function initNavigationListeners(app) {
    // Reports → Calendar shortcut button in toolbar
    const reportsCalendarShortcutBtn = document.getElementById('reportsCalendarShortcutBtn');
    if (reportsCalendarShortcutBtn) {
        reportsCalendarShortcutBtn.addEventListener('click', () => navigateToReportsCalendar(app));
    }

    installPhoneTabBarKeyboardHide();

    // Navigation: page switching
    document.querySelectorAll('.page-button').forEach(btn => {
        btn.addEventListener('click', () => {
            const page = btn.getAttribute('data-page');
            if (page) {
                app.switchPage(page);
            }
        });
    });

    // After the loop above: the sheet's cloned page buttons get their own
    // handler (close the sheet, then navigate).
    installPhoneMoreSheet(app);

    // Tab switching within the Results section (Tabular / Calendar / Chart)
    document.querySelectorAll('.tab-button').forEach(btn => {
        btn.addEventListener('click', () => {
            const tab = btn.getAttribute('data-tab');
            if (tab) {
                app.switchTab(tab);
            }
        });
    });
}

function initPlanPanelListeners(app) {
    // Target payoff date panel: collapse/expand toggle
    const targetToggle = document.getElementById('targetDateToggle');
    const targetBody = document.getElementById('targetDateBody');
    if (targetToggle && targetBody) {
        targetToggle.addEventListener('click', () => {
            const expanded = targetToggle.getAttribute('aria-expanded') === 'true';
            targetToggle.setAttribute('aria-expanded', String(!expanded));
            targetBody.hidden = expanded;
        });
    }

    // Plan History panel: collapse/expand toggle
    const planHistoryToggle = document.getElementById('planHistoryToggle');
    const planHistoryBodyWrap = document.getElementById('planHistoryBodyWrap');
    if (planHistoryToggle && planHistoryBodyWrap) {
        planHistoryToggle.addEventListener('click', () => {
            const expanded = planHistoryToggle.getAttribute('aria-expanded') === 'true';
            planHistoryToggle.setAttribute('aria-expanded', String(!expanded));
            planHistoryBodyWrap.hidden = expanded;
        });
    }

    // Main plan: calculate using monthly payment + selected strategy
    const calculateBtn = document.getElementById('calculateBtn');
    if (calculateBtn) {
        calculateBtn.addEventListener('click', () => {
            app.calculatePaymentPlanFromInputs();
        });
    }

    // Suggest payment button
    const suggestPaymentBtn = document.getElementById('suggestPaymentBtn');
    if (suggestPaymentBtn) {
        suggestPaymentBtn.addEventListener('click', () => {
            app.suggestMonthlyPayment();
        });
    }
}

function initDebtAndListFilterListeners(app) {
    // Debt form submit and related controls
    const debtForm = document.getElementById('debtForm');
    if (debtForm) {
        debtForm.addEventListener('submit', e => {
            e.preventDefault();
            if (app.editingDebtId) {
                app.saveEdit();
            } else {
                withBusy(debtForm, () => app.addDebt());
            }
        });
    }

    const debtType = document.getElementById('debtType');
    if (debtType) {
        debtType.addEventListener('change', () => { app.updateFormVisibility(); refreshLoanForm(app); });
    }
    document.getElementById('debtPaymentMethodFieldset')?.addEventListener('change', (event) => {
        if (event.target?.name === 'debtPaymentMethod') app.updateFormVisibility();
    });
    // The 401(k) loan section recalculates the payment and dates as it is filled in.
    if (debtForm) {
        const onLoanInput = (event) => {
            if (document.getElementById('debtType')?.value === 'retirementLoan') refreshLoanForm(app, { changed: event.target?.id || '' });
        };
        // Typing updates the figures on screen; the screen-reader announcement waits for change/blur.
        debtForm.addEventListener('input', onLoanInput);
        debtForm.addEventListener('change', (event) => {
            if (document.getElementById('debtType')?.value === 'retirementLoan') refreshLoanForm(app, { changed: event.target?.id || '', announce: true });
        });
    }

    document.getElementById('accountType')?.addEventListener('change', updateAccountFormRetirementVisibility);
    document.getElementById('accountRetirementSubtype')?.addEventListener('change', updateAccountFormRetirementVisibility);

    const categoryFilter = document.getElementById('categoryFilter');
    if (categoryFilter) {
        categoryFilter.addEventListener('change', () => { app._debtListPage = 1; app.renderDebtsList(); });
    }

    const debtInterestFilter = document.getElementById('debtInterestFilter');
    if (debtInterestFilter) {
        debtInterestFilter.addEventListener('change', () => { app._debtListPage = 1; app.renderDebtsList(); });
    }

    ['debtSortBy', 'debtAccountFilter', 'debtProgressFilter', 'debtUtilizationFilter', 'debtGroupBy'].forEach(id => {
        document.getElementById(id)?.addEventListener('change', () => { app._debtListPage = 1; app.renderDebtsList(); });
    });

    ['recurringSortBy', 'recurringCategoryFilter', 'recurringAccountFilter', 'recurringMonthFilter'].forEach(id => {
        document.getElementById(id)?.addEventListener('change', () => { app._recurringListPage = 1; app.renderRecurringPage(); });
    });

    ['accountSortBy', 'accountTypeFilter'].forEach(id => {
        document.getElementById(id)?.addEventListener('change', () => app.renderAccountsList());
    });

    const cancelEditBtn = document.getElementById('cancelEditBtn');
    if (cancelEditBtn) {
        cancelEditBtn.addEventListener('click', () => app.cancelEdit());
    }
}

function initDataActionListeners(app) {
    // Target payoff date: "Calculate" button runs back-calculation
    const calcTargetBtn = document.getElementById('calcTargetBtn');
    if (calcTargetBtn) {
        calcTargetBtn.addEventListener('click', () => {
            try {
                app.calculateRequiredPayment();
            } catch (err) {
                console.error('Error invoking calculateRequiredPayment from click handler', err);
                const resultEl = document.getElementById('targetPayoffResult');
                if (resultEl) resultEl.innerHTML = `<div class="target-result target-result--error">Error: ${escapeHtml(err && err.message ? err.message : String(err))}</div>`;
            }
        });
    }

    const clearDataBtn = document.getElementById('clearDataBtn');
    if (clearDataBtn) {
        clearDataBtn.addEventListener('click', async () => {
            const confirmed = await showDeleteConfirmModal(
                t('settings.clearConfirm'),
                t('settings.clearAllData')
            );
            if (confirmed) {
                // The button lives in Settings (#429); close it so the
                // setup wizard shown after clearing isn't covered by it.
                const settingsDone = document.getElementById('settingsModalCloseBtn');
                if (settingsDone && document.getElementById('settingsModal')?.classList.contains('flex-visible')) {
                    settingsDone.click();
                }
                app.clearAllData();
            }
        });
    }

    const exportBtn = document.getElementById('exportBtn');
    if (exportBtn) {
        exportBtn.addEventListener('click', () => app.exportToCSV());
    }

    const exportScheduleBtn = document.getElementById('exportScheduleBtn');
    if (exportScheduleBtn) {
        exportScheduleBtn.addEventListener('click', () => app.exportPaymentScheduleCSV());
    }
}

function initAddFormListeners(app) {
    const accountForm = document.getElementById('accountForm');
    if (accountForm) {
        accountForm.addEventListener('submit', e => {
            e.preventDefault();
            withBusy(accountForm, () => app.addAccount());
        });
    }

    const incomeForm = document.getElementById('incomeForm');
    if (incomeForm) {
        incomeForm.addEventListener('submit', e => {
            e.preventDefault();
            withBusy(incomeForm, () => app.addIncome());
        });
    }

    const personForm = document.getElementById('personForm');
    if (personForm) {
        personForm.addEventListener('submit', e => {
            e.preventDefault();
            withBusy(personForm, () => app.addPerson());
        });
    }

    const expenseForm = document.getElementById('expenseForm');
    if (expenseForm) {
        expenseForm.addEventListener('submit', e => {
            e.preventDefault();
            withBusy(expenseForm, () => app.addExpense());
        });
    }

    const bonusForm = document.getElementById('bonusForm');
    if (bonusForm) {
        // #290: the "Until" date only shows while "Repeats every year" is checked.
        const bonusUntilGroup = document.getElementById('bonusUntilGroup');
        bonusForm.addEventListener('change', e => {
            if (e.target.id === 'bonusRecurring' && bonusUntilGroup) bonusUntilGroup.hidden = !e.target.checked;
        });
        bonusForm.addEventListener('reset', () => { if (bonusUntilGroup) bonusUntilGroup.hidden = true; });
        bonusForm.addEventListener('submit', e => {
            e.preventDefault();
            withBusy(bonusForm, () => app.addBonus());
        });
    }

    const bonusAdviceBtn = document.getElementById('bonusAdviceBtn');
    if (bonusAdviceBtn) {
        bonusAdviceBtn.addEventListener('click', () => {
            app.showBonusAdvice();
        });
    }

    const recurringForm = document.getElementById('recurringForm');
    if (recurringForm) {
        recurringForm.addEventListener('submit', e => {
            e.preventDefault();
            withBusy(recurringForm, () => app.addRecurringTemplate());
        });
    }

    const recurringFormToggle = document.getElementById('recurringFormToggle');
    const recurringFormBody = document.getElementById('recurringFormBody');
    if (recurringFormToggle && recurringFormBody) {
        recurringFormToggle.addEventListener('click', () => {
            const open = !recurringFormBody.hidden;
            recurringFormBody.hidden = open;
            recurringFormToggle.setAttribute('aria-expanded', String(!open));
            recurringFormToggle.classList.toggle('recurring-form-toggle--open', !open);
        });
    }

    const expenseDateInput = document.getElementById('expenseDate');
    if (expenseDateInput && !expenseDateInput.value) {
        expenseDateInput.value = new Date().toISOString().split('T')[0];
    }
}

function initFormToggleListeners(app) {
    const debtFormToggle = document.getElementById('debtFormToggle');
    const debtFormBody = document.getElementById('debtFormBody');
    if (debtFormToggle && debtFormBody) {
        const openForm = () => {
            debtFormBody.hidden = false;
            debtFormToggle.setAttribute('aria-expanded', 'true');
            debtFormToggle.classList.add('debt-form-toggle--open');
        };
        const closeForm = () => {
            debtFormBody.hidden = true;
            debtFormToggle.setAttribute('aria-expanded', 'false');
            debtFormToggle.classList.remove('debt-form-toggle--open');
        };
        debtFormToggle.addEventListener('click', () => {
            if (debtFormBody.hidden) openForm();
            else closeForm();
        });

        const cancelBtn = document.getElementById('cancelEditBtn');
        if (cancelBtn) {
            cancelBtn.addEventListener('click', () => {
                const titleEl = document.getElementById('debtFormTitle');
                if (titleEl) titleEl.textContent = t('debts.addTitle');
                closeForm();
            }, true);
        }

        window.openDebtForm = openForm;
        window.closeDebtForm = closeForm;
    }

    const makeBudgetToggle = (toggleId, bodyId) => {
        const toggle = document.getElementById(toggleId);
        const body = document.getElementById(bodyId);
        if (!toggle || !body) return;
        toggle.addEventListener('click', () => {
            const open = !body.hidden;
            body.hidden = open;
            toggle.setAttribute('aria-expanded', String(!open));
            toggle.classList.toggle('budget-form-toggle--open', !open);
        });
    };
    makeBudgetToggle('expenseFormToggle', 'expenseFormBody');

    const bonusFormToggle = document.getElementById('bonusFormToggle');
    const bonusFormBody = document.getElementById('bonusFormBody');
    if (bonusFormToggle && bonusFormBody) {
        bonusFormToggle.addEventListener('click', () => {
            const open = !bonusFormBody.hidden;
            bonusFormBody.hidden = open;
            bonusFormToggle.setAttribute('aria-expanded', String(!open));
            bonusFormToggle.classList.toggle('bonus-form-toggle--open', !open);
        });
    }
}

function initReportsTabAndPrintListeners(app) {
    document.querySelectorAll('.results-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const target = btn.getAttribute('data-rtab');
            document.querySelectorAll('.results-tab-btn').forEach(b => {
                const active = b === btn;
                b.classList.toggle('results-tab-btn--active', active);
                b.setAttribute('aria-selected', String(active));
            });
            document.querySelectorAll('.results-tab-panel').forEach(panel => {
                panel.classList.toggle('results-tab-panel--active', panel.id === `rPanel-${target}`);
            });
        });
    });

    document.querySelectorAll('.rpt-tab-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            const target = btn.getAttribute('data-rptab');
            selectReportsTab(target);
            app.renderReportsPage();
            recordView(app, { page: 'reports', subTab: target }, 'push');
        });
    });

    const rptPrevMonth = document.getElementById('rptPrevMonth');
    if (rptPrevMonth) {
        rptPrevMonth.addEventListener('click', () => app.prevReportMonth());
    }
    const rptNextMonth = document.getElementById('rptNextMonth');
    if (rptNextMonth) {
        rptNextMonth.addEventListener('click', () => app.nextReportMonth());
    }
    const rptPrintBtn = document.getElementById('rptPrintBtn');
    if (rptPrintBtn) {
        rptPrintBtn.addEventListener('click', () => window.print());
    }
    const accountsPrintBtn = document.getElementById('accountsPrintBtn');
    if (accountsPrintBtn) {
        accountsPrintBtn.addEventListener('click', () => window.print());
    }
    const incomePrintBtn = document.getElementById('incomePrintBtn');
    if (incomePrintBtn) {
        incomePrintBtn.addEventListener('click', () => window.print());
    }
    const liabilitiesPrintBtn = document.getElementById('liabilitiesPrintBtn');
    if (liabilitiesPrintBtn) {
        liabilitiesPrintBtn.addEventListener('click', () => window.print());
    }
    const recurringPrintBtn = document.getElementById('recurringPrintBtn');
    if (recurringPrintBtn) {
        recurringPrintBtn.addEventListener('click', () => window.print());
    }
    const strategyPrintBtn = document.getElementById('strategyPrintBtn');
    if (strategyPrintBtn) {
        strategyPrintBtn.addEventListener('click', () => window.print());
    }
    const ledgerPrintBtn = document.getElementById('ledgerPrintBtn');
    if (ledgerPrintBtn) {
        ledgerPrintBtn.addEventListener('click', () => window.print());
    }
}

function initReportsRangeListeners(app) {
    document.addEventListener('click', event => {
        const rangeBtn = event.target.closest('[data-networth-range]');
        if (rangeBtn) {
            const nextRange = parseInt(rangeBtn.getAttribute('data-networth-range'), 10);
            if ([3, 6, 12].includes(nextRange)) {
                app._netWorthRangeMonths = nextRange;
                app.renderReportsPage();
            }
            return;
        }

        const projectionBtn = event.target.closest('[data-networth-projection]');
        if (projectionBtn) {
            const nextYears = parseInt(projectionBtn.getAttribute('data-networth-projection'), 10);
            if ([1, 3, 5].includes(nextYears)) {
                app._netWorthProjectionYears = nextYears;
                app.renderReportsPage();
            }
            return;
        }

        const cashFlowRangeBtn = event.target.closest('[data-cashflow-range]');
        if (cashFlowRangeBtn) {
            const nextRange = parseInt(cashFlowRangeBtn.getAttribute('data-cashflow-range'), 10);
            if ([1, 3, 6, 12].includes(nextRange)) {
                app._cashFlowTrendRangeMonths = nextRange;
                app.renderReportsPage();
            }
            return;
        }

        const forecastRangeBtn = event.target.closest('[data-forecast-range]');
        if (forecastRangeBtn) {
            const nextRange = parseInt(forecastRangeBtn.getAttribute('data-forecast-range'), 10);
            if ([1, 2, 3, 6, 12].includes(nextRange)) {
                app._forecastRangeMonths = nextRange;
                app.saveToStorage(['forecastSettings']);
                app.renderReportsPage();
            }
            return;
        }

        const captureBtn = event.target.closest('#captureSnapshotBtn');
        if (captureBtn) {
            app.captureNetWorthSnapshot({ source: 'manual' });
            app.renderReportsPage();
            app.renderNetWorthWidget();
        }

        const summaryRangeBtn = event.target.closest('[data-rpt-summary-range]');
        if (summaryRangeBtn) {
            const next = summaryRangeBtn.getAttribute('data-rpt-summary-range');
            if (next === 'month' || next === 'year') {
                app._reportSummaryRange = next;
                app.renderReportsPage();
            }
            return;
        }
    });
}

function initAmortizationModal(app) {
    const amortizationModal = document.getElementById('amortizationModal');
    const closeAmortizationBtn = document.getElementById('closeAmortization');
    const exportAmortizationBtn = document.getElementById('exportAmortizationBtn');
    let lastFocused = null;
    if (amortizationModal && closeAmortizationBtn) {
        amortizationModal.addEventListener('keydown', event => {
            if (event.key === 'Escape') {
        amortizationModal.classList.add('hidden'); amortizationModal.classList.remove('flex-visible');
                if (lastFocused) lastFocused.focus();
            }
            if (event.key === 'Tab') {
                const focusable = amortizationModal.querySelectorAll('button, [tabindex]:not([tabindex="-1"])');
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!first || !last) return;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        });

        const origShowAmortizationModal = app.showAmortizationModal.bind(app);
        app.showAmortizationModal = (debtName) => {
            lastFocused = document.activeElement;
            origShowAmortizationModal(debtName);
            setTimeout(() => closeAmortizationBtn.focus(), 0);
        };

        closeAmortizationBtn.addEventListener('click', () => {
            amortizationModal.classList.add('hidden');
            amortizationModal.classList.remove('flex-visible');
            if (lastFocused) lastFocused.focus();
        });
    }

    if (exportAmortizationBtn) {
        exportAmortizationBtn.addEventListener('click', () => {
            const title = (document.getElementById('amortizationTitle')?.textContent || '').trim();
            const wrapper = document.getElementById('amortizationTableWrapper');
            const table = wrapper?.querySelector('table');
            if (!table) return;

            const headers = Array.from(table.querySelectorAll('thead th')).map(th => th.textContent.trim());
            const rows = Array.from(table.querySelectorAll('tbody tr')).map(tr =>
                Array.from(tr.querySelectorAll('td')).map(td => `"${td.textContent.trim()}"`).join(',')
            );
            const csv = `${headers.join(',')}\n${rows.join('\n')}\n`;

            const blob = new Blob([csv], { type: 'text/csv' });
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = (title.replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'amortization') + '.csv';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.URL.revokeObjectURL(url);
        });
    }
}

export function initializeEventListeners(app) {
    initGlobalListeners(app);
    initThemeSwitcher(app);
    initNavigationListeners(app);
    initPlanPanelListeners(app);
    initDebtAndListFilterListeners(app);
    initDataActionListeners(app);
    initAddFormListeners(app);
    initFormToggleListeners(app);
    initReportsTabAndPrintListeners(app);
    initReportsRangeListeners(app);
    initAmortizationModal(app);

    // Account menu dropdown
    initAccountMenu(app);
}

// Show one Reports tab (button state and panel); the caller renders.
export function selectReportsTab(target) {
    document.querySelectorAll('.rpt-tab-btn').forEach(b => {
        const active = b.getAttribute('data-rptab') === target;
        b.classList.toggle('rpt-tab-btn--active', active);
        b.setAttribute('aria-selected', String(active));
    });
    document.querySelectorAll('.rpt-tab-panel').forEach(p => {
        p.classList.toggle('rpt-tab-panel--active', p.id === `rptPanel-${target}`);
    });
}

export function navigateToReportsCalendar(app) {
    app.switchPage('reports', { subTab: 'calendar' });
}

export function updateAccountMenuEmail(app) {
    const emailEl = document.getElementById('accountMenuEmail');
    const logoutItem = document.getElementById('accountMenuLogoutBtn');
    if (emailEl) {
        if (app.userEmail) {
            emailEl.textContent = app.userEmail;
            emailEl.classList.remove('hidden');
        } else {
            emailEl.textContent = '';
            emailEl.classList.add('hidden');
        }
    }
    if (logoutItem) {
        logoutItem.classList.remove('hidden');
    }
}

export function initAccountMenu(app) {
    const wrap = document.getElementById('accountMenuWrap');
    const btn = document.getElementById('accountMenuBtn');
    const dropdown = document.getElementById('accountMenuDropdown');
    if (!wrap || !btn || !dropdown) return;

    const whatsNewItem = document.getElementById('accountMenuWhatsNewBtn');
    const calendarFeedItem = document.getElementById('accountMenuCalendarFeedBtn');
    const backupItem = document.getElementById('accountMenuBackupBtn');
    const settingsItem = document.getElementById('accountMenuSettingsBtn');
    const shortcutsItem = document.getElementById('accountMenuShortcutsBtn');
    const logoutItem = document.getElementById('accountMenuLogoutBtn');

    updateAccountMenuEmail(app);

    // WAI-ARIA APG menu button (#494): the items are a roving tabindex set,
    // focus moves into the menu on open and returns to the button on Escape.
    const menuItems = () => [...dropdown.querySelectorAll('[role="menuitem"]:not(.hidden)')];
    dropdown.querySelectorAll('[role="menuitem"]').forEach(el => el.setAttribute('tabindex', '-1'));
    const isOpen = () => !dropdown.classList.contains('hidden');
    const focusItem = (which) => {
        const items = menuItems();
        if (!items.length) return;
        const current = items.indexOf(document.activeElement);
        let idx;
        if (which === 'first') idx = 0;
        else if (which === 'last') idx = items.length - 1;
        else if (which === 'next') idx = current < 0 ? 0 : (current + 1) % items.length;
        else idx = current < 0 ? items.length - 1 : (current - 1 + items.length) % items.length;
        items[idx].focus();
    };
    const close = ({ restoreFocus = false } = {}) => {
        dropdown.classList.add('hidden');
        btn.setAttribute('aria-expanded', 'false');
        if (restoreFocus) btn.focus();
    };
    const open = (which = null) => {
        dropdown.classList.remove('hidden');
        btn.setAttribute('aria-expanded', 'true');
        notePopoverOpened(dropdown.id);
        if (which) focusItem(which);
    };
    const toggle = (which = null) => (isOpen() ? close() : open(which));

    // A click with no pointer (Enter or Space on the button) opens onto the first item.
    btn.addEventListener('click', (e) => { e.stopPropagation(); toggle(e.detail === 0 ? 'first' : null); });
    btn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); if (isOpen()) focusItem('first'); else open('first'); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); if (isOpen()) focusItem('last'); else open('last'); }
    });
    dropdown.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); focusItem('next'); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); focusItem('prev'); }
        else if (e.key === 'Home') { e.preventDefault(); focusItem('first'); }
        else if (e.key === 'End') { e.preventDefault(); focusItem('last'); }
        else if (e.key === 'Tab') close(); // focus continues naturally from where it is
    });

    if (whatsNewItem) whatsNewItem.addEventListener('click', () => { close(); openWhatsNewModal(); });

    // Proxy menu items to the hidden legacy buttons
    if (calendarFeedItem) calendarFeedItem.addEventListener('click', () => { close(); document.getElementById('calendarFeedBtn')?.click(); });
    if (backupItem) backupItem.addEventListener('click', () => { close(); app.openSettings({ page: 'backup' }); });
    if (settingsItem) settingsItem.addEventListener('click', () => { close(); document.getElementById('settingsBtn')?.click(); });
    // Focus the (still visible) menu trigger first so closing the panel returns focus there.
    if (shortcutsItem) shortcutsItem.addEventListener('click', () => { close(); btn.focus(); app.openKeyboardShortcuts(); });
    if (logoutItem) {
        logoutItem.addEventListener('click', async () => {
            close();
            try {
                const csrf = document.cookie.split(';').map(c => c.trim()).find(c => c.startsWith('csrf='))?.split('=')[1] || '';
                await discardBody(await fetch('/auth/logout', { method: 'POST', headers: { 'X-CSRF-Token': csrf }, credentials: 'include' }));
            } catch (_) { /* ignore */ }
            location.reload();
        });
    }

    // Close when clicking outside
    document.addEventListener('click', (e) => {
        if (!wrap.contains(e.target)) close();
    });
    // Another popover (the notifications panel) opening closes this one; focus stays where the user put it.
    document.addEventListener('mf:popover-opened', (e) => {
        if (isOpen() && e.detail && e.detail.id !== dropdown.id) close();
    });
    // Close on Escape; focus returns to the button when it was inside the menu
    // (or lost to <body>). Capture phase, and only while the menu is the top
    // overlay (#734): a dialog opened above it takes the Escape (and Back) first.
    document.addEventListener('keydown', (e) => {
        if (!isOpen() || !claimEscape(e, dropdown)) return;
        const active = document.activeElement;
        close({ restoreFocus: !active || active === document.body || wrap.contains(active) });
    }, true);
}

export function switchTab(app, tabName) {
    document.querySelectorAll('.tab-content').forEach(tab => {
        tab.classList.remove('active');
    });

    document.querySelectorAll('.tab-button').forEach(button => {
        button.classList.remove('active');
        button.setAttribute('aria-selected', 'false');
    });

    const activeTabPanel = document.getElementById(`${tabName}-tab`);
    if (activeTabPanel) {
        activeTabPanel.classList.add('active');
    }

    const activeTabButton = document.querySelector(`.tab-button[data-tab="${tabName}"]`);
    if (activeTabButton) {
        activeTabButton.classList.add('active');
        activeTabButton.setAttribute('aria-selected', 'true');
    }

    if (tabName === 'chart') {
        app.renderPayoffGanttChart();
        app.renderBalanceChart();
        app.renderProgressChart();
        app.renderPieChart();
        app.renderDebtDistributionChart();
        app.renderDebtToIncomeChart();
    }
    if (tabName === 'calendar') {
        app.renderCalendarView();
    }
}

export function updateFormVisibility() {
    const debtType = document.getElementById('debtType').value;
    const creditCardFields = document.querySelectorAll('.credit-card-field');
    const fixedAmountFields = document.querySelectorAll('.fixed-amount-field');
    const fixedAmountFieldsContainer = document.getElementById('fixedAmountFieldsContainer');
    const fixedEndDateContainer = document.getElementById('fixedEndDateContainer');
    const isLoan = debtType === 'retirementLoan';
    const requiredCreditCardIds = new Set(isLoan ? ['accountBalance', 'interestRate'] : ['accountBalance', 'interestRate', 'minimumPayment', 'dueDate']);

    if (debtType === 'creditCard' || isLoan) {
        creditCardFields.forEach(field => {
            field.classList.remove('hidden'); field.classList.add('visible');
            field.required = requiredCreditCardIds.has(field.id);
        });
        fixedAmountFields.forEach(field => {
            field.classList.add('hidden'); field.classList.remove('visible');
            field.required = false;
        });
        fixedAmountFieldsContainer.classList.add('hidden'); fixedAmountFieldsContainer.classList.remove('visible');
        fixedEndDateContainer.classList.add('hidden'); fixedEndDateContainer.classList.remove('visible');
    } else if (debtType === 'fixedAmount') {
        creditCardFields.forEach(field => {
            field.classList.add('hidden'); field.classList.remove('visible');
            field.required = false;
        });
        fixedAmountFields.forEach(field => {
            field.classList.remove('hidden'); field.classList.add('visible');
            field.required = true;
        });
        fixedAmountFieldsContainer.classList.remove('hidden'); fixedAmountFieldsContainer.classList.add('visible');
        fixedEndDateContainer.classList.remove('hidden'); fixedEndDateContainer.classList.add('visible');
    }
    // A 401(k) loan is repaid from paychecks: it has no due day, weekend rule,
    // credit limit, promo or pay-from account of its own, and its owner is its
    // 401(k)'s. Runs last so it wins over the shared credit-card toggling above.
    document.getElementById('retirementLoanFields')?.classList.toggle('hidden', !isLoan);
    // The start date is required for a loan: swap its label and mark the loan's required controls.
    document.querySelectorAll('[data-loan-label]').forEach(node => node.classList.toggle('hidden', (node.dataset.loanLabel === 'on') !== isLoan));
    for (const id of ['loanAccount', 'loanIncome', 'loanPayments', 'debtStartDate']) {
        const control = document.getElementById(id);
        if (!control) continue;
        if (isLoan) control.setAttribute('aria-required', 'true');
        else control.removeAttribute('aria-required');
    }
    document.querySelectorAll('[data-loan-hide]').forEach(node => {
        if (isLoan) { node.classList.add('hidden'); node.classList.remove('visible'); }
        else if (!node.classList.contains('credit-card-field')) node.classList.remove('hidden');
    });
    updatePaymentMethodVisibility();
}

// "How you pay it": the amount and its label follow the chosen method.
function updatePaymentMethodVisibility() {
    const fieldset = document.getElementById('debtPaymentMethodFieldset');
    if (!fieldset) return;
    const method = fieldset.querySelector('input[name="debtPaymentMethod"]:checked')?.value || 'minimum';
    fieldset.querySelectorAll('[data-pay-for]').forEach(node => node.classList.toggle('hidden', !node.dataset.payFor.split(' ').includes(method)));
    for (const id of ['debtPaymentAmount', 'debtStatementDay']) {
        const errorEl = document.getElementById(`${id}Error`);
        errorEl.textContent = '';
        errorEl.classList.add('hidden');
        clearFieldInvalid(document.getElementById(id), errorEl);
    }
}

export function switchLiabilitiesSubTab(app, subTab) {
    app.liabilitiesSubTab = subTab;
    const section = document.getElementById('liabilitiesSection');
    if (!section) return;

    // Update button states
    section.querySelectorAll('.liabilities-subtab-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.liabilitiesSubtab === subTab);
        btn.setAttribute('aria-pressed', String(btn.dataset.liabilitiesSubtab === subTab));
    });

    // Show/hide panels
    section.querySelectorAll('.liabilities-subtab-panel').forEach(panel => {
        panel.classList.toggle('visible', panel.dataset.subtab === subTab);
        panel.classList.toggle('hidden', panel.dataset.subtab !== subTab);
    });
}

export function attachLiabilitiesEventListeners(app) {
    const section = document.getElementById('liabilitiesSection');
    if (!section) return;

    // Subtab switching. The buttons are static markup and this runs on every
    // render, so each button is wired once.
    section.querySelectorAll('.liabilities-subtab-btn').forEach(btn => {
        if (btn.dataset.subtabWired) return;
        btn.dataset.subtabWired = 'true';
        btn.addEventListener('click', () => {
            const subTab = btn.dataset.liabilitiesSubtab;
            app.switchLiabilitiesSubTab(subTab);
            recordView(app, { page: 'liabilities', subTab }, 'push');
        });
    });
}

const PAGE_SECTION_IDS = {
    health: 'healthSection',
    accounts: 'accountsSection',
    liabilities: 'liabilitiesSection',
    income: 'incomeSection',
    savings: 'savingsSection',
    strategy: 'strategySection',
    reports: 'reportsSection',
    ledger: 'ledgerSection',
    recurring: 'recurringSection',
    reconcile: 'reconcileSection',
    retirement: 'retirementSection',
    people: 'peopleSection',
    notifications: 'notificationsPage'
};

// `resetToDefaults: false` (#730) keeps the page's remembered view state
// (Reports month, Liabilities expense month and list page): Back/Forward
// between sub-tabs of the page already showing passes it.
// #731: hide the phone tab bar while a text field has focus at phone width,
// since an on-screen keyboard is then up and the bar would ride above it.
// Live refresh's "typing" rule (isTextEntryElement) minus the controls that
// raise a picker, not a keyboard: a <select> and the date and time inputs.
// On Android such a picker closes after a choice but keeps focus, which
// would leave the bar hidden with no keyboard up. Only a field that is still
// in the page and shown counts. A field inside a modal dialog does not
// count: the dialog covers the bar anyway, and a hidden bar would make
// the dialog's focus return to a tab (the command palette opened from More)
// land on <body>.
const PICKER_INPUT_TYPES = new Set(['date', 'month', 'week', 'time', 'datetime-local']);

function raisesKeyboard(el) {
    if (!isTextEntryElement(el) || el.tagName === 'SELECT') return false;
    return !(el.tagName === 'INPUT' && PICKER_INPUT_TYPES.has((el.type || '').toLowerCase()));
}

function updatePhoneTabBarHidden(focused) {
    const bar = document.getElementById('phoneTabBar');
    if (!bar || typeof window.matchMedia !== 'function') return;
    const typing = Boolean(focused) && focused.isConnected && focused.getClientRects().length > 0
        && raisesKeyboard(focused) && !focused.closest('[aria-modal="true"]');
    bar.classList.toggle('phone-tab-bar--hidden', typing && window.matchMedia('(max-width: 768px)').matches);
}

function installPhoneTabBarKeyboardHide() {
    if (!document.getElementById('phoneTabBar') || typeof window.matchMedia !== 'function') return;
    document.addEventListener('focusin', (e) => updatePhoneTabBarHidden(e.target));
    // relatedTarget is the element taking focus (null when focus leaves).
    document.addEventListener('focusout', (e) => updatePhoneTabBarHidden(e.relatedTarget));
    // Some browsers (Firefox, iOS Safari) fire no focusout when the focused
    // field is removed or hidden (an inline edit re-rendering, a form
    // collapsing), which would leave the bar hidden with no navigation. Any
    // tap re-checks what really has focus (capture: runs before handlers that
    // stop the event); switchPage re-checks too.
    document.addEventListener('pointerdown', () => updatePhoneTabBarHidden(document.activeElement), true);
    // Back that cancels an inline edit (the router's popstate handler) removes
    // the focused field the same way. A task, not a microtask: this listener
    // is added before the router's, and a microtask queued here would run
    // before the router's listener does.
    window.addEventListener('popstate', () => {
        setTimeout(() => updatePhoneTabBarHidden(document.activeElement), 0);
    });
    const phone = window.matchMedia('(max-width: 768px)');
    if (typeof phone.addEventListener === 'function') {
        phone.addEventListener('change', () => updatePhoneTabBarHidden(document.activeElement));
    }
}

// #731: the phone More sheet. Its page list is cloned from #navMenu's
// .nav-group markup (one source of nav items), minus the pages that have a
// tab. The clones keep .page-button[data-page] and data-i18n, so switchPage
// marks the current one and applyStaticTranslations re-translates them.
// The sheet is a role="dialog" child of <body>: Back closes it through the
// router's Escape (closeInnermost), and it never adds a history entry.
let _phoneMoreSheetRelease = null;
let _phoneMoreSheetKeydown = null;

function buildPhoneMoreSheetBody(body) {
    const tabPages = new Set(Array.from(document.querySelectorAll('#phoneTabBar .phone-tab[data-page]'))
        .map(btn => btn.getAttribute('data-page')));
    body.textContent = '';
    document.querySelectorAll('#navMenu .nav-group').forEach((group, index) => {
        const clone = group.cloneNode(true);
        clone.querySelectorAll('.page-button[data-page]').forEach(btn => {
            if (tabPages.has(btn.getAttribute('data-page'))) btn.remove();
        });
        if (!clone.querySelector('.page-button[data-page]')) return;
        // Never duplicate an id from the desktop nav.
        clone.removeAttribute('id');
        clone.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'));
        clone.querySelectorAll('.page-button').forEach(btn => btn.setAttribute('type', 'button'));
        const label = clone.querySelector('.nav-group-label');
        if (label) {
            label.id = `phoneMoreGroupLabel${index}`;
            clone.setAttribute('role', 'group');
            clone.setAttribute('aria-labelledby', label.id);
        }
        body.appendChild(clone);
    });
}

function isPhoneMoreSheetOpen() {
    const sheet = document.getElementById('phoneMoreSheet');
    return Boolean(sheet && !sheet.classList.contains('hidden'));
}

function phoneMoreSheetFocusables(sheet) {
    return Array.from(sheet.querySelectorAll('button:not([disabled])'))
        .filter(el => el.getClientRects().length > 0);
}

function openPhoneMoreSheet(app) {
    const sheet = document.getElementById('phoneMoreSheet');
    const moreBtn = document.getElementById('phoneMoreBtn');
    if (!sheet || isPhoneMoreSheetOpen()) return;
    sheet.classList.remove('hidden');
    if (moreBtn) moreBtn.setAttribute('aria-expanded', 'true');
    _phoneMoreSheetRelease = makeBackgroundInert(sheet);
    // On the document in the capture phase, not on the sheet: the keys still
    // work when focus has dropped to <body>, and Escape and Ctrl+K reach the
    // sheet before any other document-level handler (the command palette's).
    // The router's Back Escape passes through here too.
    _phoneMoreSheetKeydown = (e) => handlePhoneMoreSheetKeydown(app, e);
    document.addEventListener('keydown', _phoneMoreSheetKeydown, true);
    const target = sheet.querySelector('.page-button[aria-current="page"]')
        || sheet.querySelector('.page-button[data-page]')
        || document.getElementById('phoneMoreCloseBtn');
    if (target) target.focus();
}

// `returnFocus` puts focus back on More (Escape, the close button, the
// backdrop, choosing a page). When the sheet closes because the window grew
// past the phone breakpoint, More is hidden, so focus goes to the desktop
// nav's current page instead.
function closePhoneMoreSheet(_app, { returnFocus = true } = {}) {
    const sheet = document.getElementById('phoneMoreSheet');
    const moreBtn = document.getElementById('phoneMoreBtn');
    if (!sheet || !isPhoneMoreSheetOpen()) return;
    const active = document.activeElement;
    // Focus in the sheet, or lost to <body> (the background is inert, so it
    // can be nowhere else that matters).
    const hadFocus = !active || active === document.body || active === document.documentElement
        || sheet.contains(active);
    sheet.classList.add('hidden');
    if (moreBtn) moreBtn.setAttribute('aria-expanded', 'false');
    if (_phoneMoreSheetKeydown) document.removeEventListener('keydown', _phoneMoreSheetKeydown, true);
    _phoneMoreSheetKeydown = null;
    if (_phoneMoreSheetRelease) _phoneMoreSheetRelease();
    _phoneMoreSheetRelease = null;
    if (!hadFocus) return;
    const target = returnFocus ? moreBtn : document.querySelector('#navMenu .page-button.active');
    if (target && target.getClientRects().length > 0) target.focus({ preventScroll: !returnFocus });
}

function handlePhoneMoreSheetKeydown(app, e) {
    const sheet = document.getElementById('phoneMoreSheet');
    if (!sheet || !isPhoneMoreSheetOpen()) return;
    if (e.key === 'Escape') {
        // A dialog opened above the sheet (#734) closes first: leave the key
        // to its own handler; the next Escape reaches the sheet.
        const top = topOverlay();
        if (top && top !== sheet) return;
        // Only this sheet: no other global Escape handler acts on it.
        e.preventDefault();
        e.stopPropagation();
        closePhoneMoreSheet(app);
        return;
    }
    if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        // The command palette (document-level Ctrl+K) would open behind the
        // inert background: close the sheet first (focus back on More, which
        // the palette returns to) and let the key through.
        closePhoneMoreSheet(app);
        return;
    }
    if (e.key !== 'Tab') return;
    const focusable = phoneMoreSheetFocusables(sheet);
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!sheet.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
    } else if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
    }
}

function installPhoneMoreSheet(app) {
    const sheet = document.getElementById('phoneMoreSheet');
    const body = document.getElementById('phoneMoreSheetBody');
    const moreBtn = document.getElementById('phoneMoreBtn');
    if (!sheet || !body || !moreBtn) return;
    buildPhoneMoreSheetBody(body);

    moreBtn.addEventListener('click', () => {
        if (isPhoneMoreSheetOpen()) closePhoneMoreSheet(app);
        else openPhoneMoreSheet(app);
    });

    sheet.addEventListener('click', (e) => {
        const pageBtn = e.target.closest('.page-button[data-page]');
        if (pageBtn && body.contains(pageBtn)) {
            closePhoneMoreSheet(app);
            app.switchPage(pageBtn.getAttribute('data-page'));
            return;
        }
        if (e.target.closest('#phoneMoreCloseBtn') || e.target.classList.contains('phone-more-backdrop')) {
            closePhoneMoreSheet(app);
        }
    });

    if (typeof window.matchMedia === 'function') {
        const phone = window.matchMedia('(max-width: 768px)');
        if (typeof phone.addEventListener === 'function') {
            phone.addEventListener('change', () => {
                if (!phone.matches) closePhoneMoreSheet(app, { returnFocus: false });
            });
        }
    }

    // A gate or the legacy-data modal is opening (a 401 mid-session): close
    // the sheet before it makes the background inert. The sheet set `inert`
    // on the hidden gate, and only the sheet's release removes it; left open,
    // the whole page would be inert. The gates dispatch a DOM event rather
    // than call into ui.js, so no new import edge joins its cycle.
    document.addEventListener('mf:gate-shown', () => closePhoneMoreSheet(app, { returnFocus: false }));
}

export function switchPage(app, pageName, { subTab = null, resetToDefaults = true } = {}) {
    // #315: the Spending-to-Ledger cross-nav breadcrumb only makes sense
    // while still looking at the Ledger page it dropped you into — clear it
    // the moment you navigate anywhere else, so a later plain nav back into
    // Ledger doesn't show stale "Viewing: ..." context. Also restore the
    // account/date-range filters the cross-nav overrode to 'all' back to
    // whatever they were before it (saved by spending.js's "View in Ledger"
    // handler), regardless of which path the user takes out of Ledger —
    // not just the dedicated "Back to Spending" button.
    if (pageName !== 'ledger' && app._ledgerCrossNavLabel) {
        app._ledgerCrossNavLabel = null;
        app._ledgerAccountFilter = app._ledgerPreCrossNavAccount ?? 'all';
        app._ledgerDateRange = app._ledgerPreCrossNavDateRange ?? 'around7';
        app._ledgerCategoryFilter = app._ledgerPreCrossNavCategory ?? 'all';
        app._ledgerPreCrossNavAccount = undefined;
        app._ledgerPreCrossNavDateRange = undefined;
        app._ledgerPreCrossNavCategory = undefined;
    }

    document.querySelectorAll('.page-button').forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-current', 'false');
    });
    // #731: the desktop nav and the phone tab bar both hold a button for
    // some pages; mark every one. More stands for every page in its sheet.
    let tabMarked = false;
    document.querySelectorAll(`.page-button[data-page="${pageName}"]`).forEach(btn => {
        btn.classList.add('active');
        btn.setAttribute('aria-current', 'page');
        if (btn.classList.contains('phone-tab')) tabMarked = true;
    });
    const moreBtn = document.getElementById('phoneMoreBtn');
    if (moreBtn) {
        // Only the pages the More sheet lists (the desktop nav's pages minus
        // the four tabs); Notifications, for one, is not among them.
        const moreCurrent = !tabMarked
            && Boolean(document.querySelector(`#navMenu .page-button[data-page="${pageName}"]`));
        moreBtn.classList.toggle('active', moreCurrent);
        moreBtn.setAttribute('aria-current', moreCurrent ? 'page' : 'false');
    }

    const mapping = PAGE_SECTION_IDS;

    document.querySelectorAll('.page-section').forEach(s => s.classList.remove('active'));

    const id = mapping[pageName];
    if (id) {
        const el = document.getElementById(id);
        if (el) el.classList.add('active');
    }

    app._currentPage = pageName;
    try {
        renderPageData(app, pageName, { subTab, resetToDefaults });
    } finally {
        // #730: the address follows the page (a no-op when it is already there
        // or while Back/Forward or boot is applying an address). #734: also
        // when the render throws, so the address matches the section shown;
        // the error still propagates.
        recordView(app, { page: pageName, subTab: currentSubTab(app, pageName, subTab) });
        // #731: the page swap may have removed a focused field without focusout.
        updatePhoneTabBarHidden(document.activeElement);
    }
}

/**
 * Render whichever data a page needs, without touching nav/section visibility.
 * Called by `switchPage()` when navigating into a page, and by
 * `refreshCurrentPageData()` (see app.js) to re-render the currently visible
 * page in place after data changes underneath it (e.g. a JSON import).
 *
 * `resetToDefaults` controls view-state resets that only make sense when
 * actually navigating into the page (Liabilities defaulting to its Debts
 * subtab, Reports resetting its month offset) — an in-place refresh leaves
 * those alone so the user's current view isn't yanked out from under them.
 */
// Render-scoped projection cache (#518): every balance this render reads
// shares one projection build instead of one per account.
// `subTab` (#730) opens that sub-tab of Liabilities, Savings or Reports,
// including on the deferred render that waits for appFeatures.js.
export function renderPageData(app, pageName, { resetToDefaults = true, subTab = null } = {}) {
    // #713: only Health renders before appFeatures.js has loaded. Any other
    // page waits for it (usually already there) and renders if the user is
    // still on that page.
    if (pageName !== 'health' && !getResolvedModule('appFeatures')) {
        return loadAppFeatures().then(
            () => { if (app._currentPage === pageName) return renderPageData(app, pageName, { resetToDefaults, subTab }); },
            (err) => {
                console.error('Failed to load the app features', err);
                renderLazyLoadError(PAGE_SECTION_IDS[pageName], 'this page');
            }
        );
    }
    return withProjectionCache(app, () => renderPageDataUncached(app, pageName, { resetToDefaults, subTab }));
}

function renderPageDataUncached(app, pageName, { resetToDefaults, subTab }) {
    if (pageName === 'health') app.renderHealthDashboard();
    if (pageName === 'accounts') {
        app.renderAccountsList();
        app.renderNetWorthWidget();
        refreshPersonSelectors(app);
        updateAccountFormRetirementVisibility();
    }
    if (pageName === 'liabilities') {
        // Render both debts and expenses
        if (resetToDefaults) app._debtListPage = 1; // #330: page 1 on each visit
        app.renderDebtsList();
        if (resetToDefaults) app._expenseMonthOffset = 0;
        app.renderBudgetPage();
        refreshAccountSelectors(app);
        refreshPersonSelectors(app);
        // Attach liabilities subtab listeners
        attachLiabilitiesEventListeners(app);
        // The requested subtab, else Debts on each visit
        if (subTab || resetToDefaults) app.switchLiabilitiesSubTab(subTab || 'debts');
    }
    if (pageName === 'income') { app.renderIncomeList(); app.renderBonusList(); refreshAccountSelectors(app); refreshPersonSelectors(app); refreshCategoryDatalist(app); }
    if (pageName === 'savings') {
        if (subTab) app.savingsSubTab = subTab;
        app.renderSavingsPage();
        app.attachSavingsEventListeners();
    }
    if (pageName === 'strategy') {
        app.renderStrategyIncomeWidget(); app.renderPlanHistory();
        if (app._planDisplayPending && app.lastPaymentPlan && app.lastSummary) {
            // #525: the plan restored at boot, shown on the first visit.
            const resultsSection = document.getElementById('resultsSection');
            if (resultsSection) { resultsSection.classList.add('visible'); resultsSection.classList.remove('hidden'); }
            try { app.displayPaymentPlan(); } catch (err) { console.error('Plan restore failed', err); }
        }
        if (resetToDefaults) app.resetRefinanceScenario();
        else if (app.lastPaymentPlan && app.lastSummary) {
            // In-place refresh (locale switch, import): re-render the results so their text follows
            // the active locale, plus whichever chart/calendar sub-tab is showing.
            try {
                app.displayPaymentPlan();
                const activeTab = document.querySelector('.tab-button.active')?.getAttribute('data-tab');
                if (activeTab === 'chart' || activeTab === 'calendar') app.switchTab(activeTab);
            } catch (err) { console.error('Plan refresh failed', err); }
        }
    }
    if (pageName === 'reports') {
        if (resetToDefaults) { app._reportMonthOffset = 0; app._reportRangeMonths = 1; }
        if (subTab) selectReportsTab(subTab);
        app.renderReportsPage();
    }
    if (pageName === 'ledger') {
        renderLedgerPage(app);
    }
    if (pageName === 'recurring') {
        app.refreshRecurringAccountSelectors();
        if (resetToDefaults) app._recurringListPage = 1; // #330: page 1 on each visit
        app.renderRecurringPage();
    }
    if (pageName === 'reconcile') {
        app.renderReconciliationPage();
    }
    if (pageName === 'retirement') {
        app.renderRetirementPage();
    }
    if (pageName === 'people') {
        app.renderPeopleList();
        app.refreshPersonSelectors();
    }
    if (pageName === 'notifications') {
        app.renderNotificationsPage();
    }
    refreshFilterDisclosureCounts();
}

// Render-scoped projection cache (#518): every balance this render reads
// shares one projection build instead of one per account.
// `deferHiddenPages` (boot only, #525) computes shared state but skips the DOM
// work of pages that are not showing; their first visit renders them.
export function updateUI(app, { deferHiddenPages = false } = {}) {
    return withProjectionCache(app, () => updateUIUncached(app, deferHiddenPages));
}

function updateUIUncached(app, deferHiddenPages) {
    if (app._savedMonthlyPayment) {
        const mpEl = document.getElementById('monthlyPayment');
        if (mpEl && !mpEl.value) mpEl.value = app._savedMonthlyPayment;
    }
    if (app._savedStrategy) {
        const stratEl = document.getElementById('paymentStrategy');
        if (stratEl) stratEl.value = app._savedStrategy;
    }
    app.restoreLastPlan({ display: !deferHiddenPages });
    if (!deferHiddenPages) app.renderPlanHistory();

    if (app.debts.length === 0) {
        document.getElementById('emptyState').classList.add('visible'); document.getElementById('emptyState').classList.remove('hidden');
    } else {
        document.getElementById('emptyState').classList.add('hidden'); document.getElementById('emptyState').classList.remove('visible');
    }

    if (deferHiddenPages) return;
    app.renderDebtsList();
    app.renderNetWorthWidget();
}

export function showMilestone(debtName) {
    const host = document.createElement('div');
    host.className = 'milestone-host';

    const toast = document.createElement('div');
    toast.className = 'milestone-toast';
    toast.textContent = t('strategy.milestoneToast', { name: debtName });
    host.appendChild(toast);

    const colors = ['#2563eb', '#059669', '#f59e0b', '#dc2626', '#7c3aed'];
    const count = 24;
    for (let i = 0; i < count; i++) {
        const piece = document.createElement('span');
        piece.className = 'milestone-confetti';
        const angle = (Math.PI * 2 * i) / count;
        const distance = 120 + Math.random() * 180;
        const x = Math.cos(angle) * distance;
        const y = Math.sin(angle) * distance - 40;
        // setProperty is CSP-safe — it mutates the CSSOM from JS, not an inline style attribute
        piece.style.setProperty('--confetti-x', `${x}px`);
        piece.style.setProperty('--confetti-y', `${y}px`);
        piece.style.setProperty('--confetti-w', `${6 + Math.random() * 6}px`);
        piece.style.setProperty('--confetti-h', `${10 + Math.random() * 8}px`);
        piece.style.setProperty('--confetti-ml', `-${3 + Math.random() * 3}px`);
        piece.style.setProperty('--confetti-bg', colors[i % colors.length]);
        piece.style.setProperty('--confetti-dur', `${1100 + Math.random() * 500}ms`);
        piece.style.setProperty('--confetti-rot', `${360 + i * 18}deg`);
        host.appendChild(piece);
    }

    document.body.appendChild(host);
    window.setTimeout(() => host.remove(), 1800);
}

export function showUpdateAvailableBanner(waitingWorker) {
    if (document.getElementById('swUpdateBanner')) return;

    const banner = document.createElement('div');
    banner.id = 'swUpdateBanner';
    banner.className = 'sw-update-banner';
    banner.setAttribute('role', 'alert');

    const text = document.createElement('span');
    text.textContent = 'A new version of MyFinances is available.';

    const reloadBtn = document.createElement('button');
    reloadBtn.className = 'sw-update-banner-reload';
    reloadBtn.textContent = 'Reload';
    reloadBtn.addEventListener('click', () => waitingWorker.postMessage({ type: 'SKIP_WAITING' }));

    const closeBtn = document.createElement('button');
    closeBtn.className = 'sw-update-banner-close';
    closeBtn.setAttribute('aria-label', 'Dismiss update notice');
    closeBtn.textContent = '×';
    closeBtn.addEventListener('click', () => banner.remove());

    banner.appendChild(text);
    banner.appendChild(reloadBtn);
    banner.appendChild(closeBtn);
    document.body.appendChild(banner);
}

export function checkWhatsNew(isFirstRun) {
    let seen;
    try { seen = localStorage.getItem(LAST_SEEN_VERSION_KEY); } catch (_) { return; }
    if (isFirstRun) {
        // New install — set the current version silently, no notification
        try { localStorage.setItem(LAST_SEEN_VERSION_KEY, APP_VERSION); } catch (_) {}
        return;
    }
    const hasNew = seen !== APP_VERSION;
    _setWhatsNewDots(hasNew);
}

export function openWhatsNewModal() {
    try { localStorage.setItem(LAST_SEEN_VERSION_KEY, APP_VERSION); } catch (_) {}
    _setWhatsNewDots(false);
    const modal = document.getElementById('whatsNewModal');
    if (!modal) return;
    const body = document.getElementById('whatsNewModalBody');
    if (body) body.innerHTML = _buildWhatsNewHtml();
    const opener = document.activeElement;
    modal.classList.remove('hidden');
    modal.focus();
    const closeBtn = document.getElementById('whatsNewModalCloseBtn');
    const closeHandler = () => {
        modal.classList.add('hidden');
        closeBtn?.removeEventListener('click', closeHandler);
        modal.removeEventListener('click', overlayHandler);
        modal.removeEventListener('keydown', keyHandler);
        if (opener && opener !== document.body && typeof opener.focus === 'function') opener.focus();
    };
    const overlayHandler = (e) => { if (e.target === modal) closeHandler(); };
    // Escape closes only this dialog (it can be open on top of Settings).
    const keyHandler = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeHandler(); } };
    closeBtn?.addEventListener('click', closeHandler);
    modal.addEventListener('click', overlayHandler);
    modal.addEventListener('keydown', keyHandler);
}

function _setWhatsNewDots(visible) {
    document.getElementById('accountMenuNotifDot')?.classList.toggle('account-menu-notif-dot--visible', visible);
    document.getElementById('whatsNewMenuDot')?.classList.toggle('account-menu-notif-dot--visible', visible);
}

function _buildWhatsNewHtml() {
    return `<div class="wn-version">v${escapeHtml(APP_VERSION)}</div>` + WHATS_NEW_ENTRIES.map(entry => `
        <div class="wn-section">
            <h4 class="wn-version-heading">${escapeHtml(entry.version)}</h4>
            <ul class="wn-list">
                ${entry.items.map(item => `<li>${item}</li>`).join('')}
            </ul>
        </div>`).join('');
}

// Statically embed the last few versions' highlights.
// Update this list every minor version bump alongside CHANGELOG.md —
// tests/features/test_whats_new.py fails if the newest entry's major.minor
// doesn't match APP_VERSION.
const WHATS_NEW_ENTRIES = [
    {
        version: '8.32.0 — 2026-12-16',
        items: [
            '<strong>Every statement you enter is now kept.</strong> Open Balance History on a card you pay by statement balance to see its statements, correct one or delete it. The last one you entered is already there.',
            'Past payments keep the amount of their own statement in the Ledger and calendar, even if you never marked them Cleared.',
            'After three statements, you see their average and can make it your usual monthly amount with one button. Nothing changes unless you press it.'
        ]
    },
    {
        version: '8.31.0 — 2026-12-15',
        items: [
            '<strong>Enter the real bill for a card you pay in full.</strong> When a statement arrives, put its balance in Update Balance. The Ledger, forecast and calendar use it for that one payment, and your usual amount for every other month.',
            'The card shows how much will be paid and when. After the next closing date, it asks for the new statement.',
            'This is for cards paid by Statement Balance that have a closing day and a due day.'
        ]
    },
    {
        version: '8.30.0 — 2026-12-15',
        items: [
            '<strong>See when a card\'s statement closes, and what to pay first.</strong> Enter the closing day on a credit card and its card shows the next closing date and when a purchase made today is due. If the card also has a credit limit and would report more than 30% of it, you see about how much more to pay before then. Payments you already plan are counted first.',
            '<strong>A reminder only when there is something to do.</strong> Up to five days before a statement closes, you are told about a card that needs an extra payment. Turn it off under Settings → Notifications.',
            'Closing dates are in your calendar download and live feed. Banks can move them by a day or so, so they are marked approximate.'
        ]
    },
    {
        version: '8.29.0 — 2026-12-15',
        items: [
            '<strong>Say how you pay each debt.</strong> A debt now has a "How you pay it" choice: Minimum Balance (the minimum), Fixed Amount (the same amount every month, at or above the minimum) or Statement Balance (a card you pay in full, with the amount it is usually about). The Ledger, Forecast, Reports, Budget cash flow, Health, low-balance alerts and your calendar feed then use what you will really pay, while debt-to-income keeps using the true minimum. Existing debts stay on the minimum until you change them.',
            '<strong>If you typed a higher amount as the minimum,</strong> edit the debt, enter the real minimum, choose Fixed Amount and type what you pay. You can correct that amount in Update Balance, too.',
            '<strong>Cards paid by statement balance are left out of the payoff plan</strong> and its debt-free date, because they are a monthly expense rather than a debt being cleared. They still count in total debt, net worth and credit utilization. If your plan\'s monthly payment covered such a card, you may want to lower it.'
        ]
    },
    {
        version: '8.28.0 — 2026-12-14',
        items: [
            '<strong>Calendar reminders now carry the details.</strong> Events in your calendar feed used to show only the amount, category and account. Now a debt payment also shows today\'s balance and the balance after the payment, the interest rate (and when a promo rate ends), the estimated payoff date, how much is paid off, who owns it and its notes. Bills, recurring items, paydays and budgeted expenses show what matters for each, including the account\'s balance after the event. Your calendar app picks this up at its next refresh. The details are copied to whatever calendar service subscribes to your feed, so you can turn them off in <em>Settings &rsaquo; Advanced &rsaquo; Detailed calendar descriptions</em>.'
        ]
    },
    {
        version: '8.27.0 — 2026-12-13',
        items: [
            '<strong>Debts stop showing up once they would be paid off.</strong> Reports, Forecast, the Ledger and your calendar feed used to show a debt\'s minimum payment every month forever. Now they count the balance down from the last time you updated it, interest included, and stop when it would reach $0; the last month shows just what\'s left. Each debt card also shows <em>Est. payoff (minimums)</em>, the date minimum payments alone would clear it. Paying extra? Use <em>Update Balance</em> and the dates move earlier.'
        ]
    },
    {
        version: '8.26.0 — 2026-12-13',
        items: [
            '<strong>401(k) loans now pay down on their own.</strong> A 401(k) loan\'s balance used to stay where you entered it. Now it drops after each payday by the scheduled deduction, its payoff progress and history fill in, and your plan and totals use the current figure. If you pay extra, use <em>Update Balance</em>: each later paycheck keeps taking the same amount from the lower balance, so <em>Last payment</em> and <em>Paychecks left</em> move earlier. The card\'s <em>Payoff Date</em> now shows the last scheduled payday, with your plan\'s payoff date under it once you run a plan.'
        ]
    },
    {
        version: '8.25.0 — 2026-12-10',
        items: [
            '<strong>See your server backups, and get told when they stop.</strong> <em>Settings &rsaquo; Backup &amp; Restore</em> now shows the server\'s nightly backups: when the newest one was taken, its size and how many are kept, marked OK, Stale or Missing. If backups stop, a <em>Backups have stopped</em> alert tells you (in the app or by email, as you set in <em>Settings &rsaquo; Notifications</em>, where you can also turn it off). DEPLOYMENT.md now explains how to copy backups to another machine and how to test a restore.'
        ]
    },
    {
        version: '8.24.0 — 2026-12-09',
        items: [
            '<strong>Optional two-factor sign-in.</strong> In <em>Settings &rsaquo; Security</em> you can now ask for a 6-digit code from an authenticator app after your password, so a stolen password alone is no longer enough. Scan a QR code, save the ten recovery codes it gives you, and you are set; if you lose your phone, a recovery code signs you in. It is off until you turn it on. The server needs a one-time <code>TOTP_ENCRYPTION_KEY</code> (the setup script creates it; existing installs add it once, see DEPLOYMENT.md).'
        ]
    },
    {
        version: '8.23.0 — 2026-12-09',
        items: [
            '<strong>Bank import: choose what happens to a row the app can\'t match by itself.</strong> When a bank row could be more than one of your scheduled items, the preview now lets you match it to the right one (it posts that item at the bank\'s date), add it as a new transaction, skip it for now, or <em>Dismiss for good</em> so it is never offered again. A transfer is never matched from one side only.'
        ]
    },
    {
        version: '8.22.0 — 2026-12-09',
        items: [
            '<strong>Import your bank statement.</strong> On the Ledger, <em>Import bank CSV</em> reads a CSV from your bank in your browser (the file is never uploaded). Rows that match one of your scheduled bills or income post it at the bank\'s date, and everything else is added as a new transaction. You see a preview first, can untick any row, and importing the same statement twice skips what it already has. Your column choices are remembered per account. New servers get the needed <code>BANK_IMPORT_KEY</code> from the setup script; existing ones add it once (see DEPLOYMENT.md).'
        ]
    },
    {
        version: '8.21.0 — 2026-12-09',
        items: [
            '<strong>Undo a past change from Settings &rsaquo; Change history.</strong> A <em>Changed</em> row now has <em>Restore previous values</em>, and a <em>Deleted</em> row has <em>Re-create</em>. Restoring puts back just what that edit changed and shows up in the history as a new change; if you edited the record again since, you are asked before it is overwritten. A re-created record keeps its Ledger amounts and Cleared marks.'
        ]
    },
    {
        version: '8.20.0 — 2026-12-09',
        items: [
            '<strong>Optional: auto-post closed months.</strong> If you never tick <em>Cleared</em>, turn on <em>Auto-post closed months</em> in Settings &rsaquo; Advanced. Fifteen days after a month ends, every item in it that you never marked Cleared is posted at its scheduled date and amount, marked <em>Auto-posted</em> in the Ledger, so the month stops changing when you edit a bill later. Press <em>Confirm</em> to accept an item, or untick it to remove it. It is off by default, only ever touches the one month that just closed, and does nothing while <em>Count overdue items from today</em> is on.'
        ]
    },
    {
        version: '8.19.0 — 2026-12-08',
        items: [
            '<strong>Past Ledger entries no longer change when you edit a bill, income or recurring item.</strong> Once you mark a row <em>Cleared</em>, the Ledger remembers it exactly as it was (amount, name, category and the day it posted), so changing the bill\'s amount or due day, renaming it or deleting it only affects what comes next. Un-clearing a row puts the projected entry back. Your existing cleared history is converted automatically the first time the server starts after this update, and balances and reports are unchanged by it.'
        ]
    },
    {
        version: '8.18.0 — 2026-12-06',
        items: [
            '<strong>Surplus Analysis now matches your Ledger.</strong> Its <em>Current balance</em> is now your Ledger balance at the start of today, and the upcoming items use the Ledger\'s real amounts (including ones you overrode), so the chart and the lowest-balance line agree with the Ledger instead of drifting. The in-app guide explains how it works.'
        ]
    },
    {
        version: '8.17.0 — 2026-12-06',
        items: [
            '<strong>Archive an income when a job ends.</strong> Each income on the Income page now has an <em>Archive</em> button: pick the date of the last paycheck and the income stops there. Your past paychecks stay in your history, the income moves behind <em>Show ended</em>, and a <em>Restore</em> button (or Undo) brings it back.'
        ]
    },
    {
        version: '8.16.0 — 2026-12-03',
        items: [
            '<strong>See your lowest balance coming.</strong> Under the <em>Surplus Analysis</em> chart on the Health page, a line now says how low your projected balance gets and on what date, and whether that stays above your minimum reserve, dips below it, or goes below zero. The low point is marked on the chart.'
        ]
    },
    {
        version: '8.15.0 — 2026-12-03',
        items: [
            '<strong>See how your pay has changed.</strong> An income that has had a raise (or a cut) now has a <em>Pay history</em> chart on its card on the Income page: open it to see your pay as steps over time, with how much it has changed since the start.'
        ]
    },
    {
        version: '8.14.0 — 2026-12-03',
        items: [
            '<strong>Jump from the calendar to a debt.</strong> On the Reports calendar, a debt payment in a day\'s popup now has a <em>↗</em> button that takes you to that debt on the Debts page.'
        ]
    },
    {
        version: '8.13.0 — 2026-12-03',
        items: [
            '<strong>Recurring items every other year.</strong> The <em>Frequency</em> list on Recurring now has <em>Every other year</em>, for things like a registration or a membership that renews every second year. It counts from the item\'s start date.'
        ]
    },
    {
        version: '8.12.0 — 2026-12-03',
        items: [
            '<strong>See how your balances change over time.</strong> Checking, Cash, Investment and Other accounts now keep a <em>History</em> like Savings does: each time you change a balance, or save a reconciliation, a dated entry is added, and the Net Worth trend uses it. Existing accounts get a first entry automatically.',
            '<strong>History without the minimum payment.</strong> The history window only shows <em>Min. payment</em> for credit cards and loans, where it applies.'
        ]
    },
    {
        version: '8.11.0 — 2026-12-01',
        items: [
            '<strong>Say when a Ledger item really posted.</strong> Ticking <em>Cleared</em> on a Ledger row now asks for the date it posted (the due date is the default). The row moves to that date in your running balance, the Forecast and the overdrawn alerts, and you can change the date later. Marking a recurring item paid has the same <em>Posted on</em> date.',
            '<strong>Count late items from today.</strong> Turn on <em>Count overdue items from today</em> in <em>Settings → Advanced</em> and an uncleared item that is up to 14 days late is counted from today instead of its due date, with an <em>overdue</em> badge. It is off by default.'
        ]
    },
    {
        version: '8.10.0 — 2026-11-30',
        items: [
            '<strong>Track a 401(k) loan.</strong> Add a <em>401(k) loan</em> from the Add Debt form: pick the 401(k) and the income it is deducted from, enter the number of paychecks, and the payment is worked out for you. Each payday shows the deduction in the Ledger, the calendar and your cash flow, and the loan stays out of your net worth.',
            '<strong>Choose how a 401(k) loan is ranked.</strong> In <em>Settings → Advanced</em> the Avalanche strategy can rank the loan by what it really costs you (the growth your 401(k) gives up, the default) or by its stated rate. The Plan total notes when a 401(k) loan is included.'
        ]
    },
    {
        version: '8.9.0 — 2026-11-29',
        items: [
            '<strong>Accounts have owners.</strong> Choose who an account belongs to when you add or edit it, and split a shared account by percentage. A retirement account has one owner. The <em>People</em> page now shows the share of account balances for each person, with an <em>Unassigned</em> card for accounts nobody owns yet.',
            '<strong>Link a 401(k) to the income that funds it.</strong> Edit a 401(k) account and pick its <em>Employer plan income</em> from the incomes of its owner. Deleting a person now lets you hand their accounts to someone else, too.'
        ]
    },
    {
        version: '8.8.0 — 2026-11-26',
        items: [
            '<strong>A tab bar for phones.</strong> On a phone the menu is now a bar along the bottom with <em>Health, Ledger, Plan, Reports</em> and <em>More</em>, where <em>More</em> opens the rest of the pages. It steps aside while you type so it never sits above the keyboard.',
            '<strong>Back closes what is open.</strong> With a dialog or an edit open, the Back button (or swipe) now closes it instead of leaving the page, and a dialog opened over Settings closes without closing Settings.'
        ]
    },
    {
        version: '8.7.0 — 2026-11-25',
        items: [
            '<strong>Every page has its own address.</strong> The Back and Forward buttons now move between the pages you visited, refreshing keeps you where you were, and you can bookmark or share a link to any page, tab or open Settings page, such as <em>Liabilities → Expenses</em> or <em>Reports → Net Worth</em>. Links you already saved keep working, and a page address loads offline the same way the home page does.'
        ]
    },
    {
        version: '8.6.0 — 2026-11-24',
        items: [
            '<strong>More room on a big monitor.</strong> On a large screen the app now uses about 80% of the window instead of stopping at a fixed width, and dialogs with lists or longer text (Add Transaction, the Spending breakdowns, Keyboard Shortcuts, Balance History, Settings) are wider too. Laptops and phones look the same as before.'
        ]
    },
    {
        version: '8.5.0 — 2026-11-24',
        items: [
            '<strong>Roll a category budget over to next month.</strong> In <em>Liabilities → Expenses → Category Budgets</em>, choose a rollover for any category: <em>both ways</em> carries unspent money forward and subtracts overspending, <em>overspending only</em> carries just the overspend. The row shows what was carried and what is available this month, and Budget vs. Actual on the Variance report uses the available amount. Leave it off and nothing changes.'
        ]
    },
    {
        version: '8.4.0 — 2026-11-24',
        items: [
            '<strong>Restoring or merging a backup is much faster, and all-or-nothing.</strong> An import used to send your data to the server one record at a time, so a large backup took many seconds and a failure part-way could leave things half done. It now goes up in one step: either everything is imported or nothing changes.'
        ]
    },
    {
        version: '8.3.0 — 2026-11-24',
        items: [
            '<strong>Split one transaction across several categories.</strong> A store receipt that mixes groceries, household items and a gift, or a deposit made of parts, can now be a single Ledger transaction. In <em>Add Transaction</em>, choose <em>Split across categories</em> and divide the total; it saves once the remaining amount reaches zero. The Ledger keeps one row with a <em>Split</em> badge, while Spending and Budget vs. Actual count each part under its own category.'
        ]
    },
    {
        version: '8.2.0 — 2026-11-24',
        items: [
            '<strong>Finish a reconciliation on any device.</strong> When you save your progress in the middle of reconciling a statement, it is now kept on your server, so you can pick it up on your phone or another computer. The Ledger columns you choose to hide follow you the same way.'
        ]
    },
    {
        version: '8.1.0 — 2026-11-24',
        items: [
            '<strong>Find any record from the command palette.</strong> Press <kbd>Ctrl/Cmd+K</kbd> and type part of a name: matching accounts, debts, incomes, recurring items, savings funds and people appear, grouped by type with their amount. Press <kbd>Enter</kbd> to jump straight to that card, ready to edit. The palette is now translated into Spanish and Polish too.'
        ]
    },
    {
        version: '8.0.0 — 2026-11-24',
        items: [
            '<strong>For self-hosters: passwords are now settings, not files.</strong> The database and email passwords are the <code>POSTGRES_PASSWORD</code> and <code>SMTP_PASSWORD</code> settings (in <code>.env</code> or your stack variables) instead of files in <code>secrets/</code>. Before restarting, set <code>POSTGRES_PASSWORD</code> to your current database password, then delete the old files; the upgrade steps are in the changelog and DEPLOYMENT.md. Nothing changes in the app itself.'
        ]
    },
    {
        version: '7.32.0 — 2026-11-23',
        items: [
            '<strong>Sinking fund alerts:</strong> you get a notification when a target-date sinking fund falls 10% or more behind the monthly pace you planned, or passes its date with money still to save. The alert clears once the fund catches up or is funded. Turn it off under <em>Settings → Notifications → Sinking fund behind</em>.'
        ]
    },
    {
        version: '7.31.0 — 2026-11-23',
        items: [
            '<strong>Long lists are paged:</strong> with more than 25 debts on <em>Liabilities</em> or 25 templates on <em>Recurring</em>, the list now shows 25 at a time with Previous and Next buttons. Sorting and filtering still cover everything, and changing them takes you back to page 1.'
        ]
    },
    {
        version: '7.30.0 — 2026-11-23',
        items: [
            '<strong>Sinking funds keep their target date:</strong> a goal set with a target date now remembers the date and recalculates what you need each month as time passes and you contribute. Each card shows the deadline, the amount needed per month and whether you are on track, behind, ahead or past due. Edit a goal to change its date or amount.'
        ]
    },
    {
        version: '7.29.0 — 2026-11-23',
        items: [
            '<strong>Read-only API tokens:</strong> under <em>Settings → Security → API tokens</em>, create a token for your own scripts or a home dashboard. It reads your data with GET requests to <code>/api/...</code> and can\'t change anything or manage your sign-in. Each token shows when it was last used, you can revoke it at any time, and changing your password revokes them all.'
        ]
    },
    {
        version: '7.28.0 — 2026-11-23',
        items: [
            '<strong>See where you are signed in:</strong> <em>Settings → Security → Active sessions</em> lists every browser signed in to your account, with its browser and system, when it was last active and its network. Sign out one you don\'t recognise, or all the others at once, without changing your password. A signed-out browser goes to the sign-in screen on its next request.',
            '<strong>New sign-in emails:</strong> when your account is signed in to from a browser or device it hasn\'t used before, you get an email (if the server has email set up). Turn it off under <em>Settings → Notifications</em>.'
        ]
    },
    {
        version: '7.27.0 — 2026-11-23',
        items: [
            '<strong>Compare saved plans debt by debt:</strong> open <em>Plan History</em> on the Plan page and pick any two saved plans. A table shows when each debt is paid off and the interest it costs in both, with arrows marking what got better or worse. Plans saved from now on record their per-debt results; older ones say they have none.'
        ]
    },
    {
        version: '7.26.0 — 2026-11-23',
        items: [
            '<strong>Promotional rates:</strong> give a card or loan a promo rate and the date it ends, for example 0% until June. The plan charges the promo rate until then and the regular rate after, and the debt card shows <em>0% until Jun 2027 (then 24.99%)</em> with the monthly payment that clears it in time. Tick <em>Deferred interest</em> for store cards that charge back interest if a balance remains. You get a notification 60 days before a promo ends, and the refinancing what-if on the Plan page can model a balance-transfer intro rate.'
        ]
    },
    {
        version: '7.25.0 — 2026-11-23',
        items: [
            '<strong>Income can end:</strong> give an income source an <em>End date</em> when a job, contract or rental stops, instead of deleting it. Past paydays stay in the Ledger, your balances and Reports; nothing is paid after the end date. Ended incomes are hidden on the Income page behind <em>Show ended</em>, and a future end date shows as <em>Ends &lt;date&gt;</em> on the card.'
        ]
    },
    {
        version: '7.24.0 — 2026-11-22',
        items: [
            '<strong>Year in review:</strong> Reports has a new <em>Year in review</em> tab that sums up a year in a few sentences: what happened (net worth, debt paid down, estimated interest, price changes and raises, goals reached) and what your plan says (subscriptions, biggest categories, best and toughest months). Step back through earlier years with the arrows.'
        ]
    },
    {
        version: '7.23.0 — 2026-11-22',
        items: [
            '<strong>Price changes and raises keep your history:</strong> when you change the amount of an income or a recurring item, choose the date it applies from. Earlier months keep the old amount everywhere, and you can schedule a change ahead of time. Tick <em>All occurrences</em> to correct a mistake instead. The card shows what the amount was and lists its changes.'
        ]
    },
    {
        version: '7.22.0 — 2026-11-22',
        items: [
            '<strong>Change history:</strong> Settings has a new <em>Change history</em> page listing what you created, changed or deleted in the last 90 days, newest first, with the old and new value of each changed field. Filter it by record type to find out when something changed. Clear All Data also erases the history.'
        ]
    },
    {
        version: '7.21.0 — 2026-11-22',
        items: [
            '<strong>Better with a keyboard and screen reader:</strong> the sign-in screen, the <em>Can\'t reach your server</em> screen and the old-browser-data prompt now keep Tab inside themselves, and after signing in again mid-session you are returned to the control you were using. Error messages are linked to the field they are about, a repeated save failure is announced again, and dialogs read out their explanation as well as their title.',
            '<strong>Smaller fixes:</strong> the save-error banner\'s close button is bigger, and dismissing it no longer leaves focus on a hidden button. Some buttons\' spoken names now start with the words you see, so voice control can find them.'
        ]
    },
    {
        version: '7.20.0 — 2026-11-20',
        items: [
            '<strong>A tidier Settings:</strong> Settings is now a grouped list with the current value on each row, in two panes on a wide screen and one page at a time on a phone. Backup &amp; Restore moved in as a page, there is a new About page, and changes save as you make them, so there is no Done button.'
        ]
    },
    {
        version: '7.19.0 — 2026-11-20',
        items: [
            '<strong>Reconciliation reports:</strong> after you save a reconciliation, a small panel offers <em>Export CSV</em> and <em>Print</em>, and every entry in the Reconcile history has the same two buttons. The report lists the statement summary, the transactions you cleared in that period and the account\'s reconciliation history.',
            '<strong>Emergency fund history:</strong> the Emergency Fund tab now charts the linked account\'s month-end balance over the last 12 months. Savings accounts now keep a balance history like credit cards and loans do (see the History button on the account card), and the chart draws from it.'
        ]
    },
    {
        version: '7.18.0 — 2026-11-18',
        items: [
            '<strong>The bell follows your filters:</strong> the Type, Status and Account you pick on the Notifications page are now remembered, and the bell and its unread badge use them too. The bell shows a <em>Filtered</em> line with a Clear button when they are not the defaults.',
            '<strong>Smaller fixes:</strong> keyboard shortcuts on the Notifications page work with Caps Lock on, and the Notifications page group heading formerly called <em>Earlier this week</em> now reads <em>Last 7 days</em>.'
        ]
    },
    {
        version: '7.17.0 — 2026-11-17',
        items: [
            '<strong>Notifications page:</strong> the bell now has a <em>View all</em> link to a full page that lists every alert, not just the newest. Filter by type and status, and alerts are grouped by day.',
            '<strong>Triage in bulk:</strong> mark alerts read or unread one at a time or for the whole filtered list, and undo a bulk change from the notice. Click an alert to jump to the Ledger or Accounts.',
            '<strong>Keyboard friendly:</strong> press j and k to move, x to select, e to mark read, and Enter to open.'
        ]
    },
    {
        version: '7.16.0 — 2026-11-16',
        items: [
            '<strong>Fewer false alarms:</strong> an account sitting at exactly $0 no longer raises an alert. The overdrawn alert now fires only when a balance goes below zero, and the "projected" alert only when it is expected to go below zero (or below the alert amount you set).',
            "<strong>Don't notify:</strong> each account now has a <em>Don't notify me about this account's balance</em> checkbox. Ticking it closes that account's open alerts and cancels any alert email not yet sent; bill reminders keep working."
        ]
    },
    {
        version: '7.15.0 — 2026-11-15',
        items: [
            '<strong>Undo:</strong> deleting a debt, income, bonus or recurring item, or archiving or unarchiving a debt, recurring item, account or sinking fund, now shows an <em>Undo</em> notice for 10 seconds. Undo brings it back with its Ledger history (Cleared marks and amount overrides) and, for a debt, its balance history.',
            '<strong>Keyboard friendly:</strong> press Ctrl+Z (⌘Z on a Mac) while the notice shows. The countdown pauses while you hover over or focus the notice.',
            '<strong>Contributions:</strong> Savings <em>Contribute</em> now opens an in-app dialog instead of the browser\'s prompt box, so it matches dark mode, your language and screen readers, and tells you right away if the amount isn\'t valid.'
        ]
    },
    {
        version: '7.14.0 — 2026-11-15',
        items: [
            '<strong>Notifications:</strong> the new bell in the toolbar lists alerts for bills and debt payments due soon or today, and for accounts that run low. Click an alert to jump to the Ledger or Accounts.',
            '<strong>Low-balance alerts per account:</strong> set <em>Low-balance alert at</em> on any checking, savings or cash account. You are also alerted when an account reaches $0 or is projected to run low within the next few days.',
            '<strong>Your choice of delivery:</strong> in Settings → Notifications pick which alerts you get, how many days ahead, and whether they arrive by email, in the app or both, as one email each or a summary. Alerts are checked every hour, and an alert is never sent twice.'
        ]
    },
    {
        version: '7.13.0 — 2026-11-15',
        items: [
            '<strong>Monthly snapshots without opening the app:</strong> the server now records your net worth early each month, even if you never open MyFinances that month.',
            '<strong>Same numbers as the app:</strong> the server uses exactly the same calculation as the app, and it never replaces a snapshot you already have for that month.',
            '<strong>Tidier sign-ins:</strong> expired sign-in sessions are now cleaned up automatically every hour.'
        ]
    },
    {
        version: '7.12.0 — 2026-11-15',
        items: [
            '<strong>Net Worth from day one:</strong> Reports → Net Worth no longer waits for a snapshot. With accounts or debts it shows your live net worth and the forward projection straight away.',
            '<strong>Estimated history:</strong> months without a snapshot are filled in from your recorded debt and loan balances, drawn dashed and labelled <em>estimated</em> (also in the screen-reader table). A real snapshot always replaces an estimate.',
            '<strong>Snapshots on for new users:</strong> new installs now capture a monthly net-worth snapshot automatically. If you already use the app, nothing changes; you can toggle it in Settings.'
        ]
    },
    {
        version: '7.11.0 — 2026-11-12',
        items: [
            '<strong>Annual bonuses:</strong> on the Income page, a bonus can now <em>Repeat every year</em>. Enter it once and it lands on the same month and day every year, instead of needing a new entry each December.',
            '<strong>It shows up in the future:</strong> repeating bonuses count in your monthly income, the Ledger, account projections, Forecast and the reports for every coming year. A bonus dated Feb 29 lands on Feb 28 in other years.',
            '<strong>Optional end date:</strong> set an <em>Until</em> date if the bonus will stop. Repeating bonuses carry an <em>Every year</em> badge and show their next date. Your existing one-time bonuses are unchanged.'
        ]
    },
    {
        version: '7.10.0 — 2026-11-12',
        items: [
            '<strong>Find any transaction fast:</strong> the Ledger has a new Search box. Type part of a name, category or memo and only the matching rows stay. It counts as an active filter, and Clear Filters empties it.',
            '<strong>Know your edits are saved:</strong> a small <em>Saving…</em> / <em>All changes saved</em> indicator now sits in the top bar. If a save fails it says <em>Not saved</em> instead.',
            '<strong>No lost edits on close:</strong> if you close or reload the tab while something is still saving, your browser now asks before leaving.'
        ]
    },
    {
        version: '7.9.0 — 2026-11-12',
        items: [
            '<strong>Weekend due dates:</strong> recurring items and debts have a new <em>If due on a weekend</em> setting. Keep the date, or move it to the Friday before or the Monday after.',
            '<strong>It applies everywhere:</strong> the Ledger, paid and overdue tracking, the Plan calendar and your calendar feeds all use the moved date.',
            '<strong>Always the same month:</strong> a date never moves into another month. Saturday the 1st with Friday before goes to Monday the 3rd instead.'
        ]
    },
    {
        version: '7.6.0 — 2026-11-11',
        items: [
            '<strong>Record what actually happened:</strong> a new <em>Add Transaction</em> button in the Ledger lets you enter a one-off purchase, refund or cash withdrawal on any account and date, as money out or money in.',
            '<strong>It counts everywhere:</strong> these transactions move your account balances and show up in Spending, Cash Flow, the Calendar, Forecast and the other reports. They are marked Cleared, since they already happened.',
            '<strong>Unplanned spending stays visible:</strong> they count toward what you spent in a category, not toward its budget, so an unplanned purchase shows as over budget instead of quietly raising it.',
            '<strong>Easy to fix:</strong> use Edit or Delete on the transaction’s Ledger row. They are included in backups and imports.'
        ]
    },
    {
        version: '7.5.0 — 2026-11-09',
        items: [
            '<strong>Your tabs stay up to date:</strong> a change saved in one tab now shows up in your other tabs of the same browser within about a second.',
            '<strong>Changes from your other devices appear when you come back:</strong> a tab you return to after a minute or more re-reads your data, without interrupting anything you are typing or editing.',
            '<strong>A clear message for items deleted elsewhere:</strong> if you edit or delete something that was already deleted in another tab or device, MyFinances says so and offers a Reload, instead of blaming your connection.'
        ]
    },
    {
        version: '7.4.0 — 2026-11-09',
        items: [
            '<strong>Edits from two tabs or devices no longer undo each other:</strong> saving a change now sends only what you changed. If you rename a debt on your laptop and update its balance on your phone, both changes are kept.',
            '<strong>You choose when both sides changed the same thing:</strong> if another tab or device changed the same detail while you were editing, MyFinances asks whether to keep your changes or use the other version, instead of silently overwriting one of them.'
        ]
    },
    {
        version: '7.3.0 — 2026-11-08',
        items: [
            '<strong>Large backups import reliably:</strong> restoring a backup, or moving old browser data, with years of Ledger amount changes and cleared marks no longer fails part-way. MyFinances now sends a few requests at a time instead of thousands at once, and if an import does fail, putting your previous data back works the same way.',
            '<strong>Clear filters on the Ledger</strong> now also resets the number of rows per page.'
        ]
    },
    {
        version: '7.2.0 — 2026-11-08',
        items: [
            '<strong>Easier-to-read text in dark mode:</strong> error messages, the “Forgot password?” link and the focus outline on the sign-in fields now stand out clearly against the dark background.',
            '<strong>Clearer amounts and labels:</strong> positive balances, income and bonus amounts use slightly darker colours in light mode, and the Reports tab groups are no longer faded; the group you are in is shown as a filled label.',
            '<strong>Better screen reader support:</strong> the page now tells screen readers which language it is shown in, so Spanish and Polish are read with the right pronunciation, and keyboard focus stays in place after a failed import of old browser data.'
        ]
    },
    {
        version: '7.1.0 — 2026-11-08',
        items: [
            '<strong>Several tabs or devices no longer undo each other’s settings</strong> (issues #564, #521): saving a change now sends only that setting. A tab left open from earlier can no longer quietly revert your category budgets, home purchase plan, retirement target date or payoff strategy.',
            '<strong>Fewer requests per edit:</strong> adding, editing or deleting a record no longer re-saves all your plan settings as well.',
            '<strong>Two settings that were never saved now are:</strong> one-off stimulus amounts typed into the Plan payment schedule, and net worth milestones you have reached.'
        ]
    },
    {
        version: '7.0.0 — 2026-11-03',
        items: [
            '<strong>MyFinances now runs only against your own MyFinances server.</strong> Browser-only storage is gone, so your data always lives on the server and syncs across devices. If the server cannot be reached, you see a clear screen with a “Try again” button.',
            '<strong>One-time prompt to move browser-only data:</strong> after you sign in, MyFinances offers to import any data left in this browser from an earlier version. If the server already has data, you can download the data in this browser as a backup, or remove it.',
            '<strong>Save problems are never silent:</strong> if a change fails to save, a banner tells you right away.'
        ]
    },
    {
        version: '6.67.0 — 2026-11-03',
        items: [
            '<strong>Stronger passwords</strong> (issue #456): on the self-hosted server, new passwords need at least 15 characters and are checked against common and repetitive passwords, with an optional check against known data breaches. A strength meter shows how strong your new password is, in words as well as colour.',
            '<strong>Settings → Security</strong>: change your password while signed in. Your other devices are signed out afterwards.'
        ]
    },
    {
        version: '6.66.0 — 2026-11-02',
        items: [
            '<strong>Settings backup</strong> (issue #326): export just your preferences (theme, language, currency and option toggles) to a small file and import them on another device. Your financial data is never included or changed. Find it in Settings → Data &amp; Storage.'
        ]
    },
    {
        version: '6.65.0 — 2026-11-02',
        items: [
            '<strong>Account notes</strong> (issue #286): keep a phone number, a reminder or the story behind an odd starting balance right on the account. Cards show the first line; expand to read the rest.'
        ]
    },
    {
        version: '6.64.0 — 2026-11-02',
        items: [
            '<strong>MyFinances now speaks Spanish and Polish everywhere</strong> (issue #317): Reports, the Ledger, People and every Settings tab are translated, including the transaction names the Ledger generates. Pick your language in Settings.'
        ]
    },
    {
        version: '6.63.0 — 2026-11-02',
        items: [
            '<strong>The Plan page now speaks Spanish and Polish</strong> (issue #317): payoff results, tables, charts, the calendar and the What-If and Refinance tools follow the language you pick in Settings.'
        ]
    },
    {
        version: '6.62.0 — 2026-11-02',
        items: [
            '<strong>Debts, Budget and Recurring now speak Spanish and Polish</strong> (issue #317): debt cards, expense lists, category budgets, recurring templates and their pop-ups follow the language you pick in Settings.'
        ]
    },
    {
        version: '6.61.0 — 2026-11-02',
        items: [
            '<strong>Accounts, Income and Savings now speak Spanish and Polish</strong> (issue #317): every card, form, chart and pop-up on these pages follows the language you pick in Settings, including the Bonus Advisor and the Home Purchase planner.'
        ]
    },
    {
        version: '6.60.0 — 2026-11-01',
        items: [
            '<strong>More of the app speaks Spanish and Polish</strong> (issue #317): the Retirement and Reconcile pages, and the newer Health cards, are now fully translated. More pages will follow.',
            'Changing the language in Settings now updates the page you\'re on right away.'
        ]
    },
    {
        version: '6.59.0 — 2026-11-01',
        items: [
            '<strong>Coast FIRE date</strong> (issue #346): the Retirement page now shows the earliest month you could stop contributing and let investment growth alone reach your target, for conservative, moderate and aggressive returns.',
            'Enter your own target balance, or leave it blank to use your FIRE number from the Health page. If you\'re already there, you\'ll see "You\'ve reached Coast FIRE!".'
        ]
    },
    {
        version: '6.58.0 — 2026-11-01',
        items: [
            '<strong>"What affects your credit?"</strong> (issue #337): open this section on the Health page\'s Credit Utilization card for a short guide to the five common credit factors. Where the app has your data it adds a note, such as how your utilization compares with 30%. It also links to AnnualCreditReport.com for your free reports. It never shows a credit score.',
            '<strong>Recurring transfers are marked ⇄ in the Ledger</strong> (issue #399), just like one-off transfers, so both kinds are easy to spot.'
        ]
    },
    {
        version: '6.57.0 — 2026-11-01',
        items: [
            '<strong>"Mark as paid" now updates your Ledger</strong> (issue #434): marking a recurring item paid marks the matching Ledger transaction Cleared. If you enter a different amount, that becomes the Ledger amount, so your balances, reports and forecast use what you actually paid.',
            '<strong>It works the other way too</strong>: checking Cleared on a recurring transaction in the Ledger marks it paid on the Recurring page. Weekly and biweekly items list each payment date separately, and a partly paid month shows "Paid 1 of 4".'
        ]
    },
    {
        version: '6.56.0 — 2026-10-28',
        items: [
            '<strong>A cleaner, more consistent look</strong> (issue #429): page titles now match across every page. The header is slimmer, the phone menu button has been redesigned, and dark mode has better contrast.',
            '<strong>"Clear All Data" has moved</strong> to Settings → Data & Storage, away from the Calculate button, so it\'s harder to hit by accident.'
        ]
    },
    {
        version: '6.55.0 — 2026-10-28',
        items: [
            '<strong>Roomier on your phone</strong> (issue #428): filters now tuck behind a "Filters" button. The Accounts and Income add forms open only when you need them. Each Ledger transaction fits on two lines with its amount and balance in view.',
            '<strong>Easier to tap</strong>: buttons, dropdowns and tabs are at least 40px tall. The Reports tabs now scroll in a single row, and Reconcile opens one account at a time.'
        ]
    },
    {
        version: '6.54.0 — 2026-10-28',
        items: [
            '<strong>Clearer numbers</strong> (issue #427): Health and Savings now always show the same savings rate. Net worth figures say whether they\'re a snapshot or live. Forecast shows how much of your balance sits in retirement accounts. The debt-free date is a readable date.',
            '<strong>Plain-language what-ifs</strong>: the Plan page\'s What-If slider now tells you how much interest and how many months you\'d save. Recurring\'s Overdue count is now a one-tap filter.'
        ]
    },
    {
        version: '6.53.0 — 2026-10-28',
        items: [
            '<strong>Cleaner debt cards</strong>: each debt\'s key numbers now sit in a tidy grid with balance and minimum payment up front. The Edit, Update Balance, History and Delete buttons live together at the bottom of the card. A balance that has grown since you added the debt is now explained in words instead of showing a negative percentage.'
        ]
    },
    {
        version: '6.52.0 — 2026-10-28',
        items: [
            '<strong>Recurring income</strong> (issue #252): recurring templates can now be set to <strong>Income</strong>, for side income like freelance retainers or dividends. The Health page\'s cash-flow and savings figures now also count your recurring subscriptions and recurring income when working out your monthly surplus.'
        ]
    },
    {
        version: '6.51.0 — 2026-10-28',
        items: [
            '<strong>Split shared debts</strong> (issue #272): when a debt belongs to two or more people, choose "Custom split" (for example 60/40 on a mortgage). Debt cards show the split, and each person\'s summary on the People page now counts only their share.'
        ]
    },
    {
        version: '6.50.0 — 2026-10-28',
        items: [
            '<strong>Adjustable FIRE target</strong> (issue #361): on the Health page\'s FIRE card you can now change "Years of expenses" or "Withdrawal rate %" to match your own plan. The two stay in step, and your choice is remembered.',
            '<strong>Refinancing what-if</strong> (issue #320): in the Plan page\'s What-If Simulator, try a new APR on any one debt. You\'ll see how much interest and time a refinance or balance transfer would save, and your actual debts aren\'t changed.'
        ]
    },
    {
        version: '6.49.0 — 2026-10-28',
        items: [
            '<strong>Category budgets</strong> (issue #255): you can now give any spending category a monthly budget, under Liabilities → Expenses → Category Budgets. Reports → Variance then shows Budget vs. Actual and highlights categories that are over budget. A category left on "Derived" keeps using your scheduled bills and recurring items as its budget.'
        ]
    },
    {
        version: '6.48.0 — 2026-10-27',
        items: [
            '<strong>Ledger: $0 amount setting</strong> (issue #412) — a new Settings → Advanced option, "$0 ledger amounts" (Allow / Warn / Block, default Allow), controls whether $0 can be saved in the Ledger override modal and on recurring templates. $0 entries are handy for tracking transactions that happen on a credit card or elsewhere without moving a balance. A blank amount field is now always rejected instead of silently saving $0.'
        ]
    },
    {
        version: '6.47.0 — 2026-10-27',
        items: [
            '<strong>Accessibility: clearer screen-reader labels</strong> (issue #331) — buttons like Edit, Delete, Pause and Save now say which item they act on ("Edit Visa card"), toggle chips announce whether they\'re on, and Ledger/Plan sort headers are keyboard-operable and announce their sort direction.'
        ]
    },
    {
        version: '6.46.0 — 2026-10-27',
        items: [
            '<strong>Home Purchase plan syncs to the server</strong> (issue #405) — on the optional self-hosted PostgreSQL backend, your Home Purchase plan is now saved server-side like everything else, so it follows you across devices and browsers.'
        ]
    },
    {
        version: '6.45.0 — 2026-10-27',
        items: [
            '<strong>Reports: custom date range</strong> (issue #329) — Spending Analysis and Budget Variance gain a Range selector (Single Month / Quarter / Half Year / Year), comparing the selected period against the equivalent period before it.'
        ]
    },
    {
        version: '6.44.0 — 2026-10-27',
        items: [
            '<strong>Export charts as PNG</strong> (issue #271) — a new "Export Charts as PNG" button in Backup &amp; Restore saves every chart currently on screen as an image.'
        ]
    },
    {
        version: '6.43.0 — 2026-10-27',
        items: [
            '<strong>Recurring: pause with auto-resume</strong> (issue #299) — pausing a recurring item now lets you pick an optional "Resume on" date, so it switches itself back on and your forecasts stay accurate.'
        ]
    },
    {
        version: '6.42.0 — 2026-10-27',
        items: [
            '<strong>Savings: savings rate summary</strong> (issue #303) — a new panel at the top of the Savings page shows your savings rate at a glance.'
        ]
    },
    {
        version: '6.41.0 — 2026-10-26',
        items: [
            '<strong>Accounts: transfer tracking between accounts</strong> (issue #248) — move money between two of your own accounts with a proper zero-sum transfer record instead of unexplained outflows/inflows. Reachable via a "⇄ Transfer" action on any Accounts card or the Ledger toolbar.'
        ]
    },
    {
        version: '6.40.0 — 2026-10-26',
        items: [
            '<strong>Reconciliation: partial/in-progress state</strong> (issue #343) — closing the Reconcile modal mid-review now offers Save Progress / Discard / Keep Editing instead of silently losing your work.'
        ]
    },
    {
        version: '6.39.0 — 2026-10-26',
        items: [
            '<strong>Retirement: multi-scenario projections</strong> (issue #264) — the projection panel now shows conservative/moderate/aggressive bands instead of a single projected value.'
        ]
    },
    {
        version: '6.38.0 — 2026-10-25',
        items: [
            '<strong>Performance improvements</strong> (issue #278) — several less-visited pages (Retirement, Reconciliation, Plan Calendar, and most Reports sub-tabs) now load their code on first visit instead of at startup, speeding up initial load.'
        ]
    },
    {
        version: '6.37.0 — 2026-10-25',
        items: [
            '<strong>Income: gross vs. net modeling</strong> (issue #251) — income sources gain an optional tax withholding percentage, and cash-flow figures across Health, Reports, and the Plan page now reflect take-home pay.'
        ]
    },
    {
        version: '6.36.0 — 2026-10-25',
        items: [
            '<strong>Home purchase planning</strong> (issue #249) — a new Home Purchase sub-tab under Savings adds a down payment goal tracker, mortgage affordability calculator, PMI threshold tracker, and a "debts to clear before qualifying" panel.'
        ]
    },
    {
        version: '6.35.0 — 2026-10-25',
        items: [
            '<strong>Plan: visual payoff Gantt chart</strong> (issue #314) — the Plan page\'s Chart View tab adds a "Debt Elimination Timeline" chart showing each debt\'s payoff span at a glance.'
        ]
    },
    {
        version: '6.34.0 — 2026-10-25',
        items: [
            '<strong>Accounts: balance breakdown drill-down</strong> (issue #257) — click "See breakdown" on any account\'s projected balance to see exactly which transactions make it up, with a running balance after each one.'
        ]
    },
    {
        version: '6.33.0 — 2026-10-23',
        items: [
            '<strong>Health: per-card credit utilization breakdown</strong> (issue #281) — see which individual credit card is driving your utilization number, not just the total.',
            '<strong>Reports: Spending → Ledger cross-navigation</strong> (issue #315) — jump straight from a spending category to its transactions in the Ledger.',
            '<strong>Settings: tabbed layout</strong> (issue #322) — reorganized into Appearance, Data & Storage, Notifications, and Advanced tabs so it\'s easier to find what you need.'
        ]
    },
    {
        version: '6.32.0 — 2026-10-23',
        items: [
            '<strong>Health: multi-model DTI view</strong> (issue #253) — the Debt-to-Income card now shows Mortgage Front-End and Back-End ratios alongside the existing Consumer DTI, with an editable "Est. monthly housing cost" field.',
            '<strong>Health: customizable budget category thresholds</strong> (issue #250) — a gear button on the Budget Allocation card opens a modal to set your own healthy/warning % thresholds per category, with a one-click reset to defaults.'
        ]
    },
    {
        version: '6.31.0 — 2026-10-22',
        items: [
            '<strong>Year-over-year spending comparison</strong> (issue #332) — the Spending Analysis report adds a "Compare:" toggle to switch each category\'s change badge between "vs. last month" and "vs. same month last year".',
            '<strong>Income Trend chart</strong> (issue #262) — the Income page adds a stacked bar chart of Regular Income vs. Bonuses over a trailing 12/24-month range, with an optional year-over-year overlay line.',
            '<strong>Net worth trajectory projection</strong> (issue #335) — the Net Worth report\'s trend chart now extends forward 1/3/5 years as a dashed projection, with year-end milestone cards below the chart.'
        ]
    },
    {
        version: '6.30.0 — 2026-10-22',
        items: [
            '<strong>Retirement: monthly income in retirement</strong> (issue #345) — the Retirement page\'s projection panel now shows an estimated monthly income in retirement, based on a configurable 2%–8% safe withdrawal rate slider.'
        ]
    },
    {
        version: '6.29.0 — 2026-10-22',
        items: [
            '<strong>JSON import error surface</strong> (issue #291) — importing a backup now reports exactly what happened to every record (coerced fields, dropped records) in a collapsible list, instead of a generic success/failure message.',
            '<strong>Modal focus-trap coverage</strong> (issue #310) — confirmed and extended Tab-trap/focus-restore test coverage across the Ledger Export, Ledger Mark-All-Cleared, and Reports Calendar day-detail modals.'
        ]
    },
    {
        version: '6.28.0 — 2026-10-22',
        items: [
            '<strong>Health "Top recommendations" panel</strong> (issue #254) — the Health page now surfaces up to 3 ranked, actionable recommendations drawn from your DTI, savings rate, emergency fund, payoff timeline, cash flow, and credit utilization.',
            '<strong>Liabilities "Group by" (Person / Institution)</strong> (issue #288) — group the Debts list by linked person or by institution (derived from the debt name), each with a count/total header.'
        ]
    },
    {
        version: '6.27.0 — 2026-10-22',
        items: [
            '<strong>Debt payoff celebration flow</strong> (issue #294) — paying off a debt now opens a congratulations modal with Archive Debt / Keep Active options, instead of a plain Archive button.',
            '<strong>Upcoming-due urgency badge on recurring cards</strong> (issue #382) — recurring template cards show a red/yellow badge when the next occurrence is due within 3 or 7 days.',
            '<strong>Health page stale-plan nudge</strong> (issue #383) — a banner appears on the Health page when you haven\'t updated any debt or income record in 30+ days.'
        ]
    },
    {
        version: '6.26.0 — 2026-10-20',
        items: [
            '<strong>Sinking fund priority ordering + completion flow</strong> (issues #304, #308) — sinking funds can now be ordered, and a fully funded fund shows a "Complete this goal" button (Archive / Delete / Keep Active).',
            '<strong>Empty state CTAs across pages</strong> (issue #276) — Debts, Accounts, Income, Health, and Ledger now show a styled empty state with a call-to-action button when there\'s nothing to show yet.',
            '<strong>Recurring actual-amount override + Ledger cross-navigation</strong> (issues #293, #285) — "Mark as paid" lets you enter the actual amount paid; Ledger rows gain a ↗ button that jumps to the matching source page.',
            '<strong>Minimum payment trap warning + bulk debt actions</strong> (issues #259, #282) — a warning badge appears when a debt would take 36+ months to pay off at the minimum; debt cards gain multi-select Archive/Export/Delete actions.'
        ]
    },
    {
        version: '6.25.0 — 2026-10-19',
        items: [
            '<strong>Bonus Advisor discoverability + next payment due date</strong> (issues #267, #277) — the command palette and Health page surplus section now surface the Bonus Advisor; debts gain an optional "Next Payment Due" date field.',
            '<strong>Category autocomplete + Strategy plan stale warning</strong> (issues #298, #325) — Recurring/Expenses category fields are now autocomplete inputs; the Plan page warns when your debt data has changed since the last calculation.',
            '<strong>Ledger filter persistence</strong> (issue #338) — Ledger account/date-range/cleared/page-size filters are now remembered across visits.'
        ]
    },
    {
        version: '6.24.0 — 2026-10-19',
        items: [
            '<strong>S-01 — Emergency fund auto-sync</strong> (issue #313) — Emergency fund records can now link to an account and automatically reflect the account\'s projected balance. Enable "Auto-sync balance from linked account" on any emergency fund. The current-amount field disables when auto-sync is on, and the card shows a ⟳ synced indicator. The manual + Contribute button is hidden when auto-sync is active.',
            '<strong>U-01 — What\'s New notification</strong> (issue #289) — A notification dot on the account menu button now appears after each version upgrade. Clicking "What\'s New" in the account menu opens this panel showing recent changes. The dot is cleared when you dismiss the panel. New installs skip the notification.'
        ]
    },
    {
        version: '6.23.0 — 2026-10-19',
        items: [
            '<strong>L-02 — Ledger bulk clear/unclear</strong> (issue #266) — Select one or more ledger rows via checkboxes and use the Bulk Actions bar to mark them cleared or unclear in one click.',
            '<strong>P-01 — Per-person financial summary card</strong> (issue #284) — People page cards now show Annual Income, Total Debt, Monthly Net, and Credit Utilization KPI tiles with color-coded health badges.'
        ]
    }
];

export function showNetWorthMilestone(message) {
    const host = document.createElement('div');
    host.className = 'networth-milestone-host';

    const toast = document.createElement('div');
    toast.className = 'networth-milestone-toast';
    toast.textContent = message;
    host.appendChild(toast);

    document.body.appendChild(host);
    window.setTimeout(() => host.remove(), 2600);
}

// #492: hides a banner without leaving focus on its now-hidden button. When
// focus was inside the banner it moves to <main> (tabindex="-1"), so the next
// Tab starts from the page instead of from an invisible control.
export function hideBanner(banner) {
    if (!banner) return;
    const hadFocus = banner.contains(document.activeElement);
    banner.classList.add('hidden');
    if (hadFocus) document.getElementById('main')?.focus({ preventScroll: true });
}

// Persistent sync-error banner (v7.0.0, spec section 6). The markup lives in
// index.html, hidden by default. Showing is idempotent (one banner, never
// stacked); the dismiss button hides it until the next failure.
//
// #503: every failure is announced, including a repeat while the banner is
// already showing: the text is cleared and set again on the next tick, which
// makes the role="alert" region fire again. While the legacy-data modal is
// open, its own error message reports a failed transfer, so the banner stays
// out of the way (one alert, not two).
let _syncBannerTimer = null;
export function showSyncErrorBanner() {
    const banner = document.getElementById('syncErrorBanner');
    if (!banner) return;
    const migration = document.getElementById('pgMigrationModal');
    if (migration && !migration.classList.contains('hidden')) return;
    const text = banner.querySelector('.sync-error-banner-text');
    const wasHidden = banner.classList.contains('hidden');
    banner.classList.remove('hidden');
    if (!text) return;
    if (_syncBannerTimer !== null) clearTimeout(_syncBannerTimer);
    _syncBannerTimer = null;
    if (wasHidden) {
        // Appearing is itself announced; the text is there from the start.
        text.textContent = t('sync.errorBanner');
        return;
    }
    text.textContent = '';
    _syncBannerTimer = setTimeout(() => {
        _syncBannerTimer = null;
        text.textContent = t('sync.errorBanner');
    }, 100);
}

// #565: a PATCH/DELETE found the record already deleted elsewhere. Distinct
// from the connection banner; Reload re-reads the server in place.
export function showRecordGoneBanner(app) {
    const banner = document.getElementById('recordGoneBanner');
    if (!banner) return;
    const hide = () => hideBanner(banner);
    const reload = document.getElementById('recordGoneReloadBtn');
    if (reload) {
        reload.onclick = () => {
            hide();
            if (typeof app?.refreshFromServer === 'function') app.refreshFromServer();
        };
    }
    const dismiss = document.getElementById('recordGoneDismiss');
    if (dismiss) dismiss.onclick = hide;
    banner.classList.remove('hidden');
}

let _emailTestToastTimer = null;

export function showEmailTestToast(status, message) {
    if (_emailTestToastTimer !== null) {
        clearTimeout(_emailTestToastTimer);
        document.getElementById('emailTestToast')?.remove();
    }
    const el = document.createElement('div');
    el.id = 'emailTestToast';
    el.className = `email-test-toast email-test-toast--${status}`;
    el.setAttribute('role', 'status');
    el.textContent = message;
    document.body.appendChild(el);
    _emailTestToastTimer = setTimeout(() => {
        document.getElementById('emailTestToast')?.remove();
        _emailTestToastTimer = null;
    }, 5000);
}

export function showDeleteConfirmModal(message, confirmLabel = t('common.delete')) {
    return new Promise((resolve) => {
        const modal = document.getElementById('deleteConfirmModal');
        const messageEl = document.getElementById('deleteConfirmMessage');
        const confirmBtn = document.getElementById('deleteConfirmBtn');
        const cancelBtn = document.getElementById('deleteConfirmCancelBtn');
        if (!modal) { resolve(false); return; }
        if (confirmBtn) confirmBtn.textContent = confirmLabel;

        if (messageEl) messageEl.textContent = message;

        const lastFocused = document.activeElement;
        const dismiss = (result) => {
            confirmBtn.onclick = null;
            cancelBtn.onclick = null;
            modal.onkeydown = null;
            modal.classList.add('hidden');
            modal.classList.remove('flex-visible');
            if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
            resolve(result);
        };

        confirmBtn.onclick = () => dismiss(true);
        cancelBtn.onclick = () => dismiss(false);
        modal.onkeydown = (event) => {
            if (event.key === 'Escape') { event.preventDefault(); dismiss(false); return; }
            if (event.key === 'Tab') {
                const focusable = modal.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])');
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!first || !last) return;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        modal.focus();  // immediate focus ensures onkeydown fires for Escape
        setTimeout(() => cancelBtn.focus(), 30);
    });
}

// A record changed in another tab or device while this tab edited the same
// field (#578). Resolves true for "Keep my changes", false for "Use the other
// version". Escape picks the other version: it overwrites nothing on the server.
export function showSyncConflictModal(recordName) {
    return new Promise((resolve) => {
        const modal = document.getElementById('syncConflictModal');
        const messageEl = document.getElementById('syncConflictMessage');
        const keepBtn = document.getElementById('syncConflictKeepBtn');
        const theirsBtn = document.getElementById('syncConflictTheirsBtn');
        if (!modal || !keepBtn || !theirsBtn) { resolve(false); return; }
        if (messageEl) {
            messageEl.textContent = recordName
                ? t('sync.conflictMessage', { name: recordName })
                : t('sync.conflictMessageUnnamed');
        }

        const lastFocused = document.activeElement;
        const dismiss = (keepMine) => {
            keepBtn.onclick = null;
            theirsBtn.onclick = null;
            modal.onkeydown = null;
            modal.classList.add('hidden');
            modal.classList.remove('flex-visible');
            if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
            resolve(keepMine);
        };

        keepBtn.onclick = () => dismiss(true);
        theirsBtn.onclick = () => dismiss(false);
        modal.onkeydown = (event) => {
            if (event.key === 'Escape') { event.preventDefault(); dismiss(false); return; }
            if (event.key === 'Tab') {
                const first = keepBtn;
                const last = theirsBtn;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        modal.focus();
        setTimeout(() => theirsBtn.focus(), 30);
    });
}

// Tri-state confirm for closing the Reconcile modal with unsaved changes
// (issue #343): 'save' persists in-progress state, 'discard' drops it,
// 'cancel' (including Escape) leaves the Reconcile modal open untouched —
// unlike showDeleteConfirmModal, Escape here must NOT be treated as the
// destructive option.
export function showReconSaveProgressModal() {
    return new Promise((resolve) => {
        const modal = document.getElementById('reconSaveProgressModal');
        const saveBtn = document.getElementById('reconSaveProgressSaveBtn');
        const discardBtn = document.getElementById('reconSaveProgressDiscardBtn');
        const keepEditingBtn = document.getElementById('reconSaveProgressKeepEditingBtn');
        if (!modal || !saveBtn || !discardBtn || !keepEditingBtn) { resolve('cancel'); return; }

        const lastFocused = document.activeElement;
        const dismiss = (result) => {
            saveBtn.onclick = null;
            discardBtn.onclick = null;
            keepEditingBtn.onclick = null;
            modal.onkeydown = null;
            modal.classList.add('hidden');
            modal.classList.remove('flex-visible');
            if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
            resolve(result);
        };

        saveBtn.onclick = () => dismiss('save');
        discardBtn.onclick = () => dismiss('discard');
        keepEditingBtn.onclick = () => dismiss('cancel');
        modal.onkeydown = (event) => {
            if (event.key === 'Escape') { event.preventDefault(); dismiss('cancel'); return; }
            if (event.key === 'Tab') {
                const focusable = modal.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])');
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!first || !last) return;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        modal.focus();
        setTimeout(() => saveBtn.focus(), 30);
    });
}

export function showArchiveConfirmModal(debtName) {
    return new Promise((resolve) => {
        const modal = document.getElementById('archiveConfirmModal');
        const messageEl = document.getElementById('archiveConfirmMessage');
        const confirmBtn = document.getElementById('archiveConfirmBtn');
        const cancelBtn = document.getElementById('archiveConfirmCancelBtn');
        if (!modal) { resolve(false); return; }

        if (messageEl) messageEl.textContent = t('modals.archiveDebtMsg', { name: debtName });

        const lastFocused = document.activeElement;
        const dismiss = (result) => {
            confirmBtn.onclick = null;
            cancelBtn.onclick = null;
            modal.onkeydown = null;
            modal.classList.add('hidden');
            modal.classList.remove('flex-visible');
            if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
            resolve(result);
        };

        confirmBtn.onclick = () => dismiss(true);
        cancelBtn.onclick = () => dismiss(false);
        modal.onkeydown = (event) => {
            if (event.key === 'Escape') { event.preventDefault(); dismiss(false); return; }
            if (event.key === 'Tab') {
                const focusable = modal.querySelectorAll('button, input, [tabindex]:not([tabindex="-1"])');
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!first || !last) return;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        modal.focus();
        setTimeout(() => cancelBtn.focus(), 30);
    });
}

export function showAccountReplacementModal(app, id) {
    return new Promise((resolve) => {
        const modal = document.getElementById('accountReplacementModal');
        const titleEl = document.getElementById('accountReplacementTitle');
        const infoEl = document.getElementById('accountReplacementInfo');
        const linksEl = document.getElementById('accountReplacementLinks');
        const select = document.getElementById('accountReplacementSelect');
        const confirmBtn = document.getElementById('accountReplacementConfirmBtn');
        const cancelBtn = document.getElementById('accountReplacementCancelBtn');
        if (!modal) { resolve(null); return; }

        const account = app.accounts.find(a => a.id === id);
        const otherAccounts = app.accounts.filter(a => a.id !== id);

        const linked = {
            'Income': app.incomes.filter(i => i.accountId === id),
            'Bonuses': (app.bonuses || []).filter(b => b.accountId === id),
            'Debts': app.debts.filter(d => d.accountId === id),
            'Bills': app.bills.filter(b => b.accountId === id),
            'Expenses': app.expenses.filter(e => e.accountId === id),
            'Recurring Transfers': (app.recurringTemplates || []).filter(r => r.accountId === id || r.targetAccountId === id),
        };

        if (titleEl) titleEl.textContent = `Delete Account: ${account?.name ?? ''}`;
        if (infoEl) infoEl.textContent = 'This account has linked items. Select a replacement account before deleting.';

        if (linksEl) {
            linksEl.innerHTML = Object.entries(linked)
                .filter(([, items]) => items.length > 0)
                .map(([label, items]) =>
                    `<div class="acct-replacement-group"><strong>${escapeHtml(label)}:</strong> ${items.map(i => escapeHtml(i.name)).join(', ')}</div>`)
                .join('');
        }

        if (select) {
            select.innerHTML = [
                `<option value="">— Select a replacement account —</option>`,
                ...otherAccounts.map(a => `<option value="${a.id}">${escapeHtml(a.name)} (${escapeHtml(a.type)})</option>`),
            ].join('');
        }
        if (confirmBtn) confirmBtn.disabled = true;

        const onSelectChange = () => { if (confirmBtn) confirmBtn.disabled = !select?.value; };
        if (select) select.onchange = onSelectChange;

        const lastFocused = document.activeElement;
        const dismiss = (result) => {
            if (confirmBtn) confirmBtn.onclick = null;
            if (cancelBtn) cancelBtn.onclick = null;
            if (select) select.onchange = null;
            modal.onkeydown = null;
            modal.classList.add('hidden');
            modal.classList.remove('flex-visible');
            if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
            resolve(result);
        };

        if (confirmBtn) confirmBtn.onclick = () => dismiss(parseInt(select.value, 10));
        if (cancelBtn) cancelBtn.onclick = () => dismiss(null);
        modal.onkeydown = (event) => {
            if (event.key === 'Escape') { event.preventDefault(); dismiss(null); return; }
            if (event.key === 'Tab') {
                const focusable = modal.querySelectorAll('button, input, select, [tabindex]:not([tabindex="-1"])');
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!first || !last) return;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        modal.focus();
        setTimeout(() => { if (cancelBtn) cancelBtn.focus(); }, 30);
    });
}

// Resolves with: null (cancelled), null also for "unassign" when no other persons,
// or a person id (number) to reassign to, or null for "unassign" from the modal.
export function showPersonReplacementModal(app, personId, otherPersons, linkedDebts) {
    return new Promise((resolve) => {
        const modal = document.getElementById('personReplacementModal');
        const titleEl = document.getElementById('personReplacementTitle');
        const infoEl = document.getElementById('personReplacementInfo');
        const linksEl = document.getElementById('personReplacementLinks');
        const select = document.getElementById('personReplacementSelect');
        const confirmBtn = document.getElementById('personReplacementConfirmBtn');
        const cancelBtn = document.getElementById('personReplacementCancelBtn');
        if (!modal) { resolve(null); return; }

        const person = (app.persons || []).find(p => p.id === personId);
        if (titleEl) titleEl.textContent = t('people.replaceTitleNamed', { name: person?.name ?? '' });
        if (infoEl) infoEl.textContent = t('people.replaceInfo');

        if (linksEl) {
            linksEl.innerHTML = linkedDebts.map(d =>
                `<div class="acct-replacement-group">${escapeHtml(d.name)}</div>`
            ).join('');
        }

        if (select) {
            select.innerHTML = [
                `<option value="">${escapeHtml(t('people.replaceUnassign'))}</option>`,
                ...otherPersons.map(p => `<option value="${p.id}">${escapeHtml(p.name)}</option>`),
            ].join('');
        }

        const lastFocused = document.activeElement;
        const dismiss = (result) => {
            if (confirmBtn) confirmBtn.onclick = null;
            if (cancelBtn) cancelBtn.onclick = null;
            modal.onkeydown = null;
            modal.classList.add('hidden');
            modal.classList.remove('flex-visible');
            if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
            resolve(result);
        };

        // confirm resolves with the chosen person id (or null to unassign); cancel resolves with undefined
        if (confirmBtn) confirmBtn.onclick = () => dismiss(select?.value ? parseInt(select.value, 10) : null);
        if (cancelBtn) cancelBtn.onclick = () => dismiss(undefined);
        modal.onkeydown = (event) => {
            if (event.key === 'Escape') { event.preventDefault(); dismiss(undefined); return; }
            if (event.key === 'Tab') {
                const focusable = modal.querySelectorAll('button, input, select, [tabindex]:not([tabindex="-1"])');
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (!first || !last) return;
                if (event.shiftKey && document.activeElement === first) {
                    event.preventDefault();
                    last.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first.focus();
                }
            }
        };

        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        modal.focus();
        setTimeout(() => { if (cancelBtn) cancelBtn.focus(); }, 30);
    });
}

export function showAlertModal(message, title = t('modals.notice')) {
    return new Promise((resolve) => {
        const modal = document.getElementById('alertModal');
        const messageEl = document.getElementById('alertModalMessage');
        const titleEl = document.getElementById('alertModalTitle');
        const okBtn = document.getElementById('alertModalOkBtn');
        if (!modal || !okBtn) { resolve(); return; }

        const lastFocused = document.activeElement;

        if (titleEl) titleEl.textContent = title;
        if (messageEl) messageEl.textContent = message;

        const dismiss = () => {
            okBtn.onclick = null;
            modal.onkeydown = null;
            modal.classList.add('hidden');
            modal.classList.remove('flex-visible');
            if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
            resolve();
        };

        okBtn.onclick = dismiss;
        modal.onkeydown = (event) => {
            if (event.key === 'Escape' || event.key === 'Enter') { event.preventDefault(); dismiss(); return; }
            if (event.key === 'Tab') { event.preventDefault(); okBtn.focus(); }
        };

        modal.classList.add('flex-visible');
        modal.classList.remove('hidden');
        modal.focus();
        setTimeout(() => okBtn.focus(), 30);
    });
}
// #412: shared $0-amount gate for the ledger override modal and recurring
// template forms. Returns true if the caller may save. Callers must only
// invoke this for a validated amount that is exactly 0 (and never for
// transfer-type templates, which always require > 0).
export async function confirmZeroAmountAllowed(app, contextLabel) {
    const policy = getZeroAmountPolicy(app);
    if (policy === 'allow') return true;
    if (policy === 'block') {
        await showAlertModal(t('modals.zeroBlocked'));
        return false;
    }
    return showDeleteConfirmModal(t('modals.zeroConfirm', { label: contextLabel || t('modals.thisItem') }), t('common.save'));
}
