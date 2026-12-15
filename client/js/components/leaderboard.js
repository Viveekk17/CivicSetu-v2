/**
 * leaderboard.js — the "Environmental Leaderboard" card (dashboard + analytics)
 * and pagedList(), a small helper that shows a list 5 rows at a time.
 */
import { api } from '../core/api.js';
import { getUser, userId } from '../core/auth.js';
import { esc, icon, setHTML, loaderHTML, emptyHTML } from '../core/ui.js';

const PAGE_SIZE = 5;
const RANK_COLORS = { 1: '#D4A017', 2: '#7C8B9C', 3: '#B45309' }; // gold, silver, bronze

/**
 * A small reusable "list with pages" renderer.
 * Re-renders the card body whenever the user clicks the arrows.
 */
export function pagedList(box, { title, subtitle = '', headIcon = '', items, renderRow, empty }) {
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

/* =====================================================================
   Leaderboard
   ===================================================================== */

/** Fill `box` with the leaderboard card (5 people per page). */
export async function initLeaderboard(box) {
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
