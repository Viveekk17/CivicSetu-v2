/**
 * admin/dashboard.js — KPIs, quick links, totals, 7-day snapshot, recent activity.
 * API: GET /admin/stats
 */
import { api } from '../../core/api.js';
import { $, esc, icon, setHTML, formatNumber, timeAgo, avatarImg, runCountUps, stagger, statusBadge, errorHTML, emptyHTML } from '../../core/ui.js';
import { initAdminLayout } from '../../components/adminLayout.js';

/** One KPI card; the number counts up from 0 (data-count). */
const kpi = ({ label, value, iconName, color, note, digits = 0 }) => `
  <div class="card kpi" style="--kpi:${color}">
    <p class="label">${label}${icon(iconName)}</p>
    <p class="value" data-count="${value}" data-digits="${digits}">0</p>
    <p class="note">${note}</p>
  </div>`;

function render(stats) {
  const { kpi: k, sevenDay, recent, recentActivities } = stats;

  const kpis = $('#kpis');
  setHTML(kpis, [
    kpi({ label: 'Total users', value: k.users, iconName: 'users', color: '#2563eb', note: sevenDay.newUsers ? `+${sevenDay.newUsers} this week` : 'No new users this week' }),
    kpi({ label: 'Pending cleanups', value: k.pendingSubmissions, iconName: 'inbox', color: '#d97706', note: 'Awaiting verification' }),
    kpi({ label: 'Open tickets', value: k.openReports, iconName: 'triangle-alert', color: '#dc2626', note: 'Helpdesk reports' }),
    kpi({ label: 'Trees planted', value: k.totalTreesPlanted, iconName: 'sprout', color: '#059669', note: `${formatNumber(Math.round(k.totalPollutionSaved))} kg waste cleaned` }),
  ].join(''));
  stagger(kpis);

  setHTML($('#totals'), [
    ['Total submissions', recent.totalSubmissions, 'Across all categories'],
    ['Communities', recent.activeCommunities, 'Including verified NGOs'],
    ['Credits in circulation', recent.totalCredits, 'Current balance of all citizens'],
    ['Waste cleaned (kg)', k.totalPollutionSaved, 'From verified cleanups', 1],
  ].map(([label, value, hint, digits = 0]) => `
    <li>
      <div><p class="small" style="font-weight:600">${label}</p><p class="tiny faint">${hint}</p></div>
      <strong data-count="${value}" data-digits="${digits}">0</strong>
    </li>`).join(''));

  setHTML($('#week'), [
    ['New users', sevenDay.newUsers, '#2563eb', ''],
    ['Cleanups uploaded', sevenDay.activities, '#059669', ''],
    ['Average per day', Math.round(sevenDay.activities / 7), '#d97706', ' / day'],
  ].map(([label, value, color, suffix]) => `
    <div class="metric" style="--m:${color}">
      <p>${label}</p><p><strong data-count="${value}">0</strong><span class="tiny faint">${suffix}</span></p>
    </div>`).join(''));

  setHTML($('#recent'), recentActivities.length
    ? recentActivities.map((a) => {
      const isCleanup = a.activityType === 'submission';
      return `
        <div class="activity-row">
          ${avatarImg(a.user || {}, 'sm')}
          <div class="grow" style="min-width:0">
            <p class="small truncate"><strong>${esc(a.user?.name || 'Deleted user')}</strong>
              ${isCleanup ? `submitted a cleanup at ${esc(a.location?.name || 'unknown location')}` : esc(a.description || 'redeemed a reward')}</p>
            <p class="tiny faint">${timeAgo(a.createdAt)}${a.ticketId ? ` · ${esc(a.ticketId)}` : ''}</p>
          </div>
          ${isCleanup ? statusBadge(a.status) : `<span class="credit-minus">−${formatNumber(a.amount)}</span>`}
        </div>`;
    }).join('')
    : emptyHTML('activity', 'No activity yet', 'New cleanups and redemptions will show here.'));

  runCountUps($('#page'));
}

async function start() {
  try {
    const { data } = await api.get('/admin/stats');
    render(data);
  } catch (err) {
    setHTML($('#kpis'), errorHTML(err.message));
  }
}

if (initAdminLayout('dashboard')) start();
