/**
 * analytics.js — personal analytics: stat cards, credits over time (line),
 * submission status (donut), monthly activity (bar), impact numbers, leaderboard.
 */
import { api } from '../core/api.js';
import { $, icon, setHTML, statCard, runCountUps, initReveal, loaderHTML, errorHTML, emptyHTML, refreshIcons } from '../core/ui.js';
import { initLayout } from '../components/layout.js';
import { initLeaderboard } from '../components/leaderboard.js';
import { lineChart, barChart, donutChart, COLORS } from '../components/charts.js';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const charts = {};
let period = '1year';

/* ---------------- Turning server groups into chart labels ---------------- */

/**
 * The server returns totals grouped by {year, month, day, hour}.
 * We build every label for the period (so empty slots show as 0)
 * and look up each slot in a Map.
 */
function creditsSeries(trend) {
  // Same key on both sides: "hour-day-month-year" (hour is empty for daily data)
  const totals = new Map(trend.map(({ _id: g, total }) => [[g.hour, g.day, g.month, g.year].join('-'), total]));
  const key = (d, withHour) => [withHour ? d.getHours() : undefined, d.getDate(), d.getMonth() + 1, d.getFullYear()].join('-');
  const now = new Date();
  const labels = [];
  const data = [];

  if (period === '1year') {
    const monthly = new Map(trend.map((t) => [`${t._id.month}-${t._id.year}`, t.total]));
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      labels.push(MONTHS[d.getMonth()]);
      data.push(monthly.get(`${d.getMonth() + 1}-${d.getFullYear()}`) || 0);
    }
  } else if (period === '24h') {
    for (let i = 23; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 3600e3);
      const h = d.getHours();
      labels.push(`${h % 12 || 12} ${h >= 12 ? 'PM' : 'AM'}`);
      data.push(totals.get(key(d, true)) || 0);
    }
  } else {
    const days = period === '7days' ? 7 : 30;
    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400e3);
      labels.push(`${d.getDate()} ${MONTHS[d.getMonth()]}`);
      data.push(totals.get(key(d, false)) || 0);
    }
  }
  return { labels, data };
}

function monthlySeries(activity) {
  const byMonth = new Map(activity.map((a) => [`${a._id.month}-${a._id.year}`, a]));
  const now = new Date();
  const labels = [];
  const submitted = [];
  const verified = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const entry = byMonth.get(`${d.getMonth() + 1}-${d.getFullYear()}`);
    labels.push(MONTHS[d.getMonth()]);
    submitted.push(entry?.count || 0);
    verified.push(entry?.verified || 0);
  }
  return { labels, submitted, verified };
}

/* ---------------- Rendering ---------------- */

