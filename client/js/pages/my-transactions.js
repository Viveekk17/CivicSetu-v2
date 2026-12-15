/**
 * my-transactions.js — full credit history with all-time totals.
 * Filtering, search and paging happen on the server, so the totals are
 * always correct even for users with hundreds of transactions.
 *
 * API: GET /analytics/transactions?type=&q=&page=&limit=
 */
import { api, toQuery } from '../core/api.js';
import { $, $$, esc, icon, setHTML, debounce, formatDate, formatNumber, statCard, runCountUps, stagger, loaderHTML, errorHTML, emptyHTML } from '../core/ui.js';
import { initLayout } from '../components/layout.js';

const PAGE_SIZE = 20;
const state = { type: 'all', q: '', page: 1, pages: 1, total: 0, items: [] };

/** Pick an icon and colour from what the transaction was for. */
function activityStyle(t) {
  const text = (t.description || '').toLowerCase();
  if (t.type === 'redeemed') {
    if (text.includes('tree')) return { name: 'tree-pine', color: '#10b981' };
    return { name: 'gift', color: '#f97316' };
  }
  if (text.includes('cleanup') || text.includes('garbage') || text.includes('waste')) return { name: 'trash-2', color: '#3b82f6' };
  if (text.includes('water')) return { name: 'waves', color: '#06b6d4' };
  return { name: 'coins', color: '#eab308' };
}

function rowHTML(t, index) {
  const style = activityStyle(t);
  const earned = t.type === 'earned';
  const ticket = t.metadata?.ticketId || t.description?.match(/TKT-[A-Z0-9]+/i)?.[0];
  return `
    <div class="tx-row" style="--tx:${style.color}; --i:${index % PAGE_SIZE}">
      <span class="icon-tile">${icon(style.name)}</span>
      <div class="grow" style="min-width:0">
        <p class="small" style="font-weight:600">${esc(t.description || (earned ? 'Credits earned' : 'Credits redeemed'))}</p>
        <p class="tiny faint flex items-center gap-sm mt-sm">
          <span>${formatDate(t.createdAt, true)}</span>
          ${ticket ? `<a class="tx-ticket" href="/my-tickets?id=${encodeURIComponent(ticket)}">${esc(ticket)}</a>` : ''}
        </p>
      </div>
      <span class="amount ${earned ? 'credit-plus' : 'credit-minus'}">${earned ? '+' : '−'}${formatNumber(t.amount)}</span>
    </div>`;
}

function renderList() {
  $('#count').textContent = `${state.items.length} of ${state.total}`;
  $('#more-wrap').hidden = state.page >= state.pages;

  if (!state.items.length) {
    const searching = state.q || state.type !== 'all';
    setHTML($('#list'), searching
      ? emptyHTML('search-x', 'No matching transactions', 'Try another filter or search term.')
      : emptyHTML('receipt', 'No transactions yet', 'Upload a verified cleanup to earn your first credits.'));
    return;
  }
  setHTML($('#list'), state.items.map(rowHTML).join(''));
}

let totalsShown = false;
function renderTotals({ earned, redeemed, balance }) {
  if (totalsShown) return; // totals never change while filtering
  totalsShown = true;
  const box = $('#totals');
  setHTML(box, [
    statCard({ label: 'Earned', value: earned, iconName: 'arrow-up', color: '#10b981' }),
    statCard({ label: 'Redeemed', value: redeemed, iconName: 'arrow-down', color: '#f97316' }),
    statCard({ label: 'Balance', value: balance, iconName: 'coins', color: 'var(--primary)' }),
  ].join(''));
  stagger(box);
  runCountUps(box);
}

let lastRequest = 0; // ignore answers to requests that a newer one replaced

/** Load page 1 (replace the list) or the next page (append). */
async function load(append = false) {
  const requestId = ++lastRequest;
  if (!append) {
    state.page = 1;
    setHTML($('#list'), loaderHTML('Loading transactions…'));
  }
  const btn = $('#more-btn');
  btn.disabled = true;
  try {
    const query = toQuery({ type: state.type === 'all' ? '' : state.type, q: state.q, page: state.page, limit: PAGE_SIZE });
    const { data } = await api.get(`/analytics/transactions${query}`);
    if (requestId !== lastRequest) return;
    state.items = append ? [...state.items, ...data.items] : data.items;
    state.pages = data.pagination.pages;
    state.total = data.pagination.total;
    renderTotals(data.totals);
    renderList();
  } catch (err) {
    if (requestId === lastRequest) setHTML($('#list'), errorHTML(err.message));
  } finally {
    btn.disabled = false;
  }
}

function start() {
  $('#filters').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-filter]');
    if (!chip || chip.dataset.filter === state.type) return;
    $$('#filters .chip').forEach((c) => c.classList.toggle('active', c === chip));
    state.type = chip.dataset.filter;
    load();
  });

  $('#search').addEventListener('input', debounce((e) => { state.q = e.target.value.trim(); load(); }, 350));

  $('#more-btn').addEventListener('click', () => {
    state.page += 1;
    load(true);
  });

  load();
}

if (initLayout('my-transactions')) start();
