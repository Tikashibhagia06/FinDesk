/* ==========================================================
   FinDesk - dashboard.js
   Used by: dashboard.html

   Fills the statistic cards, business summary, recent requests,
   activity timeline and the monthly revenue chart.
   The chart is drawn by hand on a <canvas> (no chart library).
   All figures come from demonstration data in LocalStorage.
   ========================================================== */

'use strict';

document.addEventListener('DOMContentLoaded', () => {
  if (!Auth.isLoggedIn()) return;   // main.js is redirecting to login

  renderStats();
  renderSummary();
  renderRecentRequests();
  renderActivity();
  drawRevenueChart(getMonthlyData(6));
});

/* ---------- Statistic cards ---------- */
function renderStats() {
  const quotations = Store.getAll('quotations');
  const approvedCount = quotations.filter((q) => Business.getQuotationStatus(q) === 'approved').length;

  setText('stat-clients', Store.getAll('clients').length);
  setText('stat-requests', Store.getAll('requests').length);
  setText('stat-quotations', quotations.length);
  setText('stat-approved', approvedCount);
}

/* ---------- Business overview ---------- */
function renderSummary() {
  const requests = Store.getAll('requests');
  const quotations = Store.getAll('quotations');

  const pending = requests.filter(Business.isPendingRequest).length;
  const completed = requests.filter((r) => r.status === 'Completed').length;

  // An "active client" has at least one request that is still in progress
  const inProgress = ['New', 'Under Review', 'Quotation Sent', 'Approved'];
  const activeClientIds = new Set(
    requests.filter((r) => inProgress.includes(r.status)).map((r) => r.clientId)
  );

  const approvedRevenue = quotations
    .filter((q) => Business.getQuotationStatus(q) === 'approved')
    .reduce((sum, q) => sum + q.total, 0);

  setText('summary-pending', pending);
  setText('summary-active-clients', activeClientIds.size);
  setText('summary-completed', completed);
  setText('summary-revenue', Utils.formatCurrency(approvedRevenue));
}

/* ---------- Recent requests table ---------- */
function renderRecentRequests() {
  const tableBody = document.getElementById('recent-requests');

  // Newest first, keep five
  const recent = Store.getAll('requests')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id))
    .slice(0, 5);

  if (recent.length === 0) {
    tableBody.innerHTML = '<tr><td colspan="4" class="empty-state">No requests yet.</td></tr>';
    return;
  }

  tableBody.innerHTML = recent.map((request) => {
    const overdueBadge = Business.isOverdueRequest(request)
      ? ' <span class="badge badge--danger">Overdue</span>'
      : '';
    return `
      <tr>
        <td>${Utils.escapeHtml(Business.getClientName(request.clientId))}</td>
        <td>${UI.statusBadge(request.priority)}</td>
        <td>${UI.statusBadge(request.status)}${overdueBadge}</td>
        <td>${Utils.formatDate(request.createdAt)}</td>
      </tr>`;
  }).join('');
}

/* ---------- Activity timeline ---------- */
function renderActivity() {
  document.getElementById('activity-timeline').innerHTML =
    Activity.renderTimeline(Activity.getRecent(6));
}

/* ---------- Monthly revenue data ----------
   Returns one object per month (oldest first), for example:
   { label: 'Dec', revenue: 120000, issued: 3 }
   revenue = total of APPROVED quotations issued that month
   issued  = number of quotations created that month (any status) */
function getMonthlyData(monthCount) {
  const quotations = Store.getAll('quotations');
  const months = [];
  const now = new Date();

  for (let offset = monthCount - 1; offset >= 0; offset--) {
    const date = new Date(now.getFullYear(), now.getMonth() - offset, 1);
    months.push({
      key: `${date.getFullYear()}-${Utils.pad(date.getMonth() + 1)}`,   // e.g. "2026-12"
      label: date.toLocaleDateString('en-GB', { month: 'short' }),
      revenue: 0,
      issued: 0
    });
  }

  quotations.forEach((quotation) => {
    const month = months.find((m) => m.key === quotation.issueDate.slice(0, 7));
    if (!month) return;   // older than the chart range
    month.issued += 1;
    if (quotation.status === 'approved') month.revenue += quotation.total;
  });

  return months;
}

