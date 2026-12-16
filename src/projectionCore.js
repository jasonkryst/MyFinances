// Ledger projection core (#579): builds every account's projected
// transactions for a window of months, and the per-month list and balance
// derived from it. Pure and DOM-free, so the browser and the server (the
// monthly net-worth snapshot job) run exactly the same code.
// ledgerTransactions.js and accounts.js re-export these, so existing imports
// keep working. Every import here must stay import-safe in Node: no ui.js,
// postgresSync.js, settings.js or other DOM/network module.

import { getIncomePaydaysInMonth, dateToISO, computeNetIncomeAmount, isRecurringInflow, getBonusDatesInMonth } from './utils.js';
import { t } from './i18n.js';
import { getDebtDueDateInMonth } from './weekendRule.js';
import { buildPayoffSchedule, plannedDebtPayment } from './debtPayoffSchedule.js';
import { getRecurringOccurrencesInMonth, getLoanDeductionsInMonth } from './recurringOccurrences.js';
import { getAmountOn } from './amountSchedule.js';
import { getEffectiveMonthlyAllocation, isAfterTargetMonth } from './sinkingFundSchedule.js';
import { getOverrideAmount, getEffectiveAmount, isCleared, getClearedAt, getPostedDate } from './ledgerStateCore.js';
import { getCachedProjection } from './projectionCache.js';
import { getPostedIndex, postedRowToTx } from './postedTransactions.js';
import { getEffectiveDateISO } from './ledgerEffectiveDate.js';
import { LEDGER_SLIP_LATE_ITEMS } from './settingsSchema.js';

// The late-item slip setting is read inline from app.settings: this module
// must not import settings.js (settingsSchema.js is pure and import-free).
function isSlipEnabled(app) {
    const entry = (Array.isArray(app.settings) ? app.settings : []).find(s => s && s.key === LEDGER_SLIP_LATE_ITEMS);
    return entry ? entry.value === true : false;
}

// Rows on the same effective date: a posted row (really happened that day)
// goes before the rest; otherwise keep generation order (sort is stable).
// `date` is a Date (projection rows) or an ISO string (ledger output rows).
function compareEffective(a, b) {
    const ms = d => (d instanceof Date ? d.getTime() : Date.parse(d));
    const diff = ms(a.date) - ms(b.date);
    if (diff !== 0) return diff;
    return (b.posted ? 1 : 0) - (a.posted ? 1 : 0);
}

// Move each row to its effective date (posted date, or today when slipped).
// transactionId was built from the scheduled date and stays on it; month
// membership and interest were already settled by generation pass.
function applyEffectiveDates(app, accountMap, now) {
    const slipEnabled = isSlipEnabled(app);
    const today = dateToISO(now || new Date());
    for (const acctId in accountMap) {
        for (const tx of accountMap[acctId].txs) {
            tx.scheduledDate = tx.date;
            const cleared = tx.transactionId ? isCleared(app, tx.transactionId) : false;
            const scheduledISO = dateToISO(tx.date);
            const eff = getEffectiveDateISO({
                scheduledISO,
                type: tx.type,
                cleared,
                postedDate: cleared ? getPostedDate(app, tx.transactionId) : null,
                slipEnabled,
                todayISO: today
            });
            tx.slipped = eff.slipped;
            tx.posted = eff.posted;
            if (eff.iso !== scheduledISO) tx.date = new Date(`${eff.iso}T00:00:00`);
        }
    }
}

export function makeLedgerTransactionId(tx) {
    const dateKey = dateToISO(new Date(tx.date));
    const account = String(tx.accountId ?? '');
    const type = String(tx.type ?? 'other');
    const source = String(tx.sourceId ?? 'none');
    return `${type}|${source}|${account}|${dateKey}`;
}

// Sentinel key for transactions that have no account linked.
// These appear in report-wide queries (accountId = null) but are excluded
// from the per-account ledger view and per-account balance calculations.
export const UNLINKED_KEY = '__unlinked__';

