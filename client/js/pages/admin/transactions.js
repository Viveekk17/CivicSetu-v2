/**
 * admin/transactions.js — the platform's credit ledger.
 * Filtering, search and paging happen on the server, so this works for any
 * number of transactions. The KPI totals cover the whole history.
 *
 * API: GET /admin/transactions?type=&q=&page=&limit=
 */
import { api, toQuery } from '../../core/api.js';
import {
  $, $$, esc, icon, setHTML, debounce, formatDate, formatNumber, avatarImg,
  runCountUps, loaderHTML, errorHTML, emptyHTML,
} from '../../core/ui.js';
import { initAdminLayout } from '../../components/adminLayout.js';

const PAGE_SIZE = 25;
const state = { type: '', q: '', page: 1, pages: 1, total: 0 };
let lastRequest = 0; // ignore answers that arrive after a newer request

const kpi = ({ label, value, iconName, color, note }) => `
  <div class="card kpi" style="--kpi:${color}">
    <p class="label">${label}${icon(iconName)}</p>
    <p class="value" data-count="${value}">0</p>
    <p class="note">${note}</p>
  </div>`;

let kpisShown = false;
function renderKpis(t) {
  if (kpisShown) return; // totals don't change while filtering, so count up only once
  kpisShown = true;
  setHTML($('#kpis'), [
    kpi({ label: 'Credits earned', value: t.earned, iconName: 'trending-up', color: '#059669', note: `${formatNumber(t.earnedCount)} transactions` }),
    kpi({ label: 'Credits redeemed', value: t.redeemed, iconName: 'trending-down', color: '#f97316', note: `${formatNumber(t.redeemedCount)} transactions` }),
    kpi({ label: 'Net in circulation', value: Math.max(0, t.earned - t.redeemed), iconName: 'coins', color: '#2563eb', note: 'Earned minus redeemed' }),
  ].join(''));
  runCountUps($('#kpis'));
}

function ticketOf(t) {
  return t.metadata?.ticketId || t.description?.match(/TKT-[A-Z0-9]+/i)?.[0];
}

function rowHTML(t) {
  const earned = t.type === 'earned';
  const ticket = ticketOf(t);
  const tree = t.metadata?.treeId?.name;
  return `
    <tr>
      <td class="small" style="white-space:nowrap">${formatDate(t.createdAt, true)}</td>
      <td><div class="cell-user">${avatarImg(t.user || {})}<div style="min-width:0"><p class="small truncate" style="font-weight:600">${esc(t.user?.name || 'Deleted user')}</p><p class="tiny faint truncate">${esc(t.user?.email || '')}</p></div></div></td>
      <td><span class="badge ${earned ? 'badge-success' : 'badge-warning'}">${icon(earned ? 'arrow-down-left' : 'arrow-up-right')} ${earned ? 'Earned' : 'Redeemed'}</span></td>
      <td class="small">
        ${esc(tree ? `Redeemed: ${tree}` : t.description || '—')}
        ${ticket && !String(t.description || '').includes(ticket) ? `<span class="mono tiny faint">· ${esc(ticket)}</span>` : ''}
      </td>
      <td class="text-right"><span class="${earned ? 'credit-plus' : 'credit-minus'}">${earned ? '+' : '−'}${formatNumber(t.amount)}</span></td>
    </tr>`;
}

async function load() {
  const request = ++lastRequest;
  setHTML($('#rows'), `<tr><td colspan="5">${loaderHTML('Loading transactions…')}</td></tr>`);
  try {
    const { data } = await api.get(`/admin/transactions${toQuery({ type: state.type, q: state.q, page: state.page, limit: PAGE_SIZE })}`);
    if (request !== lastRequest) return;
    Object.assign(state, { pages: data.pagination.pages || 1, total: data.pagination.total });
    renderKpis(data.totals);

    const from = (state.page - 1) * PAGE_SIZE + 1;
    $('#shown').textContent = state.total
      ? `${from}–${from + data.items.length - 1} of ${formatNumber(state.total)}`
      : 'No results';
    setHTML($('#rows'), data.items.length
      ? data.items.map(rowHTML).join('')
      : `<tr><td colspan="5">${emptyHTML('receipt', 'No transactions found', state.q ? 'Try another search.' : '')}</td></tr>`);
    setHTML($('#pager'), state.pages > 1 ? `
      <button class="icon-btn sm" data-page="-1" ${state.page <= 1 ? 'disabled' : ''} aria-label="Previous page">${icon('chevron-left')}</button>
      <span>${state.page} / ${state.pages}</span>
      <button class="icon-btn sm" data-page="1" ${state.page >= state.pages ? 'disabled' : ''} aria-label="Next page">${icon('chevron-right')}</button>` : '');
  } catch (err) {
    if (request === lastRequest) setHTML($('#rows'), `<tr><td colspan="5">${errorHTML(err.message)}</td></tr>`);
  }
}

function start() {
  $('#type-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-type]');
    if (!chip) return;
    $$('#type-chips .chip').forEach((x) => x.classList.toggle('active', x === chip));
    Object.assign(state, { type: chip.dataset.type, page: 1 });
    load();
  });
  $('#search').addEventListener('input', debounce((e) => {
    Object.assign(state, { q: e.target.value.trim(), page: 1 });
    load();
  }, 300));
  $('#pager').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-page]');
    if (!btn || btn.disabled) return;
    state.page += Number(btn.dataset.page);
    load();
  });
  load();
}

if (initAdminLayout('transactions')) start();
