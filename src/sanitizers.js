// Sanitizers for persisted/imported record shapes — run on both load and import.

import { MAX_LUMP_SUMS, PLAN_STRATEGIES } from './planSettingsDefaults.js';
import { normalizeText, normalizeMultilineText, sanitizeFiniteNumber, sanitizeInteger, sanitizeDateISO, sanitizeTimestampISO, todayISO } from './utils.js';
import { isAllowedSetting } from './settingsSchema.js';
import { sanitizeWeekendRule, parseStatementDay } from './weekendRule.js';
import { sanitizeAmountChanges } from './amountSchedule.js';
import { MANUAL_SPLIT_MIN, MANUAL_SPLIT_MAX, toCents } from './manualSplits.js';
import { isValidIsoDate } from './sinkingFundSchedule.js';
import { sanitizePostedDate } from './ledgerEffectiveDate.js';
import { isValidRolloverMode, isValidRolloverStart } from './budgetRollover.js';
import { PAYMENT_METHODS } from './debtPayoffSchedule.js';
import { sanitizeBirthMonth } from './birthMonth.js';

const RETIREMENT_SUBTYPES = ['401k', 'Traditional IRA', 'Roth IRA', 'HSA', 'Pension', 'Other'];

// --- Import warning collection (issue #291) -------------------------------
// sanitizeParsedState's warnings param is opt-in and defaults to undefined so
// the normal load/import path (and every individual sanitizeX export above)
// stays exactly as pure/side-effect-free as before when a caller doesn't ask
// for warnings. These helpers live here (not scattered through dataExport.js)
// because only the per-collection map/filter call sites know *why* a record
// was dropped; that information doesn't survive the filter.
function _valuesDiffer(a, b) {
    if (a === b) return false;
    try { return JSON.stringify(a) !== JSON.stringify(b); } catch { return true; }
}

// Diffs every key present on the raw input against the sanitized output,
// pushing one 'coerced' warning per differing field. Keys absent from `raw`
// are never visited, so fields that were merely defaulted (not supplied at
// all) never produce a false-positive warning.
function _diffFields(warnings, recordType, recordName, raw, sanitized, skip = ['id']) {
    if (!warnings || !raw || typeof raw !== 'object' || !sanitized || typeof sanitized !== 'object') return;
    for (const field of Object.keys(raw)) {
        if (skip.includes(field) || !(field in sanitized)) continue;
        const from = raw[field], to = sanitized[field];
        if (_valuesDiffer(from, to)) {
            warnings.push({ recordType, recordName, kind: 'coerced', field, from, to });
        }
    }
}

function _warnLabel(raw, i, nameFieldOrFn) {
    if (typeof nameFieldOrFn === 'function') return nameFieldOrFn(raw, i);
    const value = raw && typeof raw === 'object' ? raw[nameFieldOrFn] : null;
    return value ? String(value) : `Record #${i + 1}`;
}

// Shared by every id-bearing record array (debts, accounts, incomes, ...).
// `sanitizeFn` takes (record, idFallback); `keepFn` mirrors the original
// post-map .filter() predicate so behavior is unchanged when warnings is
// omitted.
function _sanitizeRecordArray(rawList, sanitizeFn, idBase, keepFn, recordType, nameFieldOrFn, warnings, skip) {
    const rawArr = Array.isArray(rawList) ? rawList : [];
    const out = [];
    rawArr.forEach((raw, i) => {
        const sanitized = sanitizeFn(raw, idBase + i);
        const label = _warnLabel(raw, i, nameFieldOrFn);
        if (sanitized && keepFn(sanitized)) {
            out.push(sanitized);
            _diffFields(warnings, recordType, label, raw, sanitized, skip);
        } else if (warnings) {
            warnings.push({ recordType, recordName: label, kind: 'rejected', reason: 'Missing or invalid required field(s) — record was not imported.' });
        }
    });
    return out;
}

// Shared by value-only arrays with no idFallback (settings, snapshots,
// milestones, per-month stimulus). `sanitizeFn` takes (record) only.
function _sanitizeValueArray(rawList, sanitizeFn, keepFn, recordType, labelFn, warnings, skip) {
    const rawArr = Array.isArray(rawList) ? rawList : [];
    const out = [];
    rawArr.forEach((raw, i) => {
        const sanitized = sanitizeFn(raw);
        const label = labelFn(raw, i);
        if (keepFn(sanitized)) {
            out.push(sanitized);
            if (sanitized !== null && typeof sanitized === 'object') {
                _diffFields(warnings, recordType, label, raw, sanitized, skip);
            } else if (warnings && _valuesDiffer(raw, sanitized)) {
                warnings.push({ recordType, recordName: label, kind: 'coerced', field: 'value', from: raw, to: sanitized });
            }
        } else if (warnings) {
            warnings.push({ recordType, recordName: label, kind: 'rejected', reason: 'Invalid value — not imported.' });
        }
    });
    return out;
}

export function sanitizePerson(record, idFallback) {
    return {
        id: sanitizeInteger(record?.id, idFallback),
        name: normalizeText(record?.name, 80),
        // #971: 'YYYY-MM' or null (a month and year only, never a full date).
        birthMonth: sanitizeBirthMonth(record?.birthMonth, todayISO())
    };
}

// A Retirement account has exactly one owner (a 401(k) belongs to one person);
// every other account type may be shared.
export function isSingleOwnerAccount(account) {
    return !!account && account.type === 'Retirement';
}

export function sanitizeAccount(record, idFallback) {
    let personIds = Array.isArray(record?.personIds)
        ? [...new Set(record.personIds.map(id => sanitizeInteger(id, null)).filter(id => id !== null))]
        : [];
    const type = normalizeText(record?.type, 30) || 'Other';
    // A single-owner account keeps only its first owner (and no split).
    if (isSingleOwnerAccount({ type }) && personIds.length > 1) personIds = personIds.slice(0, 1);
    return {
        id: sanitizeInteger(record?.id, idFallback),
        name: normalizeText(record?.name, 80),
        type,
        startingBalance: sanitizeFiniteNumber(record?.startingBalance, 0),
        interestRate: sanitizeFiniteNumber(record?.interestRate, 0, { min: 0, max: 100 }),
        retirementSubtype: RETIREMENT_SUBTYPES.includes(record?.retirementSubtype) ? record.retirementSubtype : 'Other',
        rateOfReturn: sanitizeFiniteNumber(record?.rateOfReturn, 0, { min: 0, max: 100 }),
        employerMatchPercent: sanitizeFiniteNumber(record?.employerMatchPercent, 0, { min: 0, max: 100 }),
        pensionAnnualSalary: sanitizeFiniteNumber(record?.pensionAnnualSalary, 0, { min: 0 }),
        pensionContributionRatePct: sanitizeFiniteNumber(record?.pensionContributionRatePct, 0, { min: 0, max: 100 }),
        pensionVestingYears: sanitizeInteger(record?.pensionVestingYears, 0, { min: 0 }),
        pensionEstimatedMonthlyBenefit: sanitizeFiniteNumber(record?.pensionEstimatedMonthlyBenefit, 0, { min: 0 }),
        pensionYearsOfService: sanitizeInteger(record?.pensionYearsOfService, 0, { min: 0 }),
        minimumPayment: sanitizeFiniteNumber(record?.minimumPayment, 0, { min: 0 }),
        catchUpEligible: Boolean(record?.catchUpEligible ?? false),
        hsaCoverageType: ['selfOnly', 'family'].includes(record?.hsaCoverageType) ? record.hsaCoverageType : 'selfOnly',
        notes: normalizeMultilineText(record?.notes, 500),
        lowBalanceThreshold: sanitizeLowBalanceThreshold(record?.lowBalanceThreshold),
        muteBalanceAlerts: record?.muteBalanceAlerts === true,
        personIds,
        ownershipSplit: sanitizeOwnershipSplit(record?.ownershipSplit, personIds),
        archived: Boolean(record?.archived ?? false),
        bankImportProfile: sanitizeBankImportProfile(record?.bankImportProfile)
    };
}

// #269: the column mapping a bank's CSV uses, saved on the account. Header names and
// formats only, never a row of data.
function cleanBankHeader(value) {
    return typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) : '';
}

export const MAX_SKIP_LINES = 50;
export const BANK_DATE_FORMATS = ['iso', 'mdy', 'dmy'];

// The profile saved on an account: header names (so a reordered export still
// maps), the date format, the sign convention and the lines to skip before the
// header. Returns null for anything that cannot map a date and an amount.
export function sanitizeBankImportProfile(raw) {
    if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const dateHeader = cleanBankHeader(raw.dateHeader);
    const amountHeader = cleanBankHeader(raw.amountHeader);
    const debitHeader = cleanBankHeader(raw.debitHeader);
    const creditHeader = cleanBankHeader(raw.creditHeader);
    const hasSplit = debitHeader !== '' && creditHeader !== '';
    if (!dateHeader || !BANK_DATE_FORMATS.includes(raw.dateFormat)) return null;
    if (!amountHeader && !hasSplit) return null;
    const skip = Number.isInteger(raw.skipLines) ? Math.min(Math.max(raw.skipLines, 0), MAX_SKIP_LINES) : 0;
    return {
        dateHeader,
        descHeader: cleanBankHeader(raw.descHeader),
        amountHeader: amountHeader && !hasSplit ? amountHeader : '',
        debitHeader: hasSplit ? debitHeader : '',
        creditHeader: hasSplit ? creditHeader : '',
        dateFormat: raw.dateFormat,
        invertSign: raw.invertSign === true,
        skipLines: skip
    };
}

// #211: per-account low-balance alert. A positive amount up to 1e12, or null
// (no alert). Blank, zero, negative and non-numeric input all mean null.
export function sanitizeLowBalanceThreshold(value) {
    if (value === null || value === undefined || value === '') return null;
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n) || n <= 0 || n > 1e12) return null;
    return Math.round(n * 100) / 100;
}

