import { formatCurrency, formatCurrencyAxis, normalizeText, sanitizeFiniteNumber, sanitizeInteger, sanitizeDateISO, escapeHtml, formatShortDate, formatMonthYear, computeSavingsRate, withBusy, todayISO, parseContributionAmount, renderChartDataTable } from './utils.js';
import { trailingMonths, buildBalanceSeries } from './balanceSeries.js';
import { t } from './i18n.js';
import { buildAccountOptionsHtml, computeAccountBalance } from './accounts.js';
import { pgCreate, pgPatch, pgDelete } from './postgresSync.js';
import { offerUndo } from './undo.js';
import { makeBackgroundInert } from './overlayFocus.js';
import { showDeleteConfirmModal, showAlertModal } from './ui.js';
import { getSetting, setSetting, SHOW_ARCHIVED_SINKING_FUNDS } from './settings.js';
import { renderHomePurchaseContent, attachHomePurchaseEventListeners } from './homePurchase.js';
import { savingsStatus } from './health.js';
import { getSinkingFundStatus, getEffectiveMonthlyAllocation, getRequiredMonthlyAmount } from './sinkingFundSchedule.js';
import { recordView } from './router.js';

/**
 * Savings rate summary panel shown at the top of the Savings page (issue #303):
 * what percentage of this month's net income is going to active savings
 * contributions (emergency fund + sinking fund allocations), using the exact
 * same formula and color thresholds as Health's Savings Rate card.
 */
function renderSavingsRateSummary(app) {
  const now = new Date();
  const { contribution: totalSavingsContrib, income: monthlyIncome, ratio, pct } = computeSavingsRate(app, now.getFullYear(), now.getMonth());
  const status = savingsStatus(ratio);

  return `
    <div class="savings-rate-summary">
      <div class="savings-rate-summary-main">
        <span class="savings-rate-summary-label">${t('savings.rateTitle')}</span>
        <span class="savings-rate-summary-value health-badge ${status.cls}">${pct.toFixed(1)}%</span>
      </div>
      <div class="savings-rate-summary-detail">
        ${t('savings.rateDetail', { saved: formatCurrency(totalSavingsContrib), income: formatCurrency(monthlyIncome) })}
      </div>
    </div>
  `;
}

/**
 * Render the Savings page with toggleable Emergency Fund and Sinking Funds sections
 */
export function renderSavingsPage(app) {
  const section = document.getElementById('savingsSection');
  if (!section) return;

  const currentSubTab = app.savingsSubTab || 'emergency';

  let html = `
    <div class="page-header-row page-header">
      <h2>💰 ${t('nav.savings')}</h2>
      <button type="button" class="page-print-btn" id="savingsPrintBtn" title="${t('common.printTitle')}" aria-label="${t('savings.printAria')}">🖨️ ${t('common.print')}</button>
    </div>
    <div class="savings-container">
      ${renderSavingsRateSummary(app)}
      <div class="savings-subtabs">
        <button class="savings-subtab-btn ${currentSubTab === 'emergency' ? 'active' : ''}" data-savings-subtab="emergency" aria-pressed="${currentSubTab === 'emergency' ? 'true' : 'false'}">🏦 ${t('savings.tabEmergency')}</button>
        <button class="savings-subtab-btn ${currentSubTab === 'sinking' ? 'active' : ''}" data-savings-subtab="sinking" aria-pressed="${currentSubTab === 'sinking' ? 'true' : 'false'}">🎯 ${t('savings.tabSinking')}</button>
        <button class="savings-subtab-btn ${currentSubTab === 'home' ? 'active' : ''}" data-savings-subtab="home" aria-pressed="${currentSubTab === 'home' ? 'true' : 'false'}">🏠 ${t('savings.tabHome')}</button>
      </div>

      <div class="savings-content">
  `;

  if (currentSubTab === 'emergency') {
    html += renderEmergencyFundContent(app);
  } else if (currentSubTab === 'sinking') {
    html += renderSinkingFundsContent(app);
  } else {
    html += renderHomePurchaseContent(app);
  }

  html += `
      </div>
    </div>
  `;

  section.innerHTML = html;
  section.querySelectorAll('[data-progress-width]').forEach(el =>
    el.style.setProperty('--progress-width', el.dataset.progressWidth + '%'));
  if (currentSubTab === 'emergency') renderEmergencyBalanceChart(app);
}