// Number of real (uncached) projection builds since load. Read by tests to
// prove a render builds once instead of once per account (#518).
let projectionBuildCount = 0;
export function getProjectionBuildCount() {
    return projectionBuildCount;
}

// Inside a withProjectionCache() scope (projectionCache.js) the same window is
// built once and shared; callers must treat the returned map as read-only.
// `now` (optional) is the instant "today" means for the slip and the posted/late
// flags; a job that already has its own clock passes it (the cache key then
// includes that day). Default: the real current date.
export function buildProjectedAccountTransactions(app, startYear, startMonth, monthsToProject = 12, now = null) {
    const nowKey = now ? `|${dateToISO(now)}` : '';
    return getCachedProjection(app, `${startYear}|${startMonth}|${monthsToProject}${nowKey}`,
        () => buildProjectionUncached(app, startYear, startMonth, monthsToProject, now));
}

function createProjectionState(app, startYear, startMonth) {
    const accountMap = {};
    for (const acct of app.accounts || []) {
        accountMap[acct.id] = { ...acct, txs: [] };
    }
    accountMap[UNLINKED_KEY] = { id: UNLINKED_KEY, name: null, txs: [] };

    // Running balances used to compute monthly interest deposits (#30).
    // Seeded from startingBalance and carried across the projected window so
    // interest compounds month over month.
    const interestBalances = {};
    for (const acct of app.accounts || []) {
        interestBalances[acct.id] = Number(acct.startingBalance) || 0;
    }

    // Posted rows (#811): an occurrence that already happened is emitted from
    // its row, so a template edit cannot change it. `postedByMonth` is built
    // once per build; `consumed` holds the ids already emitted.
    const postedIndex = getPostedIndex(app);
    const postedByMonth = new Map();
    for (const row of postedIndex.byKey.values()) {
        const month = String(row.occurrenceDate).slice(0, 7);
        if (!postedByMonth.has(month)) postedByMonth.set(month, []);
        postedByMonth.get(month).push(row);
    }
    const consumed = new Set();
    // A bill due on the 31st is generated in February but dated Mar 3, so its
    // row is filed under March. A window that starts in March never runs
    // February's pass, and the row would be mistaken for an orphan that replaces
    // the real March 31 bill. When the first month holds rows, one lead pass
    // over the month before generates occurrences only to mark the rows it
    // owns as consumed; it adds nothing to the output (so, as without posted
    // rows, that month's overflow is not part of this window).
    let leadPass = false;
    const monthKeyOf = (y, m) => `${y}-${String(m + 1).padStart(2, '0')}`;
    const needsLeadPass = postedByMonth.has(monthKeyOf(startYear + Math.floor(startMonth / 12), startMonth % 12));
    function emitPosted(row) {
        if (consumed.has(row.id) || !accountMap[row.accountId]) return;
        consumed.add(row.id);
        accountMap[row.accountId].txs.push(postedRowToTx(row));
    }

    function addTx({ accountId, date, name, amount, type, sourceId, category, isTransferLeg, counterpartAccountId, splits, onlyIfEdited }) {
        const key = accountId && accountMap[accountId] ? accountId : UNLINKED_KEY;
        const txDate = new Date(date);
        const tx = {
            date: txDate,
            name,
            originalAmount: Number(amount),
            type,
            sourceId,
            category
        };
        if (Array.isArray(splits) && splits.length > 0) tx.splits = splits; // #688
        if (isTransferLeg) tx.isTransferLeg = true;
        if (counterpartAccountId !== undefined && counterpartAccountId !== null) tx.counterpartAccountId = counterpartAccountId;
        tx.transactionId = makeLedgerTransactionId({
            accountId: key,
            date: txDate,
            type,
            sourceId
        });
        const postedRow = postedIndex.byKey.get(tx.transactionId);
        if (postedRow) {
            // The lead pass only learns which rows an earlier month already owns.
            if (leadPass) consumed.add(postedRow.id);
            else emitPosted(postedRow);
            return;
        }
        if (leadPass) return;
        if (onlyIfEdited && getOverrideAmount(app, tx.transactionId) === null) return;
        accountMap[key].txs.push(tx);
    }

    // The posted rows of this month whose occurrence the template no longer
    // generates (its day, weekend rule or account changed, or the source was
    // deleted). Each replaces the earliest still-generated occurrence of the
    // same source in the month (the same account first; another account only
    // for a non-transfer, so an account change cannot duplicate it), then is
    // emitted. A row with nothing to replace is emitted as is.
    function settlePostedForMonth(year, month, monthStartTxCounts) {
        const rows = postedByMonth.get(monthKeyOf(year, month));
        if (!rows) return;
        const pending = rows.filter(r => !consumed.has(r.id) && accountMap[r.accountId]);
        if (pending.length === 0) return;
        const generated = new Map(); // type|sourceId -> [{ acctId, tx }] in generation order
        for (const acctId in accountMap) {
            const slice = accountMap[acctId].txs;
            for (let i = monthStartTxCounts[acctId]; i < slice.length; i++) {
                const tx = slice[i];
                if (tx.postedRowId != null) continue;
                const k = `${tx.type}|${tx.sourceId}`;
                if (!generated.has(k)) generated.set(k, []);
                generated.get(k).push({ acctId, tx });
            }
        }
        const removed = new Set();
        pending.sort((a, b) => String(a.occurrenceDate).localeCompare(String(b.occurrenceDate)));
        for (const row of pending) {
            const crossAccountOk = row.counterpartAccountId == null && row.sourceType !== 'transfer';
            const list = generated.get(`${row.sourceType}|${row.sourceId}`) || [];
            const match = list.find(c => !removed.has(c.tx) && String(c.acctId) === String(row.accountId))
                || (crossAccountOk ? list.find(c => !removed.has(c.tx)) : null);
            if (match) removed.add(match.tx);
        }
        if (removed.size > 0) {
            for (const acctId in accountMap) {
                const slice = accountMap[acctId].txs;
                const start = monthStartTxCounts[acctId];
                const kept = slice.slice(start).filter(tx => !removed.has(tx));
                if (kept.length !== slice.length - start) slice.splice(start, slice.length - start, ...kept);
            }
        }
        for (const row of pending) emitPosted(row);
    }

    return {
        accountMap, interestBalances, needsLeadPass, addTx, settlePostedForMonth,
        setLeadPass(value) { leadPass = value; }
    };
}

