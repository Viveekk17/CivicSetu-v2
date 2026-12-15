/**
 * admin/submissions.js — all cleanup submissions.
 * Verified ones can have their per-person credits corrected; any submission can
 * be deleted (the server takes back the credits it paid). Pending ones are
 * approved in the Review Queue.
 *
 * API: GET /admin/submissions?status=&location=, GET /admin/submissions/locations,
 *      PATCH /admin/submissions/:id/credits, DELETE /admin/submissions/:id
 */
import { api, toQuery } from '../../core/api.js';
import {
  $, $$, esc, icon, setHTML, debounce, formatDate, formatNumber, titleCase, imageUrl, avatarImg, statusBadge,
  openModal, closeModal, confirmDialog, setLoading, toast, loaderHTML, errorHTML, emptyHTML,
} from '../../core/ui.js';
import { initAdminLayout, refreshPendingCounts } from '../../components/adminLayout.js';

let submissions = [];
const filters = { status: 'verified', location: 'All', q: '' };

/* ---------------- List ---------------- */

function visible() {
  const q = filters.q.toLowerCase();
  if (!q) return submissions;
  return submissions.filter((s) => [s.user?.name, s.user?.email, s.ticketId, s.description]
    .some((v) => String(v || '').toLowerCase().includes(q)));
}

function renderRows() {
  const list = visible();
  $('#shown').textContent = `Showing ${list.length} of ${submissions.length}`;
  const paid = list.filter((s) => s.status === 'verified').reduce((sum, s) => sum + (s.creditsAwarded || 0), 0);
  $('#total-credits').textContent = paid ? `${formatNumber(paid)} credits per person paid` : '';

  if (!list.length) {
    setHTML($('#rows'), `<tr><td colspan="8">${emptyHTML('recycle', 'No cleanups found', 'Try another status, location or search.')}</td></tr>`);
    return;
  }
  setHTML($('#rows'), list.map((s) => `
    <tr data-id="${s._id}">
      <td><div class="cell-user">${avatarImg(s.user || {})}<div style="min-width:0"><p class="small truncate" style="font-weight:600">${esc(s.user?.name || 'Deleted user')}</p><p class="tiny faint truncate">${esc(s.user?.email || '')}</p></div></div></td>
      <td><span class="mono">${esc(s.ticketId || '—')}</span>${s.isPrioritySLA ? ' <span class="badge badge-danger" title="Pending for more than 24 hours">SLA</span>' : ''}</td>
      <td class="small">${esc(s.location?.name || '—')}</td>
      <td class="small">${s.weightKg || s.weight || 0} kg</td>
      <td class="small">${formatDate(s.createdAt)}</td>
      <td>${statusBadge(s.status)}</td>
      <td class="text-right"><span class="${s.status === 'verified' ? 'credit-plus' : 'faint'}">${s.status === 'verified' ? `+${formatNumber(s.creditsAwarded || 0)}` : '—'}</span></td>
      <td class="text-right"><button class="btn btn-ghost btn-sm">${icon('eye')} View</button></td>
    </tr>`).join(''));
}

async function load() {
  setHTML($('#rows'), `<tr><td colspan="8">${loaderHTML('Loading cleanups…')}</td></tr>`);
  try {
    const { data } = await api.get(`/admin/submissions${toQuery({ status: filters.status, location: filters.location })}`);
    submissions = data;
    renderRows();
  } catch (err) {
    setHTML($('#rows'), `<tr><td colspan="8">${errorHTML(err.message)}</td></tr>`);
  }
}

async function loadLocations() {
  try {
    const { data } = await api.get('/admin/submissions/locations');
    $('#location').insertAdjacentHTML('beforeend', data.sort().map((l) => `<option value="${esc(l)}">${esc(l)}</option>`).join(''));
  } catch { /* the filter simply stays at "All locations" */ }
}

/* ---------------- Detail modal ---------------- */