function renderEmergencyFundContent(app) {
  let html = `
    <div class="savings-section emergency-fund-section">
      <h2>${t('savings.tabEmergency')}</h2>
      <p class="section-description">${t('savings.emergencyDesc')}</p>

      <div class="emergency-form-card">
        <button class="emergency-form-toggle" id="emergencyFormToggle">➕ ${t('savings.emergencyToggle')}</button>
        <div class="emergency-form-body hidden" id="emergencyFormBody">
          <form id="emergencyForm">
            <div class="emergency-form-grid">
              <div class="form-group">
                <label for="emergencyAccount">${t('savings.accountLabel')}</label>
                <select id="emergencyAccount" required>
                  ${buildAccountOptionsHtml(app.accounts, null, { emptyLabel: escapeHtml(t('savings.selectAccount')) })}
                </select>
              </div>
              <div class="form-group">
                <label for="emergencyTarget">${t('savings.targetAmountLabel')}</label>
                <input type="number" id="emergencyTarget" min="0" step="0.01" placeholder="5000" required />
              </div>
              <div class="form-group">
                <label for="emergencyCurrent">${t('savings.currentAmountLabel')}</label>
                <input type="number" id="emergencyCurrent" min="0" step="0.01" placeholder="0" required />
              </div>
              <div class="form-group ef-auto-sync-row">
                <label class="ef-auto-sync-label">
                  <input type="checkbox" id="emergencyAutoSync" />
                  ${t('savings.autoSyncLabel')}
                </label>
                <span class="ef-auto-sync-hint">${t('savings.autoSyncHint')}</span>
              </div>
              <div class="form-group">
                <label for="emergencyContribution">${t('savings.monthlyContributionLabel')}</label>
                <input type="number" id="emergencyContribution" min="0" step="0.01" placeholder="250" required />
              </div>
              <div class="form-group">
                <label for="emergencyAuto">
                  <input type="checkbox" id="emergencyAuto" />
                  ${t('savings.autoContributeLabel')}
                </label>
              </div>
              <div class="form-group">
                <label for="emergencyNotes">${t('savings.notesLabel')}</label>
                <textarea id="emergencyNotes" placeholder="${t('savings.emergencyNotesPlaceholder')}"></textarea>
              </div>
            </div>
            <div class="emergency-form-actions">
              <button type="submit" class="btn btn-primary" id="emergencyFormSubmit">${t('savings.emergencySave')}</button>
              <button type="button" class="btn btn-secondary" id="emergencyCancelBtn">${t('common.cancel')}</button>
            </div>
          </form>
        </div>
      </div>

      <div class="emergency-list" id="emergencyList">
  `;

  // Sort by account for better organization
  const sortedFunds = (app.emergencyFunds || []).sort((a, b) => {
    const acctA = app.accounts.find(ac => ac.id === a.accountId)?.name || '';
    const acctB = app.accounts.find(ac => ac.id === b.accountId)?.name || '';
    return acctA.localeCompare(acctB);
  });

  if (sortedFunds.length === 0) {
    html += `<p class="empty-message">${t('savings.emergencyEmpty')}</p>`;
  } else {
    sortedFunds.forEach(fund => {
      const account = app.accounts.find(ac => ac.id === fund.accountId);
      const accountName = account?.name || t('savings.unknownAccount');
      const displayAmount = fund.autoSyncBalance && fund.accountId
        ? computeAccountBalance(app, fund.accountId)
        : fund.currentAmount;
      const progressPercent = fund.targetAmount > 0 ? Math.round((displayAmount / fund.targetAmount) * 100) : 0;
      const remaining = Math.max(0, fund.targetAmount - displayAmount);
      const monthsToComplete = fund.monthlyContribution > 0 ? Math.ceil(remaining / fund.monthlyContribution) : 999;
      const projectedDate = new Date();
      projectedDate.setMonth(projectedDate.getMonth() + monthsToComplete);

      const badgeClass = progressPercent === 100 ? 'badge-complete' : progressPercent >= 75 ? 'badge-excellent' : progressPercent >= 50 ? 'badge-good' : 'badge-warning';

      html += `
        <div class="emergency-card">
          <div class="emergency-card-header">
            <div>
              <div class="emergency-account">${escapeHtml(accountName)}</div>
              <div class="emergency-target">${formatCurrency(displayAmount)} / ${formatCurrency(fund.targetAmount)}${fund.autoSyncBalance ? ` <span class="ef-sync-badge" title="${t('savings.syncedTitle')}">⟳ ${t('savings.syncedBadge')}</span>` : ''}</div>
            </div>
            <div class="emergency-badge ${badgeClass}">${progressPercent}%</div>
          </div>
          <div class="progress-bar">
            <div class="progress-fill" data-progress-width="${Math.min(100, progressPercent)}"></div>
          </div>
          <div class="emergency-card-details">
            <div class="detail-row">
              <span>${t('savings.monthlyContribution')}</span>
              <span>${formatCurrency(fund.monthlyContribution)} ${fund.autoContribute ? t('savings.autoTag') : ''}</span>
            </div>
            <div class="detail-row">
              <span>${t('savings.remaining')}</span>
              <span>${formatCurrency(remaining)}</span>
            </div>
            <div class="detail-row">
              <span>${t('savings.projectedCompletion')}</span>
              <span>${monthsToComplete >= 999 ? t('savings.notAvailable') : formatMonthYear(projectedDate)}</span>
            </div>
            ${fund.notes ? `<div class="detail-row"><span>${t('savings.notes')}</span><span>${escapeHtml(fund.notes)}</span></div>` : ''}
          </div>
          <div class="emergency-card-actions">
            <button class="btn btn-small btn-secondary" data-emergency-action="edit" data-emergency-id="${escapeHtml(String(fund.id))}" aria-label="${escapeHtml(t('entity.editAria', { name: accountName }))}">${t('common.edit')}</button>
            ${fund.autoSyncBalance ? '' : `<button class="btn btn-small btn-primary" data-emergency-action="contribute" data-emergency-id="${escapeHtml(String(fund.id))}" aria-label="${escapeHtml(t('entity.contributeAria', { name: accountName }))}">${t('entity.contributeBtn')}</button>`}
            <button class="btn btn-small btn-danger" data-emergency-action="delete" data-emergency-id="${escapeHtml(String(fund.id))}" aria-label="${escapeHtml(t('entity.deleteAria', { name: accountName }))}">${t('common.delete')}</button>
          </div>
        </div>
      `;
    });
  }

  html += `
      </div>
      <div class="rpt-chart-card ef-history-card" id="efBalanceHistoryCard">
        <h4 class="rpt-chart-title">${t('savings.balanceHistoryTitle')}</h4>
        <p class="rpt-chart-sub">${t('savings.balanceHistorySub')}</p>
        <p class="empty-message hidden" id="efBalanceHistoryMsg"></p>
        <div class="rpt-chart-canvas-wrap hidden" id="efBalanceHistoryWrap"><canvas id="efBalanceHistoryChart"></canvas></div>
      </div>
    </div>
  `;

  return html;
}

const EF_HISTORY_MONTHS = 12;
const EF_LINE_COLORS = ['#2563eb', '#10b981', '#f59e0b', '#dc2626', '#7c3aed', '#0891b2'];

/**
 * Emergency Fund balance history (#307): the linked account's month-end
 * balance for the trailing 12 months, from its balance-history entries
 * (carried forward, nothing before its first entry; past and current only).
 */