function addIncomeAndBonusTxs(app, addTx, year, month) {
    for (const inc of app.incomes || []) {
        const paydays = getIncomePaydaysInMonth(inc, year, month);
        for (const payDate of paydays) {
            // #678: the gross amount in effect on this payday.
            if (!getAmountOn(inc, dateToISO(payDate))) continue;
            addTx({
                accountId: inc.accountId,
                date: payDate,
                name: inc.name || t('ledger.txIncome'),
                // #251: posted/projected amount is net of withholding —
                // a 0% (or unset) withholdingPercent leaves this equal
                // to the raw gross amount, same as before.
                amount: computeNetIncomeAmount(inc, payDate),
                type: 'income',
                sourceId: inc.id,
                category: inc.category || 'Income'
            });
        }
    }

    for (const bonus of app.bonuses || []) {
        if (!bonus.date || !bonus.amount) continue;
        // One leg per occurrence (#290); each year's key embeds its own date.
        for (const bonusDate of getBonusDatesInMonth(bonus, year, month)) {
            addTx({
                accountId: bonus.accountId,
                date: bonusDate,
                name: bonus.name || t('ledger.txBonus'),
                amount: Number(bonus.amount),
                type: 'bonus',
                sourceId: bonus.id,
                category: bonus.category || 'Bonus'
            });
        }
    }
}

