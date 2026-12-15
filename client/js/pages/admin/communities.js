/**
 * admin/communities.js — all communities and NGOs.
 * An admin can view members, mark/unmark a group as a verified NGO
 * (it then shows on the citizens' NGOs page) and delete a group.
 *
 * API: GET /admin/communities, GET /admin/communities/:id,
 *      PATCH /admin/communities/:id/ngo, DELETE /communities/:id
 */
import { api } from '../../core/api.js';
import {
  $, $$, esc, icon, setHTML, debounce, formatDate, formatNumber, avatarImg,
  runCountUps, openModal, closeModal, confirmDialog, toast, loaderHTML, errorHTML, emptyHTML,
} from '../../core/ui.js';
import { initAdminLayout } from '../../components/adminLayout.js';

let communities = [];
const view = { type: 'all', q: '' };

const kpi = ({ label, value, iconName, color, note, digits = 0 }) => `
  <div class="card kpi" style="--kpi:${color}">
    <p class="label">${label}${icon(iconName)}</p>
    <p class="value" data-count="${value}" data-digits="${digits}">0</p>
    <p class="note">${note}</p>
  </div>`;

function renderKpis() {
  const ngos = communities.filter((c) => c.isNGO).length;
  const members = communities.reduce((sum, c) => sum + (c.members?.length || 0), 0);
  const waste = communities.reduce((sum, c) => sum + (c.totalPollutionSaved || 0), 0);
  setHTML($('#kpis'), [
    kpi({ label: 'Groups', value: communities.length, iconName: 'users', color: '#2563eb', note: `${communities.length - ngos} communities` }),
    kpi({ label: 'Verified NGOs', value: ngos, iconName: 'badge-check', color: '#059669', note: 'Shown on the NGOs page' }),
    kpi({ label: 'Memberships', value: members, iconName: 'user-plus', color: '#d97706', note: 'A citizen can be in several groups' }),
    kpi({ label: 'Waste cleaned (kg)', value: waste, digits: 1, iconName: 'recycle', color: '#7c3aed', note: 'Sum of members’ impact' }),
  ].join(''));
  runCountUps($('#kpis'));
}

function visible() {
  const q = view.q.toLowerCase();
  return communities.filter((c) => {
    if (view.type === 'ngo' && !c.isNGO) return false;
    if (view.type === 'community' && c.isNGO) return false;
    return !q || [c.name, c.creator?.name].some((v) => String(v || '').toLowerCase().includes(q));
  });
}

function renderRows() {
  const list = visible();
  $('#shown').textContent = `Showing ${list.length} of ${communities.length}`;
  if (!list.length) {
    setHTML($('#rows'), `<tr><td colspan="8">${emptyHTML('users', 'No groups found', 'Try another filter or search.')}</td></tr>`);
    return;
  }
  setHTML($('#rows'), list.map((c) => `
    <tr data-id="${c._id}">
      <td class="faint small">${communities.indexOf(c) + 1}</td>
      <td>
        <p class="small" style="font-weight:700">${esc(c.name)} ${c.isNGO ? `<span class="badge badge-success">${icon('badge-check')} NGO</span>` : ''}</p>
        <p class="tiny faint truncate" style="max-width:280px">${esc(c.description || '')}</p>
      </td>
      <td class="small">${esc(c.creator?.name || 'Deleted user')}</td>
      <td class="text-right small">${formatNumber(c.members?.length || 0)}</td>
      <td class="text-right small">${formatNumber(c.totalPollutionSaved || 0, 1)} kg</td>
      <td class="text-right small">${formatNumber(c.totalTreesPlanted || 0)}</td>
      <td class="small">${formatDate(c.createdAt)}</td>
      <td>
        <div class="row-actions">
          <button class="btn btn-ghost btn-sm" data-act="view">${icon('eye')} View</button>
          <button class="btn btn-ghost btn-sm" data-act="ngo" title="${c.isNGO ? 'Remove NGO badge' : 'Mark as verified NGO'}">${icon(c.isNGO ? 'badge-x' : 'badge-check')} ${c.isNGO ? 'Unmark' : 'Mark NGO'}</button>
          <button class="icon-btn sm text-danger" data-act="delete" aria-label="Delete ${esc(c.name)}">${icon('trash-2')}</button>
        </div>
      </td>
    </tr>`).join(''));
}

