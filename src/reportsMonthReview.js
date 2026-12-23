// #938: Reports > Monthly review. Builds the plain input of monthlyReviewCore.js
// from the app (the server's monthly email builds the same input from its own
// copy of the data) and draws it. Lazy, like the other Reports sub-tabs.
import { t, plural, categoryLabel } from './i18n.js';
import {
    escapeHtml, formatCurrency, formatMonthLong, formatShortDate, computeMonthlyIncomeForMonth,
    computeSavingsRate, todayISO
} from './utils.js';
import { getLedgerTransactionsForMonth } from './ledgerTransactions.js';
import { makeLedgerTransactionId } from './projectionCore.js';
import { isCleared } from './ledgerStateCore.js';
import { getDebtRateOn } from './promoApr.js';
import { computeCategoryBudgets } from './categoryBudgets.js';
import { computeForecastSeries, getForecastAssetAccounts } from './forecast.js';
import { classifySpending } from './spendingRuleCore.js';
import { getCategoryGroups, spendingRuleCardHtml, wireSpendingRuleCard } from './spendingRule.js';
import { withProjectionCache } from './projectionCache.js';
import { restoreSavedLedgerFiltersOnce } from './ledger.js';
import { buildMonthlyReview, reviewMonthOf, REVIEW_AVG_MONTHS } from './monthlyReviewCore.js';

const monthKey = (y, m) => y * 12 + m;

function accountLastUpdated(app, account) {
    let last = typeof account.updatedAt === 'string' ? account.updatedAt.slice(0, 10) : null;
    for (const e of app.balanceHistory || []) {
        if (e && e.accountId === account.id && typeof e.date === 'string' && (!last || e.date > last)) last = e.date.slice(0, 10);
    }
    return last;
}

// Savings & debt that is not a debt payment (#940's classifier): money that
// went into savings, a sinking fund or a savings account this month.
function savingsAddedIn(app, tx) {
    return classifySpending(tx, { accounts: app.accounts, debts: app.debts, incomes: app.incomes, categoryGroups: getCategoryGroups(app) })
        .filter(r => r.group === 'savings' && r.category !== 'Debt Payments')
        .reduce((s, r) => s + r.amount, 0);
}

// The lowest projected balance across your cash accounts in the month after
// the review (Forecast's "total" series), or null without one.
function lowestNextMonth(app, year, month, today) {
    if (!getForecastAssetAccounts(app).length) return null;
    const next = new Date(year, month + 1, 1);
    const offset = monthKey(next.getFullYear(), next.getMonth()) - monthKey(today.getFullYear(), today.getMonth());
    if (offset < 0 || offset > 12) return null;
    const entry = computeForecastSeries(app, 'total', Math.max(1, offset))[offset];
    if (!entry) return null;
    const balance = Number.isFinite(entry.lowBalance) ? entry.lowBalance : entry.balance;
    return { balance, date: entry.lowDate || null };
}