function addDebtBillAndExpenseTxs(app, addTx, year, month, payoffSchedules, todayISO) {
    for (const debt of (app.debts || []).filter(d => !d.archived)) {
        if (debt.debtType === 'retirementLoan') {
            // A 401(k) loan is a payroll deduction on each payday of its
            // income: one `debt` leg per payday from the income's account.
            for (const ded of getLoanDeductionsInMonth(debt, app.incomes, year, month)) {
                addTx({
                    accountId: ded.accountId,
                    date: ded.date,
                    name: debt.name || t('ledger.txDebtPayment'),
                    amount: -ded.amount,
                    type: 'debt',
                    sourceId: debt.id,
                    category: debt.name || 'Debt'
                });
            }
        } else if (debt.dueDate && plannedDebtPayment(debt, app.incomes)) {
            // #854: the planned payment stops once the payoff schedule pays the
            // debt off; a statement-paid card's never does (the last one is partial). One schedule per debt per build.
            let schedule = payoffSchedules.get(debt.id);
            if (!schedule) {
                schedule = buildPayoffSchedule(debt, todayISO);
                payoffSchedules.set(debt.id, schedule);
            }
            const payment = schedule.amountForMonth(year, month);
            // #874: a $0 statement has no payment, unless the owner edited that row.
            const nothingBilled = schedule.revolving && payment === 0;
            if (!payment && !nothingBilled) continue;
            const due = getDebtDueDateInMonth(debt, year, month);
            addTx({
                accountId: debt.accountId,
                date: due,
                name: debt.name || t('ledger.txDebtPayment'),
                amount: -Math.abs(payment),
                type: 'debt',
                sourceId: debt.id,
                category: debt.name || 'Debt',
                onlyIfEdited: nothingBilled
            });
        }
    }

    for (const bill of app.bills || []) {
        if (bill.dueDay && bill.amount) {
            const due = new Date(year, month, bill.dueDay);
            addTx({
                accountId: bill.accountId,
                date: due,
                name: bill.name || t('ledger.txBill'),
                amount: -Math.abs(Number(bill.amount)),
                type: 'bill',
                sourceId: bill.id,
                category: bill.category || 'Other'
            });
        }
    }

    for (const exp of app.expenses || []) {
        if (exp.budgetAmount && exp.date) {
            const expDate = new Date(String(exp.date).includes('T') ? exp.date : exp.date + 'T00:00:00');
            if (expDate.getFullYear() === year && expDate.getMonth() === month) {
                addTx({
                    accountId: exp.accountId,
                    date: expDate,
                    name: exp.name || t('ledger.txExpense'),
                    amount: -Math.abs(Number(exp.budgetAmount)),
                    type: 'expense',
                    sourceId: exp.id,
                    category: exp.category || 'Other'
                });
            }
        }
    }
}

function addTransferAndManualTxs(app, addTx, year, month) {
    // One-off transfers (issue #248) -- a dated pair of opposite-signed
    // legs, same shape as the recurring-template transfer type below but
    // for a single exact date rather than a recurring schedule. Reusing
    // addTx() for both legs is what makes computeAccountBalance() and
    // every Reports/Forecast consumer correct for transfers automatically:
    // they already just sum whatever this generator produces per account.
    for (const xfer of app.transfers || []) {
        if (!xfer.date) continue;
        const tDate = new Date(String(xfer.date).includes('T') ? xfer.date : xfer.date + 'T00:00:00');
        if (tDate.getFullYear() !== year || tDate.getMonth() !== month) continue;
        const toAcct = (app.accounts || []).find(a => a.id === xfer.toAccountId);
        const fromAcct = (app.accounts || []).find(a => a.id === xfer.fromAccountId);
        addTx({
            accountId: xfer.fromAccountId,
            date: tDate,
            name: t('ledger.txTransferTo', { name: toAcct?.name || t('ledger.txAccountFallback') }),
            amount: -Math.abs(Number(xfer.amount)),
            type: 'transfer',
            sourceId: xfer.id,
            category: 'Transfer',
            counterpartAccountId: xfer.toAccountId
        });
        addTx({
            accountId: xfer.toAccountId,
            date: tDate,
            name: t('ledger.txTransferFrom', { name: fromAcct?.name || t('ledger.txAccountFallback') }),
            amount: Math.abs(Number(xfer.amount)),
            type: 'transfer',
            sourceId: xfer.id,
            category: 'Transfer',
            counterpartAccountId: xfer.fromAccountId
        });
    }

    // Manual one-off transactions (#584): actuals entered in the Ledger.
    // One signed leg on the record's own date, so balances, Reports and
    // Forecast include them like any other source.
    for (const mt of app.manualTransactions || []) {
        if (!mt.date) continue;
        const mDate = new Date(`${String(mt.date).slice(0, 10)}T00:00:00`);
        if (mDate.getFullYear() !== year || mDate.getMonth() !== month) continue;
        addTx({
            accountId: mt.accountId,
            date: mDate,
            name: mt.name || t('ledger.txManual'),
            amount: Number(mt.amount),
            type: 'manual',
            sourceId: mt.id,
            category: mt.category || 'Other',
            splits: mt.splits
        });
    }
}

