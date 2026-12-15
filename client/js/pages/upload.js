/**
 * upload.js — "Add Activity": submit a cleanup with before/after photos.
 *
 * Step 1  capture photos, enter weight + waste type, see a live credit estimate
 * Step 2  review the AI analysis, choose collaborators, choose visibility
 * Result  ticket id + "pending review" status
 *
 * All page data lives in one `state` object; small render functions
 * redraw only the part of the page that changed.
 */
import { api, toQuery } from '../core/api.js';
import { getLocation, reverseGeocode, hashFile, shrinkToDataURL, dataURLToFile, capturePhoto } from '../core/device.js';
import { t } from '../core/i18n.js';
import {
  $, $$, esc, icon, setHTML, refreshIcons, formatNumber, formatDate, titleCase,
  debounce, notify, setLoading, avatarImg,
} from '../core/ui.js';
import { initLayout } from '../components/layout.js';

/*
 * Collaboration rules. They mirror the checks in
 * server/src/controllers/submissionController.js (createSubmission):
 *   > 20 kg needs Community or NGO, > 50 kg needs an NGO,
 *   per-person credit caps = CREDIT_CAPS.
 */
const PROTOCOLS = {
  solo:      { label: 'Solo',      maxWeight: 20,   cap: 1000, blurb: 'One-person cleanup. Full credits to you.' },
  members:   { label: 'Members',   maxWeight: 20,   cap: 1000, min: 2, max: 10, blurb: 'Tag 2–10 teammates. Credits are shared.' },
  community: { label: 'Community', maxWeight: 50,   cap: 750,  blurb: 'Tag a registered community. Up to 50 kg.' },
  ngo:       { label: 'NGO',       maxWeight: 1000, cap: 650,  blurb: 'Tag a verified NGO. Required for 50 kg+ cleanups.' },
};
const SUBMISSION_TYPE = { solo: 'individual', members: 'group', community: 'community', ngo: 'community' };
const DRAFTS_KEY = 'eco_trace_drafts';

const state = {
  photos: { before: null, after: null },   // { file, preview }
  location: null,
  locationName: '',
  criticality: 'low',
  weight: 0,
  wasteType: 'general',
  estimate: { total: 0, breakdown: null, zone: '' },
  hashes: [],
  ai: null,                                  // AI analysis result (step 2)
  mode: 'solo',
  taggedUsers: [],
  taggedCommunities: [],
  share: true,
  activeDraftId: null,
};

/* =====================================================================
   Helpers
   ===================================================================== */

const protocol = () => PROTOCOLS[state.mode];
const participants = () => (state.mode === 'members' ? state.taggedUsers.length + 1 : 1);

/** What each person can expect — same formula the server stores as suggestedCredits. */
function perPersonCredits() {
  const n = participants();
  return Math.ceil(Math.min(state.estimate.total, protocol().cap * n) / n);
}

/** Problems that block the final submit (shown in step 2). */
function protocolErrors() {
  const p = protocol();
  const errors = [];
  if (state.weight > p.maxWeight) {
    errors.push(`${p.label} mode caps cleanups at ${p.maxWeight} kg. Switch modes for larger drives.`);
  }
  if (state.mode === 'members') {
    const total = participants();
    if (total < p.min) errors.push(`Tag at least ${p.min - total} more teammate${p.min - total === 1 ? '' : 's'}.`);
    if (total > p.max) errors.push(`Members mode allows up to ${p.max} participants.`);
  }
  if ((state.mode === 'community' || state.mode === 'ngo') && state.taggedCommunities.length === 0) {
    errors.push(`Tag at least one ${p.label === 'NGO' ? 'NGO' : 'community'} to proceed.`);
  }
  return errors;
}