function renderEmergencyBalanceChart(app) {
  const msg = document.getElementById('efBalanceHistoryMsg');
  const wrap = document.getElementById('efBalanceHistoryWrap');
  const canvas = document.getElementById('efBalanceHistoryChart');
  if (!msg || !wrap || !canvas) return;
  if (app._efBalanceChart) { app._efBalanceChart.destroy(); app._efBalanceChart = null; }
  if (typeof Chart === 'undefined') return;

  const showMessage = key => {
    msg.textContent = t(key);
    msg.classList.remove('hidden');
    wrap.classList.add('hidden');
  };

  const seen = new Set();
  const accounts = [];
  for (const fund of app.emergencyFunds || []) {
    const acct = fund.accountId ? (app.accounts || []).find(a => a.id === fund.accountId) : null;
    if (acct && !seen.has(acct.id)) { seen.add(acct.id); accounts.push(acct); }
  }
  if (accounts.length === 0) { showMessage('savings.balanceHistoryNoAccount'); return; }

  const now = new Date();
  const series = buildBalanceSeries({
    months: trailingMonths(now, EF_HISTORY_MONTHS),
    accounts,
    entries: app.balanceHistory || []
  });
  if (series.pointCount < 2) { showMessage('savings.balanceHistoryFew'); return; }

  msg.classList.add('hidden');
  wrap.classList.remove('hidden');
  const dark = document.body.classList.contains('dark-mode');
  const grid = dark ? '#374151' : '#e5e7eb';
  const label = dark ? '#d1d5db' : '#374151';
  const labels = series.months.map(({ year, month }) => formatMonthYear(new Date(year, month, 1).toISOString()));
  const datasets = series.datasets.map((ds, i) => ({
    label: ds.name,
    data: ds.data,
    borderColor: EF_LINE_COLORS[i % EF_LINE_COLORS.length],
    backgroundColor: EF_LINE_COLORS[i % EF_LINE_COLORS.length],
    spanGaps: true,
    tension: 0.3,
    pointRadius: 3
  }));

  app._efBalanceChart = new Chart(canvas, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'top', labels: { color: label } }, tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${formatCurrency(ctx.parsed.y)}` } } },
      scales: { y: { ticks: { color: label, callback: v => formatCurrencyAxis(v) }, grid: { color: grid } }, x: { ticks: { color: label }, grid: { color: grid } } }
    }
  });

  renderChartDataTable('efBalanceHistoryChart', {
    caption: t('savings.balanceHistoryCaption'),
    columns: [t('savings.balanceHistoryMonthCol'), ...datasets.map(d => d.label)],
    rows: labels.map((l, i) => [l, ...datasets.map(d => (d.data[i] != null ? formatCurrency(d.data[i]) : '—'))])
  });
}

function renderSinkingFundsContent(app) {
  const showArchived = getSetting(app, SHOW_ARCHIVED_SINKING_FUNDS, false);
  const allFunds = app.sinkingFunds || [];
  const sortedFunds = [...allFunds].sort((a, b) => {
    const ao = a.order || 0, bo = b.order || 0;
    if (ao !== bo) return ao === 0 ? 1 : bo === 0 ? -1 : ao - bo;
    return a.id - b.id;
  });
  const visibleFunds = showArchived ? sortedFunds : sortedFunds.filter(f => !f.archived);
  const archivedCount = sortedFunds.filter(f => f.archived).length;

  app._editingSinkingFundId = null;
  const today = todayISO();
  let html = `
    <div class="savings-section sinking-funds-section">
      <h2>${t('savings.tabSinking')}</h2>
      <p class="section-description">${t('savings.sinkingDesc')}</p>

      <div class="sinking-form-card">
        <button class="sinking-form-toggle" id="sinkingFormToggle">➕ ${t('savings.sinkingToggle')}</button>
        <div class="sinking-form-body hidden" id="sinkingFormBody">
          <form id="sinkingForm">
            <div class="sinking-form-grid">
              <div class="form-group">
                <label for="sinkingName">${t('savings.sinkingNameLabel')}</label>
                <input type="text" id="sinkingName" placeholder="${t('savings.sinkingNamePlaceholder')}" required />
              </div>
              <div class="form-group">
                <label for="sinkingAllocationMethod">${t('savings.allocationMethodLabel')}</label>
                <select id="sinkingAllocationMethod" required>
                  <option value="fixed">${t('savings.allocFixed')}</option>
                  <option value="annual">${t('savings.allocAnnual')}</option>
                  <option value="target_date">${t('savings.allocTargetDate')}</option>
                </select>
              </div>
              <div class="form-group" id="fixedAmountGroup">
                <label for="sinkingMonthlyAllocation">${t('savings.monthlyAllocationLabel')}</label>
                <input type="number" id="sinkingMonthlyAllocation" min="0" step="0.01" placeholder="100" />
              </div>
              <div class="form-group hidden" id="annualCostGroup">
                <label for="sinkingAnnualCost">${t('savings.annualCostLabel')}</label>
                <input type="number" id="sinkingAnnualCost" min="0" step="0.01" placeholder="1200" />
              </div>
              <div class="form-group hidden" id="targetAmountGroup">
                <label for="sinkingTargetAmount">${t('savings.targetAmountLabel')}</label>
                <input type="number" id="sinkingTargetAmount" min="0" step="0.01" placeholder="5000" />
              </div>
              <div class="form-group hidden" id="targetDateGroup">
                <label for="sinkingTargetDate">${t('savings.targetDateLabel')}</label>
                <input type="date" id="sinkingTargetDate" />
              </div>
              <div class="form-group">
                <label for="sinkingCurrentAmount">${t('savings.currentAmountLabel')}</label>
                <input type="number" id="sinkingCurrentAmount" min="0" step="0.01" placeholder="0" required />
              </div>
              <div class="form-group">
                <label for="sinkingAccount">${t('savings.accountLabel')}</label>
                <select id="sinkingAccount" required>
                  ${buildAccountOptionsHtml(app.accounts, null, { emptyLabel: escapeHtml(t('savings.selectAccount')) })}
                </select>
              </div>
              <div class="form-group">
                <label for="sinkingOrder">${t('savings.priorityLabel')}</label>
                <input type="number" id="sinkingOrder" min="1" step="1" placeholder="${t('savings.priorityPlaceholder')}" />
              </div>
              <div class="form-group">
                <label for="sinkingAuto">
                  <input type="checkbox" id="sinkingAuto" />
                  ${t('savings.autoContributeLabel')}
                </label>
              </div>
              <div class="form-group">
                <label for="sinkingNotes">${t('savings.notesLabel')}</label>
                <textarea id="sinkingNotes" placeholder="${t('savings.sinkingNotesPlaceholder')}"></textarea>
              </div>
            </div>
            <div class="sinking-form-actions">
              <button type="submit" class="btn btn-primary" id="sinkingFormSubmit">${t('savings.sinkingSave')}</button>
              <button type="button" class="btn btn-secondary" id="sinkingCancelBtn">${t('common.cancel')}</button>
            </div>
          </form>
        </div>
      </div>`;

  if (archivedCount > 0) {
    html += `<div class="savings-archived-row">
      <button class="btn btn-small btn-secondary" id="toggleArchivedSinkingFunds" aria-pressed="${showArchived ? 'true' : 'false'}">
        ${showArchived ? t('savings.hideArchived') : t('savings.showArchived', { count: archivedCount })}
      </button>
    </div>`;
  }

  html += `<div class="sinking-list" id="sinkingList">`;

  if (visibleFunds.length === 0 && allFunds.filter(f => !f.archived).length === 0) {
    html += `<div class="empty-state">
      <div class="empty-state__icon">🎯</div>
      <h3 class="empty-state__heading">${t('savings.sinkingEmptyHeading')}</h3>
      <p class="empty-state__body">${t('savings.sinkingEmptyBody')}</p>
      <button class="btn btn-primary empty-state__cta" id="sinkingEmptyStateCta">${t('savings.sinkingEmptyCta')}</button>
    </div>`;
  } else {
    visibleFunds.forEach(fund => {
      const account = app.accounts.find(ac => ac.id === fund.accountId);
      const accountName = account?.name || t('savings.unknownAccount');
      const progressPercent = fund.targetAmount > 0 ? Math.min(100, Math.round((fund.currentAmount / fund.targetAmount) * 100)) : 0;
      const remaining = Math.max(0, fund.targetAmount - fund.currentAmount);
      const isFullyFunded = fund.targetAmount > 0 && fund.currentAmount >= fund.targetAmount;

      const schedule = getSinkingFundStatus(fund, today);
      const liveMonthly = getEffectiveMonthlyAllocation(fund, today);
      const badgeClass = isFullyFunded ? 'badge-complete' : progressPercent >= 75 ? 'badge-excellent' : progressPercent >= 50 ? 'badge-good' : 'badge-warning';
      const cardClass = fund.archived ? ' sinking-card--archived' : isFullyFunded ? ' sinking-card--funded' : (schedule && schedule.status === 'pastDue') ? ' sinking-card--pastdue' : '';
      const orderLabel = fund.order ? `<span class="sinking-order-tag">#${fund.order}</span>` : '';

      html += `
        <div class="sinking-card${cardClass}">
          <div class="sinking-card-header">
            <div>
              <div class="sinking-name">${escapeHtml(fund.name)}${orderLabel}</div>
              ${fund.archived ? `<span class="sinking-archived-badge">${escapeHtml(t('savings.archivedBadge'))}</span>` : ''}
              <div class="sinking-account">${escapeHtml(accountName)}</div>
            </div>
            <div class="sinking-badge ${badgeClass}">${isFullyFunded ? `✓ ${t('savings.funded')}` : `${progressPercent}%`}</div>
          </div>
          <div class="progress-bar">
            <div class="progress-fill${isFullyFunded ? ' progress-fill--funded' : ''}" data-progress-width="${Math.min(100, progressPercent)}"></div>
          </div>
          <div class="sinking-card-details">
            <div class="detail-row">
              <span>${t('savings.progress')}</span>
              <span>${formatCurrency(fund.currentAmount)} / ${formatCurrency(fund.targetAmount)}</span>
            </div>
            ${!fund.archived ? `<div class="detail-row">
              <span>${t('savings.monthlyAllocation')}</span>
              <span>${formatCurrency(liveMonthly)} ${fund.autoContribute ? t('savings.autoTag') : ''}</span>
            </div>` : ''}
            ${schedule ? `<div class="detail-row">
              <span>${t('savings.targetDeadline')}</span>
              <span>${escapeHtml(formatShortDate(fund.targetDate))}${!fund.archived ? ` <span class="sinking-status sinking-status--${schedule.status}" data-sinking-status="${schedule.status}">${t('savings.status.' + schedule.status)}</span>` : ''}</span>
            </div>
            ${!fund.archived && schedule.status !== 'funded' && schedule.status !== 'pastDue' ? `<div class="detail-row">
              <span>${t('savings.requiredMonthly')}</span>
              <span data-required-monthly>${formatCurrency(schedule.required)}</span>
            </div>` : ''}
            ${!fund.archived && schedule.status === 'pastDue' ? `<div class="sinking-pastdue-note" role="note">${escapeHtml(t('savings.pastDueNote', { amount: formatCurrency(schedule.remaining) }))}</div>` : ''}` : ''}
            ${!isFullyFunded && !fund.archived ? `<div class="detail-row">
              <span>${t('savings.remaining')}</span>
              <span>${formatCurrency(remaining)}</span>
            </div>` : ''}
            ${fund.completedDate ? `<div class="detail-row">
              <span>${t('savings.completed')}</span>
              <span>${escapeHtml(fund.completedDate)}</span>
            </div>` : ''}
            ${fund.notes ? `<div class="detail-row"><span>${t('savings.notes')}</span><span>${escapeHtml(fund.notes)}</span></div>` : ''}
          </div>
          <div class="sinking-card-actions">
            ${fund.archived
              ? `<button class="btn btn-small btn-secondary" data-sinking-action="unarchive" data-sinking-id="${escapeHtml(String(fund.id))}" aria-label="${escapeHtml(t('savings.unarchiveAria', { name: fund.name }))}">${t('savings.unarchiveBtn')}</button>
                 <button class="btn btn-small btn-danger" data-sinking-action="delete" data-sinking-id="${escapeHtml(String(fund.id))}" aria-label="${escapeHtml(t('entity.deleteAria', { name: fund.name }))}">${t('common.delete')}</button>`
              : `<button class="btn btn-small btn-secondary" data-sinking-action="edit" data-sinking-id="${escapeHtml(String(fund.id))}" aria-label="${escapeHtml(t('entity.editAria', { name: fund.name }))}">${t('common.edit')}</button>
                 ${!isFullyFunded ? `<button class="btn btn-small btn-primary" data-sinking-action="contribute" data-sinking-id="${escapeHtml(String(fund.id))}" aria-label="${escapeHtml(t('entity.contributeAria', { name: fund.name }))}">${t('entity.contributeBtn')}</button>` : ''}
                 ${isFullyFunded ? `<button class="btn btn-small btn-primary sinking-complete-btn" data-sinking-action="complete" data-sinking-id="${escapeHtml(String(fund.id))}" aria-label="${escapeHtml(t('savings.completeGoalAria', { name: fund.name }))}">${t('savings.completeGoalBtn')}</button>` : ''}
                 <button class="btn btn-small btn-danger" data-sinking-action="delete" data-sinking-id="${escapeHtml(String(fund.id))}" aria-label="${escapeHtml(t('entity.deleteAria', { name: fund.name }))}">${t('common.delete')}</button>`
            }
          </div>
        </div>
      `;
    });
  }

  html += `
      </div>
    </div>
  `;

  return html;
}