function addRecurringTemplateTxs(app, addTx, year, month) {
    for (const tmpl of (app.recurringTemplates || []).filter(r => !r.archived)) {
        const occurrences = getRecurringOccurrencesInMonth(tmpl, year, month);
        for (const occDate of occurrences) {
            // #678: the amount in effect on this occurrence's date.
            const occAmount = Math.abs(Number(getAmountOn(tmpl, dateToISO(occDate))));
            if (isRecurringInflow(tmpl)) {
                addTx({
                    accountId: tmpl.accountId,
                    date: occDate,
                    name: tmpl.name || t('ledger.txRecurring'),
                    amount: occAmount,
                    type: 'recurring',
                    sourceId: tmpl.id,
                    category: tmpl.category || (tmpl.type === 'income' ? 'Income' : 'Reimbursement')
                });
            } else if (tmpl.type === 'transfer' && tmpl.targetAccountId) {
                addTx({
                    accountId: tmpl.accountId,
                    date: occDate,
                    name: tmpl.name || t('ledger.txTransferOut'),
                    amount: -occAmount,
                    type: 'recurring',
                    sourceId: tmpl.id,
                    category: tmpl.category || 'Transfer',
                    isTransferLeg: true,
                    counterpartAccountId: tmpl.targetAccountId
                });
                addTx({
                    accountId: tmpl.targetAccountId,
                    date: occDate,
                    name: tmpl.name || t('ledger.txTransferIn'),
                    amount: occAmount,
                    type: 'recurring',
                    sourceId: tmpl.id,
                    category: tmpl.category || 'Transfer',
                    isTransferLeg: true,
                    counterpartAccountId: tmpl.accountId
                });
            } else {
                addTx({
                    accountId: tmpl.accountId,
                    date: occDate,
                    name: tmpl.name || t('ledger.txRecurring'),
                    amount: -occAmount,
                    type: 'recurring',
                    sourceId: tmpl.id,
                    category: tmpl.category || 'Subscription'
                });
            }
        }
    }
}

function addSavingsTxs(app, addTx, year, month) {
    // Add auto-contributing savings to ledger
    for (const fund of app.emergencyFunds || []) {
        if (fund.autoContribute && fund.monthlyContribution > 0 && fund.currentAmount < fund.targetAmount) {
            const savingDate = new Date(year, month, 1); // First day of month
            addTx({
                accountId: fund.accountId,
                date: savingDate,
                name: t('ledger.txEmergencyFund'),
                amount: -Math.abs(Number(fund.monthlyContribution)),
                type: 'savings',
                sourceId: fund.id,
                category: 'Savings'
            });
        }
    }

    // #680: a target_date fund contributes its live required amount (from
    // today's remaining and months left, the same figure for every
    // projected month) and nothing after its target month.
    const todayISO = dateToISO(new Date());
    for (const fund of app.sinkingFunds || []) {
        const sinkingAmount = getEffectiveMonthlyAllocation(fund, todayISO);
        if (fund.autoContribute && sinkingAmount > 0 && fund.currentAmount < fund.targetAmount && !isAfterTargetMonth(fund, year, month)) {
            const savingDate = new Date(year, month, 1); // First day of month
            addTx({
                accountId: fund.accountId,
                date: savingDate,
                name: fund.name || t('ledger.txSinkingFund'),
                amount: -Math.abs(sinkingAmount),
                type: 'savings',
                sourceId: fund.id,
                category: 'Savings'
            });
        }
    }
}