async function load() {
  setHTML($('#rows'), `<tr><td colspan="8">${loaderHTML('Loading communities…')}</td></tr>`);
  try {
    const { data } = await api.get('/admin/communities');
    communities = data;
    renderKpis();
    renderRows();
  } catch (err) {
    setHTML($('#rows'), `<tr><td colspan="8">${errorHTML(err.message)}</td></tr>`);
  }
}

/* ---------------- Actions ---------------- */

async function openDetail(id) {
  const modal = openModal(loaderHTML('Loading members…'), { size: 'lg' });
  const body = modal.querySelector('.modal-body');
  try {
    const { data: c } = await api.get(`/admin/communities/${id}`);
    setHTML(body, `
      <p class="eyebrow">${c.isNGO ? 'Verified NGO' : 'Community'}</p>
      <h3 class="section-title" style="font-size:1.2rem">${esc(c.name)}</h3>
      <p class="tiny faint">Founded by ${esc(c.creator?.name || 'a deleted user')} · ${formatDate(c.createdAt)}</p>
      ${c.description ? `<p class="small mt-sm">${esc(c.description)}</p>` : ''}
      <h4 class="card-title mt-lg">Members (${c.members.length})</h4>
      <div class="member-grid mt-sm">
        ${c.members.length ? c.members.map((m) => `
          <div class="member-card">
            ${avatarImg(m)}
            <div style="min-width:0">
              <p class="small truncate" style="font-weight:600">${esc(m.name)}${String(m._id) === String(c.creator?._id) ? ' <span class="badge badge-purple">Creator</span>' : ''}</p>
              <p class="tiny faint truncate">${esc(m.email || '')}</p>
              <p class="tiny credit-plus">${formatNumber(m.impact?.pollutionSaved || 0, 1)} kg · ${formatNumber(m.impact?.treesPlanted || 0)} trees</p>
            </div>
          </div>`).join('') : emptyHTML('user-x', 'No members yet', '')}
      </div>
      <div class="modal-footer"><button class="btn btn-ghost" data-close>Close</button></div>`);
  } catch (err) {
    setHTML(body, errorHTML(err.message));
  }
}

async function toggleNGO(c, btn) {
  btn.disabled = true;
  try {
    await api.patch(`/admin/communities/${c._id}/ngo`, { isNGO: !c.isNGO });
    c.isNGO = !c.isNGO;
    toast(c.isNGO ? `${c.name} is now a verified NGO` : `${c.name} is no longer listed as an NGO`, 'success');
    renderKpis();
    renderRows();
  } catch (err) {
    toast(err.message, 'error');
    btn.disabled = false;
  }
}

async function remove(c) {
  const ok = await confirmDialog({
    title: `Delete ${c.name}?`,
    message: `The group and its ${c.members?.length || 0} membership(s) will be removed. Members keep their own credits and impact.`,
    confirmText: 'Delete',
    danger: true,
  });
  if (!ok) return;
  try {
    await api.delete(`/communities/${c._id}`);
    communities = communities.filter((x) => x._id !== c._id);
    toast(`${c.name} deleted`, 'success');
    closeModal();
    renderKpis();
    renderRows();
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ---------------- Start ---------------- */

function start() {
  $('#type-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-type]');
    if (!chip) return;
    view.type = chip.dataset.type;
    $$('#type-chips .chip').forEach((x) => x.classList.toggle('active', x === chip));
    renderRows();
  });
  $('#search').addEventListener('input', debounce((e) => { view.q = e.target.value.trim(); renderRows(); }, 200));
  $('#rows').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    const row = e.target.closest('tr[data-id]');
    if (!row) return;
    const c = communities.find((x) => x._id === row.dataset.id);
    if (!c) return;
    if (!btn || btn.dataset.act === 'view') openDetail(c._id);
    else if (btn.dataset.act === 'ngo') toggleNGO(c, btn);
    else if (btn.dataset.act === 'delete') remove(c);
  });
  load();
}

if (initAdminLayout('communities')) start();