/**
 * Switch between Emergency Fund and Sinking Funds subtabs
 */
export function switchSavingsSubTab(app, subTab) {
  app.savingsSubTab = subTab;
  renderSavingsPage(app);
  attachSavingsEventListeners(app);
}

/**
 * Attach all event listeners for savings page
 */
export function attachSavingsEventListeners(app) {
  const section = document.getElementById('savingsSection');
  if (!section) return;

  const savingsPrintBtn = document.getElementById('savingsPrintBtn');
  if (savingsPrintBtn) {
    savingsPrintBtn.addEventListener('click', () => window.print());
  }

  // Subtab switching. renderSavingsPage rebuilds these buttons on every
  // render, so each listener lands on fresh markup and never stacks.
  section.querySelectorAll('.savings-subtab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const subTab = btn.dataset.savingsSubtab;
      switchSavingsSubTab(app, subTab);
      recordView(app, { page: 'savings', subTab }, 'push');
    });
  });

  attachHomePurchaseEventListeners(app);

  // Emergency Fund form toggle
  const emergencyFormToggle = document.getElementById('emergencyFormToggle');
  const emergencyFormBody = document.getElementById('emergencyFormBody');
  if (emergencyFormToggle && emergencyFormBody) {
    emergencyFormToggle.addEventListener('click', () => {
      emergencyFormBody.classList.toggle('visible'); emergencyFormBody.classList.toggle('hidden');
    });
  }

  // Toggle current-amount field disabled state when auto-sync checkbox changes
  const emergencyAutoSync = document.getElementById('emergencyAutoSync');
  const emergencyCurrentEl = document.getElementById('emergencyCurrent');
  if (emergencyAutoSync && emergencyCurrentEl) {
    emergencyAutoSync.addEventListener('change', () => {
      emergencyCurrentEl.disabled = emergencyAutoSync.checked;
      if (emergencyAutoSync.checked) emergencyCurrentEl.value = '';
    });
  }

  // Sinking Fund form toggle
  const sinkingFormToggle = document.getElementById('sinkingFormToggle');
  const sinkingFormBody = document.getElementById('sinkingFormBody');
  if (sinkingFormToggle && sinkingFormBody) {
    sinkingFormToggle.addEventListener('click', () => {
      sinkingFormBody.classList.toggle('visible'); sinkingFormBody.classList.toggle('hidden');
    });
  }

  // Emergency Fund form submit
  const emergencyForm = document.getElementById('emergencyForm');
  if (emergencyForm) {
    emergencyForm.addEventListener('submit', e => {
      e.preventDefault();
      withBusy(emergencyForm, () => addEmergencyFund(app));
    });
  }

  // Sinking Fund form submit
  const sinkingForm = document.getElementById('sinkingForm');
  if (sinkingForm) {
    sinkingForm.addEventListener('submit', e => {
      e.preventDefault();
      withBusy(sinkingForm, () => addSinkingFund(app));
    });
  }

  // Sinking Fund allocation method change
  const sinkingAllocationMethod = document.getElementById('sinkingAllocationMethod');
  if (sinkingAllocationMethod) {
    sinkingAllocationMethod.addEventListener('change', () => {
      handleAllocationMethodChange();
    });
  }

  // Cancel buttons
  const emergencyCancelBtn = document.getElementById('emergencyCancelBtn');
  if (emergencyCancelBtn) {
    emergencyCancelBtn.addEventListener('click', () => {
      if (emergencyFormBody) { emergencyFormBody.classList.add('hidden'); emergencyFormBody.classList.remove('visible'); }
      emergencyForm?.reset();
    });
  }

  const sinkingCancelBtn = document.getElementById('sinkingCancelBtn');
  if (sinkingCancelBtn) {
    sinkingCancelBtn.addEventListener('click', () => {
      if (sinkingFormBody) { sinkingFormBody.classList.add('hidden'); sinkingFormBody.classList.remove('visible'); }
      sinkingForm?.reset();
      app._editingSinkingFundId = null;
    });
  }

  // Emergency Fund card actions
  const emergencyList = document.getElementById('emergencyList');
  if (emergencyList) {
    emergencyList.addEventListener('click', e => {
      const btn = e.target.closest('[data-emergency-action]');
      if (!btn) return;
      const action = btn.dataset.emergencyAction;
      const fundId = btn.dataset.emergencyId;
      if (action === 'edit') startEditEmergencyFund(app, fundId);
      if (action === 'delete') deleteEmergencyFund(app, fundId);
      if (action === 'contribute') openContributeEmergency(app, fundId);
    });
  }

  // Sinking Fund card actions
  const sinkingList = document.getElementById('sinkingList');
  if (sinkingList) {
    sinkingList.addEventListener('click', e => {
      const btn = e.target.closest('[data-sinking-action]');
      if (!btn) return;
      const action = btn.dataset.sinkingAction;
      const fundId = parseInt(btn.dataset.sinkingId, 10) || btn.dataset.sinkingId;
      if (action === 'edit') startEditSinkingFund(app, fundId);
      if (action === 'delete') deleteSinkingFund(app, fundId);
      if (action === 'contribute') openContributeSinking(app, fundId);
      if (action === 'complete') openSinkingCompleteModal(app, fundId);
      if (action === 'unarchive') unarchiveSinkingFund(app, fundId);
    });
    const emptyCtaBtn = sinkingList.querySelector('#sinkingEmptyStateCta');
    if (emptyCtaBtn) {
      emptyCtaBtn.addEventListener('click', () => {
        const formBody = document.getElementById('sinkingFormBody');
        if (formBody) { formBody.classList.add('visible'); formBody.classList.remove('hidden'); }
      });
    }
  }

  const toggleArchivedBtn = document.getElementById('toggleArchivedSinkingFunds');
  if (toggleArchivedBtn) {
    toggleArchivedBtn.addEventListener('click', () => {
      const current = getSetting(app, SHOW_ARCHIVED_SINKING_FUNDS, false);
      setSetting(app, SHOW_ARCHIVED_SINKING_FUNDS, !current);
      renderSavingsPage(app);
      attachSavingsEventListeners(app);
    });
  }
}