// #272: Debt ownership split. Returns null (= equal share among personIds, the
// default for every pre-existing debt) or a plain object { [personId]: fraction }
// over exactly the linked personIds, summing to 1.0. Only validated integer
// keys (taken from personIds, never from the raw object's own key list) are
// written, so __proto__/constructor keys in untrusted input can never reach
// the result.
export function sanitizeOwnershipSplit(raw, personIds) {
    const ids = Array.isArray(personIds) ? personIds : [];
    if (ids.length < 2) return null;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const out = {};
    let sum = 0;
    for (const id of ids) {
        let f = 0;
        if (Object.prototype.hasOwnProperty.call(raw, String(id)) && typeof raw[String(id)] === 'number') {
            f = sanitizeFiniteNumber(raw[String(id)], 0, { min: 0, max: 1 });
        }
        out[id] = f;
        sum += f;
    }
    if (!(sum > 0)) return null;
    if (Math.abs(sum - 1) > 0.01) {
        for (const id of ids) out[id] = out[id] / sum;
    }
    return out;
}

// Remaps a debt's personIds and ownershipSplit keys through { oldId: newId }.
// An id with no entry in the map (a person absent from the import) is dropped
// rather than left dangling; the split is then re-normalised over what remains.
export function remapDebtPersonRefs(debt, personIdMap) {
    const map = personIdMap || {};
    const m = id => (Object.prototype.hasOwnProperty.call(map, id) && map[id] != null ? map[id] : null);
    const d = { ...debt };
    if (Array.isArray(d.personIds)) {
        const oldIds = d.personIds;
        d.personIds = oldIds.map(m).filter(id => id !== null);
        if (d.ownershipSplit && typeof d.ownershipSplit === 'object') {
            const split = {};
            for (const oldId of oldIds) {
                const nid = m(oldId);
                if (nid !== null && typeof d.ownershipSplit[oldId] === 'number') split[nid] = d.ownershipSplit[oldId];
            }
            d.ownershipSplit = sanitizeOwnershipSplit(split, d.personIds);
        }
    }
    return d;
}

// An account's personIds and ownershipSplit remap exactly like a debt's: the
// same internals, so the two cannot drift.
export function remapAccountPersonRefs(account, personIdMap) {
    return remapDebtPersonRefs(account, personIdMap);
}

// Remaps an income's single personId through { oldId: newId }; an unresolved
// id (or none) becomes null, never a dangling reference.
export function remapIncomePersonRef(income, personIdMap) {
    const map = personIdMap || {};
    const id = income ? income.personId : null;
    const mapped = id != null && Object.prototype.hasOwnProperty.call(map, id) && map[id] != null ? map[id] : null;
    return { ...income, personId: mapped };
}

export const MAX_LOAN_PAYMENTS = 1200;

// #932: tags on manual transactions, recurring templates, debts and posted
// rows. Each tag is 1 to 30 characters with its inner spaces collapsed; ',' and
// ';' are dropped (the CSV export joins tags with '; '); a repeat that differs
// only in case is dropped, the first spelling kept; at most 10.
export const TAG_MAX_COUNT = 10;
export const TAG_MAX_LENGTH = 30;

export function sanitizeTag(value) {
    if (typeof value !== 'string') return '';
    return normalizeText(value.replace(/[,;]/g, ' ').replace(/\s+/g, ' '), TAG_MAX_LENGTH * 2).trim().slice(0, TAG_MAX_LENGTH).trim();
}

export function sanitizeTags(value) {
    const list = Array.isArray(value) ? value : [];
    const seen = new Set();
    const out = [];
    for (const raw of list) {
        const tag = sanitizeTag(raw);
        const key = tag.toLowerCase();
        if (!tag || seen.has(key)) continue;
        seen.add(key);
        out.push(tag);
        if (out.length === TAG_MAX_COUNT) break;
    }
    return out;
}

// #932: rename or merge one tag in a record's list. Every spelling of `from`,
// and of `to` itself, becomes `to` exactly, so a merge into an existing tag
// leaves one spelling. Returns the new list, or null when `from` is not there
// (or either name is empty once cleaned).
export function renameTagInList(tags, from, to) {
    const want = sanitizeTag(from).toLowerCase();
    const next = sanitizeTag(to);
    if (!want || !next || !Array.isArray(tags)) return null;
    const lower = tag => (typeof tag === 'string' ? sanitizeTag(tag).toLowerCase() : '');
    if (!tags.some(tag => lower(tag) === want)) return null;
    const nextKey = next.toLowerCase();
    return sanitizeTags(tags.map(tag => (lower(tag) === want || lower(tag) === nextKey ? next : tag)));
}

export function sanitizeDebt(record, idFallback) {
    const debtType = record?.debtType === 'fixedAmount' || record?.debtType === 'retirementLoan' ? record.debtType : 'creditCard';
    const isLoan = debtType === 'retirementLoan';
    // A term above MAX_LOAN_PAYMENTS is cleared (and so invalid), which also keeps the
    // value inside a Postgres INTEGER; the installment is rounded to cents.
    const rawLoanPayments = sanitizeInteger(record?.loanPayments, null);
    const loanPayments = rawLoanPayments !== null && rawLoanPayments <= MAX_LOAN_PAYMENTS ? rawLoanPayments : null;
    const rawPaycheckPayment = sanitizeFiniteNumber(record?.paycheckPayment, null, { min: 0, max: 1e9 });
    const paycheckPayment = rawPaycheckPayment === null ? null : Math.round(rawPaycheckPayment * 100) / 100;
    const dueDate = sanitizeInteger(record?.dueDate, null, { min: 1, max: 31 });
    const accountBalance = sanitizeFiniteNumber(record?.accountBalance, 0, { min: 0 });
    const minimumPayment = sanitizeFiniteNumber(record?.minimumPayment, 0, { min: 0 });
    const originalBalance = sanitizeFiniteNumber(record?.originalBalance, accountBalance, { min: 0 });
    const originalMinimumPayment = sanitizeFiniteNumber(record?.originalMinimumPayment, minimumPayment, { min: 0 });

    const personIds = Array.isArray(record?.personIds)
        ? record.personIds.map(id => sanitizeInteger(id, null)).filter(id => id !== null)
        : [];

    // #681: a promo needs both a rate and an end date, and only applies to
    // interest-bearing (credit card / loan) debts; anything partial clears it.
    const promoRate = sanitizeFiniteNumber(record?.promoRate, null, { min: 0, max: 100 });
    const promoEndDate = sanitizeDateISO(record?.promoEndDate);
    const hasPromo = debtType === 'creditCard' && promoRate !== null && promoEndDate !== null;
    const deferredInterest = hasPromo && record?.deferredInterest === true;

    // How an ordinary debt is paid: a method other than the minimum needs an amount
    // above 0, and the minimum carries none. An amount below the minimum is kept:
    // a later minimum can rise past it (plannedDebtPayment uses the larger).
    const rawPaymentAmount = Math.round(sanitizeFiniteNumber(record?.paymentAmount, 0, { min: 0, max: 1e9 }) * 100) / 100;
    const hasPaymentMethod = debtType === 'creditCard' && rawPaymentAmount > 0
        && record?.paymentMethod !== 'minimum' && PAYMENT_METHODS.includes(record?.paymentMethod);

    // #873: a day out of range is dropped, not clamped to a date nobody entered.
    const statementDay = debtType === 'creditCard' ? parseStatementDay(record?.statementDay) : null;
    // #880: kept whatever the payment method, so changing it loses no history. A
    // backup from #874 holds one statement in two fields.
    const statements = debtType === 'creditCard'
        ? _sanitizeStatements(record?.statements === undefined
            ? [{ balance: record?.statementBalance, closedOn: record?.statementClosedOn }] : record.statements)
        : [];

    return {
        id: sanitizeInteger(record?.id, idFallback),
        name: normalizeText(record?.name, 80),
        category: normalizeText(record?.category, 40),
        debtType,
        priority: sanitizeInteger(record?.priority, null, { min: 1, max: 100 }),
        accountId: sanitizeInteger(record?.accountId, null),
        accountBalance,
        originalBalance,
        interestRate: sanitizeFiniteNumber(record?.interestRate, 0, { min: 0, max: 100 }),
        minimumPayment,
        originalMinimumPayment,
        dueDate,
        weekendRule: sanitizeWeekendRule(record?.weekendRule),
        debtStartDate: sanitizeDateISO(record?.debtStartDate),
        fixedAmount: sanitizeFiniteNumber(record?.fixedAmount, minimumPayment, { min: 0 }),
        fixedStartDate: sanitizeDateISO(record?.fixedStartDate),
        fixedEndDate: sanitizeDateISO(record?.fixedEndDate),
        creditLimit: !isLoan && record?.creditLimit != null ? sanitizeFiniteNumber(record.creditLimit, null, { min: 0 }) : null,
        updatedAt: sanitizeDateISO(record?.updatedAt),
        archived: Boolean(record?.archived ?? false),
        // #853: the days it was added and archived. A committed plan counts a debt only
        // in between; null means unknown (a debt from before 8.34.0).
        addedOn: sanitizeDateISO(record?.addedOn),
        archivedOn: record?.archived ? sanitizeDateISO(record?.archivedOn) : null,
        // 401(k) loan fields: meaningful only for a retirementLoan, null otherwise.
        retirementAccountId: isLoan ? sanitizeInteger(record?.retirementAccountId, null) : null,
        incomeId: isLoan ? sanitizeInteger(record?.incomeId, null) : null,
        loanPayments: isLoan && loanPayments >= 1 ? loanPayments : null,
        paycheckPayment: isLoan && paycheckPayment > 0 ? paycheckPayment : null,
        // The day a loan's balance went from above 0 to 0 (null while owed, and for any other debt).
        paidOffOn: isLoan && accountBalance <= 0 ? sanitizeDateISO(record?.paidOffOn) : null,
        // The day the stored balance is accurate as of: a loan's later paydays deduct from it
        // (#851) and any debt's payoff schedule counts down from it (#854).
        balanceAsOf: sanitizeDateISO(record?.balanceAsOf),
        personIds,
        ownershipSplit: sanitizeOwnershipSplit(record?.ownershipSplit, personIds),
        notes: normalizeText(record?.notes ?? '', 500),
        nextPaymentDue: sanitizeDateISO(record?.nextPaymentDue),
        promoRate: hasPromo ? promoRate : null,
        promoEndDate: hasPromo ? promoEndDate : null,
        deferredInterest,
        deferredInterestAccrued: deferredInterest
            ? sanitizeFiniteNumber(record?.deferredInterestAccrued, 0, { min: 0, max: 1e9 })
            : 0,
        paymentMethod: hasPaymentMethod ? record.paymentMethod : 'minimum',
        paymentAmount: hasPaymentMethod ? rawPaymentAmount : null,
        statementDay,
        statements,
        tags: sanitizeTags(record?.tags)
    };
}