function showError(message) {
  const box = $('#upload-error');
  box.textContent = message || '';
  box.hidden = !message;
  if (message) box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function showSection(id) {
  ['step-1', 'step-2', 'result'].forEach((s) => { $(`#${s}`).hidden = s !== id; });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* =====================================================================
   Step 1 — photos
   ===================================================================== */

function renderPhotoCard(slot) {
  const card = $(`.photo-card[data-slot="${slot}"]`);
  const photo = state.photos[slot];
  const title = slot === 'before' ? t('upload_camera_before') : t('upload_camera_after');

  setHTML(card, `
    <div class="photo-head">
      <span class="photo-title">${title}</span>
      ${photo ? `<span class="badge badge-success">${icon('circle-check')} Captured</span>` : ''}
    </div>
    <div class="photo-drop ${photo ? 'has-photo' : ''}" data-drop="${slot}">
      ${photo
        ? `<img src="${photo.preview}" alt="${title}"><button class="photo-remove" data-remove="${slot}" aria-label="Remove photo">${icon('x')}</button>`
        : `${icon('image-plus')}<p>Drag a photo here<br>or use the buttons below</p>`}
    </div>
    <div class="photo-buttons">
      <button class="btn btn-soft btn-sm" data-camera="${slot}">${icon('camera')} Camera</button>
      <label class="btn btn-soft btn-sm">${icon('upload')} Upload
        <input type="file" accept="image/*" data-file="${slot}" hidden>
      </label>
    </div>`);
  updateStep1Buttons();
}

function setPhoto(slot, photo) {
  if (state.photos[slot]?.preview?.startsWith('blob:')) URL.revokeObjectURL(state.photos[slot].preview);
  state.photos[slot] = photo;
  renderPhotoCard(slot);
}

function fileToPhoto(file) {
  if (!file || !file.type.startsWith('image/')) {
    notify({ type: 'error', title: 'Invalid file', message: 'Please choose an image file.' });
    return null;
  }
  return { file, preview: URL.createObjectURL(file) };
}

function updateStep1Buttons() {
  const { before, after } = state.photos;
  $('#analyze-btn').disabled = !(before && after);
  $('#save-draft').hidden = !(before && !after);
}

function setupPhotoEvents() {
  const step = $('#step-1');

  step.addEventListener('click', async (e) => {
    const cam = e.target.closest('[data-camera]');
    if (cam) {
      const slot = cam.dataset.camera;
      const photo = await capturePhoto(slot === 'before' ? 'Before Photo' : 'After Photo');
      if (photo) setPhoto(slot, photo);
    }
    const remove = e.target.closest('[data-remove]');
    if (remove) setPhoto(remove.dataset.remove, null);
  });

  step.addEventListener('change', (e) => {
    if (!e.target.matches('[data-file]')) return;
    const photo = fileToPhoto(e.target.files[0]);
    if (photo) setPhoto(e.target.dataset.file, photo);
  });

  // Drag & drop: highlight the box while a file is over it
  step.addEventListener('dragover', (e) => {
    const zone = e.target.closest('[data-drop]');
    if (!zone) return;
    e.preventDefault();
    zone.classList.add('dragover');
  });
  step.addEventListener('dragleave', (e) => e.target.closest('[data-drop]')?.classList.remove('dragover'));
  step.addEventListener('drop', (e) => {
    const zone = e.target.closest('[data-drop]');
    if (!zone) return;
    e.preventDefault();
    zone.classList.remove('dragover');
    const photo = fileToPhoto(e.dataTransfer.files[0]);
    if (photo) setPhoto(zone.dataset.drop, photo);
  });
}

/* =====================================================================
   Step 1 — location + live credit estimate
   ===================================================================== */

async function detectLocation() {
  try {
    state.location = await getLocation();
    state.locationName = await reverseGeocode(state.location.lat, state.location.lng);
    $('#location-name').textContent = state.locationName;
    $('#location-name').removeAttribute('data-i18n');

    const { data } = await api.get(`/zones/criticality?lat=${state.location.lat}&lng=${state.location.lng}`);
    state.criticality = data.criticality;
    const badge = $('#zone-badge');
    badge.textContent = `${data.name} · ${titleCase(data.criticality.replace('_', ' '))}`;
    badge.hidden = false;
    refreshEstimate();
  } catch (err) {
    state.locationName = 'Location unavailable';
    $('#location-name').removeAttribute('data-i18n');
    $('#location-name').innerHTML = `Location unavailable <span class="tiny text-danger">(${esc(err.message)})</span>`;
  }
}

/** Ask the server for the credit estimate (debounced while typing). */
const refreshEstimate = debounce(async () => {
  if (state.weight <= 0) {
    state.estimate = { total: 0, breakdown: null, zone: '' };
    renderEstimate();
    return;
  }
  try {
    const { data } = await api.get(`/credits/estimate${toQuery({
      weightKg: state.weight,
      wasteType: state.wasteType,
      submissionType: SUBMISSION_TYPE[state.mode],
      participantCount: participants(),
      lat: state.location?.lat,
      lng: state.location?.lng,
    })}`);
    state.estimate = { total: data.totalCredits, breakdown: data.breakdown, zone: data.zone?.name };
  } catch {
    /* keep the previous estimate */
  }
  renderEstimate();
}, 400);

function renderEstimate() {
  const { total, breakdown, zone } = state.estimate;
  $('#estimate').textContent = formatNumber(total);
  setHTML($('#estimate-breakdown'), breakdown ? `
    <span>Base <b>+${breakdown.base}</b></span>
    <span>Type <b>×${breakdown.wasteMultiplier}</b></span>
    <span>Crit <b class="hl">×${breakdown.criticalityMultiplier}</b></span>
    ${zone ? `<span style="width:100%">Zone <b class="hl">${esc(zone)}</b></span>` : ''}` : '');
  if (!$('#step-2').hidden) renderReviewNumbers();
}

/* =====================================================================
   Drafts (before photo saved in localStorage until the after photo exists)
   ===================================================================== */

const readDrafts = () => JSON.parse(localStorage.getItem(DRAFTS_KEY) || '[]');
const writeDrafts = (list) => localStorage.setItem(DRAFTS_KEY, JSON.stringify(list));

function renderDrafts() {
  const drafts = readDrafts();
  $('#drafts-toggle').hidden = drafts.length === 0;
  $('#drafts-count').textContent = drafts.length;
  if (!drafts.length) $('#drafts-panel').hidden = true;

  setHTML($('#drafts-panel'), `
    <p class="eyebrow">Saved drafts</p>
    ${drafts.map((d) => `
      <div class="draft-row">
        <img src="${d.beforePhoto}" alt="Draft before photo">
        <div class="grow" style="min-width:0">
          <p class="small semibold truncate">${esc(d.locationName || 'Cleanup')}</p>
          <p class="tiny faint">${formatDate(d.timestamp, true)}</p>
        </div>
        <button class="btn btn-primary btn-sm" data-resume="${d.id}">Resume</button>
        <button class="icon-btn" data-delete-draft="${d.id}" aria-label="Delete draft">${icon('trash-2')}</button>
      </div>`).join('')}`);
}

async function saveDraft() {
  const button = $('#save-draft');
  setLoading(button, true);
  try {
    const draft = {
      id: Date.now(),
      timestamp: new Date().toISOString(),
      locationName: state.locationName,
      location: state.location,
      beforePhoto: await shrinkToDataURL(state.photos.before.file),
    };
    writeDrafts([draft, ...readDrafts()]);
    setPhoto('before', null);
    renderDrafts();
    notify({ type: 'success', title: 'Draft Saved', message: 'Cleanup saved to Recent Activity.' });
  } catch (err) {
    notify({ type: 'error', title: 'Draft not saved', message: err.name === 'QuotaExceededError' ? 'Browser storage is full — delete an old draft first.' : 'Failed to save draft.' });
  } finally {
    setLoading(button, false);
    updateStep1Buttons();
  }
}

async function resumeDraft(id) {
  const draft = readDrafts().find((d) => String(d.id) === String(id));
  if (!draft) return;
  const file = await dataURLToFile(draft.beforePhoto, 'before_photo.jpg');
  setPhoto('before', { file, preview: draft.beforePhoto });
  if (draft.location) state.location = draft.location;
  if (draft.locationName) {
    state.locationName = draft.locationName;
    $('#location-name').textContent = draft.locationName;
  }
  state.activeDraftId = draft.id; // deleted after a successful submit
  $('#drafts-panel').hidden = true;
}

function deleteDraft(id) {
  writeDrafts(readDrafts().filter((d) => String(d.id) !== String(id)));
  renderDrafts();
}

/* =====================================================================
   Step 1 → 2: duplicate check + AI analysis
   ===================================================================== */

async function analyze() {
  const button = $('#analyze-btn');
  showError('');
  setLoading(button, true, 'Analysing photos…');

  try {
    // 1. The same photo can't earn credits twice
    state.hashes = await Promise.all([hashFile(state.photos.before.file), hashFile(state.photos.after.file)]);
    const dup = await api.post('/submissions/check-duplicate', { hashes: state.hashes });
    if (dup.exists) {
      notify({ type: 'error', title: 'Duplicate Image', message: dup.message });
      showError(dup.message);
      return;
    }

    // 2. AI preview (nothing is saved yet)
    const form = new FormData();
    form.append('photos', state.photos.before.file);
    form.append('photos', state.photos.after.file);
    form.append('type', 'garbage');
    form.append('weight', state.weight || 1);
    form.append('location', JSON.stringify({ name: state.locationName, coordinates: state.location || { lat: 0, lng: 0 } }));
    const { data } = await api.post('/submissions/analyze', form);
    const v = data.verification;

    if (v.verified === false) {
      const message = v.isFraud
        ? 'Fraud images are not accepted. Please upload genuine before and after photos of your environmental cleanup work.'
        : v.notes || 'The AI could not verify this cleanup. Please try clearer photos.';
      notify({ type: 'error', title: v.isFraud ? 'Fraud Detected' : 'Analysis Failed', message });
      showError(message);
      return;
    }

    // 3. Use the AI's numbers where it has them
    state.ai = {
      category: v.category,
      weight: Number(v.trashWeight) || 0,
      description: v.suggestedDescription || v.notes || 'Cleanup activity',
      co2Saved: Number(v.co2Saved) || 0,
      confidence: v.confidence,
    };
    if (state.ai.weight > 0) state.weight = state.ai.weight;
    if ($(`#waste-type option[value="${v.category}"]`)) state.wasteType = v.category;
    $('#weight').value = state.weight || '';       // keep step 1 in sync for "Back"
    $('#waste-type').value = state.wasteType;

    // Large cleanups start in the mode that allows them
    if (state.weight > PROTOCOLS.community.maxWeight) state.mode = 'ngo';
    else if (state.weight > PROTOCOLS.solo.maxWeight) state.mode = 'community';

    renderStep2();
    showSection('step-2');
    refreshEstimate();
  } catch (err) {
    notify({ type: 'error', title: 'Analysis Error', message: err.message || 'Failed to analyze images' });
    showError(err.message || 'Failed to analyze images');
  } finally {
    setLoading(button, false);
  }
}

/* =====================================================================
   Step 2 — review
   ===================================================================== */

function renderStep2() {
  const { before, after } = state.photos;
  setHTML($('#step-2'), `
    <div class="page-head">
      <div>
        <p class="eyebrow">Step 2 / Review</p>
        <h1 class="page-title">Verification Summary</h1>
        <p class="page-subtitle">Review the AI analysis, tag collaborators, and confirm your submission.</p>
      </div>
      ${state.ai.confidence >= 0.5
        ? `<span class="badge badge-success">${icon('sparkles')} AI Verified</span>`
        : `<span class="badge badge-warning" title="The AI service was unavailable or unsure">${icon('user-check')} Needs manual review</span>`}
    </div>

    <div class="grid-2" style="align-items:start">
      <div class="card card-pad flex-col gap-md">
        <div class="review-photos">
          <figure style="--slot:#dc2626"><img src="${before.preview}" alt="Before"><figcaption>Before</figcaption></figure>
          <figure style="--slot:#059669"><img src="${after.preview}" alt="After"><figcaption>After</figcaption></figure>
        </div>
        <div class="tiles" id="review-tiles"></div>
        <div>
          <p class="eyebrow mb-sm">Credit Breakdown</p>
          <div class="breakdown" id="review-breakdown"></div>
        </div>
        <div>
          <p class="eyebrow mb-sm">AI Description</p>
          <p class="small muted">${esc(state.ai.description)}</p>
        </div>
      </div>

      <div class="flex-col gap-md">
        <div class="card card-pad flex-col gap-md">
          <div class="flex items-center justify-between">
            <p class="card-title">Collaborators</p>
            <span id="weight-hint"></span>
          </div>
          <div class="segment" id="mode-segment">
            ${Object.entries(PROTOCOLS).map(([key, p]) => `<button data-mode="${key}">${p.label}</button>`).join('')}
          </div>
          <p class="tiny muted" id="mode-blurb"></p>
          <div class="protocol" id="protocol"></div>
          <div class="picker" id="picker" hidden>
            <div class="input-icon">
              ${icon('search')}
              <input class="input" id="picker-input" autocomplete="off">
            </div>
            <div class="picker-results" id="picker-results" hidden></div>
          </div>
          <div class="tag-chips" id="tag-chips"></div>
          <div class="alert alert-warning" id="protocol-errors" hidden></div>
        </div>

        <div class="card card-pad flex-col gap-md">
          <div class="flex items-center justify-between">
            <p class="card-title">Visibility</p>
            <span class="badge badge-neutral">OPTIONAL</span>
          </div>
          <p class="tiny muted">Public posts inspire others and earn extra reach.</p>
          <div class="segment two" id="share-segment">
            <button data-share="false">${icon('lock')} Private</button>
            <button data-share="true">${icon('globe')} Share Publicly</button>
          </div>
          <textarea class="textarea" id="feed-text" rows="3" maxlength="500" placeholder="Share your story — what motivated this cleanup?"></textarea>
          <p class="tiny faint" id="share-note"></p>
        </div>
      </div>
    </div>

    <div class="step-actions">
      <button class="btn btn-ghost" id="back-btn">${icon('arrow-left')} Back</button>
      <button class="btn btn-gradient btn-lg" id="submit-btn">${icon('send')} Confirm &amp; Submit</button>
    </div>`);

  renderMode();
  renderShare();
  renderReviewNumbers();
}

/** Tiles + breakdown: change when the estimate changes. */
function renderReviewNumbers() {
  const b = state.estimate.breakdown;
  setHTML($('#review-tiles'), `
    <div class="tile"><p class="tile-label">Category</p><p class="tile-value capitalize" style="font-size:1rem">${esc(state.wasteType)}</p></div>
    <div class="tile"><p class="tile-label">Weight</p><p class="tile-value">${state.weight.toFixed(1)}<small>kg</small></p></div>
    <div class="tile highlight"><p class="tile-label">Credits</p><p class="tile-value">${formatNumber(state.estimate.total)}</p></div>
    <div class="tile"><p class="tile-label">CO₂ Saved</p><p class="tile-value">${state.ai.co2Saved.toFixed(1)}<small>kg</small></p></div>`);
  setHTML($('#review-breakdown'), b ? `
    <div><span>Base</span><b>+${b.base}</b></div>
    <div><span>Waste</span><b>×${b.wasteMultiplier}</b></div>
    <div><span>Type</span><b>×${b.submissionMultiplier}</b></div>
    <div><span>Criticality</span><b class="text-primary">×${b.criticalityMultiplier}</b></div>` : '<p class="tiny faint">Calculating…</p>');
  renderProtocol();
}

/** Everything that depends on the chosen collaboration mode. */
function renderMode() {
  $$('#mode-segment button').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.mode));
  $('#mode-blurb').textContent = protocol().blurb;

  const needsSearch = state.mode !== 'solo';
  $('#picker').hidden = !needsSearch;
  const input = $('#picker-input');
  input.value = '';
  input.placeholder = {
    members: 'Search teammates by name or email…',
    community: 'Search communities…',
    ngo: 'Search registered NGOs…',
  }[state.mode] || '';
  $('#picker-results').hidden = true;

  // Weight hint next to the title
  const w = state.weight;
  $('#weight-hint').innerHTML = w > PROTOCOLS.community.maxWeight
    ? '<span class="badge badge-danger">NGO REQUIRED</span>'
    : w > PROTOCOLS.solo.maxWeight ? '<span class="badge badge-warning">COMMUNITY OR NGO</span>' : '';

  renderChips();
}

