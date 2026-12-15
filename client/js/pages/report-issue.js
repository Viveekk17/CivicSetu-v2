/**
 * report-issue.js — raise a helpdesk ticket in three steps:
 *   1. choose Civic or Platform
 *   2. fill the form (type, severity, context, description, optional image)
 *   3. show the ticket id returned by the server
 *
 * API: POST /reports (multipart: category, type, priority, message, image?)
 */
import { api } from '../core/api.js';
import { $, esc, icon, setHTML, setLoading, toast } from '../core/ui.js';
import { getLocation } from '../core/device.js';
import { initLayout } from '../components/layout.js';

const ISSUE_TYPES = {
  civic: [
    { id: 'dumping', label: 'Garbage Dumping', icon: 'trash-2' },
    { id: 'waterbody', label: 'Waterbody Pollution', icon: 'waves' },
    { id: 'government', label: 'Civic Negligence', icon: 'shield-alert' },
    { id: 'other_civic', label: 'Other Public Issue', icon: 'info' },
  ],
  platform: [
    { id: 'submission', label: 'Submission Stuck', icon: 'route' },
    { id: 'credit', label: 'Credit Mismatch', icon: 'gauge' },
    { id: 'bug', label: 'App Bug / Crash', icon: 'bug' },
    { id: 'other_platform', label: 'Other / Feedback', icon: 'message-circle' },
  ],
};

const SEVERITIES = [
  { id: 'low', label: 'Low', hint: 'Minor inconvenience', color: '#16a34a', sla: '48h' },
  { id: 'medium', label: 'Medium', hint: 'Affecting workflow', color: '#d97706', sla: '24h' },
  { id: 'high', label: 'High', hint: 'Blocking action', color: '#dc2626', sla: '6h' },
  { id: 'critical', label: 'Critical', hint: 'Urgent / public risk', color: '#7c2d12', sla: '1h' },
];

const CATEGORY_INFO = {
  civic: {
    title: 'Civic Report', team: 'Civic Response', icon: 'building-2',
    contextLabel: 'Landmark / area', placeholder: 'e.g. Behind Sector 12 metro station', button: 'GPS',
    message: 'Describe what you saw, when, and any people / vehicles involved…',
    tips: ['Add a clear photo of the site or hazard', 'Use the GPS button to drop precise coordinates', 'Mention nearby landmarks or pin codes'],
  },
  platform: {
    title: 'Platform Ticket', team: 'Engineering', icon: 'laptop',
    contextLabel: 'Affected page / flow', placeholder: 'e.g. /upload', button: 'Use current',
    message: 'Steps to reproduce, what you expected, and what happened instead…',
    tips: ['Include exact steps to reproduce the bug', 'Attach a screenshot of the broken state', 'Mention your last successful action'],
  },
};

const MAX_IMAGE = 5 * 1024 * 1024;

const state = { category: null, type: '', severity: 'medium', image: null };

// Collected once, attached to platform tickets to help engineers reproduce bugs
const diagnostics = {
  page: document.referrer ? new URL(document.referrer).pathname : '/report-issue',
  ua: navigator.userAgent.split(' ').slice(-2).join(' '),
  viewport: `${window.innerWidth}×${window.innerHeight}`,
  time: new Date().toLocaleString(),
};

/* ---------------- Steps ---------------- */