// A card's statements (#880): { balance, closedOn }, one per closing date (the last
// one wins), oldest first, at most the latest five years. 0 is a real bill. The
// keys are in jsonb's order, so an import reports no change.
const MAX_STATEMENTS = 60;

function _sanitizeStatements(raw) {
    const byClose = new Map();
    for (const s of Array.isArray(raw) ? raw : []) {
        const balance = sanitizeFiniteNumber(s?.balance, -1, { max: 1e9 });
        const closedOn = _realDateISO(s?.closedOn);
        if (balance >= 0 && closedOn) byClose.set(closedOn, { balance: Math.round(balance * 100) / 100, closedOn });
    }
    return [...byClose.values()].sort((a, b) => a.closedOn.localeCompare(b.closedOn)).slice(-MAX_STATEMENTS);
}

// A retirementLoan is valid when its account exists and is a 401(k) Retirement
// account, its income exists and belongs to the account's owner (either side
// unassigned is allowed), and the term and installment are real numbers. Any
// other debt type is valid. `accounts` and `incomes` are the lists the links
// are resolved against.
export function isValidRetirementLoan(debt, accounts, incomes) {
    if (!debt || debt.debtType !== 'retirementLoan') return true;
    const account = (Array.isArray(accounts) ? accounts : []).find(a => a && a.id === debt.retirementAccountId);
    if (!account || account.type !== 'Retirement' || account.retirementSubtype !== '401k') return false;
    const income = (Array.isArray(incomes) ? incomes : []).find(i => i && i.id === debt.incomeId);
    if (!income) return false;
    const owners = Array.isArray(account.personIds) ? account.personIds : [];
    if (owners.length > 0 && income.personId !== null && income.personId !== undefined && !owners.includes(income.personId)) return false;
    if (!Number.isInteger(debt.loanPayments) || debt.loanPayments < 1 || debt.loanPayments > MAX_LOAN_PAYMENTS) return false;
    return typeof debt.paycheckPayment === 'number' && debt.paycheckPayment >= 0.01;
}

// The loan carries its 401(k) owner: personIds from the account (with the
// account's split when there are several owners, otherwise none). An account
// with no owner leaves the loan's own people untouched.
export function withLoanOwner(debt, account) {
    const owners = Array.isArray(account?.personIds) ? account.personIds : [];
    if (owners.length === 0) return debt;
    return { ...debt, personIds: [...owners], ownershipSplit: owners.length > 1 ? (account.ownershipSplit ?? null) : null };
}

// The debt as a plain credit card with the four loan fields and paidOffOn cleared
// (an import whose loan cannot be resolved keeps the debt rather than dropping it);
// balanceAsOf is kept, since it dates the balance of every debt.
export function asPlainDebt(debt) {
    return { ...debt, debtType: 'creditCard', retirementAccountId: null, incomeId: null, loanPayments: null, paycheckPayment: null, paidOffOn: null };
}

const INCOME_CATEGORIES = ['Salary', 'Freelance', 'Rental', 'Investment', 'Other'];

export function sanitizeIncome(record, idFallback) {
    const rawFreq = record?.frequency;
    const frequency = ['weekly', 'biweekly', 'bi-weekly', 'twice_monthly', 'monthly'].includes(rawFreq)
        ? (rawFreq === 'bi-weekly' ? 'biweekly' : rawFreq)
        : 'monthly';
    const firstPayDate = sanitizeDateISO(record?.firstPayDate || record?.firstDate);
    // #679: optional inclusive end date. One before the first payday is
    // meaningless, so it is dropped (not clamped), like a bonus's recurUntil.
    const rawEnd = sanitizeDateISO(record?.endDate);
    const endDate = rawEnd && firstPayDate && rawEnd >= firstPayDate ? rawEnd : null;
    return {
        id: sanitizeInteger(record?.id, idFallback),
        name: normalizeText(record?.name, 80),
        amount: sanitizeFiniteNumber(record?.amount, 0, { min: 0 }),
        firstPayDate,
        endDate,
        frequency,
        category: INCOME_CATEGORIES.includes(record?.category) ? record.category : 'Salary',
        isVariable: Boolean(record?.isVariable ?? false),
        accountId: sanitizeInteger(record?.accountId, null),
        personId: sanitizeInteger(record?.personId, null),
        retirementAccountId: sanitizeInteger(record?.retirementAccountId, null),
        updatedAt: sanitizeDateISO(record?.updatedAt),
        // #251: optional tax withholding percent — 0 (no withholding) is the
        // safe default, so legacy records without this field are unaffected.
        withholdingPercent: sanitizeFiniteNumber(record?.withholdingPercent, 0, { min: 0, max: 99.9 }),
        // #678: effective-dated amounts; income amounts must stay positive.
        amountChanges: sanitizeAmountChanges(record?.amountChanges, { min: 0.01 })
    };
}

// An income's retirementAccountId links its pay to a 401(k) account. Valid when
// there is no link, or the linked account exists, is a 401(k) Retirement
// account, and either has no owner (unassigned) or is owned by the income's
// person. `accounts` is the list the link is resolved against.
export function isValidIncomeAccountLink(income, accounts) {
    const linkId = income ? income.retirementAccountId : null;
    if (linkId === null || linkId === undefined) return true;
    const account = (Array.isArray(accounts) ? accounts : []).find(a => a && a.id === linkId);
    if (!account || account.type !== 'Retirement' || account.retirementSubtype !== '401k') return false;
    const owners = Array.isArray(account.personIds) ? account.personIds : [];
    if (owners.length === 0) return true;
    return owners.includes(income.personId);
}

// The income unchanged when its 401(k) link is still valid against `accounts`,
// otherwise a copy with the link cleared. Shared by the person-delete and the
// account owner-change paths.
export function withValidIncomeAccountLink(income, accounts) {
    return isValidIncomeAccountLink(income, accounts) ? income : { ...income, retirementAccountId: null };
}

export function sanitizeBonus(record, idFallback) {
    const date = sanitizeDateISO(record?.date);
    // #290: recurUntil only means something on an annual bonus, and an end
    // before the first occurrence is meaningless, so it is dropped (not clamped).
    const recurringAnnually = record?.recurringAnnually === true;
    const rawUntil = recurringAnnually ? sanitizeDateISO(record?.recurUntil) : null;
    const recurUntil = rawUntil && date && rawUntil >= date ? rawUntil : null;
    return {
        id: sanitizeInteger(record?.id, idFallback),
        name: normalizeText(record?.name, 80),
        amount: sanitizeFiniteNumber(record?.amount, 0, { min: 0 }),
        date,
        category: normalizeText(record?.category, 40) || 'Other',
        accountId: sanitizeInteger(record?.accountId, null),
        purpose: (record?.purpose === 'cashFlow' || record?.purpose === 'savings') ? record.purpose : null,
        recurringAnnually,
        recurUntil
    };
}

export function sanitizeBill(record, idFallback) {
    return {
        id: sanitizeInteger(record?.id, idFallback),
        name: normalizeText(record?.name, 80),
        amount: sanitizeFiniteNumber(record?.amount, 0, { min: 0 }),
        dueDay: sanitizeInteger(record?.dueDay, null, { min: 1, max: 31 }),
        category: normalizeText(record?.category, 40) || 'Other',
        accountId: sanitizeInteger(record?.accountId, null)
    };
}

export function sanitizeExpense(record, idFallback) {
    const date = sanitizeDateISO(record?.date);
    return {
        id: sanitizeInteger(record?.id, idFallback),
        name: normalizeText(record?.name, 80),
        budgetAmount: sanitizeFiniteNumber(record?.budgetAmount, 0, { min: 0 }),
        date: date ? new Date(`${date}T00:00:00`) : null,
        category: normalizeText(record?.category, 40) || 'Other',
        accountId: sanitizeInteger(record?.accountId, null)
    };
}

export function sanitizeLedgerOverrides(overrides, warnings) {
    const out = {};
    if (!overrides || typeof overrides !== 'object') return out;
    for (const [key, value] of Object.entries(overrides)) {
        if (!key || typeof key !== 'string') continue;
        const amount = sanitizeFiniteNumber(value?.amount, NaN);
        if (!Number.isFinite(amount)) {
            if (warnings) warnings.push({ recordType: 'Ledger Override', recordName: key, kind: 'rejected', reason: 'Missing or invalid amount — override was not imported.' });
            continue;
        }
        const sanitized = {
            amount,
            originalAmount: sanitizeFiniteNumber(value?.originalAmount, null),
            transactionName: normalizeText(value?.transactionName, 120) || null,
            accountId: sanitizeInteger(value?.accountId, null),
            date: sanitizeDateISO(value?.date),
            updatedAt: sanitizeTimestampISO(value?.updatedAt) || new Date().toISOString(),
            memo: normalizeText(value?.memo, 500) || ''
        };
        out[key] = sanitized;
        // updatedAt is always reformatted/regenerated, not a user-fixable coercion — excluded from diffing.
        _diffFields(warnings, 'Ledger Override', key, value, sanitized, ['updatedAt']);
    }
    return out;
}

// #249: Home Purchase Planning is a single nullable plan object (not a
// record array/map) — null means "no plan set up yet", mirroring how
// retirementTargetDate round-trips as a bare scalar rather than a collection.
export function sanitizeHomePurchasePlan(raw, warnings) {
    if (!raw || typeof raw !== 'object') return null;
    const targetHomePrice = sanitizeFiniteNumber(raw.targetHomePrice, NaN, { min: 0 });
    if (!Number.isFinite(targetHomePrice) || targetHomePrice <= 0) {
        if (warnings && raw) {
            warnings.push({ recordType: 'Home Purchase Plan', recordName: 'Home Purchase Plan', kind: 'rejected', reason: 'Missing or invalid target home price — plan was not imported.' });
        }
        return null;
    }
    const sanitized = {
        targetHomePrice,
        targetDownPaymentPct: sanitizeFiniteNumber(raw.targetDownPaymentPct, 20, { min: 0, max: 100 }),
        currentSavings: sanitizeFiniteNumber(raw.currentSavings, 0, { min: 0 }),
        monthlyContribution: sanitizeFiniteNumber(raw.monthlyContribution, 0, { min: 0 }),
        housingCostEstimate: sanitizeFiniteNumber(raw.housingCostEstimate, 0, { min: 0 }),
        notes: normalizeText(raw.notes, 500) || ''
    };
    _diffFields(warnings, 'Home Purchase Plan', 'Home Purchase Plan', raw, sanitized);
    return sanitized;
}