/**
 * Add Emergency Fund
 */
async function addEmergencyFund(app) {
  const accountIdRaw = document.getElementById('emergencyAccount').value;
  const accountId = sanitizeInteger(accountIdRaw, null);
  const targetAmount = sanitizeFiniteNumber(document.getElementById('emergencyTarget').value);
  const autoSyncBalance = document.getElementById('emergencyAutoSync').checked;
  const currentAmount = autoSyncBalance ? 0 : sanitizeFiniteNumber(document.getElementById('emergencyCurrent').value);
  const monthlyContribution = sanitizeFiniteNumber(document.getElementById('emergencyContribution').value);
  const autoContribute = document.getElementById('emergencyAuto').checked;
  const notes = normalizeText(document.getElementById('emergencyNotes').value);

  if (!accountId || targetAmount <= 0 || monthlyContribution < 0) {
    await showAlertModal(t('savings.errEmergency'));
    return;
  }

  const existingFund = app.emergencyFunds.find(f => f.accountId === accountId);
  if (existingFund) {
    Object.assign(existingFund, { targetAmount, currentAmount, monthlyContribution, autoContribute, autoSyncBalance, notes });
    pgPatch(app, `/api/emergency-funds/${existingFund.id}`, existingFund);
  } else {
    const fund = { id: Date.now(), accountId, targetAmount, currentAmount, monthlyContribution, autoContribute, autoSyncBalance, notes };
    if (!(await pgCreate(app, 'emergencyFunds', '/api/emergency-funds', fund))) return null;
  }

  renderSavingsPage(app);
  attachSavingsEventListeners(app);
}