function openDetail(id) {
  const s = submissions.find((x) => x._id === id);
  if (!s) return;
  const v = s.verificationDetails || {};
  const verified = s.status === 'verified';

  const modal = openModal(`
    <p class="eyebrow">Cleanup submission</p>
    <h3 class="section-title" style="font-size:1.2rem">${esc(s.user?.name || 'Deleted user')} <span class="mono faint">${esc(s.ticketId || '')}</span></h3>
    <p class="tiny faint">${formatDate(s.createdAt, true)} · ${statusBadge(s.status)}</p>

    <div class="photo-pair mt-md">
      ${(s.photos || []).slice(0, 2).map((src, i) => `
        <a href="${esc(imageUrl(src))}" target="_blank" rel="noopener"><figure><img src="${esc(imageUrl(src))}" alt=""><figcaption>${i ? 'AFTER' : 'BEFORE'}</figcaption></figure></a>`).join('')}
    </div>

    <div class="detail-grid mt-md">
      <div class="detail-box"><p>${icon('map-pin')} Location</p><p>${esc(s.location?.name || '—')}</p></div>
      <div class="detail-box"><p>${icon('weight')} Weight</p><p>${s.weightKg || s.weight || 0} kg · ${titleCase(s.wasteType || 'general')}</p></div>
      <div class="detail-box"><p>${icon('users')} Drive</p><p>${titleCase(s.submissionType || 'individual')}</p></div>
      <div class="detail-box"><p>${icon('coins')} Credits per person</p><p>${verified ? formatNumber(s.perPersonCreditsAwarded || s.creditsAwarded || 0) : '—'}</p></div>
    </div>
    ${s.description ? `<p class="small mt-md"><strong>Citizen's note:</strong> ${esc(s.description)}</p>` : ''}
    ${v.notes ? `<p class="small mt-sm"><strong>Admin note:</strong> ${esc(v.notes)}${v.verifiedBy ? ` <span class="faint">— ${esc(v.verifiedBy)}</span>` : ''}</p>` : ''}

    ${verified ? `
      <form class="decision mt-md" id="credits-form">
        <label class="field">
          <span class="label">Correct credits per person</span>
          <div class="input-row" style="display:flex;gap:.5rem">
            <input class="input" type="number" name="credits" min="0" max="5000" value="${s.perPersonCreditsAwarded || s.creditsAwarded || 0}" required>
            <button class="btn btn-primary" id="save-credits">${icon('save')} Save</button>
          </div>
          <span class="hint">Every participant's balance and transaction is adjusted by the difference.</span>
        </label>
      </form>` : ''}
    ${s.status === 'pending' ? `<a class="btn btn-primary mt-md" href="/admin/requests?type=cleanup&status=open">${icon('inbox')} Review in queue</a>` : ''}

    <div class="modal-footer">
      <button class="btn btn-danger" id="delete-sub">${icon('trash-2')} Delete submission</button>
      <button class="btn btn-ghost" data-close>Close</button>
    </div>`, { size: 'lg' });

  $('#credits-form', modal)?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#save-credits', modal);
    setLoading(btn, true);
    try {
      const res = await api.patch(`/admin/submissions/${s._id}/credits`, { creditsAwarded: Number(e.target.credits.value) });
      toast(`Credits updated for ${res.data.participants} participant(s)`, 'success');
      closeModal();
      load();
    } catch (err) {
      toast(err.message, 'error');
      setLoading(btn, false);
    }
  });

  $('#delete-sub', modal).addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Delete this submission?',
      message: 'Credits it paid are taken back from every participant, and its feed post is removed. This cannot be undone.',
      confirmText: 'Delete',
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await api.delete(`/admin/submissions/${s._id}`);
      toast(`Deleted — ${formatNumber(res.data.creditsReversed)} credits reversed`, 'success');
      refreshPendingCounts();
      load();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

/* ---------------- Start ---------------- */

function start() {
  $('#status-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-status]');
    if (!chip) return;
    filters.status = chip.dataset.status;
    $$('#status-chips .chip').forEach((c) => c.classList.toggle('active', c === chip));
    load();
  });
  $('#location').addEventListener('change', (e) => { filters.location = e.target.value; load(); });
  $('#search').addEventListener('input', debounce((e) => { filters.q = e.target.value.trim(); renderRows(); }, 200));
  $('#rows').addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-id]');
    if (row) openDetail(row.dataset.id);
  });

  loadLocations();
  load();
}

if (initAdminLayout('submissions')) start();
