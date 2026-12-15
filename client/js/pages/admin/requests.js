/**
 * admin/requests.js — the review queue.
 * Cleanups: look at before/after photos and the AI result, then approve
 *           (credits are paid to every participant) or reject with a reason.
 * Reports:  move a helpdesk ticket through open → in progress → resolved/closed.
 *
 * Everything is loaded once and filtered in the browser, so the counters at
 * the top always describe the whole queue.
 *
 * API: GET /admin/all-tickets, PUT /admin/submissions/:id, PUT /admin/reports/:id
 */
import { api } from '../../core/api.js';
import {
  $, $$, esc, icon, setHTML, debounce, formatDate, titleCase, imageUrl, statusBadge,
  openModal, closeModal, setLoading, toast, loaderHTML, errorHTML, emptyHTML, runCountUps,
} from '../../core/ui.js';
import { initAdminLayout, refreshPendingCounts } from '../../components/adminLayout.js';

const TYPE_LABELS = {
  dumping: 'Garbage Dumping', waterbody: 'Waterbody Pollution', government: 'Civic Negligence', other_civic: 'Other Public Issue',
  submission: 'Submission Stuck', credit: 'Credit Mismatch', bug: 'App Bug / Crash', other_platform: 'Other / Feedback',
  garbage: 'Garbage cleanup', water: 'Water cleanup', methane: 'Methane', restoration: 'Restoration',
};
const PRIORITY_BADGE = { urgent: 'badge-danger', high: 'badge-warning', medium: 'badge-neutral', low: 'badge-neutral' };
const DIAG_MARKER = '\n\n— Diagnostics —\n';

let tickets = [];
const params = new URLSearchParams(location.search);
const filters = { type: params.get('type') || 'all', status: params.get('status') || 'all', q: '' };

/* ---------------- Helpers ---------------- */

const isCleanup = (t) => t.category === 'cleanup';
const typeLabel = (t) => TYPE_LABELS[t.issueType] || titleCase(String(t.issueType || '—').replace(/_/g, ' '));
const badgeFor = (t) => statusBadge(isCleanup(t) ? t.rawStatus : t.status);

function visible() {
  const q = filters.q.toLowerCase();
  return tickets.filter((t) => {
    if (filters.type !== 'all' && t.category !== filters.type) return false;
    if (filters.status !== 'all' && t.status !== filters.status) return false;
    if (!q) return true;
    return [t.ticketId, t.user, t.userEmail, typeLabel(t)].some((v) => String(v || '').toLowerCase().includes(q));
  });
}

/* ---------------- List ---------------- */

function renderCounts() {
  const count = (s) => tickets.filter((t) => t.status === s).length;
  setHTML($('#counts'), [
    ['Total', tickets.length, 'layers', '#2563eb'],
    ['Open / pending', count('open'), 'clock', '#d97706'],
    ['In progress', count('in-progress'), 'loader', '#0284c7'],
    ['Resolved / verified', count('resolved'), 'circle-check', '#059669'],
    ['Closed / rejected', count('closed'), 'circle-x', '#64748b'],
  ].map(([label, value, ic, color]) => `
    <div class="card kpi mini" style="--kpi:${color}">
      <p class="label">${label}${icon(ic)}</p>
      <p class="value" data-count="${value}">0</p>
    </div>`).join(''));
  runCountUps($('#counts'));
}

function renderRows() {
  const list = visible();
  $('#shown').textContent = `Showing ${list.length} of ${tickets.length}`;
  if (!list.length) {
    setHTML($('#rows'), `<tr><td colspan="8">${emptyHTML('inbox', 'Nothing here', 'No tickets match these filters.')}</td></tr>`);
    return;
  }
  setHTML($('#rows'), list.map((t) => `
    <tr data-id="${t._id}">
      <td><span class="mono">${esc(t.ticketId || '—')}</span></td>
      <td><p class="small" style="font-weight:600">${esc(t.user)}</p><p class="tiny faint">${esc(t.userEmail)}</p></td>
      <td><span class="badge ${isCleanup(t) ? 'badge-success' : 'badge-info'}">${isCleanup(t) ? 'Cleanup' : titleCase(t.reportCategory || 'report')}</span></td>
      <td class="small">${esc(typeLabel(t))}</td>
      <td><span class="badge ${PRIORITY_BADGE[t.priority] || 'badge-neutral'}">${esc(t.priority || 'medium')}</span></td>
      <td class="small">${formatDate(t.createdAt)}</td>
      <td>${badgeFor(t)}</td>
      <td class="text-right"><button class="btn btn-ghost btn-sm" data-review="${t._id}">${icon('eye')} Review</button></td>
    </tr>`).join(''));
}

