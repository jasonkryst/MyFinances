// Pure 401(k) loan maths. Import-free on purpose: shared with the server by
// relative path, so it must never import a DOM, network or storage module.

const PER_YEAR = {
    weekly: 52,
    biweekly: 26,
    'bi-weekly': 26,
    twice_monthly: 24,
    monthly: 12,
};

const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

// Paychecks per year for an income frequency; 0 for anything unsupported.
export function paychecksPerYear(frequency) {
    return Object.prototype.hasOwnProperty.call(PER_YEAR, frequency) ? PER_YEAR[frequency] : 0;
}

// True only for terms the maths accepts: numeric finite principal >= 0 (zero is
// valid), numeric rate in 0..100, integer periods >= 1 and a supported
// paychecks-per-year value. Callers use it to tell invalid terms from a
// genuine zero payment.
export function isValidLoanTerms(principal, annualRatePct, periods, perYear) {
    return typeof principal === 'number' && Number.isFinite(principal) && principal >= 0
        && typeof annualRatePct === 'number' && Number.isFinite(annualRatePct)
        && annualRatePct >= 0 && annualRatePct <= 100
        && typeof periods === 'number' && Number.isInteger(periods) && periods >= 1
        && (perYear === 52 || perYear === 26 || perYear === 24 || perYear === 12);
}

// Level installment per paycheck (standard annuity), rounded to cents.
// Invalid terms (see isValidLoanTerms) return 0.
export function computeInstallment(principal, annualRatePct, periods, perYear) {
    if (!isValidLoanTerms(principal, annualRatePct, periods, perYear)) return 0;
    if (principal === 0) return 0;
    if (annualRatePct === 0) return round2(principal / periods);
    const r = annualRatePct / 100 / perYear;
    // 1 - (1+r)^-n computed without cancellation at tiny rates.
    const denominator = -Math.expm1(-periods * Math.log1p(r));
    if (!(denominator > 0) || !Number.isFinite(denominator)) return round2(principal / periods);
    return round2(principal * r / denominator);
}

// Monthly cost of the loan: installment * paychecks per year / 12.
export function monthlyEquivalent(installment, perYear) {
    if (!Number.isFinite(installment) || !Number.isFinite(perYear)) return 0;
    return installment * perYear / 12;
}

// Amortization rows. The last row absorbs rounding so the balance ends at
// exactly 0. Invalid input (or a zero principal) returns [].
export function buildLoanSchedule(principal, annualRatePct, periods, perYear) {
    if (!isValidLoanTerms(principal, annualRatePct, periods, perYear) || principal === 0) return [];
    const installment = computeInstallment(principal, annualRatePct, periods, perYear);
    const r = annualRatePct / 100 / perYear;
    const rows = [];
    let balance = round2(principal);
    for (let n = 1; n <= periods; n++) {
        const interest = round2(balance * r);
        let payment = installment;
        let prin;
        if (n === periods) {
            prin = balance;
            payment = round2(prin + interest);
        } else {
            prin = round2(payment - interest);
        }
        balance = n === periods ? 0 : round2(balance - prin);
        rows.push({ n, payment, interest, principal: prin, balance });
    }
    return rows;
}

// Amortization rows for a given (possibly hand-edited) level installment:
// the same maths as buildLoanSchedule, but the payment is the stored one. The
// schedule ends when the balance reaches 0: the last row is the remainder (it
// also absorbs whatever is left at the end of the term). Invalid input, a zero
// principal or a non-positive installment returns [].
export function buildLoanScheduleWithPayment(principal, annualRatePct, periods, perYear, installment) {
    if (!isValidLoanTerms(principal, annualRatePct, periods, perYear) || principal === 0) return [];
    if (typeof installment !== 'number' || !Number.isFinite(installment) || installment <= 0) return [];
    const r = annualRatePct / 100 / perYear;
    const rows = [];
    let balance = round2(principal);
    for (let n = 1; n <= periods; n++) {
        const interest = round2(balance * r);
        const owed = round2(balance + interest);
        const last = n === periods || installment >= owed;
        const payment = last ? owed : installment;
        const prin = last ? balance : round2(payment - interest);
        balance = last ? 0 : round2(balance - prin);
        rows.push({ n, payment, interest, principal: prin, balance });
        if (last) break;
    }
    return rows;
}