export function buildMonthReviewInput(app, year, month, today = new Date()) {
    const todayIso = todayISO();
    const months = [];
    for (let i = 0; i <= REVIEW_AVG_MONTHS; i++) {
        const d = new Date(year, month - i, 1);
        const y = d.getFullYear();
        const m = d.getMonth();
        months.push({
            year: y, month: m,
            tx: getLedgerTransactionsForMonth(app, y, m),
            netIncome: computeMonthlyIncomeForMonth(app.incomes, app.bonuses, y, m).monthlyTotal,
            savingsRatePct: computeSavingsRate(app, y, m).pct
        });
    }
    // Rows to clear: the reviewed month through today, but never more than
    // the last three months (housekeeping is about now; an old month would
    // otherwise rebuild every Ledger month since).
    const rows = [];
    const nowKey = monthKey(today.getFullYear(), today.getMonth());
    for (let k = Math.max(monthKey(year, month), nowKey - 2); k <= nowKey; k++) {
        const y = Math.floor(k / 12);
        const m = k % 12;
        const tx = k === monthKey(year, month) ? months[0].tx : getLedgerTransactionsForMonth(app, y, m);
        for (const row of tx) {
            const id = makeLedgerTransactionId(row);
            rows.push({ id, name: row.name, date: row.date, amount: row.amount, type: row.type, accountId: row.accountId, cleared: isCleared(app, id) }); // amount-read-ok: a Ledger row (already dated)
        }
    }
    const next = new Date(year, month + 1, 1);
    return {
        year, month, todayIso, months,
        snapshots: app.monthlySnapshots || [],
        savingsAdded: savingsAddedIn(app, months[0].tx),
        debts: (app.debts || []).filter(d => d && !d.archived)
            .map(d => ({ id: d.id, balance: Number(d.accountBalance) || 0, ratePct: getDebtRateOn(d, todayIso) })),
        budgetRows: computeCategoryBudgets(app, year, month, 1),
        rows,
        accounts: (app.accounts || []).map(a => ({ id: a.id, name: a.name, archived: !!a.archived, lastUpdated: accountLastUpdated(app, a) })),
        sinkingFunds: app.sinkingFunds || [],
        nextTx: getLedgerTransactionsForMonth(app, next.getFullYear(), next.getMonth()),
        lowestNext: lowestNextMonth(app, year, month, today)
    };
}

const money = n => escapeHtml(formatCurrency(n));
const signed = n => escapeHtml((n > 0 ? '+' : n < 0 ? '−' : '') + formatCurrency(Math.abs(n)));

function figure(id, label, value, avg, fmt) {
    const vs = avg === null ? '' : `<span class="mr-avg">${escapeHtml(t('monthReview.avg', { amount: fmt(avg) }))}</span>`;
    return `<div class="mr-figure" data-figure="${id}"><dt>${escapeHtml(label)}</dt><dd><span class="mr-value">${escapeHtml(fmt(value))}</span>${vs}</dd></div>`;
}

function section(id, title, body) {
    return `<section class="mr-section" id="${id}" aria-labelledby="${id}Title"><h4 id="${id}Title">${escapeHtml(title)}</h4>${body}</section>`;
}

const navLink = (attrs, label, aria) => `<button type="button" class="btn btn-small btn-secondary mr-fix" ${attrs} aria-label="${escapeHtml(aria)}">${escapeHtml(label)}</button>`;

