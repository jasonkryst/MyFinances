// JSON/CSV export and import.

import { APP_VERSION, normalizeText, sanitizeFiniteNumber, discardBody } from './utils.js';
import { t, plural } from './i18n.js';
import { getCsrfCookie, loadFromPostgres } from './storage.js';
import { requestLogin } from './loginGate.js';
import { getFilteredSortedLedgerTransactions } from './ledgerTransactions.js';
import { sanitizeParsedState } from './sanitizers.js';
import { transactionCategories } from './manualSplits.js';
import { replaceForPostgres, mergeForPostgres, importZipForPostgres } from './postgresImport.js';
import { PLAN_HISTORY_CAP } from './strategyPlanCalculation.js';
import { seedMissingBalanceHistory } from './balanceHistory.js';

const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
// #934: the server's own cap (ATTACHMENTS_IMPORT_MAX_MB) can be lower; it answers FILE_TOO_LARGE then.
const MAX_ZIP_IMPORT_BYTES = 1100 * 1024 * 1024;
const ZIP_TYPES = ['application/zip', 'application/x-zip-compressed', 'application/x-zip'];
const ZIP_ERROR_CODES = ['ZIP_INVALID', 'QUOTA_EXCEEDED', 'FILE_TOO_LARGE'];

/** Whether the chosen file is a backup zip rather than a JSON backup. */
export function isZipBackup(file) {
    return !!file && (ZIP_TYPES.includes(file.type) || /\.zip$/i.test(file.name || ''));
}

function downloadBlob(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // Firefox starts the download after click() returns: revoking at once can cancel it.
    // Under Node (the unit tests) the pending revoke must not keep the process alive;
    // in a browser setTimeout returns a number and this is a no-op.
    const timer = setTimeout(() => URL.revokeObjectURL(url), 60000);
    if (typeof timer?.unref === 'function') timer.unref();
}

function setExportStatus(text) {
    const el = document.getElementById('exportStatus');
    if (el) el.textContent = text;
}

// #934: the same backup with the attached files, as a zip the server streams.
async function exportZip(app, payload) {
    setExportStatus(t('attach.exporting'));
    const send = () => fetch('/api/export/zip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': getCsrfCookie() },
        body: JSON.stringify({ data: payload })
    });
    try {
        let res = await send();
        if (res.status === 401) {
            await discardBody(res);
            await requestLogin(app);
            res = await send();
        }
        if (!res.ok) {
            await discardBody(res);
            setExportStatus(t('attach.exportFailed'));
            return;
        }
        const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1]
            || `myfinances-backup-${new Date().toISOString().split('T')[0]}.zip`;
        downloadBlob(await res.blob(), name);
        setExportStatus('');
    } catch {
        setExportStatus(t('attach.exportFailed'));
    }
}

// #934: a backup zip is read by the server, not here. `onZipResult(kind, message, warnings)`
// shows the outcome on the Backup page.
async function importZip(app, file, { requestImportMode, onZipResult }) {
    const report = (kind, message, warnings = []) => { if (typeof onZipResult === 'function') onZipResult(kind, message, warnings); };
    if (file.size > MAX_ZIP_IMPORT_BYTES) {
        report('error', t('attach.zipError.FILE_TOO_LARGE'));
        return;
    }
    const shouldReplace = typeof requestImportMode === 'function' ? await requestImportMode([file.name || 'backup.zip']) : true;
    let result;
    try {
        result = await importZipForPostgres(app, file, shouldReplace ? 'replace' : 'merge');
    } catch (err) {
        // A 4xx is a refusal: the server rolls back or never starts, so nothing changed.
        // Anything else (a 5xx, a dropped connection) may come after the data committed:
        // show what is there now and say so.
        if (err?.status >= 400 && err.status < 500) {
            report('error', ZIP_ERROR_CODES.includes(err.code) ? t(`attach.zipError.${err.code}`) : t('attach.zipError.generic'));
            return;
        }
        try {
            await loadFromPostgres(app);
            app.updateUI();
            app.refreshCurrentPageData();
        } catch { /* the message below already says to check */ }
        report('error', t('attach.zipError.unfinished'));
        return;
    }
    await seedMissingBalanceHistory(app);
    app.updateUI();
    app.refreshCurrentPageData();
    let message = plural('attach.zipImported', Math.max(0, Number(result?.attachments?.imported) || 0));
    // A merge skips records it already has (#567), as the JSON merge reports.
    const skipped = Object.entries(result?.skipped && typeof result.skipped === 'object' ? result.skipped : {})
        .filter(([, count]) => Number.isInteger(count) && count > 0);
    if (skipped.length > 0) {
        const list = skipped.map(([field, count]) => t('import.mergeSkippedItem', { label: t(`import.skippedType.${field}`), count })).join(', ');
        message = `${message} ${t('import.mergeSkipped', { list })}`;
    }
    report('success', message, Array.isArray(result?.warnings) ? result.warnings : []);
}