// Rate used to rank a debt against others. For a retirement loan in
// `effective` mode it is the growth given up in the linked account,
// max(0, rateOfReturn), falling back to the stated rate when the account is
// missing or its rateOfReturn is 0/absent. Every other case uses
// statedRateOf(debt); callers pass getDebtRateOn(debt, todayISO()) so promo
// APRs are honoured (this module cannot import it).
export function getRankingRate(debt, accounts, mode, statedRateOf = (d) => Number(d.interestRate) || 0) {
    if (!debt) return 0;
    const stated = statedRateOf(debt);
    if (debt.debtType !== 'retirementLoan' || mode !== 'effective') return stated;
    const list = Array.isArray(accounts) ? accounts : [];
    const account = list.find((a) => a && a.id === debt.retirementAccountId);
    const ror = account ? Number(account.rateOfReturn) : 0;
    if (!Number.isFinite(ror) || ror === 0) return stated;
    return Math.max(0, ror);
}

// True for a Ledger transaction that is a 401(k) loan payroll deduction (a
// `debt` tx whose source is a retirementLoan). One check for net worth and
// notifications.
export function isRetirementLoanTx(app, tx) {
    return Boolean(tx) && tx.type === 'debt'
        && (Array.isArray(app?.debts) ? app.debts : []).some(d => d && d.id === tx.sourceId && d.debtType === 'retirementLoan');
}

export function isRetirementLoan(debt) {
    return Boolean(debt) && debt.debtType === 'retirementLoan';
}

// The loan's monthly minimum for the payoff engine and every payment total:
// installment * paychecks per year / 12, from its income's frequency. A
// missing income (deleted, unlinked or an unsupported frequency) falls back to
// the stored installment at 12 per year and is flagged so the row can warn.
export function getLoanMinimumPayment(debt, incomes) {
    // A loan paid off early (balance 0, not archived) has no minimum left and
    // nothing to warn about.
    if (!(Number(debt?.accountBalance) > 0)) return { amount: 0, missingIncome: false };
    const installment = Number(debt?.paycheckPayment);
    const pay = Number.isFinite(installment) && installment > 0 ? installment : 0;
    const list = Array.isArray(incomes) ? incomes : [];
    const income = list.find((i) => i && i.id === debt?.incomeId);
    const perYear = income ? paychecksPerYear(income.frequency) : 0;
    if (!perYear) return { amount: pay, missingIncome: true };
    return { amount: monthlyEquivalent(pay, perYear), missingIncome: false };
}

// The payoff date to store on a 401(k) loan after its balance changed from
// `previousBalance` to debt.accountBalance: `todayISO` when it went from above 0
// to 0, null when it is above 0 again, otherwise the stored date untouched (a
// rename, a note, archiving or a balance already at 0 never moves it). Any other
// debt keeps null.
export function nextPaidOffOn(debt, previousBalance, todayISO) {
    if (!isRetirementLoan(debt)) return null;
    if (Number(debt.accountBalance) > 0) return null;
    if (Number(previousBalance) > 0) return todayISO;
    return debt.paidOffOn ?? null;
}