// 'YYYY-MM' in a sensible range, else null.
export function sanitizeMonth(raw) {
    return typeof raw === 'string' && /^(19|20|21)[0-9][0-9]-(0[1-9]|1[0-2])$/.test(raw) ? raw : null;
}

const _monthNumber = iso => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7));

// #853: the payoff plan the user committed to: its inputs, or null for none or
// anything unusable. It starts in the month it was committed or the next one.
export function sanitizeCommittedPlan(raw, warnings, isNested = false) {
    if (!raw) return null;
    const reject = () => {
        if (warnings) warnings.push({ recordType: 'Committed Plan', recordName: 'Committed Plan', kind: 'rejected', reason: 'Missing or invalid values — the plan was not imported.' });
        return null;
    };
    if (typeof raw !== 'object' || Array.isArray(raw)) return reject();
    const monthlyPayment = sanitizeFiniteNumber(raw.monthlyPayment, 0, { min: 0 });
    const startMonth = sanitizeMonth(raw.startMonth);
    const committedOn = sanitizeDateISO(raw.committedOn);
    if (!PLAN_STRATEGIES.includes(raw.strategy) || !(monthlyPayment > 0) || !startMonth || !sanitizeMonth(committedOn?.slice(0, 7))) return reject();
    const wait = _monthNumber(startMonth) - _monthNumber(committedOn);
    if (wait !== 0 && wait !== 1) return reject();
    const lumpSums = (Array.isArray(raw.lumpSums) ? raw.lumpSums : [])
        .map(entry => ({ month: sanitizeMonth(entry?.month), amount: sanitizeFiniteNumber(entry?.amount, 0, { min: 0 }) }))
        .filter(entry => entry.month !== null && entry.month >= startMonth && entry.amount > 0)
        .slice(0, MAX_LUMP_SUMS);
    const plan = { strategy: raw.strategy, monthlyPayment, lumpSums, startMonth, committedOn };
    // The plan this one replaced pays the months before the start. Only one is kept.
    if (isNested || !raw.previous) return plan;
    const previous = sanitizeCommittedPlan(raw.previous, undefined, true);
    return previous && previous.startMonth < startMonth ? { ...plan, previous } : plan;
}

export const BUDGET_CATEGORY_MAX_ENTRIES = 200;
export const BUDGET_CATEGORY_MAX_AMOUNT = 1e9;
const _BUDGET_FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