function renderChips() {
  const items = state.mode === 'members' ? state.taggedUsers : state.mode === 'solo' ? [] : state.taggedCommunities;
  setHTML($('#tag-chips'), items.map((item) => `
    <span class="tag-chip">${esc(item.name)}
      <button data-untag="${item._id}" aria-label="Remove ${esc(item.name)}">${icon('x')}</button>
    </span>`).join(''));
  renderProtocol();
  refreshEstimate();
}

function renderProtocol() {
  const p = protocol();
  setHTML($('#protocol'), `
    <div><p>Max Weight</p><p>${p.maxWeight} kg</p></div>
    <div><p>Per-Person Cap</p><p>${p.cap} cr</p></div>
    <div class="hl"><p>You'll Earn</p><p>${formatNumber(perPersonCredits())} cr</p></div>`);

  const errors = protocolErrors();
  const box = $('#protocol-errors');
  box.hidden = errors.length === 0;
  box.innerHTML = errors.map((e) => `<p>• ${esc(e)}</p>`).join('');
  $('#submit-btn').disabled = errors.length > 0;
  $('#submit-btn').title = errors[0] || '';
}

function renderShare() {
  $$('#share-segment button').forEach((b) => b.classList.toggle('active', b.dataset.share === String(state.share)));
  $('#feed-text').hidden = !state.share;
  $('#share-note').innerHTML = state.share
    ? `${icon('globe')} Visible on the public feed`
    : `${icon('lock')} Submission stays in your private dashboard only.`;
  refreshIcons();
}

