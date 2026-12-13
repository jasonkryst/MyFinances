// Daily 401(k) loan balance sync (#851). A 401(k) loan is repaid by a fixed
// payroll deduction on each payday of its income, so its balance on any day is
// known from its schedule. Without this job the stored balance stayed at the
// figure entered when the loan was added: the card, the payoff plan, the Debts
// total and DTI all fell behind as paydays passed.
//
// Once a day, for every user with an owed, unarchived loan, each payday since
// the loan's balanceAsOf takes its deduction from the stored balance (the same
// pure code the browser runs: getLoanSyncUpdate in src/recurringOccurrences.js),
// so an extra payment the user entered carries forward. The new balance is
// dated the last of those paydays (balanceAsOf, updatedAt) with a balance
// history entry for it, and paidOffOn is set when it reaches 0. A legacy loan
// with no balanceAsOf follows its original schedule and is only ever lowered.
//
// Every write goes through the debts and balance-history routes' own
// patchRecord/insertRecord (sanitizer, validity, ownership, audit row, row
// version bump), so the change shows in Change history and an open tab sees a
// newer row version. The debt PATCH carries the row version just read, so an
// edit the user makes at the same moment wins and the loan is retried the next
// day. Idempotent: a loan already at its schedule balance is left alone. Never
// started from createApp(); JOBS_ENABLED=false turns it off with the others.

import { pool, query } from '../db.js';
import { getLoanSyncUpdate } from '../../../src/recurringOccurrences.js';
import { buildHistoryEntry, upsertHistoryEntry } from '../../../src/balanceHistoryCore.js';
import debtsRouter from '../routes/debts.js';
import incomesRouter from '../routes/incomes.js';
import balanceHistoryRouter from '../routes/balanceHistory.js';
import { serializeQueries } from '../importStore.js';
import { dayPeriodKey } from './periods.js';

const debts = debtsRouter.crudConfig;
const incomes = incomesRouter.crudConfig;
const history = balanceHistoryRouter.crudConfig;

// The server's local calendar day, the same clock the period key uses.
const localISO = dayPeriodKey;

// The one debt's balance history, in the API's shape.
async function historyForDebt(db, userId, debtId) {
    const { rows } = await db.query(
        `SELECT id, debt_id AS "debtId", account_id AS "accountId", date, balance, minimum_payment AS "minimumPayment"
           FROM balance_history WHERE user_id = $1 AND debt_id = $2 ORDER BY date, id`,
        [userId, debtId]
    );
    return rows;
}

// Records `debt`'s balance on `date` the way the app's Update Balance does
// (upsertHistoryEntry: same-day entry updated, an unchanged one skipped).
async function recordHistory(db, userId, debt, date) {
    const entry = buildHistoryEntry({ kind: 'debt', id: debt.id }, debt, date);
    const result = upsertHistoryEntry(await historyForDebt(db, userId, debt.id), entry, null);
    if (result.action === 'insert') {
        const { error } = await history.insertRecord(userId, entry, db);
        if (error) throw new Error(`balance history: ${error}`);
    } else if (result.action === 'update') {
        const r = await history.patchRecord(userId, result.target.id,
            { balance: result.target.balance, minimumPayment: result.target.minimumPayment }, { db });
        if (r.error || r.notFound) throw new Error(`balance history: ${r.error || 'entry not found'}`);
    }
}

// Syncs one user's loans in one transaction (the user row is locked first, so
// this and an import run one after the other). Resolves to
// { updated, conflicts, failed }; a loan that fails is rolled back to its
// savepoint without stopping the others (the run is then retried).
export async function syncLoansForUser(userId, now = new Date(), log = console) {
    const today = localISO(now);
    const client = await pool.connect();
    let rollbackFailed = false;
    try {
        await client.query('BEGIN');
        await client.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
        const db = serializeQueries(client);
        const [debtRows, incomeRows] = await Promise.all([debts.listForUser(userId, db), incomes.listForUser(userId, db)]);
        const counts = { updated: 0, conflicts: 0, failed: 0 };
        for (const debt of debtRows) {
            const change = getLoanSyncUpdate(debt, incomeRows, today);
            if (!change) continue;
            await db.query('SAVEPOINT loan_sync');
            try {
                const body = { accountBalance: change.accountBalance, paidOffOn: change.paidOffOn, balanceAsOf: change.balanceAsOf, updatedAt: change.balanceAsOf };
                // A legacy loan with no amount borrowed keeps its progress baseline.
                if (!(Number(debt.originalBalance) > 0)) body.originalBalance = debt.accountBalance;
                const r = await debts.patchRecord(userId, debt.id, body, { expectedVersion: debt.rowVersion, db });
                if (r.conflict || r.notFound) {
                    await db.query('ROLLBACK TO SAVEPOINT loan_sync');
                    counts.conflicts++;
                    continue;
                }
                if (r.error) throw new Error(r.error);
                await recordHistory(db, userId, r.row, change.balanceAsOf);
                await db.query('RELEASE SAVEPOINT loan_sync');
                counts.updated++;
            } catch (err) {
                await db.query('ROLLBACK TO SAVEPOINT loan_sync');
                counts.failed++;
                log.error(`[jobs] 401(k) loan sync failed for debt ${debt.id} of user ${userId}:`, err);
            }
        }
        await client.query('COMMIT');
        return counts;
    } catch (err) {
        try {
            await client.query('ROLLBACK');
        } catch (rollbackErr) {
            rollbackFailed = true;
            log.error('[jobs] 401(k) loan sync rollback failed:', rollbackErr);
        }
        throw err;
    } finally {
        client.release(rollbackFailed);
    }
}

export const retirementLoanSyncJob = {
    name: 'retirement-loan-sync',
    periodKey: dayPeriodKey,
    async run({ now = new Date(), log = console } = {}) {
        // Only users with a loan still owed: the job's cost follows the loans,
        // not the user count.
        const { rows } = await query(
            `SELECT DISTINCT user_id FROM debts
              WHERE debt_type = 'retirementLoan' AND account_balance > 0 AND archived IS NOT TRUE
              ORDER BY user_id`
        );
        const counts = { users: 0, updated: 0, conflicts: 0, failed: 0 };
        const errors = [];
        // One user's (or loan's) failure must not stop the others; the period is
        // then marked failed and retried, which skips every loan already in step.
        for (const { user_id: id } of rows) {
            try {
                const r = await syncLoansForUser(id, now, log);
                counts.users++;
                counts.updated += r.updated;
                counts.conflicts += r.conflicts;
                counts.failed += r.failed;
                if (r.failed) errors.push(`user ${id}: ${r.failed} loan(s) failed`);
            } catch (err) {
                errors.push(`user ${id}: ${err?.message || err}`);
                log.error(`[jobs] retirement-loan-sync failed for user ${id}:`, err);
            }
        }
        if (errors.length) throw new Error(`retirement-loan-sync failed for ${errors.length} user(s): ${errors.join('; ')}`);
        return counts;
    },
};