// Export a full app backup as JSON.
export function exportAllJSON(app) {
    const payload = backupPayload(app);
    if (document.getElementById('exportIncludeAttachments')?.checked) return exportZip(app, payload);
    downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
        `debt-tracker-backup-${new Date().toISOString().split('T')[0]}.json`);
    return undefined;
}

function backupPayload(app) {
    const normalisedDebts = app.debts.map(d => ({
        ...d,
        accountBalance: d.accountBalance ?? 0,
        originalBalance: d.originalBalance ?? d.accountBalance ?? 0
    }));

    const payload = {
        version: APP_VERSION,
        exportedAt: new Date().toISOString(),
        monthEndDueDates: true, // #876: no due date in this file slips past its month
        accounts: app.accounts || [],
        persons: app.persons || [],
        debts: normalisedDebts,
        incomes: app.incomes || [],
        bonuses: app.bonuses || [],
        bills: app.bills || [],
        expenses: app.expenses || [],
        ledgerAmountOverrides: app.ledgerAmountOverrides || {},
        ledgerClearedTransactions: app.ledgerClearedTransactions || {},
        recurringTemplates: app.recurringTemplates || [],
        emergencyFunds: app.emergencyFunds || [],
        sinkingFunds: app.sinkingFunds || [],
        reconciliations: app.reconciliations || [],
        planHistory: app.planHistory || [],
        retirementSnapshots: app.retirementSnapshots || [],
        transfers: app.transfers || [],
        manualTransactions: app.manualTransactions || [],
        postedTransactions: app.postedTransactions || [],
        balanceHistory: app.balanceHistory || [],
        assets: app.assets || [],
        scenarios: app.scenarios || [],
        retirementIncomes: app.retirementIncomes || [],
        retirementTargetDate: app.retirementTargetDate || null,
        homePurchasePlan: app.homePurchasePlan || null,
        budgetCategories: app.budgetCategories || {},
        settings: app.settings || [],
        monthlySnapshots: app.monthlySnapshots || [],
        netWorthMilestonesAwarded: app.netWorthMilestonesAwarded || [],
        perMonthStimulus: app.perMonthStimulus || [],
        stimulusStartMonth: app._stimulusStartMonth || null,
        committedPlan: app.committedPlan || null,
        strategy: {
            monthlyPayment: parseFloat(document.getElementById('monthlyPayment')?.value) || null,
            paymentStrategy: document.getElementById('paymentStrategy')?.value || null
        },
        ledgerSettings: {
            accountFilter: app._ledgerAccountFilter || 'all',
            dateRange: app._ledgerDateRange || 'around7',
            sortKey: app._ledgerSortKey || 'date',
            sortDir: app._ledgerSortDir || 'desc',
            clearedFilter: app._ledgerClearedFilter || 'all',
            categoryFilter: app._ledgerCategoryFilter || 'all',
            tagFilter: app._ledgerTagFilter || 'all',
            pageSize: app._ledgerPageSize || 25
        },
        forecastSettings: {
            rangeMonths: app._forecastRangeMonths || 1,
            accountId: app._forecastAccountId || 'total',
            notableThresholdPct: app._forecastNotableThresholdPct || 130
        }
    };

    return payload;
}

