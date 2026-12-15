/**
 * dashboard.js — citizen home page.
 * Sections: hero banner, welcome + balance, 4 stat cards,
 * AQI widget, recent transactions, leaderboard.
 */
import { api } from '../core/api.js';
import { getUser, saveUser } from '../core/auth.js';
import { t } from '../core/i18n.js';
import {
  $, esc, icon, setHTML, formatNumber, timeAgo, countUp,
  statCard, runCountUps, loaderHTML, errorHTML, emptyHTML,
} from '../core/ui.js';
import { initLayout } from '../components/layout.js';
import { initAQIWidget } from '../components/aqi.js';
import { pagedList, initLeaderboard } from '../components/leaderboard.js';


const PLATFORM_STATS = [
  { key: 'civicActions', label: 'Actions', icon: 'circle-check', color: '#34d399' },
  { key: 'activeCitizens', label: 'Citizens', icon: 'users', color: '#60a5fa' },
  { key: 'treesPlanted', label: 'Trees', icon: 'tree-pine', color: '#4ade80' },
  { key: 'creditsRedeemed', label: 'Credits', icon: 'coins', color: '#fbbf24' },
];

/* =====================================================================
   Hero banner
   ===================================================================== */

function renderHero(globalImpact = {}) {
  setHTML($('#hero-stats'), PLATFORM_STATS.map((s) => `
    <div style="--c:${s.color}">
      <p class="hero-stat-label">${icon(s.icon)} ${s.label}</p>
      <span class="hero-stat-value" data-count="${globalImpact[s.key] || 0}">0</span>
    </div>`).join(''));

  setHTML($('#hero-mini-stats'), PLATFORM_STATS.map((s) => `
    <span style="--c:${s.color}"><b>${formatNumber(globalImpact[s.key] || 0)}</b><span>${s.label}</span></span>`).join(''));

  runCountUps($('#hero-stats'));

  // Show the full banner for 4 seconds, then collapse it to a slim bar
  const banner = $('#hero-banner');
  const timer = setTimeout(() => banner.classList.add('collapsed'), 4000);
  $('#hero-toggle').addEventListener('click', () => {
    clearTimeout(timer);
    banner.classList.toggle('collapsed');
  });
}

/* =====================================================================
   Personal stats
   ===================================================================== */

function renderStats(stats) {
  const impact = stats.impact || {};
  setHTML($('#stats'), [
    statCard({ label: t('dash_credits'), value: stats.currentBalance, iconName: 'coins', color: 'var(--primary)' }),
    statCard({ label: t('dash_co2'), value: impact.co2Saved, suffix: 'kg', iconName: 'cloud', color: '#0ea5e9' }),
    statCard({ label: t('dash_trees'), value: impact.trees, iconName: 'tree-pine', color: '#10b981' }),
    statCard({ label: t('dash_waste'), value: impact.waste, suffix: 'kg', iconName: 'recycle', color: 'var(--secondary)', digits: impact.waste % 1 ? 1 : 0 }),
  ].join(''));
  runCountUps($('#stats'));
}

/* =====================================================================
   Recent activity (transactions + local upload drafts)
   ===================================================================== */

function activityIcon(item) {
  const d = (item.description || '').toLowerCase();
  if (item.type === 'draft') return ['history', 'purple'];
  if (d.includes('garbage') || d.includes('cleanup')) return ['trash-2', 'info'];
  if (d.includes('tree') || d.includes('redeemed')) return ['tree-pine', 'success'];
  if (d.includes('water')) return ['waves', 'info'];
  return ['coins', 'warning'];
}

function activityRow(item, i) {
  const [iconName, tone] = activityIcon(item);
  const isDraft = item.type === 'draft';
  const isEarned = item.type === 'earned';
  const ticket = item.description?.match(/TKT-[A-Z0-9-]+/i)?.[0];
  const title = isDraft ? 'Draft' : isEarned ? 'Credits earned' : 'Credits redeemed';

  return `
    <div class="activity-row" style="--i:${i}">
      <span class="icon-tile sm ${tone}">${icon(iconName)}</span>
      <div class="grow" style="min-width:0">
        <p class="small semibold flex items-center gap-xs">
          ${title}
          ${!isDraft && item.description ? `<span class="tip" data-tip="${esc(item.description)}">${icon('info')}</span>` : ''}
        </p>
        <p class="tiny faint flex items-center gap-xs">
          ${timeAgo(item.createdAt)} ${ticket ? `· <span class="ticket-tag">${esc(ticket)}</span>` : ''}
        </p>
      </div>
      ${isDraft
        ? '<a href="/upload" class="btn btn-soft btn-sm">Resume</a>'
        : `<span class="activity-amount ${isEarned ? 'plus' : 'minus'}">${isEarned ? '+' : '-'}${formatNumber(item.amount)}</span>`}
    </div>`;
}

function renderActivity(recent) {
  const drafts = JSON.parse(localStorage.getItem('eco_trace_drafts') || '[]').map((d) => ({
    _id: d.id, type: 'draft', description: `Draft: ${d.locationName || 'Cleanup'}`, amount: 0, createdAt: d.timestamp,
  }));

  pagedList($('#activity'), {
    title: 'My Transactions',
    items: [...drafts, ...recent],
    renderRow: activityRow,
    empty: emptyHTML('receipt', 'No transactions yet', 'Upload photos or redeem credits to get started'),
  });
}

/* =====================================================================
   Start
   ===================================================================== */

async function start() {
  $('#welcome-name').textContent = getUser()?.name || 'Citizen';
  initAQIWidget($('#aqi-widget'));
  initLeaderboard($('#leaderboard'));

  // The banner works without the global stats, so load them separately
  api.get('/analytics/global-impact').then((res) => renderHero(res.data)).catch(() => renderHero());

  setHTML($('#activity'), loaderHTML('Loading…'));
  try {
    const { data } = await api.get('/analytics/dashboard');
    const balance = data.stats.currentBalance || 0;

    countUp($('#balance'), balance);
    renderStats(data.stats);
    renderActivity(data.recentActivity || []);

    // Keep the header's credit pill in sync with the server
    const user = getUser();
    if (user && user.credits !== balance) saveUser({ ...user, credits: balance });
  } catch (err) {
    setHTML($('#stats'), `<div style="grid-column:1/-1">${errorHTML(err.message || 'Failed to load dashboard data')}</div>`);
    setHTML($('#activity'), '');
  }
}

if (initLayout('dashboard')) start();