async function load() {
  setHTML($('#rows'), `<tr><td colspan="8">${loaderHTML('Loading queue…')}</td></tr>`);
  try {
    const { data } = await api.get('/admin/all-tickets');
    tickets = data;
    renderCounts();
    renderRows();
  } catch (err) {
    setHTML($('#rows'), `<tr><td colspan="8">${errorHTML(err.message)}</td></tr>`);
  }
}

/* ---------------- Review: cleanup ---------------- */

function cleanupBody(t) {
  const v = t.verificationDetails || {};
  const [before, after] = t.photos;
  const conf = typeof v.confidence === 'number' ? Math.round(v.confidence * 100) : null;
  const confColor = conf === null ? '#94a3b8' : conf >= 70 ? '#059669' : conf >= 50 ? '#d97706' : '#dc2626';
  const tagged = [...new Set([
    ...(v.taggedUsers || []).map((u) => u.name),
    ...(t.participantIds || []).map((u) => u.name),
    ...(v.taggedCommunities || []).map((c) => `${c.name} (group)`),
  ])];
  const pending = t.rawStatus === 'pending';

  return `
    <div class="photo-pair">
      ${[['BEFORE', before], ['AFTER', after]].map(([label, src]) => src
        ? `<a href="${esc(imageUrl(src))}" target="_blank" rel="noopener"><figure><img src="${esc(imageUrl(src))}" alt="${label} photo"><figcaption>${label}</figcaption></figure></a>`
        : `<figure style="display:grid;place-items:center;aspect-ratio:4/3"><span class="tiny faint">No ${label.toLowerCase()} photo</span></figure>`).join('')}
    </div>

    <div class="detail-grid mt-md">
      <div class="detail-box"><p>${icon('weight')} Weight</p><p>${t.weightKg || t.weight || 0} kg</p></div>
      <div class="detail-box"><p>${icon('trash-2')} Waste type</p><p>${titleCase(t.wasteType || 'general')}</p></div>
      <div class="detail-box"><p>${icon('users')} Drive</p><p>${titleCase(t.submissionType || 'individual')} · ${t.participantCount} ${t.participantCount === 1 ? 'person' : 'people'}</p></div>
      <div class="detail-box"><p>${icon('map-pin')} Location</p><p>${esc(t.location?.name || '—')}</p></div>
      <div class="detail-box" style="grid-column:1/-1">
        <p>${icon('brain')} AI confidence</p>
        <p>${conf === null ? 'Not available' : `${conf}%${conf < 50 ? ' — needs a careful look' : ''}`}</p>
        ${conf === null ? '' : `<div class="confidence" style="--conf:${confColor}"><i style="width:${conf}%"></i></div>`}
      </div>
      ${tagged.length ? `<div class="detail-box" style="grid-column:1/-1"><p>${icon('tag')} Tagged (${esc(v.taggingMode || 'members')})</p><p>${tagged.map(esc).join(', ')}</p></div>` : ''}
    </div>

    ${t.description ? `<p class="small mt-md"><strong>Citizen's note:</strong> ${esc(t.description)}</p>` : ''}

    ${pending ? `
      <form class="decision stack-sm mt-md" id="decide">
        <div class="grid-2">
          <label class="field">
            <span class="label">Credits per person</span>
            <input class="input" type="number" min="0" max="5000" name="points" placeholder="Auto (server formula)">
            <span class="hint">${v.suggestedCredits ? `AI suggested ${v.suggestedCredits}. ` : ''}Leave empty to use the standard formula.</span>
          </label>
          <label class="field">
            <span class="label">Note to citizen</span>
            <textarea class="textarea" name="notes" rows="3" maxlength="500" placeholder="Required when rejecting">${esc(v.notes || '')}</textarea>
          </label>
        </div>
        <div class="modal-footer" style="margin-top:0">
          <button type="button" class="btn btn-danger" data-decide="rejected">${icon('x')} Reject</button>
          <button type="button" class="btn btn-primary" data-decide="verified" style="background:#059669;border-color:#059669">${icon('check')} Approve &amp; pay</button>
        </div>
      </form>`
    : `
      <div class="decision mt-md small">
        <p>${badgeFor(t)} ${t.rawStatus === 'verified' ? `· <strong>${t.perPersonCreditsAwarded || t.creditsAwarded} credits</strong> per person` : ''}</p>
        ${v.verifiedBy ? `<p class="tiny faint mt-sm">By ${esc(v.verifiedBy)}${v.verifiedAt ? ` on ${formatDate(v.verifiedAt, true)}` : ''}</p>` : ''}
        ${v.notes ? `<p class="mt-sm">“${esc(v.notes)}”</p>` : ''}
      </div>`}`;
}

async function decide(t, status, modal) {
  const form = $('#decide', modal);
  const notes = form.notes.value.trim();
  const points = form.points.value.trim();
  if (status === 'rejected' && !notes) {
    toast('Please write a reason — it is emailed to the citizen', 'error');
    form.notes.focus();
    return;
  }

  const btn = $(`[data-decide="${status}"]`, modal);
  setLoading(btn, true, status === 'rejected' ? 'Rejecting…' : 'Approving…');
  try {
    await api.put(`/admin/submissions/${t._id}`, { status, notes, ...(points !== '' && { points: Number(points) }) });
    toast(status === 'rejected' ? `${t.ticketId} rejected — ${t.user} notified` : `${t.ticketId} approved — credits paid`, 'success');
    closeModal();
    refreshPendingCounts();
    load();
  } catch (err) {
    toast(err.message, 'error');
    setLoading(btn, false);
  }
}

/* ---------------- Review: helpdesk report ---------------- */

function reportBody(t) {
  const raw = (t.message || '').replace(/\r\n/g, '\n');
  const [description, diag = ''] = raw.split(DIAG_MARKER);
  const next = [
    ['in-progress', 'Start work', 'loader', 'btn-ghost'],
    ['resolved', 'Resolve', 'circle-check', 'btn-primary'],
    ['closed', 'Close', 'circle-x', 'btn-ghost'],
    ['escalated', 'Escalate', 'triangle-alert', 'btn-danger'],
  ].filter(([s]) => s !== t.status);

  return `
    <p class="small" style="white-space:pre-wrap;line-height:1.6">${esc(description || '—')}</p>
    ${diag ? `<div class="detail-box mt-md"><p>${icon('cpu')} Diagnostics</p><p class="mono" style="white-space:pre-wrap;font-weight:500">${esc(diag)}</p></div>` : ''}
    ${t.image ? `<a href="${esc(imageUrl(t.image))}" target="_blank" rel="noopener"><img class="thumb-lg mt-md" style="max-width:360px" src="${esc(imageUrl(t.image))}" alt="Attached evidence"></a>` : ''}
    <div class="decision mt-md">
      <p class="small">Current status: ${badgeFor(t)} ${t.isEscalated ? '<span class="badge badge-danger">SLA breached</span>' : ''}</p>
      <div class="flex gap-sm mt-md" style="flex-wrap:wrap">
        ${next.map(([s, label, ic, cls]) => `<button class="btn ${cls} btn-sm" data-set-status="${s}">${icon(ic)} ${label}</button>`).join('')}
      </div>
    </div>`;
}

async function setReportStatus(t, status, btn) {
  setLoading(btn, true);
  try {
    await api.put(`/admin/reports/${t._id}`, { status });
    toast(`${t.ticketId} marked ${status.replace('-', ' ')}`, 'success');
    closeModal();
    refreshPendingCounts();
    load();
  } catch (err) {
    toast(err.message, 'error');
    setLoading(btn, false);
  }
}

/* ---------------- Modal ---------------- */

function openReview(id) {
  const t = tickets.find((x) => x._id === id);
  if (!t) return;

  const modal = openModal(`
    <div class="flex items-center justify-between gap-sm" style="padding-right:2rem">
      <div>
        <p class="eyebrow">${isCleanup(t) ? 'Cleanup submission' : `${titleCase(t.reportCategory || '')} report`}</p>
        <h3 class="section-title" style="font-size:1.2rem">${esc(typeLabel(t))} <span class="mono faint">${esc(t.ticketId || '')}</span></h3>
        <p class="tiny faint">${esc(t.user)} · ${esc(t.userEmail)} · ${formatDate(t.createdAt, true)}</p>
      </div>
    </div>
    <div class="mt-md">${isCleanup(t) ? cleanupBody(t) : reportBody(t)}</div>`, { size: 'lg' });

  modal.addEventListener('click', (e) => {
    const decideBtn = e.target.closest('[data-decide]');
    if (decideBtn) decide(t, decideBtn.dataset.decide, modal);
    const statusBtn = e.target.closest('[data-set-status]');
    if (statusBtn) setReportStatus(t, statusBtn.dataset.setStatus, statusBtn);
  });
}

/* ---------------- Start ---------------- */

function start() {
  // Reflect filters that came in the URL (e.g. from the bell menu)
  $$('#type-chips .chip').forEach((c) => c.classList.toggle('active', c.dataset.type === filters.type));
  $('#status').value = filters.status;

  $('#type-chips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-type]');
    if (!chip) return;
    filters.type = chip.dataset.type;
    $$('#type-chips .chip').forEach((c) => c.classList.toggle('active', c === chip));
    renderRows();
  });
  $('#status').addEventListener('change', (e) => { filters.status = e.target.value; renderRows(); });
  $('#search').addEventListener('input', debounce((e) => { filters.q = e.target.value.trim(); renderRows(); }, 200));
  $('#refresh').addEventListener('click', load);

  // Click a row or its Review button to open the review modal
  $('#rows').addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-id]');
    if (row) openReview(row.dataset.id);
  });

  load();
}

if (initAdminLayout('requests')) start();