export function renderMonthReviewHtml(app, review, input) {
    const h = review.headline;
    const pct = v => `${Math.round(v)}%`;
    const headlineHtml = h ? `<dl class="mr-figures">
            ${figure('income', t('monthReview.income'), h.income.value, h.income.avg, formatCurrency)}
            ${figure('spending', t('monthReview.spending'), h.spending.value, h.spending.avg, formatCurrency)}
            ${figure('net', t('monthReview.net'), h.net.value, h.net.avg, formatCurrency)}
            ${figure('savingsRate', t('monthReview.savingsRate'), h.savingsRate.value, h.savingsRate.avg, pct)}
        </dl>` : '';

    const nw = review.netWorth;
    const nwHtml = nw
        ? `<p class="mr-line" id="mrNetWorthLine">${escapeHtml(t('monthReview.netWorthLine', { change: (nw.change > 0 ? '+' : nw.change < 0 ? '−' : '') + formatCurrency(Math.abs(nw.change)) }))}</p>
           <ul class="mr-list">
             <li>${escapeHtml(t('monthReview.nwDebt'))}: ${signed(nw.debtPaidDown)}</li>
             <li>${escapeHtml(t('monthReview.nwSavings'))}: ${signed(nw.savingsAdded)}</li>
             <li>${escapeHtml(t('monthReview.nwOther'))}: ${signed(nw.other)}</li>
           </ul>`
        : `<p class="mr-note">${escapeHtml(t('monthReview.nwNone'))}</p>`;

    const d = review.debt;
    const debtHtml = d.paid > 0
        ? `<p class="mr-line" id="mrDebtLine">${escapeHtml(t('monthReview.debtLine', { paid: formatCurrency(d.paid), principal: formatCurrency(d.principal), interest: formatCurrency(d.interest) }))}</p>`
        : `<p class="mr-note">${escapeHtml(t('monthReview.debtNone'))}</p>`;

    const budgetsHtml = review.budgetsOver.length
        ? `<ul class="mr-list" id="mrBudgetsOver">${review.budgetsOver.map(b => `<li>${escapeHtml(t('monthReview.budgetOver', { category: categoryLabel(b.category), over: formatCurrency(b.over), budget: formatCurrency(b.budget) }))}</li>`).join('')}</ul>`
        : `<p class="mr-note">${escapeHtml(t('monthReview.budgetsFine'))}</p>`;

    const changesHtml = review.changes.length
        ? `<ul class="mr-list" id="mrChanges">${review.changes.map(c => `<li>${escapeHtml(t(c.change > 0 ? 'monthReview.changeUp' : 'monthReview.changeDown', { category: categoryLabel(c.category), amount: formatCurrency(Math.abs(c.change)), avg: formatCurrency(c.avg) }))}</li>`).join('')}</ul>`
        : `<p class="mr-note">${escapeHtml(t('monthReview.changesNone'))}</p>`;

    const hk = review.housekeeping;
    const hkItems = [
        ...hk.uncleared.slice(0, 10).map(r => `<li>${escapeHtml(t('monthReview.hkUncleared', { name: r.name || '', date: formatShortDate(r.date), amount: formatCurrency(Math.abs(r.amount)) }))}
            ${navLink(`data-mr-nav="ledger" data-mr-account="${escapeHtml(String(r.accountId ?? ''))}"`, t('monthReview.fixLedger'), t('monthReview.fixLedgerAria', { name: r.name || '' }))}</li>`),
        ...hk.staleAccounts.map(a => `<li>${escapeHtml(a.days === null ? t('monthReview.hkStaleNever', { name: a.name }) : t('monthReview.hkStale', { name: a.name, days: a.days }))}
            ${navLink(`data-mr-nav="accounts"`, t('monthReview.fixAccount'), t('monthReview.fixAccountAria', { name: a.name }))}</li>`),
        ...hk.behindFunds.map(f => `<li>${escapeHtml(t(f.kind === 'pastDue' ? 'monthReview.hkFundPastDue' : 'monthReview.hkFundBehind', { name: f.name }))}
            ${navLink(`data-mr-nav="savings" data-mr-subtab="sinking"`, t('monthReview.fixFund'), t('monthReview.fixFundAria', { name: f.name }))}</li>`)
    ];
    const more = hk.uncleared.length > 10 ? `<p class="mr-note">${escapeHtml(plural('monthReview.hkMore', hk.uncleared.length - 10))}</p>` : '';
    const hkHtml = hkItems.length
        ? `<ul class="mr-list mr-housekeeping" id="mrHousekeeping">${hkItems.join('')}</ul>${more}`
        : `<p class="mr-note" id="mrHousekeepingDone">${escapeHtml(t('monthReview.hkNone'))}</p>`;

    const upHtml = review.comingUp.length
        ? `<ul class="mr-list" id="mrComingUp">${review.comingUp.map(c => `<li>${escapeHtml(t('monthReview.upItem', { name: c.name || '', date: formatShortDate(c.date), amount: formatCurrency(c.amount) }))}</li>`).join('')}</ul>`
        : `<p class="mr-note">${escapeHtml(t('monthReview.upNone'))}</p>`;
    const low = input.lowestNext;
    const lowHtml = low
        ? `<p class="mr-line${low.balance < 0 ? ' mr-warn' : ''}" id="mrLowest">${escapeHtml(low.date
            ? t('monthReview.lowestOn', { amount: formatCurrency(low.balance), date: formatShortDate(low.date) })
            : t('monthReview.lowest', { amount: formatCurrency(low.balance) }))}</p>`
        : '';

    return `${headlineHtml}
        ${section('mrNetWorth', t('monthReview.netWorth'), nwHtml)}
        ${section('mrDebt', t('monthReview.debt'), debtHtml)}
        ${section('mrBudgets', t('monthReview.budgets'), budgetsHtml)}
        ${spendingRuleCardHtml(app, review.year, review.month)}
        ${section('mrChangesSection', t('monthReview.changes'), changesHtml)}
        ${section('mrHousekeepingSection', t('monthReview.housekeeping'), hkHtml)}
        ${section('mrComingUpSection', t('monthReview.comingUp'), upHtml + lowHtml)}`;
}