// Quote a CSV field per RFC 4180, doubling any embedded quotes.
export function csvField(value) {
    return `"${String(value).replace(/"/g, '""')}"`;
}

// Export the current payment plan to a downloadable CSV file.
export function exportToCSV(app, options = {}) {
    const { onMissingPlan } = options;
    if (!app.lastPaymentPlan) {
        if (typeof onMissingPlan === 'function') {
            onMissingPlan();
        }
        return;
    }

    const debtNames = [];
    const debtNameSet = new Set();
    for (const monthData of app.lastPaymentPlan) {
        for (const payment of monthData.payments) {
            if (!debtNameSet.has(payment.debtName)) {
                debtNames.push(payment.debtName);
                debtNameSet.add(payment.debtName);
            }
        }
    }

    let csv = 'Month,' + debtNames.map(csvField).join(',') + ',Stimulus Applied,Total Paid\n';

    for (const monthData of app.lastPaymentPlan) {
        const monthName = DebtCalculator.getMonthName(monthData.month - 1);

        const monthPaymentMap = {};
        for (const payment of monthData.payments) {
            monthPaymentMap[payment.debtName] = payment.payment;
        }

        let monthStimulusTotal = 0;
        if (monthData.stimulusApplied) {
            for (const debtName of debtNames) {
                monthStimulusTotal += monthData.stimulusApplied[debtName] || 0;
            }
        }

        csv += `"${monthName}"`;
        for (const debtName of debtNames) {
            const payment = monthPaymentMap[debtName] || 0;
            csv += `,"${payment > 0 ? payment.toFixed(2) : ''}"`;
        }
        csv += `,"${monthStimulusTotal > 0 ? monthStimulusTotal.toFixed(2) : ''}"`;
        const monthTotal = monthData.payments.reduce((sum, payment) => sum + (payment.payment || 0), 0);
        csv += `,"${monthTotal.toFixed(2)}"`;
        csv += '\n';
    }

    csv += '\n\nDebt Summary\n';
    csv += 'Debt Name,Total Amount Paid,Principal Paid,Interest Paid,Estimated Payoff Date\n';

    const debtOrderMap = {};
    const debtSummaryMap = {};
    let orderIndex = 0;

    const originalDebts = {};
    for (const debt of app.debts) {
        originalDebts[debt.name] = debt;
    }

    for (const monthData of app.lastPaymentPlan) {
        for (const payment of monthData.payments) {
            if (!debtSummaryMap[payment.debtName]) {
                debtOrderMap[payment.debtName] = orderIndex++;
                const orig = originalDebts[payment.debtName] || {};
                debtSummaryMap[payment.debtName] = {
                    totalPaid: 0,
                    principalPaid: 0,
                    interestPaid: 0,
                    isFixedAmount: orig.debtType === 'fixedAmount',
                    payoffDate: null,
                    lastPaymentDate: null
                };
            }

            debtSummaryMap[payment.debtName].totalPaid += payment.payment;
            debtSummaryMap[payment.debtName].principalPaid += payment.principal;
            debtSummaryMap[payment.debtName].interestPaid += payment.interest;

            if (debtSummaryMap[payment.debtName].isFixedAmount) {
                debtSummaryMap[payment.debtName].lastPaymentDate = DebtCalculator.formatDate(monthData.date);
            }

            if (payment.paidOff) {
                debtSummaryMap[payment.debtName].payoffDate = DebtCalculator.formatDate(monthData.date);
            }
        }
    }

    const sortedDebts = Object.entries(debtSummaryMap).sort((left, right) => debtOrderMap[left[0]] - debtOrderMap[right[0]]);

    for (const [debtName, summary] of sortedDebts) {
        const payoffDate = summary.isFixedAmount ? (summary.lastPaymentDate || '') : (summary.payoffDate || '');
        csv += `${csvField(debtName)},"${summary.totalPaid.toFixed(2)}","${summary.principalPaid.toFixed(2)}","${summary.interestPaid.toFixed(2)}","${payoffDate}"\n`;
    }

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `debt-plan-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
}

// Export the detailed payment schedule (by debt per month) to CSV.
// Columns: Month, Debt Name, Payment, Principal, Interest, Remaining Balance
export function exportPaymentScheduleCSV(app) {
    if (!app.lastPaymentPlan || app.lastPaymentPlan.length === 0) {
        return;
    }

    const rows = [];
    rows.push(['Month', 'Debt Name', 'Payment', 'Principal', 'Interest', 'Remaining Balance']);

    // Keep a running balance map for each debt
    const debtBalances = {};
    for (const debt of app.debts) {
        debtBalances[debt.name] = debt.accountBalance || 0;
    }

    for (const monthData of app.lastPaymentPlan) {
        const monthName = DebtCalculator.getMonthName(monthData.month - 1);

        for (const payment of monthData.payments) {
            const remainingBalance = debtBalances[payment.debtName] || 0;
            rows.push([
                monthName,
                payment.debtName,
                payment.payment.toFixed(2),
                payment.principal.toFixed(2),
                payment.interest.toFixed(2),
                remainingBalance.toFixed(2)
            ]);
            // Update the running balance
            debtBalances[payment.debtName] = Math.max(0, remainingBalance - payment.principal);
        }
    }

    // Build CSV
    let csv = rows.map(row => row.map(csvField).join(',')).join('\n') + '\n';

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `payment-schedule-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
}

