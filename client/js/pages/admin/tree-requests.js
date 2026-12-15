/**
 * admin/tree-requests.js — tree-planting requests created when citizens redeem trees.
 * Each request moves forward one stage at a time:
 *   pending → sent to NGO → planting in progress → completed
 * Completing a request adds the trees to the citizen's profile.
 *
 * API: GET /admin/tree-redemptions?status=&page=&limit=, GET /admin/tree-redemptions/stats,
 *      PATCH /admin/tree-redemptions/:id/status
 */
import { api, toQuery } from '../../core/api.js';
import {
  $, $$, esc, icon, setHTML, debounce, formatDate, formatNumber, avatarImg, statusBadge, runCountUps,
  openModal, closeModal, setLoading, toast, loaderHTML, errorHTML, emptyHTML,
} from '../../core/ui.js';
import { initAdminLayout, refreshPendingCounts } from '../../components/adminLayout.js';

const STAGES = ['pending', 'sent_to_ngo', 'planting_in_process', 'completed'];
const STAGE_LABEL = { pending: 'Pending', sent_to_ngo: 'Sent to NGO', planting_in_process: 'Planting in progress', completed: 'Completed' };
const NEXT_LABEL = { pending: 'Send to NGO', sent_to_ngo: 'Start planting', planting_in_process: 'Mark completed' };
const PAGE_SIZE = 20;

const state = { status: '', page: 1, pages: 1, total: 0, q: '', items: [] };

const nextStage = (status) => STAGES[STAGES.indexOf(status) + 1];

/* ---------------- Stats ---------------- */

async function loadStats() {
  try {
    const { data } = await api.get('/admin/tree-redemptions/stats');
    const box = $('#stats');
    setHTML(box, [
      ['Total requests', data.totalRedemptions, 'list', '#2563eb'],
      ['Pending', data.pendingCount, 'clock', '#d97706'],
      ['Completed', data.completedCount, 'circle-check', '#059669'],
      ['Trees planted', data.totalTreesPlanted, 'trees', '#16a34a'],
    ].map(([label, value, ic, color]) => `
      <div class="card kpi mini" style="--kpi:${color}">
        <p class="label">${label}${icon(ic)}</p>
        <p class="value" data-count="${value}">0</p>
      </div>`).join(''));
    runCountUps(box);
  } catch { /* the table still works without the totals */ }
}

/* ---------------- Table ---------------- */

function renderRows() {
  const q = state.q.toLowerCase();
  const list = state.items.filter((r) => !q || [r.user?.name, r.user?.email, r.itemName]
    .some((v) => String(v || '').toLowerCase().includes(q)));

  $('#shown').textContent = `${state.total} request${state.total === 1 ? '' : 's'}`;
  setHTML($('#pager'), state.pages > 1 ? `
    <button class="icon-btn sm" data-page="-1" ${state.page <= 1 ? 'disabled' : ''} aria-label="Previous page">${icon('chevron-left')}</button>
    <span>${state.page} / ${state.pages}</span>
    <button class="icon-btn sm" data-page="1" ${state.page >= state.pages ? 'disabled' : ''} aria-label="Next page">${icon('chevron-right')}</button>` : '');

  if (!list.length) {
    setHTML($('#rows'), `<tr><td colspan="7">${emptyHTML('sprout', 'No tree requests', 'Requests appear here when citizens redeem trees.')}</td></tr>`);
    return;
  }
  setHTML($('#rows'), list.map((r) => `
    <tr data-id="${r._id}">
      <td><div class="cell-user">${avatarImg(r.user || {})}<div style="min-width:0"><p class="small truncate" style="font-weight:600">${esc(r.user?.name || 'Deleted user')}</p><p class="tiny faint truncate">${esc(r.user?.email || '')}</p></div></div></td>
      <td class="small">${esc(r.itemName)}</td>
      <td class="small"><strong>${r.treesRequested}</strong></td>
      <td><span class="credit-minus">${formatNumber(r.creditsSpent)}</span></td>
      <td>${statusBadge(r.status)}</td>
      <td class="small">${formatDate(r.createdAt)}</td>
      <td class="text-right">${nextStage(r.status)
        ? `<button class="btn btn-primary btn-sm">${NEXT_LABEL[r.status]} ${icon('arrow-right')}</button>`
        : `<span class="tiny faint">${icon('check')} Done</span>`}</td>
    </tr>`).join(''));
}