// Issue #255: explicit per-category monthly budgets, keyed by category name.
// Invalid entries are dropped (never coerced) so a malformed import can't
// silently turn into a $0 budget.
export function sanitizeBudgetCategories(raw, warnings) {
    const out = {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
    const reject = (name, reason) => {
        if (warnings) warnings.push({ recordType: 'Category Budget', recordName: name, kind: 'rejected', reason });
    };
    let count = 0;
    for (const key of Object.keys(raw)) {
        const name = normalizeText(key, 40);
        if (!name || _BUDGET_FORBIDDEN_KEYS.has(name) || _BUDGET_FORBIDDEN_KEYS.has(key)) {
            reject(String(key).slice(0, 40) || '(blank)', 'Invalid category name — budget was not imported.');
            continue;
        }
        const entry = raw[key];
        const mode = entry && typeof entry === 'object' ? entry.mode : null;
        if (mode !== 'fixed' && mode !== 'derived') {
            reject(name, 'Unknown budget mode — budget was not imported.');
            continue;
        }
        let amount = 0;
        if (mode === 'fixed') {
            const usable = (typeof entry.amount === 'number' || typeof entry.amount === 'string') && String(entry.amount).trim() !== '';
            const n = usable ? Number(entry.amount) : NaN;
            if (!Number.isFinite(n) || n < 0) {
                reject(name, 'Missing, negative or non-numeric amount — budget was not imported.');
                continue;
            }
            amount = Math.min(n, BUDGET_CATEGORY_MAX_AMOUNT);
        }
        if (!Object.prototype.hasOwnProperty.call(out, name)) {
            if (count >= BUDGET_CATEGORY_MAX_ENTRIES) {
                reject(name, `Too many category budgets (max ${BUDGET_CATEGORY_MAX_ENTRIES}) — budget was not imported.`);
                continue;
            }
            count++;
        }
        const clean = { mode, amount };
        // #687: optional rollover. Both fields or neither; a bad pair drops the
        // rollover (never coerced) and keeps the budget.
        if (entry.rollover !== undefined || entry.rolloverStart !== undefined) {
            if (isValidRolloverMode(entry.rollover) && isValidRolloverStart(entry.rolloverStart)) {
                clean.rollover = entry.rollover;
                clean.rolloverStart = entry.rolloverStart;
            } else {
                reject(name, 'Invalid rollover mode or start month — rollover was not imported (the budget was).');
            }
        }
        out[name] = clean;
    }
    return out;
}

export function sanitizeLedgerClearedTransactions(entries, warnings) {
    const out = {};
    if (!entries || typeof entries !== 'object') return out;
    for (const [key, value] of Object.entries(entries)) {
        if (!key || typeof key !== 'string') continue;
        const clearedAt = sanitizeTimestampISO(value?.clearedAt);
        if (!clearedAt) {
            if (warnings) warnings.push({ recordType: 'Ledger Cleared Flag', recordName: key, kind: 'rejected', reason: 'Missing or invalid clearedAt — flag was not imported.' });
            continue;
        }
        const postedDate = sanitizePostedDate(value?.postedDate, key);
        out[key] = postedDate ? { clearedAt, postedDate } : { clearedAt };
    }
    return out;
}

export function sanitizeRecurringTemplate(record, idFallback) {
    const skippedMonths = Array.isArray(record?.skippedMonths) ? record.skippedMonths.filter(m => /^\d{4}-\d{2}$/.test(m)) : [];
    const paidMonths = Array.isArray(record?.paidMonths) ? record.paidMonths.filter(m => /^\d{4}-\d{2}$/.test(m)) : [];
    const paidAmounts = {};
    if (record?.paidAmounts && typeof record.paidAmounts === 'object' && !Array.isArray(record.paidAmounts)) {
        for (const [k, v] of Object.entries(record.paidAmounts)) {
            if (/^\d{4}-\d{2}$/.test(k)) {
                const amt = sanitizeFiniteNumber(v, null, { min: 0 });
                if (amt !== null && !isNaN(amt)) paidAmounts[k] = amt;
            }
        }
    }
    const frequency = ['weekly', 'biweekly', 'monthly', 'quarterly', 'yearly', 'biennial'].includes(record?.frequency) ? record.frequency : 'monthly';
    const type = ['subscription', 'reimbursement', 'transfer', 'income'].includes(record?.type) ? record.type : 'subscription';
    return {
        id: sanitizeInteger(record?.id, idFallback),
        name: normalizeText(record?.name, 80),
        type,
        amount: sanitizeFiniteNumber(record?.amount, 0, { min: 0 }),
        frequency,
        dayOfMonth: sanitizeInteger(record?.dayOfMonth, null, { min: 1, max: 31 }),
        weekendRule: sanitizeWeekendRule(record?.weekendRule),
        category: normalizeText(record?.category, 40) || 'Other',
        accountId: sanitizeInteger(record?.accountId, null),
        targetAccountId: sanitizeInteger(record?.targetAccountId, null),
        startDate: sanitizeDateISO(record?.startDate),
        endDate: sanitizeDateISO(record?.endDate),
        paused: Boolean(record?.paused),
        pauseUntil: sanitizeDateISO(record?.pauseUntil),
        archived: Boolean(record?.archived),
        skippedMonths,
        paidMonths,
        paidAmounts,
        // #678: effective-dated amounts ($0 allowed, per zeroAmountPolicy).
        amountChanges: sanitizeAmountChanges(record?.amountChanges),
        // #939: subscription review. null follows the category; 'always' only
        // means something on a subscription-type template.
        subscriptionReview: _subscriptionReview(record?.subscriptionReview, type),
        lastReviewedOn: _isoOrNull(record?.lastReviewedOn),
        trialEndsOn: _isoOrNull(record?.trialEndsOn),
        cancelBy: _isoOrNull(record?.cancelBy),
        tags: sanitizeTags(record?.tags)
    };
}

function _isoOrNull(value) {
    const iso = sanitizeDateISO(value);
    return iso && isValidIsoDate(iso) ? iso : null;
}

function _subscriptionReview(value, type) {
    if (value === 'never') return 'never';
    if (value === 'always' && type === 'subscription') return 'always';
    return null;
}

export function sanitizeEmergencyFund(record, idFallback) {
    return {
        id: sanitizeInteger(record?.id, idFallback),
        accountId: sanitizeInteger(record?.accountId, null),
        targetAmount: sanitizeFiniteNumber(record?.targetAmount, 0, { min: 0 }),
        currentAmount: sanitizeFiniteNumber(record?.currentAmount, 0, { min: 0 }),
        monthlyContribution: sanitizeFiniteNumber(record?.monthlyContribution, 0, { min: 0 }),
        autoContribute: Boolean(record?.autoContribute),
        autoSyncBalance: Boolean(record?.autoSyncBalance),
        notes: normalizeText(record?.notes, 200)
    };
}

export function sanitizeSinkingFund(record, idFallback) {
    const allocationMethod = ['fixed', 'annual', 'target_date'].includes(record?.allocationMethod) ? record.allocationMethod : 'fixed';
    return {
        id: sanitizeInteger(record?.id, idFallback),
        name: normalizeText(record?.name, 80),
        allocationMethod,
        monthlyAllocation: sanitizeFiniteNumber(record?.monthlyAllocation, 0, { min: 0 }),
        targetAmount: sanitizeFiniteNumber(record?.targetAmount, 0, { min: 0 }),
        // #680: the goal date, kept only for the target_date method.
        targetDate: allocationMethod === 'target_date' && isValidIsoDate(sanitizeDateISO(record?.targetDate)) ? sanitizeDateISO(record.targetDate) : null,
        currentAmount: sanitizeFiniteNumber(record?.currentAmount, 0, { min: 0 }),
        autoContribute: Boolean(record?.autoContribute),
        accountId: sanitizeInteger(record?.accountId, null),
        notes: normalizeText(record?.notes, 200),
        order: sanitizeInteger(record?.order, 0),
        archived: Boolean(record?.archived),
        completedDate: sanitizeDateISO(record?.completedDate)
    };
}

export function sanitizeNetWorthSnapshot(record) {
    const date = sanitizeDateISO(record?.date);
    if (!date) return null;
    const totalAssets = sanitizeFiniteNumber(record?.totalAssets, 0);
    const totalLiabilities = sanitizeFiniteNumber(record?.totalLiabilities, 0);
    const netWorth = sanitizeFiniteNumber(record?.netWorth, totalAssets - totalLiabilities);
    return {
        date,
        totalAssets,
        totalLiabilities,
        netWorth,
        debtPaymentMade: sanitizeFiniteNumber(record?.debtPaymentMade, 0, { min: 0 }),
        incomeReceived: sanitizeFiniteNumber(record?.incomeReceived, 0, { min: 0 }),
        source: record?.source === 'manual' ? 'manual' : 'auto',
        // #936: null = saved before assets existed (the trend overlays property).
        propertyAssets: sanitizeFiniteNumber(record?.propertyAssets, null, { min: 0 })
    };
}

export function sanitizeForecastSettings(record) {
    const rawRange = sanitizeInteger(record?.rangeMonths, 1);
    return {
        rangeMonths: [1, 2, 3, 6, 12].includes(rawRange) ? rawRange : 1,
        accountId: record?.accountId === 'total' ? 'total' : (normalizeText(record?.accountId, 30) || 'total'),
        notableThresholdPct: sanitizeFiniteNumber(record?.notableThresholdPct, 130, { min: 100, max: 500 })
    };
}

// The page sizes the Ledger offers (#571).
export const LEDGER_PAGE_SIZES = [10, 25, 50, 100];

// One definition of the persisted Ledger filter state (#571), shared by the
// import path and the plan-settings route. dateRangeDefault differs: the
// client falls back to 'around7', the route has always stored 'all'.
export function sanitizeLedgerSettings(record, dateRangeDefault = 'around7') {
    const pageSize = sanitizeInteger(record?.pageSize, 25);
    return {
        accountFilter: normalizeText(record?.accountFilter, 20) || 'all',
        dateRange: normalizeText(record?.dateRange, 20) || dateRangeDefault,
        sortKey: normalizeText(record?.sortKey, 20) || 'date',
        sortDir: record?.sortDir === 'asc' ? 'asc' : 'desc',
        clearedFilter: ['all', 'uncleared', 'cleared'].includes(record?.clearedFilter) ? record.clearedFilter : 'all',
        categoryFilter: normalizeText(record?.categoryFilter, 40) || 'all',
        tagFilter: record?.tagFilter === 'all' ? 'all' : (sanitizeTag(record?.tagFilter) || 'all'), // #932
        pageSize: LEDGER_PAGE_SIZES.includes(pageSize) ? pageSize : 25
    };
}

// #587: in-progress reconciliations, one per account, stored on the server
// (plan_settings.recon_drafts) so a review started on one device resumes on
// another. { [accountId]: { statementBalance, statementStartDate,
// statementEndDate, note, clearedTxIds, savedAt } }. Keys are positive integer
// account ids; anything else, and every value that isn't an object, is dropped.
export const RECON_DRAFTS_MAX_ACCOUNTS = 50;
export const RECON_DRAFT_MAX_CLEARED = 2000;
export const RECON_DRAFT_KEY_MAX = 200;

export function sanitizeReconDraft(record) {
    if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
    // The statement balance is kept as typed (the input's string value), so a
    // half-typed "12." resumes exactly; numbers are accepted too.
    const rawBalance = record.statementBalance;
    const statementBalance = typeof rawBalance === 'number' && Number.isFinite(rawBalance)
        ? String(rawBalance)
        : normalizeText(typeof rawBalance === 'string' ? rawBalance : '', 30);
    const seen = new Set();
    const clearedTxIds = [];
    for (const id of Array.isArray(record.clearedTxIds) ? record.clearedTxIds : []) {
        if (typeof id !== 'string') continue;
        const key = normalizeText(id, RECON_DRAFT_KEY_MAX);
        if (!key || key.length !== id.length || seen.has(key)) continue;
        seen.add(key);
        clearedTxIds.push(key);
        if (clearedTxIds.length >= RECON_DRAFT_MAX_CLEARED) break;
    }
    const savedAt = typeof record.savedAt === 'string' && !Number.isNaN(new Date(record.savedAt).getTime())
        ? new Date(record.savedAt).toISOString()
        : null;
    return {
        statementBalance,
        statementStartDate: sanitizeDateISO(record.statementStartDate),
        statementEndDate: sanitizeDateISO(record.statementEndDate),
        note: normalizeText(record.note, 200),
        clearedTxIds,
        savedAt
    };
}

export function sanitizeReconDrafts(record) {
    const out = {};
    if (!record || typeof record !== 'object' || Array.isArray(record)) return out;
    let count = 0;
    for (const [key, value] of Object.entries(record)) {
        if (!/^[1-9]\d{0,15}$/.test(key) || !Number.isSafeInteger(Number(key))) continue;
        const draft = sanitizeReconDraft(value);
        if (!draft) continue;
        out[key] = draft;
        if (++count >= RECON_DRAFTS_MAX_ACCOUNTS) break;
    }
    return out;
}

export function sanitizeSetting(record) {
    const key = normalizeText(record?.key, 60);
    if (!key) return null;
    const rawValue = record?.value;
    let value;
    if (typeof rawValue === 'boolean' || typeof rawValue === 'number') {
        value = rawValue;
    } else if (typeof rawValue === 'string') {
        value = normalizeText(rawValue, 200);
    } else {
        return null;
    }
    return { key, value };
}

export function sanitizeReconciliation(record, idFallback) {
    const createdAt = typeof record?.createdAt === 'string' && !Number.isNaN(new Date(record.createdAt).getTime())
        ? record.createdAt
        : new Date().toISOString();
    // Statement range (issue #275) is null on legacy records; an inverted range drops the start.
    const statementEndDate = sanitizeDateISO(record?.statementEndDate);
    const rawStart = sanitizeDateISO(record?.statementStartDate);
    const statementStartDate = rawStart && statementEndDate && rawStart > statementEndDate ? null : rawStart;
    return {
        id: sanitizeInteger(record?.id, idFallback),
        accountId: sanitizeInteger(record?.accountId, null),
        date: sanitizeDateISO(record?.date) || todayISO(),
        statementStartDate,
        statementEndDate,
        previousBalance: sanitizeFiniteNumber(record?.previousBalance, 0),
        statementBalance: sanitizeFiniteNumber(record?.statementBalance, NaN),
        difference: sanitizeFiniteNumber(record?.difference, 0),
        note: normalizeText(record?.note, 200),
        createdAt
    };
}

export function sanitizeTransfer(record, idFallback) {
    const createdAt = typeof record?.createdAt === 'string' && !Number.isNaN(new Date(record.createdAt).getTime())
        ? record.createdAt
        : new Date().toISOString();
    return {
        id: sanitizeInteger(record?.id, idFallback),
        fromAccountId: sanitizeInteger(record?.fromAccountId, null),
        toAccountId: sanitizeInteger(record?.toAccountId, null),
        // No min clamp here -- sanitizeFiniteNumber's min option clamps up to
        // the floor rather than rejecting, which would silently turn a
        // negative/zero amount into a valid 0.01 transfer. The keepFn in
        // sanitizeParsedState's _sanitizeRecordArray call rejects non-positive
        // amounts outright instead.
        amount: sanitizeFiniteNumber(record?.amount, NaN),
        date: sanitizeDateISO(record?.date) || todayISO(),
        memo: normalizeText(record?.memo, 200),
        createdAt
    };
}

// #688: splits are `[{ category, amount, memo? }]`, or null for an unsplit
// record. Junk shapes (non-objects) are dropped; a split with no category or a
// non-numeric amount is KEPT (category '' / amount NaN) so
// isValidManualTransaction() rejects the whole record rather than silently
// shrinking the list into one that still balances. A non-array value (junk)
// becomes `false`, which the validator also rejects; absent/null/[] is null.
// Amounts round to cents; they keep the parent's sign (see manualSplits.js).
export function sanitizeManualSplits(value) {
    if (value === null || value === undefined) return null;
    if (!Array.isArray(value)) return false;
    if (value.length === 0) return null;
    return value
        .filter(s => s && typeof s === 'object' && !Array.isArray(s))
        .slice(0, MANUAL_SPLIT_MAX + 1)
        .map(s => {
            const out = {
                category: normalizeText(s.category, 40),
                amount: sanitizeFiniteNumber(s.amount, NaN)
            };
            if (Number.isFinite(out.amount)) out.amount = Math.round(out.amount * 100) / 100;
            const memo = normalizeText(s.memo, 200);
            if (memo) out.memo = memo;
            return out;
        });
}

// True when `splits` is a valid split list for a parent of `amount`: 2 to 20
// parts, each with a category and a finite, non-zero amount of the parent's
// sign within the 1e9 cap, summing EXACTLY to the parent in integer cents.
function _validManualSplits(splits, amount) {
    if (!Array.isArray(splits) || splits.length < MANUAL_SPLIT_MIN || splits.length > MANUAL_SPLIT_MAX) return false;
    let cents = 0;
    for (const s of splits) {
        if (!s || !s.category || !Number.isFinite(s.amount) || s.amount === 0 || Math.abs(s.amount) > 1e9) return false;
        if ((s.amount > 0) !== (amount > 0)) return false;
        cents += toCents(s.amount);
    }
    return cents === toCents(amount);
}

// Manual one-off transaction (#584): a dated actual the user entered in the
// Ledger. `amount` is signed (negative = money out); the UI takes a direction
// plus a positive amount. Like sanitizeTransfer there is no clamp: an invalid
// amount stays NaN so isValidManualTransaction() rejects it instead of
// silently turning it into a different amount.
export function sanitizeManualTransaction(record, idFallback) {
    const createdAt = typeof record?.createdAt === 'string' && !Number.isNaN(new Date(record.createdAt).getTime())
        ? record.createdAt
        : new Date().toISOString();
    return {
        id: sanitizeInteger(record?.id, idFallback),
        accountId: sanitizeInteger(record?.accountId, null),
        date: sanitizeDateISO(record?.date) || todayISO(),
        amount: sanitizeFiniteNumber(record?.amount, NaN),
        name: normalizeText(record?.name, 100),
        category: normalizeText(record?.category, 40) || 'Other',
        memo: normalizeText(record?.memo, 200),
        splits: sanitizeManualSplits(record?.splits),
        tags: sanitizeTags(record?.tags),
        createdAt
    };
}

// The single validity rule for a manual transaction, shared by import
// (sanitizeParsedState) and the server route: an account, a name and a
// finite, non-zero amount within the app's 1e9 cap, and (#688) splits, when
// present, that sum exactly to the amount.
export function isValidManualTransaction(tx) {
    if (!(!!tx && tx.accountId !== null && !!tx.name
        && Number.isFinite(tx.amount) && tx.amount !== 0 && Math.abs(tx.amount) <= 1e9)) return false;
    // #688: no splits is valid; present splits must balance the amount.
    if (tx.splits === null || tx.splits === undefined) return true;
    return _validManualSplits(tx.splits, tx.amount);
}

// Posted transaction (#690, #810): a stored row for an occurrence that actually
// happened. `sourceType` is the Ledger row type of the template it came from;
// `sourceId` is an opaque id (no foreign key: the row outlives its source) and
// is null only for an imported row whose source could not be mapped.
// `amount` is signed for this account's leg. Like manual transactions there is
// no clamp: an invalid amount stays NaN and an unknown type stays '' so
// isValidPostedTransaction() rejects the record instead of rewriting it.
export const POSTED_SOURCE_TYPES = ['income', 'bonus', 'debt', 'bill', 'expense', 'transfer', 'recurring', 'savings'];

function _optionalText(value, maxLen) {
    const text = normalizeText(value, maxLen);
    return text || null;
}

// sanitizeDateISO checks the shape only ('2026-02-30' passes, and Postgres
// would reject it), so a posted date also has to round-trip through the calendar.
function _realDateISO(value) {
    const iso = sanitizeDateISO(value);
    if (!iso) return null;
    const [y, m, d] = iso.split('-').map(Number);
    const check = new Date(Date.UTC(y, m - 1, d));
    return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d ? iso : null;
}

export function sanitizePostedTransaction(record, idFallback) {
    const occurrenceDate = _realDateISO(record?.occurrenceDate);
    const clearedAt = typeof record?.clearedAt === 'string' && !Number.isNaN(new Date(record.clearedAt).getTime())
        ? record.clearedAt
        : new Date().toISOString();
    const createdAt = typeof record?.createdAt === 'string' && !Number.isNaN(new Date(record.createdAt).getTime())
        ? record.createdAt
        : new Date().toISOString();
    return {
        id: sanitizeInteger(record?.id, idFallback),
        accountId: sanitizeInteger(record?.accountId, null),
        sourceType: POSTED_SOURCE_TYPES.includes(record?.sourceType) ? record.sourceType : '',
        sourceId: sanitizeInteger(record?.sourceId, null),
        occurrenceDate,
        postedDate: _realDateISO(record?.postedDate) || occurrenceDate,
        amount: sanitizeFiniteNumber(record?.amount, NaN),
        name: normalizeText(record?.name, 100),
        category: normalizeText(record?.category, 40) || 'Other',
        memo: normalizeText(record?.memo, 200),
        clearedAt,
        transferGroupId: _optionalText(record?.transferGroupId, 40),
        autoPosted: record?.autoPosted === true,
        bankRef: _optionalText(record?.bankRef, 100),
        counterpartAccountId: sanitizeInteger(record?.counterpartAccountId, null),
        tags: sanitizeTags(record?.tags),
        createdAt
    };
}

// The single validity rule for a posted transaction, shared by import
// (sanitizeParsedState) and the server route: an account, a known source type,
// a real occurrence date, a name, and a finite, non-zero amount within the
// app's 1e9 cap.
export function isValidPostedTransaction(tx) {
    return !!tx && tx.accountId !== null && POSTED_SOURCE_TYPES.includes(tx.sourceType)
        && !!tx.occurrenceDate && !!tx.postedDate && !!tx.name
        && Number.isFinite(tx.amount) && tx.amount !== 0 && Math.abs(tx.amount) <= 1e9;
}

// One occurrence's identity: mirrors the legacy Ledger key and the table's
// unique index.
export function postedTransactionKey(tx) {
    return [tx.sourceType, tx.sourceId, tx.accountId, tx.occurrenceDate].join('|');
}

// The single validity rules for transfers, reconciliations and recurring
// templates (#568, #569), shared by import (sanitizeParsedState) and the
// server routes, like isValidManualTransaction.
export function isValidTransfer(t) {
    return !!t && t.fromAccountId !== null && t.toAccountId !== null && t.fromAccountId !== t.toAccountId
        && Number.isFinite(t.amount) && t.amount > 0 && t.amount <= 1e9;
}

export function isValidReconciliation(r) {
    return !!r && r.accountId !== null && Number.isFinite(r.statementBalance);
}

// A name is required; a transfer template also needs a distinct target
// account and a positive amount, including every scheduled amount change
// (#678); the Ledger would otherwise post a one-legged outflow. Other types
// keep allowing $0: that is the user's zeroAmountPolicy
// (#412), enforced client-side.
export function isValidRecurringTemplate(r) {
    if (!r || !r.name) return false;
    if (r.type === 'transfer') {
        return r.targetAccountId !== null && r.targetAccountId !== r.accountId && r.amount > 0
            && (r.amountChanges || []).every(c => c.amount > 0);
    }
    return true;
}

export function sanitizePlanHistoryEntry(record, idFallback) {
    const createdAt = typeof record?.createdAt === 'string' && !Number.isNaN(new Date(record.createdAt).getTime())
        ? record.createdAt
        : new Date().toISOString();
    return {
        id: sanitizeInteger(record?.id, idFallback),
        monthlyPayment: sanitizeFiniteNumber(record?.monthlyPayment, 0, { min: 0 }),
        strategy: normalizeText(record?.strategy, 30) || null,
        totalInterest: sanitizeFiniteNumber(record?.totalInterest, 0, { min: 0 }),
        monthsToPayOff: sanitizeInteger(record?.monthsToPayOff, 0, { min: 0 }),
        payoffDate: sanitizeDateISO(record?.payoffDate),
        totalDebt: sanitizeFiniteNumber(record?.totalDebt, 0, { min: 0 }),
        // #312: per-debt results for the comparison; older entries have none.
        debts: sanitizePlanHistoryDebts(record?.debts),
        createdAt
    };
}

// #312: the per-debt part of a Plan History entry. Entries that aren't
// objects are dropped; the list is capped at 200.
export function sanitizePlanHistoryDebts(list) {
    if (!Array.isArray(list)) return [];
    return list
        .filter(d => d !== null && typeof d === 'object' && !Array.isArray(d))
        .slice(0, 200)
        .map(d => {
            const payoff = sanitizeDateISO(d.payoffDate);
            return {
                debtId: sanitizeInteger(d.debtId, null),
                name: normalizeText(d.name, 80),
                payoffDate: payoff ? `${payoff.slice(0, 7)}-01` : null,
                totalInterest: sanitizeFiniteNumber(d.totalInterest, 0, { min: 0, max: 1e12 }),
            };
        });
}

// #936: physical assets (a home, a vehicle, ...), a collection apart from
// accounts so no cash figure ever reads them. The value model starts from the
// latest entered value; the defaults follow the subtype.
export const ASSET_SUBTYPES = ['home', 'vehicle', 'land', 'valuables', 'other'];
export const ASSET_VALUE_MODELS = ['manual', 'appreciate', 'depreciate'];
export const ASSET_HISTORY_CAP = 120;
const ASSET_DEFAULT_MODEL = { home: 'appreciate', vehicle: 'depreciate' };
const ASSET_DEFAULT_RATE = { home: 3, vehicle: 15 };

function _assetValueHistory(raw) {
    const byDate = new Map();
    for (const e of Array.isArray(raw) ? raw : []) {
        const date = sanitizeDateISO(e?.date);
        const value = sanitizeFiniteNumber(e?.value, null, { min: 0 });
        if (!date || !isValidIsoDate(date) || value === null) continue;
        byDate.set(date, value); // a later entry for the same date wins
    }
    return [...byDate.entries()].sort((a, b) => a[0].localeCompare(b[0]))
        .slice(-ASSET_HISTORY_CAP)
        .map(([date, value]) => ({ date, value }));
}

// #946: each loan a sale settled, with its values before the sale, so Undo
// sale can put it back exactly. One entry per debt (the first wins).
export const ASSET_SETTLED_LOANS_CAP = 50;
function _assetSettledLoans(raw) {
    const seen = new Set();
    const out = [];
    for (const e of Array.isArray(raw) ? raw : []) {
        const debtId = sanitizeInteger(e?.debtId, null);
        if (debtId === null || seen.has(debtId)) continue;
        seen.add(debtId);
        out.push({
            debtId,
            accountBalance: sanitizeFiniteNumber(e?.accountBalance, null, { min: 0 }),
            fixedAmount: sanitizeFiniteNumber(e?.fixedAmount, null, { min: 0 }),
            fixedEndDate: _isoOrNull(e?.fixedEndDate),
            balanceAsOf: _isoOrNull(e?.balanceAsOf),
            archivedOn: _isoOrNull(e?.archivedOn)
        });
        if (out.length === ASSET_SETTLED_LOANS_CAP) break;
    }
    return out;
}

export function sanitizeAsset(record, idFallback) {
    const subtype = ASSET_SUBTYPES.includes(record?.subtype) ? record.subtype : 'other';
    const valueModel = ASSET_VALUE_MODELS.includes(record?.valueModel) ? record.valueModel : (ASSET_DEFAULT_MODEL[subtype] || 'manual');
    const rawRate = record?.annualRatePct;
    const defaultRate = valueModel === 'manual' ? 0 : (ASSET_DEFAULT_RATE[subtype] ?? 0);
    const annualRatePct = rawRate === null || rawRate === undefined || rawRate === ''
        ? defaultRate
        : Math.min(50, sanitizeFiniteNumber(rawRate, defaultRate, { min: 0 }));
    const ids = Array.isArray(record?.linkedDebtIds) ? record.linkedDebtIds : [];
    const linkedDebtIds = [...new Set(ids.map(id => sanitizeInteger(id, null)).filter(id => id !== null))];
    const valueAsOf = sanitizeDateISO(record?.valueAsOf);
    return {
        id: sanitizeInteger(record?.id, idFallback),
        name: normalizeText(record?.name, 60),
        subtype,
        value: sanitizeFiniteNumber(record?.value, 0, { min: 0 }),
        valueAsOf: valueAsOf && isValidIsoDate(valueAsOf) ? valueAsOf : null,
        valueModel,
        annualRatePct,
        salvageValue: sanitizeFiniteNumber(record?.salvageValue, null, { min: 0 }),
        purchasePrice: sanitizeFiniteNumber(record?.purchasePrice, null, { min: 0 }),
        purchaseDate: _isoOrNull(record?.purchaseDate),
        linkedDebtIds,
        valueHistory: _assetValueHistory(record?.valueHistory),
        soldOn: _isoOrNull(record?.soldOn),
        settledLoans: _assetSettledLoans(record?.settledLoans)
    };
}

export function isValidAsset(asset) {
    return !!asset && !!asset.name && !!asset.valueAsOf;
}

// #930/#957: the shape of one Plan > Scenarios change. scenarioCore.js reads
// these too; they live here so the first page needs no extra module.

export const ADJUSTMENT_KINDS = ['incomeChange', 'newRecurring', 'oneOff', 'debtExtra', 'refinance'];
export const SCENARIO_FREQUENCIES = ['weekly', 'biweekly', 'monthly', 'yearly'];
export const MAX_ADJUSTMENTS = 20;
export const HORIZONS = [12, 24, 60];
export const SCENARIO_NAME_MAX = 80;
const SCENARIO_MAX_AMOUNT = 1e9;
const _SCN_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

function _scnStr(v, max = SCENARIO_NAME_MAX) {
    return typeof v === 'string' ? v.trim().slice(0, max) : '';
}
// A real calendar date (2027-02-30 is not), else ''.
function _scnIso(v) {
    if (typeof v !== 'string' || !_SCN_ISO_RE.test(v)) return '';
    const [y, m, d] = v.split('-').map(Number);
    const date = new Date(Date.UTC(y, m - 1, d));
    return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? v : '';
}
// A record id, or null (the record may have been deleted since: the change
// is then shown as one that can't apply).
function _scnId(v) {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    return Number.isSafeInteger(n) && n > 0 ? n : null;
}
// A finite amount within bounds, rounded to cents; anything else is NaN so the
// form's validation reports it rather than a silent zero.
function _scnAmount(v) {
    const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
    return typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= SCENARIO_MAX_AMOUNT ? Math.round(n * 100) / 100 : NaN;
}

/**
 * One change, normalised to exactly the fields its kind uses, or null for an
 * unknown kind. Values that fail validation are kept in a recognisable form
 * (an empty date, NaN, a null id) so the page can say why it can't apply.
 */
export function sanitizeAdjustment(raw) {
    if (!raw || typeof raw !== 'object' || !ADJUSTMENT_KINDS.includes(raw.kind)) return null;
    switch (raw.kind) {
    case 'incomeChange':
        return raw.ends === true
            ? { kind: 'incomeChange', incomeId: _scnId(raw.incomeId), from: _scnIso(raw.from), ends: true }
            : { kind: 'incomeChange', incomeId: _scnId(raw.incomeId), from: _scnIso(raw.from), amount: _scnAmount(raw.amount) };
    case 'newRecurring':
        return {
            kind: 'newRecurring', name: _scnStr(raw.name), isIncome: raw.isIncome === true, amount: _scnAmount(raw.amount),
            frequency: SCENARIO_FREQUENCIES.includes(raw.frequency) ? raw.frequency : 'monthly',
            start: _scnIso(raw.start), end: _scnIso(raw.end) || null, accountId: _scnId(raw.accountId)
        };
    case 'oneOff':
        return { kind: 'oneOff', name: _scnStr(raw.name), date: _scnIso(raw.date), amount: _scnAmount(raw.amount), accountId: _scnId(raw.accountId) };
    case 'debtExtra':
        return { kind: 'debtExtra', debtId: _scnId(raw.debtId), amount: _scnAmount(raw.amount) };
    default: { // refinance
        const rate = _scnAmount(raw.ratePct);
        return { kind: 'refinance', debtId: _scnId(raw.debtId), from: _scnIso(raw.from), ratePct: rate };
    }
    }
}

export function sanitizeAdjustments(list) {
    return (Array.isArray(list) ? list : []).slice(0, MAX_ADJUSTMENTS).map(sanitizeAdjustment).filter(Boolean);
}

// JSON can't hold NaN: a saved change stores an invalid amount as null, and
// sanitizeAdjustment reads null back as NaN.
export function adjustmentsForJson(list) {
    return sanitizeAdjustments(list).map(a => Object.fromEntries(
        Object.entries(a).map(([k, v]) => [k, typeof v === 'number' && Number.isNaN(v) ? null : v])
    ));
}

// #957: a saved scenario: a name, its changes (sanitizeAdjustment above) and
// how far it looks ahead. Only the changes are stored: reopening one
// recomputes Baseline beside Scenario against the data as it is then.
export function sanitizeScenario(record, idFallback) {
    const horizon = Number(record?.horizon);
    return {
        id: sanitizeInteger(record?.id, idFallback),
        name: normalizeText(record?.name, SCENARIO_NAME_MAX),
        adjustments: adjustmentsForJson(record?.adjustments),
        horizon: HORIZONS.includes(horizon) ? horizon : 12
    };
}

export function isValidScenario(scenario) {
    return !!scenario && !!scenario.name && Array.isArray(scenario.adjustments);
}

// #929: retirement income streams (Social Security, pension, annuity, other).
export const RETIREMENT_INCOME_KINDS = ['socialSecurity', 'pension', 'annuity', 'other'];
export const RETIREMENT_INCOME_NAME_MAX = 80;
export const RETIREMENT_INCOME_MAX_OPTIONS = 3;
export const RETIREMENT_INCOME_AMOUNT_MAX = 100000;

function retirementIncomeOptions(raw, kind) {
    const seen = new Set();
    const options = [];
    for (const o of Array.isArray(raw) ? raw : []) {
        const startDate = sanitizeDateISO(o?.startDate);
        const amount = o?.monthlyAmount === '' || o?.monthlyAmount === null ? NaN : Number(o?.monthlyAmount);
        if (!startDate || !Number.isFinite(amount) || amount < 0 || amount > RETIREMENT_INCOME_AMOUNT_MAX || seen.has(startDate)) continue;
        seen.add(startDate);
        options.push({ startDate, monthlyAmount: Math.round(amount * 100) / 100 });
    }
    options.sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0));
    return options.slice(0, kind === 'socialSecurity' ? RETIREMENT_INCOME_MAX_OPTIONS : 1);
}