function renderPage(data) {
  const { stats, environmentalImpact: impact } = data;

  if (!stats.totalSubmissions && !stats.totalCreditsEarned) {
    setHTML($('#content'), `<div class="card">${emptyHTML('chart-column', 'No Data Yet', 'Start uploading your environmental cleanup photos to see your analytics and impact metrics here!')}
      <div class="text-center" style="padding-bottom:1.5rem"><a class="btn btn-primary" href="/upload">${icon('camera')} Upload Your First Photo</a></div></div>
      <div class="card card-pad flex-col" id="leaderboard"></div>`);
    initLeaderboard($('#leaderboard'));
    return;
  }

  setHTML($('#content'), `
    <section class="grid-4 stagger">
      ${statCard({ label: 'Total Submissions', value: stats.totalSubmissions, iconName: 'chart-line', color: COLORS.primary })}
      ${statCard({ label: 'Verified', value: stats.verifiedSubmissions, iconName: 'circle-check', color: COLORS.secondary })}
      ${statCard({ label: 'Verification Rate', value: stats.verificationRate, suffix: '%', iconName: 'percent', color: COLORS.success })}
      ${statCard({ label: 'Total Credits Earned', value: stats.totalCreditsEarned, iconName: 'coins', color: COLORS.warning })}
    </section>

    <section class="card card-pad reveal">
      <div class="card-header">
        <div><h3 class="card-title">Credits Earned Over Time</h3><p class="card-sub">Credits added to your balance</p></div>
        <select class="select" id="period" style="width:auto">
          <option value="24h">Last 24 Hours</option>
          <option value="7days">Last 7 Days</option>
          <option value="1month">Last Month</option>
          <option value="1year">Last Year</option>
        </select>
      </div>
      <div style="height:300px;position:relative"><canvas id="credits-chart"></canvas><div id="credits-empty"></div></div>
    </section>

    <section class="grid-2">
      <div class="card card-pad reveal">
        <h3 class="card-title mb-md">Submission Status</h3>
        <div style="height:280px;position:relative"><canvas id="status-chart"></canvas></div>
      </div>
      <div class="card card-pad reveal">
        <h3 class="card-title mb-md">Monthly Activity</h3>
        <div style="height:280px"><canvas id="activity-chart"></canvas></div>
      </div>
    </section>

    <section class="card card-pad reveal">
      <h3 class="card-title mb-md">Environmental Impact</h3>
      <div class="grid-3">
        ${impactBox('cloud', 'CO₂ Saved', impact.co2Saved, 'kg', COLORS.info)}
        ${impactBox('tree-pine', 'Trees Equivalent', impact.treesEquivalent, 'trees', COLORS.success)}
        ${impactBox('recycle', 'Waste Collected', impact.wasteCollected, 'kg', COLORS.secondary)}
      </div>
      <p class="tiny faint mt-md">Only verified cleanups count towards impact.</p>
    </section>

    <section class="card card-pad flex-col" id="leaderboard"></section>`);

  $('#period').value = period;
  $('#period').addEventListener('change', async (e) => {
    period = e.target.value;
    e.target.disabled = true;
    try {
      const res = await api.get(`/analytics/detailed?period=${period}&tz=${encodeURIComponent(TIME_ZONE)}`);
      drawCreditsChart(res.data.creditsTrend);
    } finally {
      e.target.disabled = false;
    }
  });

  drawCreditsChart(data.creditsTrend);
  drawStatusChart(data.submissionsByStatus, stats.totalSubmissions);
  const m = monthlySeries(data.monthlyActivity);
  charts.activity = barChart($('#activity-chart'), m.labels, [
    { label: 'Submitted', data: m.submitted, color: COLORS.accent },
    { label: 'Verified', data: m.verified, color: COLORS.primary },
  ]);

  runCountUps($('#content'));
  initLeaderboard($('#leaderboard'));
  refreshIcons();
  initReveal();
}

function impactBox(iconName, label, value, unit, color) {
  return `
    <div class="detail-box" style="text-align:center;padding:1.25rem">
      <span class="icon-tile" style="margin:0 auto;background:color-mix(in srgb, ${color} 14%, white);color:${color}">${icon(iconName)}</span>
      <p class="stat-label mt-sm" style="justify-content:center">${label}</p>
      <p style="font-size:1.8rem;font-weight:900"><span data-count="${value || 0}">0</span> <small class="tiny faint">${unit}</small></p>
    </div>`;
}

function drawCreditsChart(trend) {
  charts.credits?.destroy();
  const { labels, data } = creditsSeries(trend);
  const empty = data.every((v) => v === 0);
  $('#credits-empty').innerHTML = empty
    ? '<div class="empty-state" style="position:absolute;inset:0;justify-content:center;pointer-events:none"><p>No data available for this period</p><p>Try selecting a different time range</p></div>'
    : '';
  charts.credits = lineChart($('#credits-chart'), labels, data, 'Credits');
}

function drawStatusChart(status, total) {
  if (!total) {
    $('#status-chart').parentElement.innerHTML = emptyHTML('chart-pie', 'No submissions yet', 'Upload photos to see status breakdown');
    refreshIcons();
    return;
  }
  const slices = [
    ['Verified', status.verified, COLORS.secondary],
    ['Pending', status.pending, COLORS.warning],
    ['Rejected', status.rejected, COLORS.danger],
  ].filter(([, n]) => n > 0);
  charts.status = donutChart($('#status-chart'), slices.map((s) => s[0]), slices.map((s) => s[1]), slices.map((s) => s[2]));
  // Total in the middle of the donut (a positioned div over the canvas)
  $('#status-chart').insertAdjacentHTML('afterend', `
    <div style="position:absolute;inset:0 0 40px 0;display:flex;flex-direction:column;align-items:center;justify-content:center;pointer-events:none">
      <strong style="font-size:1.8rem;font-weight:900">${total}</strong><span class="tiny faint">Total</span>
    </div>`);
}

/* ---------------- Start ---------------- */

async function start() {
  setHTML($('#content'), loaderHTML('Loading analytics...'));
  try {
    const res = await api.get(`/analytics/detailed?period=${period}&tz=${encodeURIComponent(TIME_ZONE)}`);
    renderPage(res.data);
  } catch (err) {
    setHTML($('#content'), errorHTML(err.message || 'Failed to load analytics'));
  }
}

if (initLayout('analytics')) start();