/* ---------- Chart helpers ---------- */

// 120000 -> "120k", 1500000 -> "1.5M"
function formatShortNumber(value) {
  if (value >= 1000000) return `${Math.round(value / 100000) / 10}M`;
  if (value >= 1000) return `${Math.round(value / 100) / 10}k`;
  return String(value);
}

// Rounds the biggest value up to a tidy axis maximum (175000 -> 200000)
function getNiceMax(value) {
  if (value <= 0) return 100000;
  const step = Math.pow(10, Math.floor(Math.log10(value)));
  return Math.ceil(value / step) * step;
}

/* ---------- Bar chart on <canvas> ---------- */
function drawRevenueChart(months) {
  const canvas = document.getElementById('revenue-chart');
  if (!canvas) return;

  const context = canvas.getContext('2d');
  const styles = getComputedStyle(document.documentElement);
  const colour = (name) => styles.getPropertyValue(name).trim();   // reads a CSS variable

  const width = canvas.width;
  const height = canvas.height;
  const padding = { top: 24, right: 16, bottom: 56, left: 64 };
  const chartWidth = width - padding.left - padding.right;
  const chartHeight = height - padding.top - padding.bottom;

  context.clearRect(0, 0, width, height);
  context.font = '12px "Segoe UI", system-ui, sans-serif';

  const maxRevenue = Math.max(...months.map((m) => m.revenue));
  const axisMax = getNiceMax(maxRevenue);

  // Horizontal grid lines with value labels
  const gridLines = 4;
  context.textAlign = 'right';
  context.textBaseline = 'middle';
  for (let i = 0; i <= gridLines; i++) {
    const y = padding.top + chartHeight - (chartHeight / gridLines) * i;
    context.strokeStyle = '#e4eaf1';
    context.lineWidth = 1;
    context.beginPath();
    context.moveTo(padding.left, y);
    context.lineTo(width - padding.right, y);
    context.stroke();

    context.fillStyle = colour('--text-muted');
    context.fillText(formatShortNumber((axisMax / gridLines) * i), padding.left - 10, y);
  }

  // Bars
  const slotWidth = chartWidth / months.length;
  const barWidth = slotWidth * 0.5;

  months.forEach((month, index) => {
    const barHeight = (month.revenue / axisMax) * chartHeight;
    const x = padding.left + index * slotWidth + (slotWidth - barWidth) / 2;
    const y = padding.top + chartHeight - barHeight;
    const centreX = x + barWidth / 2;

    context.fillStyle = colour('--teal');
    context.fillRect(x, y, barWidth, barHeight);

    // Value above the bar (only when there is revenue)
    context.textAlign = 'center';
    context.textBaseline = 'bottom';
    if (month.revenue > 0) {
      context.fillStyle = colour('--text');
      context.fillText(formatShortNumber(month.revenue), centreX, y - 4);
    }

    // Month name and number of quotations issued
    context.textBaseline = 'top';
    context.fillStyle = colour('--text');
    context.fillText(month.label, centreX, padding.top + chartHeight + 10);
    context.fillStyle = colour('--text-muted');
    context.fillText(`${month.issued} quote${month.issued === 1 ? '' : 's'}`, centreX, padding.top + chartHeight + 28);
  });

  // Friendly message when nothing is approved yet
  if (maxRevenue === 0) {
    context.fillStyle = colour('--text-muted');
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillText('No approved revenue in this period', width / 2, padding.top + chartHeight / 2);
  }
}

/* ---------- Tiny helper ---------- */
function setText(elementId, value) {
  const element = document.getElementById(elementId);
  if (element) element.textContent = value;
}