/**
 * redeem.js — reward marketplace. Spend credits on trees, passes,
 * utility credits, goodies and certificates.
 * The server deducts credits atomically, so the balance can never go negative.
 */
import { api } from '../core/api.js';
import { getUser, saveUser } from '../core/auth.js';
import {
  $, esc, icon, setHTML, refreshIcons, formatNumber, countUp,
  loaderHTML, errorHTML, emptyHTML, openModal, closeModal, setLoading, notify,
} from '../core/ui.js';
import { initLayout } from '../components/layout.js';

const CATEGORY = {
  trees:       { label: 'Trees',       icon: 'tree-pine',  group: 'environment' },
  bundles:     { label: 'Bundles',     icon: 'layers',     group: 'environment' },
  wildlife:    { label: 'Wildlife',    icon: 'paw-print',  group: 'environment' },
  offset:      { label: 'CO₂ Offset',  icon: 'earth',      group: 'environment' },
  transport:   { label: 'Transport',   icon: 'bus',        group: 'transport' },
  utilities:   { label: 'Utilities',   icon: 'zap',        group: 'utilities' },
  goodies:     { label: 'Goodies',     icon: 'gift',       group: 'goodies' },
  recognition: { label: 'Recognition', icon: 'medal',      group: 'recognition' },
};

const TABS = [
  ['all', 'All', 'gift'], ['environment', 'Environment', 'tree-pine'], ['transport', 'Transport', 'bus'],
  ['utilities', 'Utilities', 'zap'], ['goodies', 'Goodies', 'gift'], ['recognition', 'Recognition', 'medal'],
];

let items = [];
let tab = 'all';
let search = '';
let sort = 'affordable';

const balance = () => getUser()?.credits || 0;

/* ---------------- Rendering ---------------- */

function visibleItems() {
  const q = search.toLowerCase();
  const list = items.filter((item) =>
    (tab === 'all' || (CATEGORY[item.category] || CATEGORY.trees).group === tab)
    && (!q || [item.name, item.description, item.category].some((v) => v?.toLowerCase().includes(q))));

  if (sort === 'low') return list.sort((a, b) => a.cost - b.cost);
  if (sort === 'high') return list.sort((a, b) => b.cost - a.cost);
  // "Affordable first": items I can buy now, then by cost
  return list.sort((a, b) => (balance() >= b.cost) - (balance() >= a.cost) || a.cost - b.cost);
}

function renderTabs() {
  setHTML($('#tabs'), TABS.map(([id, label, iconName]) => {
    const count = id === 'all' ? items.length : items.filter((i) => (CATEGORY[i.category] || {}).group === id).length;
    return `<button class="chip ${tab === id ? 'active' : ''}" data-tab="${id}">${icon(iconName)} ${label} <span class="faint">${count}</span></button>`;
  }).join(''));
}

function renderGrid() {
  const list = visibleItems();
  const bal = balance();
  if (!list.length) {
    setHTML($('#grid'), `<div class="card" style="grid-column:1/-1">${emptyHTML('search-x', 'No rewards match your filters', 'Try a different category or clear the search.')}</div>`);
    return;
  }

  setHTML($('#grid'), list.map((item, i) => {
    const meta = CATEGORY[item.category] || CATEGORY.trees;
    const canAfford = bal >= item.cost;
    const unavailable = item.available === false;
    return `
      <div class="card reward-card hover-lift ${canAfford && !unavailable ? '' : 'locked'}" style="--i:${i}">
        <div class="reward-top">
          <span class="icon-tile ${meta.group === 'environment' ? 'success' : 'brand'}">${icon(meta.icon)}</span>
          <span class="badge badge-purple">${meta.label}</span>
        </div>
        <h3 class="reward-name">${esc(item.name)}</h3>
        <p class="reward-desc">${esc(item.description || '')}</p>
        ${item.impact?.co2Offset > 0 ? `<p class="reward-impact">${icon('leaf')} Offsets <b>${item.impact.co2Offset} kg</b> CO₂</p>` : ''}
        <div class="reward-foot">
          <p class="reward-cost"><small>Cost</small>${formatNumber(item.cost)}</p>
          ${unavailable
            ? '<span class="badge badge-neutral">Unavailable</span>'
            : canAfford
              ? `<button class="btn btn-primary btn-sm" data-redeem="${item._id}">Redeem ${icon('arrow-right')}</button>`
              : `<span class="tiny faint semibold">Need ${formatNumber(item.cost - bal)} more</span>`}
        </div>
      </div>`;
  }).join(''));
}

