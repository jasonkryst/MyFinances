// The Spending report's classifier (#566, #584, #688), pure so the monthly
// review (#938) computes spending on the server exactly as the page does.
// spending.js re-exports both functions.
import { isTransferLegTx } from './utils.js';
import { hasSplits, expandManualSplits } from './manualSplits.js';

function _catForTx(tx) {
    if (isTransferLegTx(tx)) return null; // #566: own-account transfers are not spending
    if (tx.type === 'bill' || tx.type === 'expense') return tx.category || 'Other';
    // Manual transactions (#584): an outflow is spending in its category.
    if (tx.type === 'manual') return tx.amount < 0 ? (tx.category || 'Other') : null;
    if (tx.type === 'recurring' && tx.amount < 0) return tx.category || 'Other';
    if (tx.type === 'debt') return 'Debt Payments';
    if (tx.type === 'savings' && tx.amount < 0) return 'Savings'; // ledger always emits negative; guard against future withdrawals
    return null; // income, bonus, reimbursement — excluded from spending
}

// Shared with categoryBudgets.js so budgets and actuals bucket identically.
export function spendingCategoryForTx(tx) {
    return _catForTx(tx);
}

// #688: the spending parts of one transaction, as { category, total,
// transaction }. A split manual outflow contributes one part per split (the
// drill-down transaction carries that split's own amount); everything else is
// a single part in its one category.
export function spendingPartsForTx(tx) {
    if (tx.type === 'manual' && hasSplits(tx) && !isTransferLegTx(tx)) {
        if (!(tx.amount < 0)) return [];
        return expandManualSplits(tx).map(p => ({
            category: p.category,
            total: Math.abs(p.amount),
            transaction: { ...tx, amount: p.amount, category: p.category, splitOfTotal: tx.amount }
        }));
    }
    const category = _catForTx(tx);
    return category ? [{ category, total: Math.abs(tx.amount || 0), transaction: tx }] : [];
}