// #851, #854: the day a debt's stored balance is accurate as of, after an edit.
// Entering a balance (or `confirmed`: Update Balance, which states today's
// balance even when it is unchanged) dates it today; an edit that leaves the
// balance alone keeps the old date, so later paydays still deduct from it (a
// loan) or the payoff schedule keeps counting from it (any debt). An ordinary
// debt with no date yet is as old as its last update: record that before the
// edit overwrites updatedAt, or the old balance would pass for today's (#873).
export function nextBalanceAsOf(debt, previousBalance, todayISO, confirmed = false) {
    if (!debt) return null;
    const changed = Math.abs((Number(debt.accountBalance) || 0) - (Number(previousBalance) || 0)) > 0.005;
    if (confirmed || changed) return todayISO;
    return debt.balanceAsOf ?? (isRetirementLoan(debt) ? null : debt.updatedAt ?? null);
}

// The monthly minimum of any debt: derived for a loan, stored otherwise.
export function debtMinimumPayment(debt, incomes) {
    if (isRetirementLoan(debt)) return getLoanMinimumPayment(debt, incomes).amount;
    return Number(debt?.minimumPayment) || 0;
}

// How a loan is ranked: 'effective' (the linked account's return),
// 'fallback' (effective mode, but the return is unusable so the stated rate
// is used) or 'stated'. null for anything but a loan.
export function getRankingBasis(debt, accounts, mode) {
    if (!isRetirementLoan(debt)) return null;
    if (mode !== 'effective') return 'stated';
    const list = Array.isArray(accounts) ? accounts : [];
    const account = list.find((a) => a && a.id === debt.retirementAccountId);
    const ror = account ? Number(account.rateOfReturn) : 0;
    return Number.isFinite(ror) && ror !== 0 ? 'effective' : 'fallback';
}

// Locale key of the short label for each ranking basis (callers run t()).
export const LOAN_BASIS_LABEL_KEYS = Object.freeze({
    effective: 'strategy.loanRankedEffective',
    fallback: 'strategy.loanRankedFallback',
    stated: 'strategy.loanRankedStated',
});

// Copies of `debts` ready for DebtCalculator: each loan gets its monthly
// `minimumPayment`, a `rankingRate` (avalanche order only), its
// `rankingBasis` and a `loanIncomeMissing` flag. Other debts are passed through untouched; inputs
// are never mutated.
export function prepareDebtsForEngine(debts, { incomes, accounts, mode, statedRateOf } = {}) {
    return (debts || []).map((debt) => {
        if (!isRetirementLoan(debt)) return debt;
        const { amount, missingIncome } = getLoanMinimumPayment(debt, incomes);
        return {
            ...debt,
            minimumPayment: amount,
            rankingRate: getRankingRate(debt, accounts, mode, statedRateOf),
            rankingBasis: getRankingBasis(debt, accounts, mode),
            loanIncomeMissing: missingIncome,
        };
    });
}

// The loan principal inside a plan's total debt (working debts of a plan):
// how many loans with a balance and their summed starting balance. Used for
// the "Includes 401(k) loan" note next to the plan's total.
export function includedLoanPrincipal(debts) {
    let count = 0;
    let amount = 0;
    for (const d of Array.isArray(debts) ? debts : []) {
        if (!isRetirementLoan(d)) continue;
        const bal = Number(d.accountBalance);
        if (!(bal > 0)) continue;
        count += 1;
        amount += bal;
    }
    return { count, amount: round2(amount) };
}

const MAX_FORM_PAYMENTS = 1200;

