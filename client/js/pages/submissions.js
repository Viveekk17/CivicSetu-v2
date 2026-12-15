/**
 * submissions.js — list of my cleanup submissions with search, status
 * filter and a detail modal. Pending submissions can be withdrawn.
 */
import { api } from '../core/api.js';
import {
  $, $$, esc, icon, setHTML, formatDate, formatNumber, titleCase,
  statusBadge, loaderHTML, errorHTML, emptyHTML, openModal, closeModal, confirmDialog, notify, imageUrl,
} from '../core/ui.js';
import { initLayout } from '../components/layout.js';

let submissions = [];
let status = 'all';
let query = '';

function filtered() {
  const q = query.toLowerCase();
  return submissions.filter((s) =>
    (status === 'all' || s.status === status)
    && (!q || [s.ticketId, s.description, s.wasteType, s.location?.name].some((v) => v?.toLowerCase().includes(q))));
}

function render() {
  const list = filtered();
  if (!list.length) {
    setHTML($('#list'), emptyHTML('inbox', 'No submissions found',
      submissions.length ? 'Try adjusting your filters' : 'Upload your first photo to get started!'));
    return;
  }

  setHTML($('#list'), `
    <div class="table-wrap">
      <table class="table stack">
        <thead><tr><th>Activity</th><th>Date</th><th>Location</th><th>Status</th><th class="text-right">Credits</th></tr></thead>
        <tbody>
          ${list.map((s) => `
            <tr data-id="${s._id}">
              <td>
                <div class="flex items-center gap-sm">
                  <img class="thumb" src="${esc(imageUrl(s.photos?.[0]))}" alt="" loading="lazy">
                  <div>
                    <p class="row-title">${esc(s.wasteType || s.type)} cleanup</p>
                    <p class="mono faint">${esc(s.ticketId || '')}</p>
                  </div>
                </div>
              </td>
              <td data-label="Date">${formatDate(s.createdAt)}</td>
              <td data-label="Location"><span class="truncate" style="max-width:220px;display:inline-block;vertical-align:bottom">${esc(s.location?.name || 'Unknown')}</span></td>
              <td>${statusBadge(s.status)}</td>
              <td class="text-right" data-label="Credits"><span class="credit-plus">+${formatNumber(s.creditsAwarded || 0)}</span></td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`);
}

function openDetail(id) {
  const s = submissions.find((x) => x._id === id);
  if (!s) return;
  const v = s.verificationDetails || {};

  const modal = openModal(`
    <div class="flex items-center justify-between gap-sm mb-md" style="padding-right:2rem">
      <div>
        <h2 class="section-title capitalize" style="font-size:1.3rem">${esc(s.wasteType || s.type)} cleanup</h2>
        <p class="mono faint">${esc(s.ticketId || '')} · ${formatDate(s.createdAt, true)}</p>
      </div>
      ${statusBadge(s.status)}
    </div>

    <p class="eyebrow mb-sm">Evidence (Before / After)</p>
    <div class="grid-2" style="gap:.75rem">
      ${(s.photos || []).map((p, i) => `
        <a href="${esc(imageUrl(p))}" target="_blank" rel="noopener">
          <img class="thumb-lg" src="${esc(imageUrl(p))}" alt="${i === 0 ? 'Before' : 'After'} photo">
        </a>`).join('')}
    </div>

    <div class="detail-grid mt-lg">
      <div class="detail-box"><p>${icon('map-pin')} Location</p><p>${esc(s.location?.name || 'Unknown')}</p></div>
      <div class="detail-box"><p>${icon('weight')} Weight</p><p>${s.weightKg || s.weight || 0} kg</p></div>
      <div class="detail-box"><p>${icon('coins')} Credits Earned</p><p class="text-success">+${formatNumber(s.creditsAwarded || 0)}</p></div>
      <div class="detail-box"><p>${icon('cloud')} CO₂ Saved</p><p>${Number(v.co2Saved || 0).toFixed(1)} kg</p></div>
    </div>

    ${s.description ? `<p class="eyebrow mt-lg mb-sm">Description</p><p class="small muted">${esc(s.description)}</p>` : ''}

    <p class="eyebrow mt-lg mb-sm">AI Verification</p>
    <div class="detail-box small">
      <p><b>Category:</b>&nbsp;${esc(titleCase(v.category || 'N/A'))} · <b>Mode:</b>&nbsp;${esc(titleCase(v.taggingMode || 'solo'))}</p>
      ${v.notes ? `<p class="muted" style="font-weight:400">${esc(v.notes)}</p>` : ''}
    </div>

    ${s.status === 'rejected' && s.rejectionReason ? `<div class="alert alert-error mt-md">${esc(s.rejectionReason)}</div>` : ''}

    <div class="modal-footer">
      ${s.status === 'pending' ? `<button class="btn btn-danger" id="withdraw">${icon('trash-2')} Withdraw</button>` : ''}
      <button class="btn btn-ghost" data-close>Close</button>
    </div>`, { size: 'lg' });

  $('#withdraw', modal)?.addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Withdraw this submission?',
      message: 'It will be removed and will not be reviewed.',
      confirmText: 'Withdraw',
      danger: true,
    });
    if (!ok) return;
    try {
      await api.delete(`/submissions/${s._id}`);
      submissions = submissions.filter((x) => x._id !== s._id);
      closeModal();
      render();
      notify({ type: 'success', title: 'Submission withdrawn', message: `${s.ticketId} was removed.` });
    } catch (err) {
      notify({ type: 'error', title: 'Could not withdraw', message: err.message });
    }
  });
}

async function start() {
  setHTML($('#list'), loaderHTML('Loading submissions…'));
  try {
    const { data } = await api.get('/submissions?limit=100');
    submissions = data.submissions;
    render();
  } catch (err) {
    setHTML($('#list'), errorHTML(err.message || 'Failed to load submissions'));
  }

  $('#search').addEventListener('input', (e) => { query = e.target.value.trim(); render(); });
  $('#status-filter').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-status]');
    if (!chip) return;
    status = chip.dataset.status;
    $$('#status-filter .chip').forEach((c) => c.classList.toggle('active', c === chip));
    render();
  });
  $('#list').addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-id]');
    if (row) openDetail(row.dataset.id);
  });
}

if (initLayout('submissions')) start();
