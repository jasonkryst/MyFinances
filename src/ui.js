﻿﻿// UI helpers, event listeners, theming
import { installAmountChangeListeners } from './amountChangeUi.js';
import { loadPageStyles, lazyFeature, getResolvedModule, loadAppFeatures, loadWhatsNewModule } from './lazyModules.js';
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
const renderAssetsSectionFeature = lazyFeature('renderAssetsSection');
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

// #930: Plan > Strategy | Scenarios. Scenarios loads lazily, on first use.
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
    if (tab === 'scenarios') lazyFeature('renderScenarios')(app);
}

function attachPlanSubTabListeners(app) {
    const section = document.getElementById('strategySection');
    if (!section) return;
    // Static markup: each button is wired once.
    section.querySelectorAll('.plan-subtab-btn').forEach(btn => {
        if (btn.dataset.subtabWired) return;
        btn.dataset.subtabWired = 'true';
        btn.addEventListener('click', () => {
            const subTab = btn.dataset.planSubtab;
            switchPlanSubTab(app, subTab);
            recordView(app, { page: 'strategy', subTab }, 'push');
        });
    });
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

    // Already on its way after boot; this retries a failed download (#881).
    if (pageName !== 'health') loadPageStyles().catch(err => console.error(err));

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
        renderAssetsSectionFeature(app); // #936: the Property section (lazy)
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
        attachPlanSubTabListeners(app);
        // The requested sub-tab, else Strategy on each visit; an in-place
        // refresh redraws Scenarios when it is showing.
        if (subTab || resetToDefaults) switchPlanSubTab(app, subTab || 'strategy');
        else if (app.planSubTab === 'scenarios') lazyFeature('renderScenarios')(app);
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
        // #939: the requested sub-tab, else Templates on each visit
        if (subTab || resetToDefaults) app.recurringSubTab = subTab || 'templates';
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
    loadWhatsNewModule().then(
        (mod) => { body.innerHTML = mod.buildWhatsNewHtml(); },
        (err) => {
            console.error("Failed to load What's New", err);
            renderLazyLoadError('whatsNewModalBody', "What's New");
        }
    );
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
