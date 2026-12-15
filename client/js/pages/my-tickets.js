/**
 * my-tickets.js — helpdesk reports and cleanup submissions as trackable tickets.
 * Click a ticket to expand it (progress bar, description, evidence, timeline).
 * /my-tickets?id=TKT-123456 opens and scrolls to that ticket (used by emails
 * and by the Report Issue success screen).
 *
 * API: GET /reports/all-my-tickets
 */
import { api } from '../core/api.js';
import {
  $, esc, icon, setHTML, debounce, imageUrl, titleCase, formatDate,
  loaderHTML, errorHTML, emptyHTML, toast,
} from '../core/ui.js';
import { initLayout } from '../components/layout.js';

const STAGES = ['open', 'in-progress', 'resolved', 'closed'];
const STAGE_LABEL = { open: 'Submitted', 'in-progress': 'In progress', resolved: 'Resolved', closed: 'Closed' };
// Cleanups use friendlier names for the same stages
const CLEANUP_LABEL = { open: 'Submitted', 'in-progress': 'Verifying', resolved: 'Verified', closed: 'Closed' };

const STATUS_COLOR = {
  open: '#2563eb', 'in-progress': '#d97706', resolved: '#16a34a', closed: '#64748b', escalated: '#dc2626',
};

const TYPE_LABELS = {
  dumping: 'Garbage Dumping', waterbody: 'Waterbody Pollution',
  government: 'Civic Negligence', other_civic: 'Other Public Issue',
  submission: 'Submission Stuck', credit: 'Credit Mismatch',
  bug: 'App Bug / Crash', other_platform: 'Other / Feedback',
};

const DIAG_MARKER = '\n\n— Diagnostics —\n';

let tickets = [];
let openId = null;
const filters = { search: '', status: 'all' };

/* ---------------- Helpers ---------------- */

const isCleanup = (t) => t.category === 'cleanup';
const ticketCode = (t) => t.ticketId || `TKT-${String(t._id).slice(-6).toUpperCase()}`;

/** The report form appends diagnostics after a marker line; split them out. */
function splitMessage(text = '') {
  const raw = text.replace(/\r\n/g, '\n');
  if (!raw.includes(DIAG_MARKER)) return { description: raw, diagnostics: [] };
  const [description, diag] = raw.split(DIAG_MARKER);
  return { description: description.trim(), diagnostics: diag.split('\n').map((l) => l.trim()).filter(Boolean) };
}

function title(t) {
  if (isCleanup(t)) return `Cleanup · ${titleCase(t.submissionType || t.type || 'drive')}`;
  return TYPE_LABELS[t.type] || titleCase(String(t.type || 'Ticket').replace(/_/g, ' '));
}

function routedTo(t) {
  if (isCleanup(t)) return 'Civic Action';
  return t.reportCategory === 'civic' ? 'Civic Response' : 'Engineering';
}

function tileIcon(t) {
  if (isCleanup(t)) return 'recycle';
  return t.reportCategory === 'civic' ? 'building-2' : 'laptop';
}

function statusLabel(t) {
  if (isCleanup(t) && t.rawStatus === 'rejected') return 'Rejected';
  return titleCase(t.status.replace('-', ' '));
}

/* ---------------- Rendering ---------------- */

function trackingHTML(t) {
  const escalated = t.status === 'escalated';
  const current = escalated ? 1 : Math.max(STAGES.indexOf(t.status), 0);
  const pct = Math.round((current / (STAGES.length - 1)) * 100);
  const labels = isCleanup(t) ? CLEANUP_LABEL : STAGE_LABEL;

  return `
    <div>
      <div class="track-top">
        <span><span class="faint">Resolution progress · </span><b>${labels[STAGES[current]]}${escalated ? ' · Escalated' : ''}</b></span>
        <span><span class="faint">Complete </span><b>${pct}%</b></span>
      </div>
      <div class="track-bar"><div class="track-fill" data-pct="${pct}"></div></div>
      <div class="track-stages">
        ${STAGES.map((s, i) => `
          <span class="${i <= current ? 'reached' : ''} ${i === current ? 'active' : ''}">
            <b>${i < current ? icon('check') : i + 1}</b>${labels[s]}
          </span>`).join('')}
      </div>
    </div>`;
}

function timelineHTML(t) {
  const steps = [`<div class="timeline-step done"><p>${isCleanup(t) ? 'Cleanup submitted' : 'Ticket filed'}</p><p>${formatDate(t.createdAt, true)}</p></div>`];
  if (t.status !== 'open') {
    const failed = t.rawStatus === 'rejected';
    steps.push(`<div class="timeline-step ${failed ? 'failed' : 'current'}"><p>Status changed to ${statusLabel(t).toLowerCase()}</p><p>${formatDate(t.updatedAt, true)}</p></div>`);
  }
  if (t.isEscalated) {
    steps.push(`<div class="timeline-step failed"><p>Escalated to senior responder</p><p>${formatDate(t.escalatedAt || t.updatedAt, true)}</p></div>`);
  }
  return `<div class="timeline">${steps.join('')}</div>`;
}