export function renderReportsMonthReview(app) {
    const container = document.getElementById('reportsMonthReview');
    if (!container) return;
    const today = new Date();
    const thisKey = monthKey(today.getFullYear(), today.getMonth());
    const fallback = reviewMonthOf(todayISO());
    let { year, month } = app._monthReview || fallback;
    // The current month at most (it is still running); nothing before 2000.
    const key = Math.max(monthKey(2000, 0), Math.min(thisKey, monthKey(year, month)));
    year = Math.floor(key / 12);
    month = key % 12;
    app._monthReview = { year, month };

    const { review, input } = withProjectionCache(app, () => {
        const inp = buildMonthReviewInput(app, year, month, today);
        return { review: buildMonthlyReview(inp), input: inp };
    });
    const label = formatMonthLong(new Date(year, month, 1));
    const running = key === thisKey ? `<p class="mr-note" id="mrRunning">${escapeHtml(t('monthReview.running'))}</p>` : '';

    container.innerHTML = `
        <div class="yr-header mr-header">
            <button type="button" class="rpt-month-btn" id="mrPrevMonth" aria-label="${escapeHtml(t('monthReview.prevAria'))}" title="${escapeHtml(t('monthReview.prevAria'))}"${key <= monthKey(2000, 0) ? ' disabled' : ''}>&#8249;</button>
            <h3 class="yr-year-label" id="mrMonthLabel">${escapeHtml(label)}</h3>
            <button type="button" class="rpt-month-btn" id="mrNextMonth" aria-label="${escapeHtml(t('monthReview.nextAria'))}" title="${escapeHtml(t('monthReview.nextAria'))}"${key >= thisKey ? ' disabled' : ''}>&#8250;</button>
        </div>
        ${running}
        ${renderMonthReviewHtml(app, review, input)}`;

    const prevBtn = document.getElementById('mrPrevMonth');
    const nextBtn = document.getElementById('mrNextMonth');
    if (app._monthReviewFocus) {
        const wanted = app._monthReviewFocus === 'prev' ? prevBtn : nextBtn;
        const other = app._monthReviewFocus === 'prev' ? nextBtn : prevBtn;
        (wanted && !wanted.disabled ? wanted : other)?.focus();
        const announce = document.getElementById('mrAnnounce');
        if (announce) announce.textContent = label;
        app._monthReviewFocus = null;
    }
    const step = (delta, which) => {
        const k = key + delta;
        app._monthReview = { year: Math.floor(k / 12), month: k % 12 };
        app._monthReviewFocus = which;
        renderReportsMonthReview(app);
    };
    prevBtn?.addEventListener('click', () => step(-1, 'prev'));
    nextBtn?.addEventListener('click', () => step(1, 'next'));
    wireSpendingRuleCard(container, app, () => renderReportsMonthReview(app));
    container.querySelectorAll('[data-mr-nav]').forEach(btn => btn.addEventListener('click', () => {
        const page = btn.dataset.mrNav;
        if (page === 'ledger') {
            // Apply the saved filters first, so they can't overwrite these.
            restoreSavedLedgerFiltersOnce(app);
            const accountId = Number(btn.dataset.mrAccount);
            const known = (app.accounts || []).some(a => a.id === accountId);
            app._ledgerAccountFilter = known ? accountId : 'all';
            app._ledgerCategoryFilter = 'all';
            app._ledgerDateRange = 'all';
            app._ledgerClearedFilter = 'uncleared';
            app._ledgerPage = 1;
            app.switchPage('ledger');
        } else if (btn.dataset.mrSubtab) {
            app.switchPage(page, { subTab: btn.dataset.mrSubtab });
        } else {
            app.switchPage(page);
        }
    }));
}