export function sanitizeRetirementIncome(record, idFallback) {
    const kind = RETIREMENT_INCOME_KINDS.includes(record?.kind) ? record.kind : 'other';
    const options = retirementIncomeOptions(record?.options, kind);
    const chosen = Number.isInteger(Number(record?.chosenOption)) ? Number(record.chosenOption) : 0;
    const survivor = Number(record?.survivorPct);
    return {
        id: sanitizeInteger(record?.id, idFallback),
        name: normalizeText(record?.name, RETIREMENT_INCOME_NAME_MAX),
        kind,
        personId: sanitizeInteger(record?.personId, null),
        basis: record?.basis === 'start' ? 'start' : 'today',
        colaPct: Math.round(sanitizeFiniteNumber(record?.colaPct, 0, { min: 0, max: 10 }) * 100) / 100,
        survivorPct: record?.survivorPct === null || record?.survivorPct === undefined || record?.survivorPct === ''
            || !Number.isFinite(survivor) || survivor < 0 || survivor > 100 ? null : survivor,
        options,
        chosenOption: Math.min(Math.max(0, chosen), Math.max(0, options.length - 1)),
        archived: !!record?.archived
    };
}

export function isValidRetirementIncome(stream) {
    if (!stream || !stream.name || !Array.isArray(stream.options) || stream.options.length === 0) return false;
    if (stream.kind !== 'socialSecurity' && stream.options.length > 1) return false;
    return Number.isInteger(stream.chosenOption) && stream.chosenOption >= 0 && stream.chosenOption < stream.options.length;
}