function accrueAccountInterest(app, accountMap, interestBalances, addTx, monthStartTxCounts, year, month) {
    // Monthly interest deposits (#30): APY/12 on the projected
    // end-of-month balance, posted on the last day of the month.
    // Override-aware in both directions — the base balance uses effective
    // amounts, and an overridden interest amount feeds later months.
    for (const acct of app.accounts || []) {
        const monthTxs = accountMap[acct.id].txs.slice(monthStartTxCounts[acct.id]);
        let balance = interestBalances[acct.id];
        for (const tx of monthTxs) {
            balance += getEffectiveAmount(app, tx);
        }
        const rate = Number(acct.interestRate) || 0;
        if (rate > 0 && balance > 0) {
            const interest = Math.round(balance * (rate / 100 / 12) * 100) / 100;
            if (interest > 0) {
                addTx({
                    accountId: acct.id,
                    date: new Date(year, month + 1, 0),
                    name: t('ledger.txInterest'),
                    amount: interest,
                    type: 'interest',
                    sourceId: acct.id,
                    category: 'Interest'
                });
                const txList = accountMap[acct.id].txs;
                balance += getEffectiveAmount(app, txList[txList.length - 1]);
            }
        }
        interestBalances[acct.id] = balance;
    }
}

function addReconciliationTxs(app, accountMap, startYear, startMonth, monthsToProject) {
    // Reconciliation entries are recorded against real calendar dates rather
    // than generated per projected month, so they're folded in separately
    // here and only kept if their date falls inside the projected window.
    const windowMonths = new Set();
    for (let m = 0; m < monthsToProject; m++) {
        const y = startYear + Math.floor((startMonth + m) / 12);
        const mo = (startMonth + m) % 12;
        windowMonths.add(`${y}-${mo}`);
    }
    for (const recon of app.reconciliations || []) {
        if (!recon.accountId || !accountMap[recon.accountId]) continue;
        const reconDate = new Date(`${recon.date}T00:00:00`);
        if (!windowMonths.has(`${reconDate.getFullYear()}-${reconDate.getMonth()}`)) continue;
        accountMap[recon.accountId].txs.push({
            date: reconDate,
            name: t('ledger.txReconciliation'),
            originalAmount: 0,
            type: 'reconciliation',
            sourceId: recon.id,
            category: 'Reconciliation',
            transactionId: null,
            meta: {
                previousBalance: recon.previousBalance,
                statementBalance: recon.statementBalance,
                difference: recon.difference,
                note: recon.note
            }
        });
    }
}

function buildProjectionUncached(app, startYear, startMonth, monthsToProject, now) {
    projectionBuildCount++;
    const { accountMap, interestBalances, needsLeadPass, addTx, settlePostedForMonth, setLeadPass } =
        createProjectionState(app, startYear, startMonth);
    const payoffSchedules = new Map(); // debt id -> schedule, built lazily once per build (#854)
    const todayISO = dateToISO(now || new Date());

    for (let m = needsLeadPass ? -1 : 0; m < monthsToProject; m++) {
        const leadPass = m < 0;
        setLeadPass(leadPass);
        const year = startYear + Math.floor((startMonth + m) / 12);
        const month = (((startMonth + m) % 12) + 12) % 12;

        // Snapshot per-account tx counts so "this month's transactions" is
        // defined by generation pass, not by date — a bill with dueDay 31
        // generated for February date-overflows into March but still belongs
        // to February's balance.
        const monthStartTxCounts = {};
        for (const acctId in accountMap) {
            monthStartTxCounts[acctId] = accountMap[acctId].txs.length;
        }

        addIncomeAndBonusTxs(app, addTx, year, month);
        addDebtBillAndExpenseTxs(app, addTx, year, month, payoffSchedules, todayISO);
        addTransferAndManualTxs(app, addTx, year, month);
        addRecurringTemplateTxs(app, addTx, year, month);
        addSavingsTxs(app, addTx, year, month);

        if (leadPass) continue; // generation only marked rows consumed; nothing to settle or accrue

        settlePostedForMonth(year, month, monthStartTxCounts);

        accrueAccountInterest(app, accountMap, interestBalances, addTx, monthStartTxCounts, year, month);
    }

    addReconciliationTxs(app, accountMap, startYear, startMonth, monthsToProject);

    applyEffectiveDates(app, accountMap, now);
    for (const acctId in accountMap) {
        accountMap[acctId].txs.sort(compareEffective);
    }

    return accountMap;
}