/**
 * Delete Emergency Fund
 */
async function deleteEmergencyFund(app, fundId) {
  if (!await showDeleteConfirmModal(t('savings.confirmDeleteEmergency'))) return;
  const fund = app.emergencyFunds.find(f => String(f.id) === String(fundId));
  const numericId = fund?.id ?? fundId;
  app.emergencyFunds = app.emergencyFunds.filter(f => String(f.id) !== String(fundId));
  pgDelete(app, `/api/emergency-funds/${numericId}`);
  renderSavingsPage(app);
  attachSavingsEventListeners(app);
}

/**
 * The Contribute amount dialog (#546; was a native prompt()). Resolves to the
 * amount, or null when cancelled. An invalid amount shows an inline error and
 * keeps the dialog open.
 */
export function openContributeModal(description) {
  return new Promise((resolve) => {
    const modal = document.getElementById('contributeModal');
    const input = document.getElementById('contributeAmountInput');
    const error = document.getElementById('contributeAmountError');
    const confirmBtn = document.getElementById('contributeConfirmBtn');
    const cancelBtn = document.getElementById('contributeCancelBtn');
    const desc = document.getElementById('contributeModalDesc');
    if (!modal || !input || !confirmBtn || !cancelBtn) { resolve(null); return; }
    const lastFocused = document.activeElement;
    if (desc) desc.textContent = description || '';
    input.value = '';
    input.setAttribute('aria-invalid', 'false');
    error?.classList.add('hidden');

    const finish = (value) => {
      confirmBtn.onclick = null;
      cancelBtn.onclick = null;
      modal.onkeydown = null;
      modal.onclick = null;
      modal.classList.add('hidden');
      modal.classList.remove('flex-visible');
      if (lastFocused && lastFocused.isConnected && typeof lastFocused.focus === 'function') lastFocused.focus();
      resolve(value);
    };
    const confirm = () => {
      const amount = parseContributionAmount(input.value);
      if (amount === null) {
        error?.classList.remove('hidden');
        input.setAttribute('aria-invalid', 'true');
        input.focus();
        return;
      }
      finish(amount);
    };
    confirmBtn.onclick = confirm;
    cancelBtn.onclick = () => finish(null);
    modal.onclick = (e) => { if (e.target === modal) finish(null); };
    modal.onkeydown = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); finish(null); return; }
      if (e.key === 'Enter' && e.target === input) { e.preventDefault(); confirm(); return; }
      if (e.key === 'Tab') {
        const focusable = [input, cancelBtn, confirmBtn];
        const i = focusable.indexOf(document.activeElement);
        e.preventDefault();
        const next = e.shiftKey ? (i <= 0 ? focusable.length - 1 : i - 1) : (i + 1) % focusable.length;
        focusable[next].focus();
      }
    };
    modal.classList.add('flex-visible');
    modal.classList.remove('hidden');
    modal.focus();
    setTimeout(() => input.focus(), 30);
  });
}

/**
 * Open contribute dialog for Emergency Fund
 */
async function openContributeEmergency(app, fundId) {
  const fund = app.emergencyFunds.find(f => String(f.id) === String(fundId));
  if (!fund) return;
  const contrib = await openContributeModal(t('savings.contributeEmergencyDesc'));
  if (contrib === null) return;
  fund.currentAmount = Math.min(fund.currentAmount + contrib, fund.targetAmount);
  pgPatch(app, `/api/emergency-funds/${fund.id}`, fund);
  renderSavingsPage(app);
  attachSavingsEventListeners(app);
}