export function sanitizeRetirementSnapshot(record, idFallback) {
    return {
        id: sanitizeInteger(record?.id, idFallback),
        accountId: sanitizeInteger(record?.accountId, null),
        date: sanitizeDateISO(record?.date) || todayISO(),
        balance: sanitizeFiniteNumber(record?.balance, 0, { min: 0 }),
        contribution: sanitizeFiniteNumber(record?.contribution, 0, { min: 0 }),
        annualSalary: sanitizeFiniteNumber(record?.annualSalary, null, { min: 0 })
    };
}

// Exactly one of debtId / accountId must be set; returns null (filtered out
// by callers, 400 on the server) otherwise. balance is null for Fixed Amount
// debts and may be negative for Credit Card / Loan accounts.
export function sanitizeBalanceHistoryEntry(record, idFallback) {
    const debtId = sanitizeInteger(record?.debtId, null);
    const accountId = sanitizeInteger(record?.accountId, null);
    const date = sanitizeDateISO(record?.date);
    if ((debtId === null) === (accountId === null) || !date) return null;
    const rawBalance = record?.balance;
    return {
        id: sanitizeInteger(record?.id, idFallback),
        debtId,
        accountId,
        date,
        balance: rawBalance === null || rawBalance === undefined || rawBalance === '' ? null : sanitizeFiniteNumber(rawBalance, null),
        minimumPayment: sanitizeFiniteNumber(record?.minimumPayment, 0, { min: 0 })
    };
}

