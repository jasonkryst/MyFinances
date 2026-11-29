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