/**
 * Start editing Emergency Fund
 */
function startEditEmergencyFund(app, fundId) {
  const fund = app.emergencyFunds.find(f => String(f.id) === String(fundId));
  if (!fund) return;

  document.getElementById('emergencyAccount').value = fund.accountId;
  document.getElementById('emergencyTarget').value = fund.targetAmount;
  const currentEl = document.getElementById('emergencyCurrent');
  currentEl.value = fund.currentAmount;
  currentEl.disabled = !!fund.autoSyncBalance;
  document.getElementById('emergencyAutoSync').checked = !!fund.autoSyncBalance;
  document.getElementById('emergencyContribution').value = fund.monthlyContribution;
  document.getElementById('emergencyAuto').checked = fund.autoContribute;
  document.getElementById('emergencyNotes').value = fund.notes || '';

  document.getElementById('emergencyFormBody').classList.add('visible'); document.getElementById('emergencyFormBody').classList.remove('hidden');
}

/**
 * Add Sinking Fund
 */
async function addSinkingFund(app) {
  const name = normalizeText(document.getElementById('sinkingName').value);
  const allocationMethod = document.getElementById('sinkingAllocationMethod').value;
  const currentAmount = sanitizeFiniteNumber(document.getElementById('sinkingCurrentAmount').value);
  const autoContribute = document.getElementById('sinkingAuto').checked;
  const accountId = document.getElementById('sinkingAccount').value;
  const notes = normalizeText(document.getElementById('sinkingNotes').value);

  if (!name || !accountId) {
    await showAlertModal(t('savings.errSinkingFields'));
    return;
  }

  let monthlyAllocation = 0;
  let targetAmount = 0;
  let targetDate = null;

  if (allocationMethod === 'fixed') {
    monthlyAllocation = sanitizeFiniteNumber(document.getElementById('sinkingMonthlyAllocation').value);
    if (monthlyAllocation <= 0) {
      await showAlertModal(t('savings.errMonthlyAllocation'));
      return;
    }
    targetAmount = monthlyAllocation * 12;
  } else if (allocationMethod === 'annual') {
    const annualCost = sanitizeFiniteNumber(document.getElementById('sinkingAnnualCost').value);
    if (annualCost <= 0) {
      await showAlertModal(t('savings.errAnnualCost'));
      return;
    }
    monthlyAllocation = annualCost / 12;
    targetAmount = annualCost;
  } else if (allocationMethod === 'target_date') {
    const targetAmount2 = sanitizeFiniteNumber(document.getElementById('sinkingTargetAmount').value);
    const targetDateStr = document.getElementById('sinkingTargetDate').value;
    if (targetAmount2 <= 0 || !targetDateStr) {
      await showAlertModal(t('savings.errTargetAmountDate'));
      return;
    }
    const validDate = sanitizeDateISO(targetDateStr);
    const editing = app._editingSinkingFundId != null
      ? app.sinkingFunds.find(f => f.id === app._editingSinkingFundId) : null;
    // A past date is only accepted when an edit keeps the fund's existing date.
    if (!validDate || (validDate < todayISO() && !(editing && editing.targetDate === validDate))) {
      await showAlertModal(validDate ? t('savings.errTargetDatePast') : t('savings.errTargetAmountDate'));
      return;
    }
    targetAmount = targetAmount2;
    targetDate = validDate;
    // Stored as the amount needed at save time (the planned pace); the live
    // figure is computed from targetDate at use time (#680).
    monthlyAllocation = getRequiredMonthlyAmount(
      { allocationMethod, targetDate, targetAmount, currentAmount }, todayISO());
  }

  const order = sanitizeInteger(document.getElementById('sinkingOrder').value, 0);

  const editingId = app._editingSinkingFundId;
  if (editingId != null) {
    const existing = app.sinkingFunds.find(f => f.id === editingId);
    if (existing) {
      Object.assign(existing, { name, allocationMethod, monthlyAllocation, targetAmount, targetDate, currentAmount, autoContribute, accountId, notes, order });
      pgPatch(app, `/api/sinking-funds/${existing.id}`, existing);
      document.getElementById('sinkingForm')?.reset();
      renderSavingsPage(app);
      attachSavingsEventListeners(app);
      return;
    }
  }

  const fund = {
    id: `sf-${Date.now()}`,
    name,
    allocationMethod,
    monthlyAllocation,
    targetAmount,
    targetDate,
    currentAmount,
    autoContribute,
    accountId,
    notes,
    order,
    archived: false,
    completedDate: null
  };

  if (!(await pgCreate(app, 'sinkingFunds', '/api/sinking-funds', fund))) return null;
  renderSavingsPage(app);
  attachSavingsEventListeners(app);
}

/**
 * Open completion modal for a fully-funded sinking fund (#308)
 */
async function openSinkingCompleteModal(app, fundId) {
  const fund = app.sinkingFunds.find(f => String(f.id) === String(fundId));
  if (!fund) return;
  const lastFocused = document.activeElement;
  const modal = document.createElement('div');
  // The app's modal classes (a fixed .modal-overlay holding a .modal-content card); the old
  // .modal / .modal-card / .modal-title / .modal-message classes have no CSS.
  modal.className = 'modal-overlay flex-visible';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-labelledby', 'sinkingCompleteTitle');
  modal.tabIndex = -1;
  modal.innerHTML = `
    <div class="modal-content">
      <h3 class="modal-subtitle" id="sinkingCompleteTitle">🎉 ${t('savings.goalCompleteTitle')}</h3>
      <p class="modal-description">${`<strong>${escapeHtml(fund.name)}</strong> ${t('savings.goalFunded', { amount: escapeHtml(formatCurrency(fund.currentAmount)) })}`}</p>
      <p class="modal-description">${t('savings.goalWhatNext')}</p>
      <div class="modal-actions">
        <button class="btn btn-primary" id="scArchiveBtn">${t('savings.archiveGoal')}</button>
        <button class="btn btn-danger" id="scDeleteBtn">${t('savings.deleteGoal')}</button>
        <button class="btn btn-secondary" id="scKeepBtn">${t('savings.keepActive')}</button>
      </div>
    </div>`;
  document.body.appendChild(modal);
  const releaseInert = makeBackgroundInert(modal);

  const close = () => {
    releaseInert();
    modal.remove();
    if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
  };
  modal.onkeydown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    if (e.key === 'Tab') {
      const focusable = modal.querySelectorAll('button:not([disabled])');
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  };
  modal.onclick = (e) => { if (e.target === modal) close(); };
  modal.querySelector('#scArchiveBtn').onclick = () => { close(); archiveSinkingFund(app, fundId); };
  modal.querySelector('#scDeleteBtn').onclick = async () => {
    close();
    await deleteSinkingFund(app, fundId);
  };
  modal.querySelector('#scKeepBtn').onclick = close;
  modal.focus();
  setTimeout(() => modal.querySelector('#scArchiveBtn').focus(), 30);
}