/* ---------- Tag search ---------- */

const search = debounce(async (query) => {
  const box = $('#picker-results');
  if (query.length < 2) { box.hidden = true; return; }

  try {
    let results;
    if (state.mode === 'members') {
      const { data } = await api.get(`/users/search?q=${encodeURIComponent(query)}`);
      results = data.filter((u) => !state.taggedUsers.some((x) => x._id === u._id)).slice(0, 6);
      setHTML(box, results.map((u, i) => `
        <button class="picker-item" data-pick="${i}">${avatarImg(u, 'sm')}
          <span class="grow"><strong class="small">${esc(u.name)}</strong><br><span class="tiny faint">${esc(u.email || '')}</span></span>
        </button>`).join('') || '<p class="tiny faint" style="padding:.5rem">No users found</p>');
    } else {
      const { data } = await api.get(`/communities/search?q=${encodeURIComponent(query)}&ngo=${state.mode === 'ngo'}`);
      results = data.filter((c) => !state.taggedCommunities.some((x) => x._id === c._id)).slice(0, 6);
      setHTML(box, results.map((c, i) => `
        <button class="picker-item" data-pick="${i}">
          <span class="icon-tile sm">${icon(c.isNGO ? 'hand-heart' : 'users')}</span>
          <span class="grow"><strong class="small">${esc(c.name)}</strong><br><span class="tiny faint">${c.memberCount} members</span></span>
        </button>`).join('') || `<p class="tiny faint" style="padding:.5rem">No ${state.mode === 'ngo' ? 'verified NGOs' : 'communities'} found</p>`);
    }
    box.results = results;
    box.hidden = false;
  } catch {
    box.hidden = true;
  }
}, 300);

