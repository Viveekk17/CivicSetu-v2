/**
 * admin/analytics.js — platform charts (Chart.js through components/charts.js).
 * The server groups by the admin's own time zone (?tz=), and days or months
 * with no activity are filled in with 0 here so the charts have no gaps.
 *
 * API: GET /admin/stats, GET /admin/dashboard-analytics?tz=, GET /admin/analytics?tz=
 */
import { api, toQuery } from '../../core/api.js';
import { $, esc, icon, setHTML, formatNumber, titleCase, runCountUps, errorHTML, emptyHTML } from '../../core/ui.js';
import { initAdminLayout } from '../../components/adminLayout.js';
import { lineChart, barChart, donutChart, COLORS } from '../../components/charts.js';

const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
const PALETTE = [COLORS.info, COLORS.success, COLORS.secondary, COLORS.warning, COLORS.danger, '#06b6d4', COLORS.primary];
const STATUS_COLORS = { pending: COLORS.warning, verified: COLORS.success, rejected: COLORS.danger };

/* ---------------- Helpers ---------------- */

/** "YYYY-MM-DD" for each of the last n days, in this browser's time zone. */
function lastDays(n) {
  const days = [];
  for (let i = n; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    days.push(d.toLocaleDateString('en-CA')); // en-CA formats as YYYY-MM-DD
  }
  return days;
}

/** "YYYY-MM" for this month and the n-1 before it. */
function lastMonths(n) {
  const months = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    months.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
  }
  return months;
}

/** Turn [{ _id: key, count }] into one number per key (missing keys become 0). */
function fill(keys, rows, field = 'count') {
  const map = Object.fromEntries(rows.map((r) => [r._id, r[field]]));
  return keys.map((k) => map[k] || 0);
}

const dayLabel = (key) => new Date(`${key}T00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
const monthLabel = (key) => new Date(`${key}-01T00:00`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });

/** Show an empty message instead of a chart when there is nothing to draw. */
function showEmpty(canvasId, text) {
  const canvas = $(`#${canvasId}`);
  canvas.hidden = true;
  canvas.insertAdjacentHTML('afterend', emptyHTML('chart-no-axes-column', text, ''));
}

const kpi = ({ label, value, iconName, color, note, digits = 0 }) => `
  <div class="card kpi" style="--kpi:${color}">
    <p class="label">${label}${icon(iconName)}</p>
    <p class="value" data-count="${value}" data-digits="${digits}">0</p>
    <p class="note">${note}</p>
  </div>`;

/* ---------------- Render ---------------- */

function renderKpis(stats, a) {
  const e = a.engagement;
  setHTML($('#kpis'), [
    kpi({ label: 'Citizens', value: e.totalUsers, iconName: 'users', color: '#2563eb', note: `${formatNumber(stats.sevenDay?.newUsers || 0)} joined this week` }),
    kpi({ label: 'Active in 30 days', value: e.activeUsers, iconName: 'activity', color: '#059669', note: `${Math.round(Number(e.engagementRate))}% of citizens uploaded a cleanup` }),
    kpi({ label: 'Cleanups per citizen', value: Number(e.avgSubmissionsPerUser), digits: 2, iconName: 'recycle', color: '#7c3aed', note: 'Average over all time' }),
    kpi({ label: 'Credits held', value: Math.round(a.credits.totalCredits || 0), iconName: 'coins', color: '#d97706', note: `Highest balance: ${formatNumber(a.credits.maxCredits || 0)}` }),
  ].join(''));
  runCountUps($('#kpis'));
}

function renderCharts(a, trends) {
  const days = lastDays(30);
  const labels = days.map(dayLabel);

  const daily = fill(days, a.timeline.submissions);
  if (daily.some(Boolean)) lineChart($('#daily-chart'), labels, daily, 'Cleanups');
  else showEmpty('daily-chart', 'No cleanups in the last 30 days');

  const signups = fill(days, a.timeline.userGrowth);
  if (signups.some(Boolean)) barChart($('#users-chart'), labels, [{ label: 'New citizens', data: signups, color: COLORS.success }]);
  else showEmpty('users-chart', 'No sign-ups in the last 30 days');

  const months = lastMonths(6);
  const monthly = { subs: fill(months, trends.submissionTrends), users: fill(months, trends.userGrowth) };
  if ([...monthly.subs, ...monthly.users].some(Boolean)) {
    barChart($('#months-chart'), months.map(monthLabel), [
      { label: 'Cleanups', data: monthly.subs, color: COLORS.primary },
      { label: 'New citizens', data: monthly.users, color: COLORS.secondary },
    ]);
  } else showEmpty('months-chart', 'No activity in the last six months');

  const waste = a.breakdown.categories;
  if (waste.length) {
    donutChart($('#waste-chart'), waste.map((w) => titleCase(w._id || 'general')), waste.map((w) => w.count), PALETTE);
  } else showEmpty('waste-chart', 'No cleanups yet');

  const status = a.breakdown.status;
  if (status.length) {
    barChart($('#status-chart'), status.map((s) => titleCase(s._id)), [{
      label: 'Cleanups', data: status.map((s) => s.count), color: status.map((s) => STATUS_COLORS[s._id] || COLORS.info),
    }], { horizontal: true });
  } else showEmpty('status-chart', 'No cleanups yet');

  const reports = trends.reportsByCategory;
  if (reports.length) {
    donutChart($('#reports-chart'), reports.map((r) => titleCase(r._id || 'other')), reports.map((r) => r.count), [COLORS.info, COLORS.warning, COLORS.secondary, COLORS.danger]);
  } else showEmpty('reports-chart', 'No helpdesk tickets yet');
}

function renderTop(list) {
  setHTML($('#top-rows'), list.length ? list.map((c, i) => `
    <tr>
      <td class="faint small">${i + 1}</td>
      <td><p class="small" style="font-weight:600">${esc(c.name)}</p><p class="tiny faint">${esc(c.email || '')}</p></td>
      <td class="text-right small" style="font-weight:700">${formatNumber(c.submissionCount)}</td>
      <td class="text-right">${c.totalCredits ? `<span class="credit-plus">+${formatNumber(c.totalCredits)}</span>` : '<span class="faint">—</span>'}</td>
    </tr>`).join('') : `<tr><td colspan="4">${emptyHTML('trophy', 'No contributors yet', '')}</td></tr>`);
}

/* ---------------- Start ---------------- */

async function start() {
  try {
    const query = toQuery({ tz: TZ });
    const [{ data: stats }, { data: a }, { data: trends }] = await Promise.all([
      api.get('/admin/stats'),
      api.get(`/admin/dashboard-analytics${query}`),
      api.get(`/admin/analytics${query}`),
    ]);
    renderKpis(stats, a);
    renderCharts(a, trends);
    renderTop(a.topContributors);
  } catch (err) {
    setHTML($('#kpis'), `<div class="card" style="grid-column:1/-1">${errorHTML(err.message)}</div>`);
  }
}

if (initAdminLayout('analytics')) start();