// Output fields of a row's effective date: dueDate is the scheduled ISO date
// (the date in its transactionId); postedDate is the stored Cleared posted
// date, or null.
export function effectiveDateFields(app, tx) {
    return {
        dueDate: dateToISO(tx.scheduledDate || tx.date),
        slipped: tx.slipped === true,
        posted: tx.posted === true,
        postedDate: tx.transactionId ? getPostedDate(app, tx.transactionId) : null,
        // #813: only present on an auto-posted row, so every other row is unchanged.
        ...(tx.autoPosted === true ? { autoPosted: true } : {})
    };
}

// Day of month a getLedgerTransactionsForMonth row belongs to in a by-month
// view (Reports calendar, daily cash flow): its due day, since month
// membership is by scheduled date while `date` may be a posted or slipped day
// in another month.
export function dueDayOfMonth(row) {
    if (typeof row.dueDate === 'string' && row.dueDate.length >= 10) return Number(row.dueDate.slice(8, 10));
    return new Date(row.date).getDate();
}

export function getLedgerTransactionsForMonth(app, year, month, accountId = null) {
    const accountMap = buildProjectedAccountTransactions(app, year, month, 1);
    const out = [];
    for (const acctId in accountMap) {
        // When filtering by a specific account, skip the unlinked sentinel
        // (it never matches a numeric id anyway, but be explicit)
        if (acctId === UNLINKED_KEY && accountId !== null) continue;
        if (accountId !== null && String(acctId) !== String(accountId)) continue;
        const acct = accountMap[acctId];
        for (const tx of acct.txs) {
            const amount = getEffectiveAmount(app, tx);
            out.push({
                date: tx.date.toISOString(),
                account: acct.name,
                accountId: acctId === UNLINKED_KEY ? null : acctId,
                name: tx.name,
                amount,
                originalAmount: tx.originalAmount,
                hasOverride: amount !== tx.originalAmount,
                overrideAmount: amount !== tx.originalAmount ? amount : null,
                type: tx.type,
                isTransferLeg: tx.isTransferLeg === true,
        counterpartAccountId: tx.counterpartAccountId ?? null,
                category: tx.category,
                ...(tx.splits ? { splits: tx.splits } : {}),
                sourceId: tx.sourceId,
                transactionId: tx.transactionId,
                cleared: isCleared(app, tx.transactionId),
                clearedAt: getClearedAt(app, tx.transactionId),
                ...effectiveDateFields(app, tx)
            });
        }
    }
    out.sort(compareEffective);
    return out;
}

// An account's projected end-of-month balance: its starting balance plus every
// (override-aware) transaction the projection posts to it in that month.
export function computeAccountBalance(app, accountId, year = null, month = null) {
    const acct = app.accounts.find(a => a.id === accountId);
    if (!acct) return 0;
    let balance = Number(acct.startingBalance) || 0;

    const now = new Date();
    const yr = year !== null ? year : now.getFullYear();
    const mo = month !== null ? month : now.getMonth();
    const monthTxs = getLedgerTransactionsForMonth(app, yr, mo, accountId);

    for (const tx of monthTxs) {
        balance += Number(tx.amount) || 0;
    }

    return balance;
}