function setupStep2Events() {
  const step = $('#step-2');

  step.addEventListener('click', (e) => {
    const modeBtn = e.target.closest('[data-mode]');
    if (modeBtn) { state.mode = modeBtn.dataset.mode; renderMode(); return; }

    const shareBtn = e.target.closest('[data-share]');
    if (shareBtn) { state.share = shareBtn.dataset.share === 'true'; renderShare(); return; }

    const pick = e.target.closest('[data-pick]');
    if (pick) {
      const item = $('#picker-results').results[Number(pick.dataset.pick)];
      (state.mode === 'members' ? state.taggedUsers : state.taggedCommunities).push(item);
      $('#picker-input').value = '';
      $('#picker-results').hidden = true;
      renderChips();
      return;
    }

    const untag = e.target.closest('[data-untag]');
    if (untag) {
      const id = untag.dataset.untag;
      state.taggedUsers = state.taggedUsers.filter((u) => u._id !== id);
      state.taggedCommunities = state.taggedCommunities.filter((c) => c._id !== id);
      renderChips();
      return;
    }

    if (e.target.closest('#back-btn')) showSection('step-1');
    if (e.target.closest('#submit-btn')) submit();
  });

  step.addEventListener('input', (e) => {
    if (e.target.id === 'picker-input') search(e.target.value.trim());
  });

  // Close the results list when clicking elsewhere
  document.addEventListener('click', (e) => {
    if (!e.target.closest('#picker')) $('#picker-results')?.setAttribute('hidden', '');
  });
}

