/**
 * dashboard.js — citizen home page.
 * Sections: hero banner, welcome + balance, 4 stat cards,
 * AQI widget, recent transactions, leaderboard.
 */
import { api } from '../core/api.js';
import { getUser, saveUser, userId } from '../core/auth.js';
import { t } from '../core/i18n.js';
import {
  $, esc, icon, setHTML, formatNumber, timeAgo, countUp,
  statCard, runCountUps, loaderHTML, errorHTML, emptyHTML,
} from '../core/ui.js';
import { initLayout } from '../components/layout.js';
import { initAQIWidget } from '../components/aqi.js';

const PAGE_SIZE = 5;
const RANK_COLORS = { 1: '#D4A017', 2: '#7C8B9C', 3: '#B45309' }; // gold, silver, bronze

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

/**
 * A small reusable "list with pages" renderer.
 * Re-renders the card body whenever the user clicks the arrows.
 */
function pagedList(box, { title, subtitle = '', headIcon = '', items, renderRow, empty }) {
  let page = 0;
  const totalPages = Math.max(1, Math.ceil(items.length / PAGE_SIZE));

  function render() {
    const slice = items.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
    setHTML(box, `
      <div class="card-header">
        <div class="flex items-center gap-sm" style="min-width:0">
          ${headIcon}
          <div style="min-width:0"><h3 class="card-title">${title}</h3>${subtitle ? `<p class="card-sub">${subtitle}</p>` : ''}</div>
        </div>
        ${totalPages > 1 ? `
          <div class="pager">
            <button class="icon-btn sm" data-dir="-1" ${page === 0 ? 'disabled' : ''} aria-label="Previous">${icon('chevron-left')}</button>
            <span>${page + 1} / ${totalPages}</span>
            <button class="icon-btn sm" data-dir="1" ${page >= totalPages - 1 ? 'disabled' : ''} aria-label="Next">${icon('chevron-right')}</button>
          </div>` : ''}
      </div>
      <div>${items.length ? slice.map((item, i) => renderRow(item, i, page * PAGE_SIZE + i)).join('') : empty}</div>`);
  }

  box.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dir]');
    if (!btn) return;
    page = Math.min(totalPages - 1, Math.max(0, page + Number(btn.dataset.dir)));
    render();
  });
  render();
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
   Leaderboard
   ===================================================================== */

async function renderLeaderboard() {
  const box = $('#leaderboard');
  setHTML(box, loaderHTML(''));
  try {
    const { data } = await api.get('/analytics/leaderboard?limit=20');
    const me = userId(getUser());

    pagedList(box, {
      title: 'Environmental Leaderboard',
      subtitle: `${data.length} participants`,
      headIcon: `<span class="icon-tile sm warning">${icon('trophy')}</span>`,
      items: data,
      empty: emptyHTML('trophy', 'No users on the leaderboard yet'),
      renderRow: (u, i, index) => {
        const rank = u.rank || index + 1;
        const isMe = String(u._id) === me;
        return `
          <div class="leader-row ${isMe ? 'me' : ''}" style="--i:${i};--rank:${RANK_COLORS[rank] || 'var(--text-secondary)'}">
            <span class="leader-rank">#${rank}</span>
            <p class="grow small semibold truncate">${esc(u.name)}${isMe ? ' <span class="tiny" style="opacity:.75">(You)</span>' : ''}</p>
            <span class="leader-metric" style="color:${isMe ? '#fff' : 'var(--primary)'}">${icon('wind')} ${(u.impact?.pollutionSaved || 0).toFixed(1)} kg</span>
            <span class="leader-metric" style="color:${isMe ? '#fff' : 'var(--secondary)'}">${icon('tree-pine')} ${u.impact?.treesPlanted || 0}</span>
          </div>`;
      },
    });
  } catch (err) {
    setHTML(box, `<p class="text-danger small text-center">${esc(err.message)}</p>`);
  }
}

/* =====================================================================
   Start
   ===================================================================== */

async function start() {
  $('#welcome-name').textContent = getUser()?.name || 'Citizen';
  initAQIWidget($('#aqi-widget'));
  renderLeaderboard();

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