/**
 * Archive a completed sinking fund (#308)
 */
function archiveSinkingFund(app, fundId, { offer = true, completedDate = null } = {}) {
  const fund = app.sinkingFunds.find(f => String(f.id) === String(fundId));
  if (!fund) return false;
  fund.archived = true;
  fund.completedDate = completedDate || new Date().toISOString().slice(0, 10);
  pgPatch(app, `/api/sinking-funds/${fundId}`, fund);
  renderSavingsPage(app);
  attachSavingsEventListeners(app);
  // #577: Undo flips it back.
  if (offer) {
    offerUndo(t('undo.archived', { name: fund.name || t('undo.unnamed') }),
      async () => unarchiveSinkingFund(app, fundId, { offer: false }));
  }
  return true;
}

/**
 * Unarchive a sinking fund (#308)
 */
function unarchiveSinkingFund(app, fundId, { offer = true } = {}) {
  const fund = app.sinkingFunds.find(f => String(f.id) === String(fundId));
  if (!fund) return false;
  const completedDate = fund.completedDate;
  fund.archived = false;
  fund.completedDate = null;
  pgPatch(app, `/api/sinking-funds/${fundId}`, fund);
  renderSavingsPage(app);
  attachSavingsEventListeners(app);
  // #577: Undo re-archives with the original completion date.
  if (offer) {
    offerUndo(t('undo.unarchived', { name: fund.name || t('undo.unnamed') }),
      async () => archiveSinkingFund(app, fundId, { offer: false, completedDate }));
  }
  return true;
}

/**
 * Delete Sinking Fund
 */
async function deleteSinkingFund(app, fundId) {
  if (!await showDeleteConfirmModal(t('savings.confirmDeleteSinking'))) return;
  app.sinkingFunds = app.sinkingFunds.filter(f => f.id !== fundId);
  pgDelete(app, `/api/sinking-funds/${fundId}`);
  renderSavingsPage(app);
  attachSavingsEventListeners(app);
}

/**
 * Open contribute dialog for Sinking Fund
 */
async function openContributeSinking(app, fundId) {
  const fund = app.sinkingFunds.find(f => f.id === fundId);
  if (!fund) return;
  const contrib = await openContributeModal(t('savings.contributeSinkingDesc', { name: fund.name || '' }));
  if (contrib === null) return;
  fund.currentAmount = Math.min(fund.currentAmount + contrib, fund.targetAmount);
  pgPatch(app, `/api/sinking-funds/${fundId}`, fund);
  renderSavingsPage(app);
  attachSavingsEventListeners(app);
}

/**
 * Start editing Sinking Fund
 */
function startEditSinkingFund(app, fundId) {
  const fund = app.sinkingFunds.find(f => f.id === fundId);
  if (!fund) return;

  document.getElementById('sinkingName').value = fund.name;
  document.getElementById('sinkingAllocationMethod').value = fund.allocationMethod;
  document.getElementById('sinkingCurrentAmount').value = fund.currentAmount;
  document.getElementById('sinkingAccount').value = fund.accountId;
  document.getElementById('sinkingAuto').checked = fund.autoContribute;
  document.getElementById('sinkingNotes').value = fund.notes || '';
  document.getElementById('sinkingOrder').value = fund.order || '';

  if (fund.allocationMethod === 'fixed') {
    document.getElementById('sinkingMonthlyAllocation').value = fund.monthlyAllocation;
  } else if (fund.allocationMethod === 'annual') {
    document.getElementById('sinkingAnnualCost').value = fund.targetAmount;
  } else if (fund.allocationMethod === 'target_date') {
    document.getElementById('sinkingTargetAmount').value = fund.targetAmount;
    document.getElementById('sinkingTargetDate').value = fund.targetDate || '';
  }
  app._editingSinkingFundId = fund.id;

  handleAllocationMethodChange();
  document.getElementById('sinkingFormBody').classList.add('visible'); document.getElementById('sinkingFormBody').classList.remove('hidden');
}

/**
 * Handle allocation method change in form
 */
window.handleAllocationMethodChange = function() {
  const method = document.getElementById('sinkingAllocationMethod').value;
  const fixedEl = document.getElementById('fixedAmountGroup');
  const annualEl = document.getElementById('annualCostGroup');
  const targetAmountEl = document.getElementById('targetAmountGroup');
  const targetDateEl = document.getElementById('targetDateGroup');
  if (fixedEl) {
    fixedEl.classList.toggle('visible', method === 'fixed');
    fixedEl.classList.toggle('hidden', method !== 'fixed');
  }
  if (annualEl) {
    annualEl.classList.toggle('visible', method === 'annual');
    annualEl.classList.toggle('hidden', method !== 'annual');
  }
  if (targetAmountEl) {
    targetAmountEl.classList.toggle('visible', method === 'target_date');
    targetAmountEl.classList.toggle('hidden', method !== 'target_date');
  }
  if (targetDateEl) {
    targetDateEl.classList.toggle('visible', method === 'target_date');
    targetDateEl.classList.toggle('hidden', method !== 'target_date');
  }
};