/* =====================================================================
   Final submit
   ===================================================================== */

async function submit() {
  const errors = protocolErrors();
  if (errors.length) { showError(errors[0]); return; }

  const button = $('#submit-btn');
  showError('');
  setLoading(button, true, 'Submitting…');

  try {
    const taggingMode = state.mode === 'solo' ? 'members' : state.mode;
    const form = new FormData();
    form.append('type', 'garbage');
    form.append('wasteType', state.wasteType);
    form.append('submissionType', SUBMISSION_TYPE[state.mode]);
    form.append('weightKg', state.weight);
    form.append('participantCount', participants());
    form.append('areaCriticality', state.criticality);
    form.append('location', JSON.stringify({ name: state.locationName || 'Unknown location', coordinates: state.location || { lat: 0, lng: 0 } }));
    form.append('description', state.ai.description);
    form.append('taggingMode', taggingMode);
    if (taggingMode === 'members') form.append('participantIds', JSON.stringify(state.taggedUsers.map((u) => u._id)));
    else form.append('taggedCommunities', JSON.stringify(state.taggedCommunities.map((c) => c._id)));
    form.append('imageHashes', JSON.stringify(state.hashes));
    form.append('verificationData', JSON.stringify({
      verified: true,
      category: state.wasteType,
      trashWeight: state.weight,
      credits: state.estimate.total,
      tokensEarned: state.estimate.total,
      co2Saved: state.ai.co2Saved,
      confidence: state.ai.confidence ?? 0.95,
      suggestedDescription: state.ai.description,
      notes: `User Claimed: ${state.weight}kg ${state.wasteType}. AI Suggestions: ${state.ai.category} ${state.ai.weight}kg`,
    }));
    form.append('photos', state.photos.before.file);
    form.append('photos', state.photos.after.file);

    const res = await api.post('/submissions', form);
    const submission = res.data;
    notify({ type: 'success', title: 'Submission Sent for Review!', message: `Your ${state.wasteType} cleanup ticket (${submission.ticketId}) has been registered.` });

    if (state.share) await shareToFeed(submission._id);
    if (state.activeDraftId) deleteDraft(state.activeDraftId);

    renderResult(submission.ticketId, res.creditsAwarded ?? perPersonCredits());
  } catch (err) {
    notify({ type: 'error', title: 'Submission Failed', message: err.message || 'Failed to submit your cleanup photos. Please try again.' });
    showError(err.message || 'Failed to submit');
  } finally {
    setLoading(button, false);
  }
}

