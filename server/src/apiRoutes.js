// The routers mounted under /api, in mount order (#906). createApp() mounts
// them, and the OpenAPI document and its drift test walk the same list.
// A factory, not a constant: createNotificationsRouter() builds per-app rate
// limiters and createSummaryRouter() a per-app cache, so each createApp() needs its own.
import accountsRouter from './routes/accounts.js';
import billsRouter from './routes/bills.js';
import expensesRouter from './routes/expenses.js';
import incomesRouter from './routes/incomes.js';
import bonusesRouter from './routes/bonuses.js';
import debtsRouter from './routes/debts.js';
import recurringTemplatesRouter from './routes/recurringTemplates.js';
import emergencyFundsRouter from './routes/emergencyFunds.js';
import sinkingFundsRouter from './routes/sinkingFunds.js';
import reconciliationsRouter from './routes/reconciliations.js';
import planHistoryRouter from './routes/planHistory.js';
import assetsRouter from './routes/assets.js';
import scenariosRouter from './routes/scenarios.js';
import retirementIncomesRouter from './routes/retirementIncomes.js';
import attachmentsRouter from './routes/attachments.js';
import exportZipRouter from './routes/exportZip.js';
import tagsRouter from './routes/tags.js';
import retirementSnapshotsRouter from './routes/retirementSnapshots.js';
import transfersRouter from './routes/transfers.js';
import manualTransactionsRouter from './routes/manualTransactions.js';
import postedTransactionsRouter from './routes/postedTransactions.js';
import balanceHistoryRouter from './routes/balanceHistory.js';
import netWorthSnapshotsRouter from './routes/netWorthSnapshots.js';
import settingsRouter from './routes/settings.js';
import ledgerOverridesRouter from './routes/ledgerOverrides.js';
import ledgerClearedRouter from './routes/ledgerCleared.js';
import planSettingsRouter from './routes/planSettings.js';
import backupsRouter from './routes/backups.js';
import importRouter from './routes/import.js';
import bankImportRouter from './routes/bankImport.js';
import createNotificationsRouter from './routes/notifications.js';
import personsRouter from './routes/persons.js';
import auditLogRouter from './routes/auditLog.js';
import sessionsRouter from './routes/sessions.js';
import apiTokensRouter from './routes/apiTokens.js';
import calendarRouter from './routes/calendar.js';
import createSummaryRouter from './routes/summary.js';

export function createApiMounts() {
    return [
        { path: '/accounts', router: accountsRouter },
        { path: '/bills', router: billsRouter },
        { path: '/expenses', router: expensesRouter },
        { path: '/incomes', router: incomesRouter },
        { path: '/bonuses', router: bonusesRouter },
        { path: '/debts', router: debtsRouter },
        { path: '/recurring-templates', router: recurringTemplatesRouter },
        { path: '/emergency-funds', router: emergencyFundsRouter },
        { path: '/sinking-funds', router: sinkingFundsRouter },
        { path: '/reconciliations', router: reconciliationsRouter },
        { path: '/plan-history', router: planHistoryRouter },
        { path: '/assets', router: assetsRouter },
        { path: '/scenarios', router: scenariosRouter },
        { path: '/retirement-incomes', router: retirementIncomesRouter },
        { path: '/tags', router: tagsRouter },
        { path: '/retirement-snapshots', router: retirementSnapshotsRouter },
        { path: '/transfers', router: transfersRouter },
        { path: '/manual-transactions', router: manualTransactionsRouter },
        { path: '/posted-transactions', router: postedTransactionsRouter },
        { path: '/balance-history', router: balanceHistoryRouter },
        { path: '/net-worth-snapshots', router: netWorthSnapshotsRouter },
        { path: '/settings', router: settingsRouter },
        { path: '/ledger-overrides', router: ledgerOverridesRouter },
        { path: '/ledger-cleared', router: ledgerClearedRouter },
        { path: '/persons', router: personsRouter },
        { path: '/plan-settings', router: planSettingsRouter },
        { path: '/backups', router: backupsRouter },
        { path: '/import', router: importRouter },
        { path: '/bank-import', router: bankImportRouter },
        { path: '/attachments', router: attachmentsRouter },
        { path: '/export', router: exportZipRouter },
        { path: '/notifications', router: createNotificationsRouter() },
        { path: '/audit-log', router: auditLogRouter },
        { path: '/sessions', router: sessionsRouter },
        { path: '/api-tokens', router: apiTokensRouter },
        { path: '/calendar', router: calendarRouter },
        { path: '/summary', router: createSummaryRouter() }
    ];
}