function renderBalance(animate = false) {
  const bal = balance();
  if (animate) countUp($('#balance'), bal);
  else $('#balance').textContent = formatNumber(bal);
  const affordable = items.filter((i) => i.cost <= bal && i.available !== false).length;
  $('#affordable-note').textContent = items.length ? `You can afford ${affordable} of ${items.length} rewards` : '';
}

function render() {
  renderTabs();
  renderGrid();
  renderBalance();
}

/* ---------------- Redeem flow ---------------- */

function confirmRedeem(id) {
  const item = items.find((i) => i._id === id);
  const bal = balance();
  const modal = openModal(`
    <div class="text-center">
      <span class="icon-tile lg brand" style="margin:0 auto">${icon((CATEGORY[item.category] || CATEGORY.trees).icon)}</span>
      <p class="eyebrow mt-md">Confirm redemption</p>
      <h3 class="section-title" style="font-size:1.25rem">${esc(item.name)}</h3>
    </div>
    <div class="confirm-rows">
      <div><span>Cost</span><b>${formatNumber(item.cost)}</b></div>
      <div><span>Your balance</span><b>${formatNumber(bal)}</b></div>
      <div class="after"><span>After redemption</span><b>${formatNumber(bal - item.cost)}</b></div>
    </div>
    <div class="alert alert-error mt-md" id="redeem-error" hidden></div>
    <div class="modal-footer">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-gradient" id="confirm-redeem">Confirm ${icon('arrow-right')}</button>
    </div>`);

  $('#confirm-redeem', modal).addEventListener('click', async (e) => {
    const button = e.currentTarget;
    setLoading(button, true, 'Processing');
    try {
      const res = await api.post(`/trees/${item._id}/redeem`);
      saveUser({ ...getUser(), credits: res.data.newBalance }); // header + bag update via 'user:updated'
      closeModal();
      const box = $('#redeem-success');
      box.innerHTML = `${icon('circle-check')}<span><b>Redemption confirmed</b> — ${esc(item.name)} · ${formatNumber(res.data.creditsSpent)} credits. New balance: <b>${formatNumber(res.data.newBalance)}</b> credits.</span>`;
      box.hidden = false;
      notify({ type: 'success', title: 'Redemption confirmed', message: res.message });
      render();
      refreshIcons();
    } catch (err) {
      setLoading(button, false);
      const errorBox = $('#redeem-error', modal);
      errorBox.textContent = err.message || 'Failed to redeem';
      errorBox.hidden = false;
    }
  });
}

/* ---------------- Start ---------------- */

async function start() {
  setHTML($('#grid'), `<div style="grid-column:1/-1">${loaderHTML('Loading rewards…')}</div>`);
  try {
    const res = await api.get('/trees');
    items = res.data;
    renderTabs();
    renderGrid();
    renderBalance(true);
  } catch (err) {
    setHTML($('#grid'), `<div style="grid-column:1/-1">${errorHTML(err.message || 'Failed to load rewards')}</div>`);
  }

  $('#tabs').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-tab]');
    if (!chip) return;
    tab = chip.dataset.tab;
    renderTabs();
    renderGrid();
  });
  $('#search').addEventListener('input', (e) => { search = e.target.value.trim(); renderGrid(); });
  $('#sort').addEventListener('change', (e) => { sort = e.target.value; renderGrid(); });
  $('#grid').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-redeem]');
    if (btn) confirmRedeem(btn.dataset.redeem);
  });
  $('#browse-btn').addEventListener('click', () => $('#rewards-grid').scrollIntoView({ behavior: 'smooth' }));

  // Balance can change from elsewhere (e.g. header refresh)
  window.addEventListener('user:updated', () => { renderBalance(); renderGrid(); });
}

if (initLayout('redeem')) start();