function ticketHTML(t, index) {
  const { description, diagnostics } = splitMessage(t.message);
  const color = STATUS_COLOR[t.status] || '#64748b';
  const open = t._id === openId;
  const code = ticketCode(t);

  return `
    <article class="card ticket ${open ? 'open' : ''}" id="t-${t._id}" style="--status:${color}; --i:${index}">
      <button class="ticket-head" data-toggle-ticket="${t._id}">
        <span class="icon-tile">${icon(tileIcon(t))}</span>
        <div class="summary">
          <div class="flex items-center justify-between gap-sm">
            <span class="ticket-id-chip" data-copy="${esc(code)}" title="Copy ticket ID">${esc(code)}</span>
            <span class="ticket-status">${statusLabel(t)}</span>
          </div>
          <p class="mt-sm"><strong>${esc(title(t))}</strong> <span class="badge badge-neutral">${esc(t.ticketType || 'Helpdesk')}</span></p>
          <p class="ticket-desc">${esc(description || 'No description')}</p>
          <div class="ticket-foot">
            <span>Filed ${formatDate(t.createdAt)}</span>
            <span class="toggle">${open ? 'Hide details' : 'Track ticket'} ${icon('chevron-down')}</span>
          </div>
        </div>
      </button>

      <div class="ticket-body"><div><div class="ticket-inner">
        ${trackingHTML(t)}
        ${t.status === 'escalated' ? `<div class="alert alert-error">${icon('triangle-alert')}<span><strong>Escalated.</strong> This ticket exceeded its SLA and is now with a senior responder.</span></div>` : ''}
        <div><p class="ticket-section-title">Full description</p><p class="ticket-full">${esc(description || '—')}</p></div>
        ${t.image ? `<div><p class="ticket-section-title">Attached evidence</p><img class="ticket-evidence" src="${esc(imageUrl(t.image))}" alt="Evidence" loading="lazy"></div>` : ''}
        ${diagnostics.length ? `<div><p class="ticket-section-title">Auto-attached diagnostics</p><div class="diagnostics">${diagnostics.map(esc).join('<br>')}</div></div>` : ''}
        <div><p class="ticket-section-title">Activity timeline</p>${timelineHTML(t)}</div>
        <div class="detail-grid">
          <div class="detail-box"><p>${icon('route')} Routed to</p><p>${routedTo(t)}</p></div>
          <div class="detail-box"><p>${icon('gauge')} Priority</p><p>${titleCase(t.priority || 'medium')}</p></div>
          ${t.location?.name ? `<div class="detail-box" style="grid-column:1/-1"><p>${icon('map-pin')} Location</p><p>${esc(t.location.name)}</p></div>` : ''}
        </div>
      </div></div></div>
    </article>`;
}

function visibleTickets() {
  const q = filters.search.toLowerCase();
  return tickets.filter((t) => {
    if (filters.status !== 'all' && t.status !== filters.status) return false;
    if (!q) return true;
    return ticketCode(t).toLowerCase().includes(q) || (t.message || '').toLowerCase().includes(q);
  });
}

function render() {
  const list = visibleTickets();
  if (!tickets.length) {
    setHTML($('#list'), `${emptyHTML('ticket', 'No tickets yet', 'Reports you file and cleanups you submit will appear here.')}`);
    return;
  }
  setHTML($('#list'), list.length ? list.map(ticketHTML).join('') : emptyHTML('search-x', 'No matching tickets', 'Try another status or search term.'));
  fillProgress();
}

/** Animate the progress bar of the open ticket from 0 to its value. */
function fillProgress() {
  const fill = openId && $(`#t-${openId} .track-fill`);
  if (!fill) return;
  requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = `${fill.dataset.pct}%`; }));
}

function toggle(id) {
  const previous = openId && $(`#t-${openId}`);
  if (previous) {
    previous.classList.remove('open');
    $('.toggle', previous).firstChild.textContent = 'Track ticket ';
    $('.track-fill', previous).style.width = '0';
  }
  openId = openId === id ? null : id;
  const card = openId && $(`#t-${openId}`);
  if (card) {
    card.classList.add('open');
    $('.toggle', card).firstChild.textContent = 'Hide details ';
    fillProgress();
  }
}

async function load() {
  setHTML($('#list'), loaderHTML('Loading tickets…'));
  try {
    const { data } = await api.get('/reports/all-my-tickets');
    tickets = data;
    render();
  } catch (err) {
    setHTML($('#list'), errorHTML(err.message));
  }
}

/* ---------------- Start ---------------- */

async function start() {
  $('#list').addEventListener('click', async (e) => {
    const copy = e.target.closest('[data-copy]');
    if (copy) {
      e.stopPropagation();
      try {
        await navigator.clipboard.writeText(copy.dataset.copy);
        toast(`${copy.dataset.copy} copied`, 'success');
      } catch {
        toast('Could not copy', 'error');
      }
      return;
    }
    const head = e.target.closest('[data-toggle-ticket]');
    if (head) toggle(head.dataset.toggleTicket);
  });

  $('#search').addEventListener('input', debounce((e) => { filters.search = e.target.value.trim(); render(); }, 250));
  $('#status').addEventListener('change', (e) => { filters.status = e.target.value; render(); });
  $('#refresh').addEventListener('click', load);

  await load();

  // Deep link: open the ticket named in ?id=
  const wanted = new URLSearchParams(location.search).get('id');
  const found = wanted && tickets.find((t) => ticketCode(t) === wanted);
  if (found) {
    toggle(found._id);
    setTimeout(() => $(`#t-${found._id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 250);
  } else if (wanted && tickets.length) {
    toast(`Ticket ${wanted} was not found in your account`, 'info');
  }
}

if (initLayout('my-tickets')) start();