// Validation of the loan form's parsed inputs (the DOM half only reads them).
// `account` and `income` are the chosen records (or null), `principal`,
// `ratePct`, `payments` the parsed numbers (NaN when blank), `startDate` an ISO
// date or null and `installment` the optional per-paycheck override (null when
// left blank) and `currentBalance` the optional balance override (null when
// left blank). Returns [{ field, key }] in form order: `field` is the control's
// id, `key` the locale key of the plain message. An empty list means valid.
export function loanFormErrors({ account, income, principal, ratePct, payments, startDate, installment = null, currentBalance = null }) {
    const errors = [];
    if (!account || account.type !== 'Retirement' || account.retirementSubtype !== '401k') {
        errors.push({ field: 'loanAccount', key: 'debts.loanErrAccount' });
    }
    if (!income || !paychecksPerYear(income.frequency)) {
        errors.push({ field: 'loanIncome', key: 'debts.loanErrIncome' });
    } else {
        const owners = Array.isArray(account?.personIds) ? account.personIds : [];
        if (owners.length > 0 && income.personId !== null && income.personId !== undefined && !owners.includes(income.personId)) {
            errors.push({ field: 'loanIncome', key: 'debts.loanErrOwner' });
        }
    }
    if (!(typeof principal === 'number' && Number.isFinite(principal) && principal > 0)) {
        errors.push({ field: 'accountBalance', key: 'debts.loanErrAmount' });
    }
    if (!(typeof ratePct === 'number' && Number.isFinite(ratePct) && ratePct >= 0 && ratePct <= 100)) {
        errors.push({ field: 'interestRate', key: 'debts.loanErrRate' });
    }
    if (!(Number.isInteger(payments) && payments >= 1 && payments <= MAX_FORM_PAYMENTS)) {
        errors.push({ field: 'loanPayments', key: 'debts.loanErrPayments' });
    }
    if (!startDate) errors.push({ field: 'debtStartDate', key: 'debts.loanErrStart' });
    if (installment !== null && !(typeof installment === 'number' && Number.isFinite(installment) && installment >= 0.01)) {
        errors.push({ field: 'loanInstallment', key: 'debts.loanErrInstallment' });
    }
    // The optional current balance (blank = the schedule's balance today): zero
    // up to the amount borrowed.
    if (currentBalance !== null) {
        const validPrincipal = typeof principal === 'number' && Number.isFinite(principal) && principal > 0;
        const bad = !(typeof currentBalance === 'number' && Number.isFinite(currentBalance) && currentBalance >= 0)
            || (validPrincipal && currentBalance > principal);
        if (bad) errors.push({ field: 'loanCurrentBalance', key: 'debts.loanErrCurrentBalance' });
    }
    return errors;
}

// The gross amount to add to an income so its take-home rises by `installment`
// when `withholdingPct` percent is withheld. 0 for unusable input.
export function loanRaiseAmount(installment, withholdingPct) {
    const pct = Number(withholdingPct) || 0;
    if (!(typeof installment === 'number' && Number.isFinite(installment) && installment > 0) || pct < 0 || pct >= 100) return 0;
    return round2(installment / (1 - pct / 100));
}

// The loans of `account` whose owner no longer matches it, each as a copy
// carrying the account's owner (personIds and split). An account with no owner
// leaves its loans alone. Same rule as the server's alignment.
export function loanOwnerChange(debts, account) {
    const owners = Array.isArray(account?.personIds) ? account.personIds : [];
    if (owners.length === 0) return [];
    const split = owners.length > 1 ? (account.ownershipSplit ?? null) : null;
    return (Array.isArray(debts) ? debts : [])
        .filter((d) => isRetirementLoan(d) && d.retirementAccountId === account.id)
        .filter((d) => {
            const have = Array.isArray(d.personIds) ? d.personIds : [];
            return have.length !== owners.length || owners.some((id) => !have.includes(id))
                || JSON.stringify(d.ownershipSplit ?? null) !== JSON.stringify(split);
        })
        .map((d) => ({ ...d, personIds: [...owners], ownershipSplit: split }));
}

// True when a level payment is below the interest of the first period: the
// balance would grow and the last paycheck would be a large balloon. Used to
// warn about a hand-typed payment; false for unusable input.
export function paymentBelowInterest(principal, ratePct, perYear, payment) {
    if (![principal, ratePct, perYear, payment].every((n) => typeof n === 'number' && Number.isFinite(n))) return false;
    if (!(principal > 0) || !(perYear > 0) || !(payment > 0)) return false;
    return payment < round2(principal * ratePct / 100 / perYear);
}