// `warnings`, if passed, is an array that gets {recordType, recordName,
// kind: 'coerced'|'rejected', ...} entries pushed into it for every field
// that was coerced to a default and every record dropped entirely (issue
// #291). Omitting it (the normal load-from-storage/migration path) costs
// nothing extra and behaves exactly as before.
export function sanitizeParsedState(parsed = {}, warnings) {
    const now = Date.now();
    const state = {
        persons: _sanitizeRecordArray(parsed.persons, sanitizePerson, now + 7000, p => !!p.name, 'Person', 'name', warnings),
        debts: _sanitizeRecordArray(parsed.debts, sanitizeDebt, now, d => !!d.name, 'Debt', 'name', warnings),
        accounts: _sanitizeRecordArray(parsed.accounts, sanitizeAccount, now + 500, a => !!a.name, 'Account', 'name', warnings),
        incomes: _sanitizeRecordArray(parsed.incomes, sanitizeIncome, now + 1000, i => !!i.name && !!i.firstPayDate, 'Income', 'name', warnings),
        bonuses: _sanitizeRecordArray(parsed.bonuses, sanitizeBonus, now + 1500, b => !!b.name && !!b.date, 'Bonus', 'name', warnings),
        bills: _sanitizeRecordArray(parsed.bills, sanitizeBill, now + 2000, b => !!b.name, 'Bill', 'name', warnings),
        // 'date' is excluded from diffing: sanitizeExpense rewraps a valid ISO
        // string into a Date object, which would always "differ" from the raw
        // string and falsely read as a coercion on every successful import.
        expenses: _sanitizeRecordArray(parsed.expenses, sanitizeExpense, now + 3000, e => !!e.name && !!e.date, 'Expense', 'name', warnings, ['id', 'date']),
        ledgerAmountOverrides: sanitizeLedgerOverrides(parsed.ledgerAmountOverrides || {}, warnings),
        ledgerClearedTransactions: sanitizeLedgerClearedTransactions(parsed.ledgerClearedTransactions || {}, warnings),
        recurringTemplates: _sanitizeRecordArray(parsed.recurringTemplates, sanitizeRecurringTemplate, now + 4000, isValidRecurringTemplate, 'Recurring Template', 'name', warnings),
        emergencyFunds: _sanitizeRecordArray(parsed.emergencyFunds, sanitizeEmergencyFund, now + 4500, e => !!e.accountId, 'Emergency Fund',
            (raw, i) => raw?.accountId != null ? `Emergency Fund (account ${raw.accountId})` : `Emergency Fund #${i + 1}`, warnings),
        sinkingFunds: _sanitizeRecordArray(parsed.sinkingFunds, sanitizeSinkingFund, now + 5000, s => !!s.name && !!s.accountId, 'Sinking Fund', 'name', warnings),
        monthlySnapshots: _sanitizeValueArray(parsed.monthlySnapshots, sanitizeNetWorthSnapshot, Boolean, 'Net Worth Snapshot',
            (raw, i) => raw?.date ? `Net Worth Snapshot ${raw.date}` : `Net Worth Snapshot #${i + 1}`, warnings),
        netWorthMilestonesAwarded: _sanitizeValueArray(parsed.netWorthMilestonesAwarded, v => sanitizeInteger(v, null, { min: 5000 }), Number.isFinite,
            'Net Worth Milestone', (raw, i) => `Milestone #${i + 1}`, warnings),
        perMonthStimulus: _sanitizeValueArray(parsed.perMonthStimulus, v => sanitizeFiniteNumber(v, 0, { min: 0 }), () => true,
            'Per-Month Stimulus', (raw, i) => `Month ${i + 1}`, warnings),
        // #853: a backup from before the month was stored showed the list as of its own month.
        stimulusStartMonth: sanitizeMonth(parsed.stimulusStartMonth)
            ?? sanitizeMonth(typeof parsed.exportedAt === 'string' ? parsed.exportedAt.slice(0, 7) : null),
        committedPlan: sanitizeCommittedPlan(parsed.committedPlan, warnings),
        monthEndDueDates: parsed.monthEndDueDates === true, // #876: the import moves slipped due dates without it
        monthlyPayment: sanitizeFiniteNumber(parsed.monthlyPayment, null, { min: 0 }),
        strategy: normalizeText(parsed.strategy, 30) || null,
        ledgerSettings: sanitizeLedgerSettings(parsed?.ledgerSettings, 'around7'),
        forecastSettings: sanitizeForecastSettings(parsed?.forecastSettings),
        reconciliations: _sanitizeRecordArray(parsed.reconciliations, sanitizeReconciliation, now + 5500, isValidReconciliation,
            'Reconciliation', (raw, i) => raw?.date ? `Reconciliation ${raw.date}` : `Reconciliation #${i + 1}`, warnings),
        planHistory: _sanitizeRecordArray(parsed.planHistory, sanitizePlanHistoryEntry, now + 6000, h => h.monthlyPayment > 0 && !!h.strategy,
            'Plan History', (raw, i) => raw?.strategy ? `Plan (${raw.strategy})` : `Plan History #${i + 1}`, warnings),
        retirementSnapshots: _sanitizeRecordArray(parsed.retirementSnapshots, sanitizeRetirementSnapshot, now + 6500, s => s.accountId !== null,
            'Retirement Snapshot', (raw, i) => raw?.date ? `Retirement Snapshot ${raw.date}` : `Retirement Snapshot #${i + 1}`, warnings),
        transfers: _sanitizeRecordArray(parsed.transfers, sanitizeTransfer, now + 7500,
            isValidTransfer,
            'Transfer', (raw, i) => raw?.date ? `Transfer ${raw.date}` : `Transfer #${i + 1}`, warnings),
        manualTransactions: _sanitizeRecordArray(parsed.manualTransactions, sanitizeManualTransaction, now + 8500, isValidManualTransaction,
            'Transaction', (raw, i) => raw?.name ? String(raw.name) : `Transaction #${i + 1}`, warnings),
        postedTransactions: _sanitizeRecordArray(parsed.postedTransactions, sanitizePostedTransaction, now + 9000, isValidPostedTransaction,
            'Posted transaction', (raw, i) => raw?.name ? String(raw.name) : `Posted transaction #${i + 1}`, warnings),
        assets: _sanitizeRecordArray(parsed.assets, sanitizeAsset, now + 9500, isValidAsset, 'Asset', 'name', warnings),
        scenarios: _sanitizeRecordArray(parsed.scenarios, sanitizeScenario, now + 9700, isValidScenario, 'Scenario', 'name', warnings),
        retirementIncomes: _sanitizeRecordArray(parsed.retirementIncomes, sanitizeRetirementIncome, now + 9800, isValidRetirementIncome, 'Retirement income', 'name', warnings),
        retirementTargetDate: sanitizeDateISO(parsed.retirementTargetDate),
        homePurchasePlan: sanitizeHomePurchasePlan(parsed.homePurchasePlan, warnings),
        budgetCategories: sanitizeBudgetCategories(parsed.budgetCategories, warnings),
        settings: _sanitizeValueArray(parsed.settings, sanitizeSetting, s => Boolean(s) && isAllowedSetting(s.key, s.value), 'Setting', (raw, i) => raw?.key ? String(raw.key) : `Setting #${i + 1}`, warnings),
        balanceHistory: _sanitizeRecordArray(parsed.balanceHistory, sanitizeBalanceHistoryEntry, now + 8000, Boolean,
            'Balance History', (raw, i) => raw?.date ? `Balance History ${raw.date}` : `Balance History #${i + 1}`, warnings)
    };
    if (warnings && parsed.retirementTargetDate && !state.retirementTargetDate) {
        warnings.push({ recordType: 'Settings', recordName: 'retirementTargetDate', kind: 'coerced', field: 'retirementTargetDate', from: parsed.retirementTargetDate, to: null });
    }
    const debtIds = new Set(state.debts.map(d => d.id));
    const accountIds = new Set(state.accounts.map(a => a.id));
    state.balanceHistory = state.balanceHistory.filter((h, idx) => {
        const keep = h.debtId !== null ? debtIds.has(h.debtId) : accountIds.has(h.accountId);
        if (!keep && warnings) {
            warnings.push({
                recordType: 'Balance History',
                recordName: h.date ? `Balance History ${h.date}` : `Balance History #${idx + 1}`,
                kind: 'rejected',
                reason: 'References a debt/account that no longer exists after import — not imported.'
            });
        }
        return keep;
    });
    // An invalid 401(k) link never costs the income: it imports with the link cleared.
    state.incomes = state.incomes.map(inc => {
        if (isValidIncomeAccountLink(inc, state.accounts)) return inc;
        if (warnings) {
            warnings.push({
                recordType: 'Income',
                recordName: inc.name,
                kind: 'coerced',
                field: 'retirementAccountId',
                from: inc.retirementAccountId,
                to: null
            });
        }
        return { ...inc, retirementAccountId: null };
    });
    // A loan whose 401(k) or income does not resolve never costs the debt: it
    // imports as a plain credit card.
    state.debts = state.debts.map(d => {
        if (isValidRetirementLoan(d, state.accounts, state.incomes)) return d;
        if (warnings) {
            warnings.push({ recordType: 'Debt', recordName: d.name, kind: 'coerced', field: 'debtType', from: 'retirementLoan', to: 'creditCard' });
        }
        return asPlainDebt(d);
    });
    state.transfers = state.transfers.filter((t, idx) => {
        const keep = accountIds.has(t.fromAccountId) && accountIds.has(t.toAccountId);
        if (!keep && warnings) {
            warnings.push({
                recordType: 'Transfer',
                recordName: t.date ? `Transfer ${t.date}` : `Transfer #${idx + 1}`,
                kind: 'rejected',
                reason: 'References an account that no longer exists after import — not imported.'
            });
        }
        return keep;
    });
    state.manualTransactions = state.manualTransactions.filter((tx, idx) => {
        const keep = accountIds.has(tx.accountId);
        if (!keep && warnings) {
            warnings.push({
                recordType: 'Transaction',
                recordName: tx.name || `Transaction #${idx + 1}`,
                kind: 'rejected',
                reason: 'References an account that no longer exists after import — not imported.'
            });
        }
        return keep;
    });
    // Posted transactions: an account must survive, and one occurrence is one
    // row (the first wins) so the table's unique index cannot reject the import.
    const seenPosted = new Set();
    state.postedTransactions = state.postedTransactions.filter((tx, idx) => {
        const label = tx.name || `Posted transaction #${idx + 1}`;
        if (!accountIds.has(tx.accountId)) {
            if (warnings) {
                warnings.push({
                    recordType: 'Posted transaction', recordName: label, kind: 'rejected',
                    reason: 'References an account that no longer exists after import — not imported.'
                });
            }
            return false;
        }
        if (tx.sourceId === null) return true;
        const key = postedTransactionKey(tx);
        if (seenPosted.has(key)) {
            if (warnings) {
                warnings.push({
                    recordType: 'Posted transaction', recordName: label, kind: 'rejected',
                    reason: 'Duplicate of an earlier posted transaction for the same occurrence — not imported.'
                });
            }
            return false;
        }
        seenPosted.add(key);
        return true;
    });
    return state;
}