function showStep(n) {
  [1, 2, 3].forEach((i) => { $(`#step-${i}`).hidden = i !== n; });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function chooseCategory(category) {
  const info = CATEGORY_INFO[category];
  state.category = category;
  state.type = ISSUE_TYPES[category][0].id;

  setHTML($('#form-icon'), icon(info.icon));
  $('#form-icon').className = `icon-tile ${category === 'platform' ? 'purple' : ''}`;
  $('#form-title').textContent = info.title;
  $('#context-label').textContent = info.contextLabel;
  $('#context-input').placeholder = info.placeholder;
  $('#context-btn').innerHTML = `${icon(category === 'civic' ? 'crosshair' : 'link')} ${info.button}`;
  $('#message').placeholder = info.message;
  setHTML($('#tips'), info.tips.map((t) => `<li>${icon('sparkles')}<span>${esc(t)}</span></li>`).join(''));

  renderChoices();
  showStep(2);
}

/* ---------------- Rendering ---------------- */

function renderChoices() {
  setHTML($('#type-chips'), ISSUE_TYPES[state.category].map((t) => `
    <button type="button" class="chip ${t.id === state.type ? 'active' : ''}" data-type="${t.id}">${icon(t.icon)} ${t.label}</button>`).join(''));

  setHTML($('#severity'), SEVERITIES.map((s) => `
    <button type="button" class="option-card ${s.id === state.severity ? 'active' : ''}" data-severity="${s.id}" style="--sev:${s.color}">
      <strong>${s.label}</strong><small>${s.hint}</small>
    </button>`).join(''));

  renderPreview();
}

function renderPreview() {
  const type = ISSUE_TYPES[state.category].find((t) => t.id === state.type);
  const severity = SEVERITIES.find((s) => s.id === state.severity);
  $('#pv-team').textContent = CATEGORY_INFO[state.category].team;
  $('#pv-type').textContent = type?.label || '—';
  $('#pv-severity').innerHTML = `<span style="color:${severity.color}">${severity.label}</span>`;
  $('#pv-sla').textContent = severity.sla;
  $('#pv-viewport').textContent = diagnostics.viewport;
  $('#pv-time').textContent = diagnostics.time;
}

/* ---------------- Image ---------------- */

function setImage(file) {
  if (state.image) URL.revokeObjectURL(state.image.preview);
  state.image = file ? { file, preview: URL.createObjectURL(file) } : null;
  $('#dropzone').hidden = Boolean(file);
  $('#evidence').hidden = !file;
  if (file) $('#evidence-img').src = state.image.preview;
  $('#image-input').value = '';
}

/* ---------------- Submit ---------------- */

function composeMessage() {
  const text = $('#message').value.trim();
  const context = $('#context-input').value.trim();
  const lines = [`Severity: ${state.severity.toUpperCase()}`];
  if (state.category === 'civic' && context) lines.push(`Landmark: ${context}`);
  if (state.category === 'platform') {
    lines.push(`Affected page: ${context || diagnostics.page}`);
    lines.push(`User-Agent: ${diagnostics.ua}`, `Viewport: ${diagnostics.viewport}`, `Captured at: ${diagnostics.time}`);
  }
  return `${text}\n\n— Diagnostics —\n${lines.join('\n')}`;
}

async function submit(e) {
  e.preventDefault();
  const errorBox = $('#form-error');
  errorBox.hidden = true;

  if ($('#message').value.trim().length < 10) {
    errorBox.textContent = 'Please describe the issue (min. 10 characters).';
    errorBox.hidden = false;
    $('#message').focus();
    return;
  }

  const data = new FormData();
  data.append('category', state.category);
  data.append('type', state.type);
  data.append('priority', state.severity);
  data.append('message', composeMessage());
  if (state.image) data.append('image', state.image.file);

  const btn = $('#submit-btn');
  setLoading(btn, true, 'Submitting…');
  try {
    const res = await api.post('/reports', data);
    const ticketId = res.data.ticketId;
    $('#ticket-id').textContent = ticketId;
    $('#track-link').href = `/my-tickets?id=${encodeURIComponent(ticketId)}`;
    toast(`Ticket ${ticketId} registered`, 'success');
    resetForm();
    showStep(3);
  } catch (err) {
    errorBox.textContent = err.message || 'Failed to submit report';
    errorBox.hidden = false;
  } finally {
    setLoading(btn, false);
  }
}

function resetForm() {
  $('#report-form').reset();
  $('#char-count').textContent = '0';
  state.severity = 'medium';
  setImage(null);
}

/* ---------------- Context button (GPS / current page) ---------------- */

async function fillContext() {
  const input = $('#context-input');
  if (state.category === 'platform') {
    input.value = diagnostics.page;
    return;
  }
  const btn = $('#context-btn');
  setLoading(btn, true);
  try {
    const { lat, lng } = await getLocation();
    const coords = `Lat ${lat.toFixed(4)}, Lng ${lng.toFixed(4)}`;
    input.value = input.value.trim() ? `${input.value.trim()} (${coords})` : coords;
    toast('Coordinates added', 'success');
  } catch {
    toast('Could not detect location', 'error');
  } finally {
    setLoading(btn, false);
  }
}

/* ---------------- Start ---------------- */

function start() {
  $('#step-1').addEventListener('click', (e) => {
    const card = e.target.closest('[data-category]');
    if (card) chooseCategory(card.dataset.category);
  });

  $('#back-btn').addEventListener('click', () => { resetForm(); showStep(1); });
  $('#again-btn').addEventListener('click', () => showStep(1));

  // Type chips and severity cards
  $('#report-form').addEventListener('click', (e) => {
    const type = e.target.closest('[data-type]');
    const severity = e.target.closest('[data-severity]');
    if (type) state.type = type.dataset.type;
    else if (severity) state.severity = severity.dataset.severity;
    else return;
    renderChoices();
  });

  $('#context-btn').addEventListener('click', fillContext);
  $('#message').addEventListener('input', (e) => { $('#char-count').textContent = e.target.value.length; });

  $('#image-input').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast('Please choose an image file', 'error');
    if (file.size > MAX_IMAGE) return toast('Image size must be less than 5MB', 'error');
    setImage(file);
  });
  $('#remove-image').addEventListener('click', () => setImage(null));

  $('#copy-btn').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText($('#ticket-id').textContent);
      setHTML($('#copy-btn'), `${icon('check')} Copied`);
      setTimeout(() => setHTML($('#copy-btn'), `${icon('copy')} Copy`), 1800);
    } catch {
      toast('Could not copy', 'error');
    }
  });

  $('#report-form').addEventListener('submit', submit);

  // Allow /report-issue?category=platform to jump straight to the form
  const preset = new URLSearchParams(location.search).get('category');
  if (ISSUE_TYPES[preset]) chooseCategory(preset);
}

if (initLayout('report-issue')) start();