async function shareToFeed(submissionId) {
  const text = $('#feed-text').value.trim() || `Cleaned up ${state.weight}kg of ${state.wasteType} waste. Every action counts!`;
  try {
    await api.post('/posts', {
      submissionId,
      description: text,
      selectedPhotos: ['before', 'after'],
      tags: state.taggedCommunities.map((c) => c._id),
    });
    notify({ type: 'success', title: 'Shared to Public Feed', message: 'Your cleanup post is now visible on the community feed.' });
  } catch (err) {
    notify({ type: 'info', title: 'Feed Share Failed', message: err.message || 'Could not publish to the public feed.' });
  }
}

function renderResult(ticketId, credits) {
  setHTML($('#result'), `
    <div class="card result-card">
      <div class="result-head">
        <div class="result-check">${icon('circle-check')}</div>
        <p class="tiny bold" style="letter-spacing:.22em;opacity:.8">TICKET REGISTERED</p>
        <h2 style="font-size:1.6rem;font-weight:900">Submission Successful</h2>
        <span class="result-ticket">${esc(ticketId)}</span>
      </div>
      <div class="result-body">
        <div class="result-note"><span class="icon-tile sm warning">${icon('clock')}</span>
          <div><p class="bold">Verification within 24 hours</p><p class="muted">Our admin team will review your photos and AI analysis. You'll be notified once a decision is made.</p></div>
        </div>
        <div class="result-note"><span class="icon-tile sm info">${icon('mail')}</span>
          <div><p class="bold">Confirmation sent</p><p class="muted">A copy of your ticket was sent to your email.</p></div>
        </div>
        <div class="result-stats">
          <div><p>Credits</p><p class="text-primary">~${formatNumber(credits)}</p></div>
          <div><p>CO₂</p><p class="text-success">${state.ai.co2Saved.toFixed(1)}<small> kg</small></p></div>
          <div><p>Status</p><p style="color:#ea580c;font-size:.8rem;margin-top:6px">PENDING</p></div>
        </div>
        <div class="grid-2" style="gap:.5rem">
          <a href="/submissions" class="btn btn-primary">${icon('list-checks')} View Submissions</a>
          <a href="/upload" class="btn btn-soft">${icon('plus')} Upload Another</a>
        </div>
        <a href="/dashboard" class="btn btn-ghost btn-block">Back to Dashboard</a>
      </div>
    </div>`);
  showSection('result');
}

/* =====================================================================
   Start
   ===================================================================== */

function start() {
  renderPhotoCard('before');
  renderPhotoCard('after');
  renderDrafts();
  setupPhotoEvents();
  setupStep2Events();
  detectLocation();

  $('#weight').addEventListener('input', (e) => {
    state.weight = Math.max(0, parseFloat(e.target.value) || 0);
    refreshEstimate();
  });
  $('#waste-type').addEventListener('change', (e) => {
    state.wasteType = e.target.value;
    refreshEstimate();
  });
  $('#analyze-btn').addEventListener('click', analyze);
  $('#save-draft').addEventListener('click', saveDraft);
  $('#drafts-toggle').addEventListener('click', () => { $('#drafts-panel').hidden = !$('#drafts-panel').hidden; });
  $('#drafts-panel').addEventListener('click', (e) => {
    const resume = e.target.closest('[data-resume]');
    if (resume) resumeDraft(resume.dataset.resume);
    const del = e.target.closest('[data-delete-draft]');
    if (del) deleteDraft(del.dataset.deleteDraft);
  });
  refreshIcons();
}

if (initLayout('upload')) start();