const LEDGER_EXPORT_COLUMN_LABELS = {
    date: 'Date',
    account: 'Account',
    name: 'Transaction',
    amount: 'Amount',
    category: 'Category',
    tags: 'Tags', // #932
    balance: 'Running Balance',
    type: 'Type',
    cleared: 'Cleared',
    clearedAt: 'Cleared At'
};
export const LEDGER_EXPORT_COLUMN_KEYS = Object.keys(LEDGER_EXPORT_COLUMN_LABELS);

function ledgerExportCellValue(tx, key) {
    switch (key) {
        case 'date': return tx.date ? new Date(tx.date).toISOString().slice(0, 10) : '';
        case 'account': return tx.account || '';
        case 'name': return tx.name || '';
        case 'amount': return Number(tx.amount || 0).toFixed(2);
        // #688: one row per transaction; a split transaction lists its categories joined with "; ".
        case 'category': return transactionCategories(tx, '').join('; ');
        case 'tags': return (tx.tags || []).join('; ');
        case 'balance': return Number(tx.balance || 0).toFixed(2);
        case 'type': return tx.type || '';
        case 'cleared': return tx.cleared ? 'Yes' : 'No';
        case 'clearedAt': return tx.clearedAt || '';
        default: return '';
    }
}

// Export the currently filtered/sorted Ledger view to CSV with user-selected columns.
export function exportLedgerToCSV(app, columns) {
    const selectedColumns = (Array.isArray(columns) ? columns : []).filter(c => LEDGER_EXPORT_COLUMN_KEYS.includes(c));
    if (selectedColumns.length === 0) return;

    const transactions = getFilteredSortedLedgerTransactions(app);

    let csv = selectedColumns.map(c => csvField(LEDGER_EXPORT_COLUMN_LABELS[c])).join(',') + '\n';
    for (const tx of transactions) {
        csv += selectedColumns.map(c => csvField(ledgerExportCellValue(tx, c))).join(',') + '\n';
    }

    const blob = new Blob([csv], { type: 'text/csv' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ledger-export-${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);
}

// Export every currently-visible Chart.js canvas as a PNG download (#271).
// "Visible" = offsetParent !== null, i.e. not inside a display:none
// page-section/tab-panel - a raw canvas.toDataURL() works regardless of
// which module drew it, so no Chart instance registry is needed. Downloads
// are triggered sequentially with a short stagger (not bundled into a ZIP)
// to stay dependency-free, matching the rest of this file; this feature was
// previously shipped as a per-chart overlay button and rolled back same-day
// for cluttering the chart views (see ROADMAP.md), so this entry point lives
// only in the Backup & Restore modal - no chart page markup changes at all.
export function exportChartsAsPng(app) {
    const canvases = Array.from(document.querySelectorAll('canvas'))
        .filter(c => c.id && c.offsetParent !== null);
    if (canvases.length === 0) return 0;

    const dateSuffix = new Date().toISOString().split('T')[0];
    canvases.forEach((canvas, index) => {
        setTimeout(() => {
            const a = document.createElement('a');
            a.href = canvas.toDataURL('image/png');
            a.download = `${_chartCanvasIdToSlug(canvas.id)}-${dateSuffix}.png`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
        }, index * 150);
    });
    return canvases.length;
}

function _chartCanvasIdToSlug(id) {
    return id.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
}

// Import a full backup JSON file.
export function importAllJSON(app, file, options = {}) {
    const {
        onInvalidJSON,
        onNoData,
        requestImportMode,
        onMergeDuplicates,
        onImported,
        onReadError,
        onTooLarge,
        onImportError
    } = options;

    if (isZipBackup(file)) return importZip(app, file, options);

    if (file?.size > MAX_IMPORT_BYTES) {
        if (typeof onTooLarge === 'function') {
            onTooLarge(MAX_IMPORT_BYTES);
        }
        return;
    }

    const reader = new FileReader();
    reader.onload = async (e) => {
        let parsed;
        try {
            parsed = JSON.parse(e.target.result);
        } catch (err) {
            // Modern V8 (Chromium/Node) JSON.parse errors already include a
            // position, and often a line/column, e.g. "Unexpected token u in
            // JSON at position 4" or "... at position 1 (line 1 column 2)" —
            // pass it straight through rather than re-deriving line/col.
            if (typeof onInvalidJSON === 'function') {
                onInvalidJSON(err?.message || 'The file is not valid JSON.');
            }
            return;
        }

        const payload = Array.isArray(parsed) ? { debts: parsed } : parsed;
        const warnings = [];
        const clean = sanitizeParsedState(payload, warnings);
        // Cap a pathologically large import file at the same limit new plan
        // submissions are trimmed to (issue #162) -- merge mode may still push
        // the combined total slightly over this until the next Calculate run.
        if (clean.planHistory.length > PLAN_HISTORY_CAP) {
            const droppedCount = clean.planHistory.length - PLAN_HISTORY_CAP;
            warnings.push({
                recordType: 'Plan History', recordName: `${droppedCount} oldest entr${droppedCount === 1 ? 'y' : 'ies'}`,
                kind: 'rejected', reason: `File exceeded the ${PLAN_HISTORY_CAP}-entry plan history cap — oldest entries were dropped.`
            });
            clean.planHistory = clean.planHistory.slice(-PLAN_HISTORY_CAP);
        }
        const incomingDebts = clean.debts;
        const incomingAccounts = clean.accounts;
        const incomingIncomes = clean.incomes;
        const incomingBonuses = clean.bonuses;
        const incomingBills = clean.bills;
        const incomingExpenses = clean.expenses;
        const incomingRecurringTemplates = clean.recurringTemplates;
        const incomingEmergencyFunds = clean.emergencyFunds;
        const incomingSinkingFunds = clean.sinkingFunds;
        const incomingReconciliations = clean.reconciliations;
        const incomingPlanHistory = clean.planHistory;
        const incomingRetirementSnapshots = clean.retirementSnapshots;
        const incomingTransfers = clean.transfers || [];
        const incomingManualTransactions = clean.manualTransactions || [];
        const incomingPostedTransactions = clean.postedTransactions || [];
        const incomingRetirementTargetDate = clean.retirementTargetDate;
        const incomingHomePurchasePlan = clean.homePurchasePlan;
        const incomingMonthlySnapshots = clean.monthlySnapshots;
        const incomingNetWorthMilestones = clean.netWorthMilestonesAwarded;
        const incomingStrategy = payload?.strategy || null;

        const validDebts = incomingDebts.filter(d => d && d.name);
        let mergeDuplicatesReported = false;

        const hasData = incomingAccounts.length > 0 || validDebts.length > 0
            || incomingIncomes.length > 0 || incomingBonuses.length > 0
            || incomingBills.length > 0 || incomingExpenses.length > 0
            || incomingRecurringTemplates.length > 0 || incomingEmergencyFunds.length > 0
            || incomingSinkingFunds.length > 0 || incomingReconciliations.length > 0
            || incomingPlanHistory.length > 0
            || incomingMonthlySnapshots.length > 0 || incomingNetWorthMilestones.length > 0
            || incomingRetirementSnapshots.length > 0 || incomingTransfers.length > 0 || incomingManualTransactions.length > 0 || incomingPostedTransactions.length > 0 || !!incomingRetirementTargetDate || !!incomingHomePurchasePlan || !!clean.committedPlan
            || !!incomingStrategy?.monthlyPayment || !!incomingStrategy?.paymentStrategy;
        if (!hasData) {
            if (typeof onNoData === 'function') onNoData();
            return;
        }

        const parts = [];
        if (incomingAccounts.length) parts.push(`${incomingAccounts.length} account(s)`);
        if (validDebts.length) parts.push(`${validDebts.length} debt(s)`);
        if (incomingIncomes.length) parts.push(`${incomingIncomes.length} income source(s)`);
        if (incomingBills.length) parts.push(`${incomingBills.length} bill(s)`);
        if (incomingExpenses.length) parts.push(`${incomingExpenses.length} expense budget(s)`);
        if (incomingRecurringTemplates.length) parts.push(`${incomingRecurringTemplates.length} recurring item(s)`);
        if (incomingRetirementSnapshots.length) parts.push(`${incomingRetirementSnapshots.length} retirement snapshot(s)`);
        if (incomingTransfers.length) parts.push(`${incomingTransfers.length} transfer(s)`);
        if (incomingManualTransactions.length) parts.push(`${incomingManualTransactions.length} transaction(s)`);
        if (incomingPostedTransactions.length) parts.push(`${incomingPostedTransactions.length} posted transaction(s)`);
        if (incomingStrategy?.monthlyPayment || incomingStrategy?.paymentStrategy) parts.push('strategy settings');

        const shouldReplace = typeof requestImportMode === 'function'
            ? await requestImportMode(parts)
            : true;

        let mergeSkipped = null;
        try {
            if (shouldReplace) {
                await replaceForPostgres(app, clean, incomingStrategy, warnings);
            } else {
                // The merge reports what it skipped as duplicates, per collection (#567).
                mergeSkipped = (await mergeForPostgres(app, clean, incomingStrategy, warnings)).skipped;
            }
        } catch {
            if (typeof onImportError === 'function') onImportError();
            return;
        }
        if (incomingStrategy) {
            const mpEl = document.getElementById('monthlyPayment');
            const psEl = document.getElementById('paymentStrategy');
            const payment = sanitizeFiniteNumber(incomingStrategy.monthlyPayment, null, { min: 0 });
            const strategy = normalizeText(incomingStrategy.paymentStrategy, 30);
            if (mpEl && payment !== null) mpEl.value = payment;
            if (psEl && strategy) psEl.value = strategy;
        }
        await seedMissingBalanceHistory(app);
        app.updateUI();
        app.refreshCurrentPageData();
        if (mergeSkipped && Object.keys(mergeSkipped).length > 0 && typeof onMergeDuplicates === 'function') {
            onMergeDuplicates(mergeSkipped, warnings);
            mergeDuplicatesReported = true;
        }
        if (!mergeDuplicatesReported && typeof onImported === 'function') {
            onImported(parts, warnings);
        }
    };

    reader.onerror = () => {
        if (typeof onReadError === 'function') {
            onReadError();
        }
    };
    reader.readAsText(file);
}