async function load() {
  setHTML($('#rows'), `<tr><td colspan="7">${loaderHTML('Loading requests…')}</td></tr>`);
  try {
    const res = await api.get(`/admin/tree-redemptions${toQuery({ status: state.status, page: state.page, limit: PAGE_SIZE })}`);
    Object.assign(state, { items: res.data, total: res.total, pages: res.pages || 1 });
    renderRows();
  } catch (err) {
    setHTML($('#rows'), `<tr><td colspan="7">${errorHTML(err.message)}</td></tr>`);
  }
}

/* ---------------- Detail / advance ---------------- */

function timelineHTML(r) {
  const current = STAGES.indexOf(r.status);
  return STAGES.map((stage, i) => {
    // Most recent history entry for this stage
    const entry = [...(r.statusHistory || [])].reverse().find((h) => h.status === stage);
    let cls = '';
    if (i < current || (i === current && stage === 'completed')) cls = 'done';
    else if (i === current) cls = 'current';
    const when = entry ? formatDate(entry.timestamp, true) : 'Not yet';
    return `
      <div class="timeline-step ${cls}">
        <p>${STAGE_LABEL[stage]}</p>
        <p>${when}${entry?.notes ? ` — ${esc(entry.notes)}` : ''}</p>
      </div>`;
  }).join('');
}

function openRequest(id) {
  const r = state.items.find((x) => x._id === id);
  if (!r) return;
  const next = nextStage(r.status);

  const modal = openModal(`
    <p class="eyebrow">Tree request</p>
    <h3 class="section-title" style="font-size:1.2rem">${r.treesRequested} × ${esc(r.itemName)}</h3>
    <p class="tiny faint">${esc(r.user?.name || 'Deleted user')} · ${formatNumber(r.creditsSpent)} credits · ${formatDate(r.createdAt, true)}</p>

    <div class="timeline mt-md">${timelineHTML(r)}</div>

    ${next ? `
      <form class="decision mt-md" id="advance-form">
        <label class="field">
          <span class="label">Note (optional)</span>
          <input class="input" name="notes" maxlength="200" placeholder="e.g. Sent to Green Earth Foundation, batch 12">
        </label>
        ${next === 'completed' ? `<p class="hint mt-sm">${r.treesRequested} tree(s) will be added to ${esc(r.user?.name || 'the citizen')}'s profile.</p>` : ''}
        <div class="modal-footer" style="margin-top:.75rem">
          <button type="button" class="btn btn-ghost" data-close>Cancel</button>
          <button class="btn btn-primary" id="advance-btn">${NEXT_LABEL[r.status]} ${icon('arrow-right')}</button>
        </div>
      </form>`
    : `<p class="alert alert-success mt-md">${icon('trees')} Planted — counted on the citizen's profile.</p>`}`);

  $('#advance-form', modal)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#advance-btn', modal);
    setLoading(btn, true);
    try {
      await api.patch(`/admin/tree-redemptions/${r._id}/status`, { status: next, notes: e.target.notes.value.trim() });
      toast(`Moved to “${STAGE_LABEL[next]}”`, 'success');
      closeModal();
      refreshPendingCounts();
      loadStats();
      load();
    } catch (err) {
      toast(err.message, 'error');
      setLoading(btn, false);
    }
  });
}

/* ---------------- Start ---------------- */

function start() {
  $('#status-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-status]');
    if (!chip) return;
    $$('#status-chips .chip').forEach((c) => c.classList.toggle('active', c === chip));
    Object.assign(state, { status: chip.dataset.status, page: 1 });
    load();
  });
  $('#search').addEventListener('input', debounce((e) => { state.q = e.target.value.trim(); renderRows(); }, 200));
  $('#pager').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-page]');
    if (!btn) return;
    state.page += Number(btn.dataset.page);
    load();
  });
  // Clicking a row (or its button) opens the request
  $('#rows').addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-id]');
    if (row) openRequest(row.dataset.id);
  });

  loadStats();
  load();
}

if (initAdminLayout('tree-requests')) start();
