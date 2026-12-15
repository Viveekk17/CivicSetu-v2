/**
 * community.js — Community Hub.
 * Shows every (non-NGO) community ranked by its members' combined impact,
 * the groups the user belongs to, and a modal to create a new group.
 *
 * API: GET /communities?ngo=false, POST /communities,
 *      PUT /communities/:id/join | /leave, DELETE /communities/:id
 */
import { api } from '../core/api.js';
import { getUser, userId } from '../core/auth.js';
import {
  $, esc, icon, setHTML, formatNumber, debounce, avatarImg, runCountUps,
  loaderHTML, errorHTML, emptyHTML, openModal, closeModal, setLoading, toast, confirmDialog,
} from '../core/ui.js';
import { initLayout } from '../components/layout.js';

const RANKS = [
  { icon: 'crown', color: '#f59e0b' },
  { icon: 'medal', color: '#94a3b8' },
  { icon: 'award', color: '#b45309' },
];

let communities = [];

/* ---------------- Helpers ---------------- */

const me = () => userId(getUser());
const isMember = (c) => (c.members || []).some((m) => String(m._id || m) === me());
const isCreator = (c) => String(c.creator?._id || c.creator) === me();

/* ---------------- Rendering ---------------- */

function renderStats() {
  const members = communities.reduce((sum, c) => sum + (c.members?.length || 0), 0);
  const trees = communities.reduce((sum, c) => sum + (c.totalTreesPlanted || 0), 0);
  $('#stat-groups').dataset.count = communities.length;
  $('#stat-members').dataset.count = members;
  $('#stat-trees').dataset.count = trees;
  runCountUps($('.hub-stats'));
}

function rankingRow(c, index) {
  const rank = RANKS[index];
  const mine = isMember(c);
  return `
    <div class="group-row ${mine ? 'mine' : ''}" style="--i:${index}">
      <span class="group-rank" ${rank ? `style="--rank:${rank.color}"` : ''}>
        ${rank ? icon(rank.icon) : `#${index + 1}`}
      </span>
      <div class="grow" style="min-width:0">
        <p class="flex items-center gap-xs">
          <strong class="truncate">${esc(c.name)}</strong>
          ${mine ? '<span class="badge badge-info">Joined</span>' : ''}
        </p>
        <p class="tiny muted truncate">${c.members.length} member${c.members.length === 1 ? '' : 's'} · by ${esc(c.creator?.name || 'Unknown')}</p>
      </div>
      <div class="group-metrics">
        <span>${formatNumber(c.totalPollutionSaved || 0)} kg</span>
        <span>${formatNumber(c.totalTreesPlanted || 0)} trees</span>
      </div>
      ${mine ? '' : `<button class="btn btn-outline btn-sm" data-join="${c._id}">Join</button>`}
    </div>`;
}

function myGroupCard(c, index) {
  const own = isCreator(c);
  return `
    <div class="group-row" style="--i:${index}; flex-direction:column; align-items:stretch; gap:.4rem">
      <div class="flex items-center justify-between gap-sm">
        <strong class="truncate">${esc(c.name)}</strong>
        ${own
          ? `<button class="btn btn-ghost btn-sm" data-delete="${c._id}" title="Delete community">${icon('trash-2')}</button>`
          : `<button class="btn btn-ghost btn-sm" data-leave="${c._id}" title="Leave community">${icon('log-out')}</button>`}
      </div>
      ${c.description ? `<p class="tiny muted">${esc(c.description)}</p>` : ''}
      <p class="tiny flex gap-md">
        <span class="text-primary">${icon('leaf')} ${formatNumber(c.totalPollutionSaved || 0)} kg</span>
        <span class="text-secondary">${icon('tree-pine')} ${formatNumber(c.totalTreesPlanted || 0)} trees</span>
        <span class="faint">${icon('users')} ${c.members.length}</span>
      </p>
      ${own ? '<span class="badge badge-purple" style="align-self:flex-start">Owner</span>' : ''}
    </div>`;
}

function render() {
  renderStats();

  setHTML($('#ranking'), communities.length
    ? communities.map(rankingRow).join('')
    : emptyHTML('users', 'No communities yet', 'Be the first to create one.'));

  const mine = communities.filter(isMember);
  setHTML($('#mine'), mine.length
    ? mine.map(myGroupCard).join('')
    : `${emptyHTML('users', "You haven't joined any communities yet.", 'Join one from the leaderboard or create your own.')}
       <button class="btn btn-soft w-full mt-md" data-create>${icon('plus')} Create a Group</button>`);
}

async function load() {
  try {
    const { data } = await api.get('/communities?ngo=false');
    communities = data;
    render();
  } catch (err) {
    setHTML($('#ranking'), errorHTML(err.message));
    setHTML($('#mine'), '');
  }
}

/* ---------------- Actions ---------------- */

async function join(id, btn) {
  setLoading(btn, true, '');
  try {
    await api.put(`/communities/${id}/join`);
    toast('You joined the community', 'success');
    await load();
  } catch (err) {
    toast(err.message, 'error');
    setLoading(btn, false);
  }
}

async function leave(id) {
  const c = communities.find((x) => x._id === id);
  const ok = await confirmDialog({ title: 'Leave community?', message: `You will no longer be part of "${c?.name}".`, confirmText: 'Leave', danger: true });
  if (!ok) return;
  try {
    await api.put(`/communities/${id}/leave`);
    toast('You left the community', 'success');
    await load();
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function remove(id) {
  const c = communities.find((x) => x._id === id);
  const ok = await confirmDialog({ title: 'Delete community?', message: `"${c?.name}" will be removed for every member. This cannot be undone.`, confirmText: 'Delete', danger: true });
  if (!ok) return;
  try {
    await api.delete(`/communities/${id}`);
    toast('Community deleted', 'success');
    await load();
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ---------------- Create modal ---------------- */

function openCreateModal() {
  let picked = [];   // users chosen as initial members
  let results = [];  // last search results

  const modal = openModal(`
    <p class="eyebrow">New Community</p>
    <h3 class="section-title" style="font-size:1.25rem">Create a community</h3>
    <form id="create-form" class="stack mt-md">
      <label class="field">
        <span class="label">Community name *</span>
        <input class="input" name="name" maxlength="60" required placeholder="e.g. Green Ward 12">
      </label>
      <label class="field">
        <span class="label">Description</span>
        <textarea class="textarea" name="description" rows="3" maxlength="300" placeholder="What is this group about?"></textarea>
      </label>
      <div class="field">
        <span class="label">Add members</span>
        <div class="picker">
          <label class="input-icon">${icon('search')}
            <input class="input" id="member-search" autocomplete="off" placeholder="Search people by name or email">
          </label>
          <div class="picker-results" id="member-results" hidden></div>
        </div>
        <div class="tag-chips mt-sm" id="member-chips"></div>
      </div>
      <div class="alert alert-error" id="create-error" hidden></div>
      <div class="modal-footer">
        <button type="button" class="btn btn-ghost" data-close>Cancel</button>
        <button type="submit" class="btn btn-primary" id="create-submit">${icon('plus')} Create</button>
      </div>
    </form>`);

  const resultsBox = $('#member-results', modal);

  const renderChips = () => setHTML($('#member-chips', modal), picked.map((u, i) => `
    <span class="tag-chip">${esc(u.name)}<button type="button" data-unpick="${i}" aria-label="Remove">${icon('x')}</button></span>`).join(''));

  const search = debounce(async (q) => {
    if (q.length < 2) { resultsBox.hidden = true; return; }
    try {
      const { data } = await api.get(`/users/search?q=${encodeURIComponent(q)}`);
      results = data.filter((u) => u._id !== me() && !picked.some((p) => p._id === u._id)).slice(0, 6);
      setHTML(resultsBox, results.map((u, i) => `
        <button type="button" class="picker-item" data-pick="${i}">${avatarImg(u, 'sm')}
          <span class="grow"><strong class="small">${esc(u.name)}</strong><br><span class="tiny faint">${esc(u.email || '')}</span></span>
        </button>`).join('') || '<p class="tiny faint" style="padding:.5rem">No users found</p>');
      resultsBox.hidden = false;
    } catch {
      resultsBox.hidden = true;
    }
  }, 300);

  $('#member-search', modal).addEventListener('input', (e) => search(e.target.value.trim()));

  modal.addEventListener('click', (e) => {
    const pick = e.target.closest('[data-pick]');
    if (pick) {
      picked.push(results[Number(pick.dataset.pick)]);
      $('#member-search', modal).value = '';
      resultsBox.hidden = true;
      renderChips();
      return;
    }
    const unpick = e.target.closest('[data-unpick]');
    if (unpick) {
      picked.splice(Number(unpick.dataset.unpick), 1);
      renderChips();
      return;
    }
    if (!e.target.closest('.picker')) resultsBox.hidden = true;
  });

  $('#create-form', modal).addEventListener('submit', async (e) => {
    e.preventDefault();
    const form = new FormData(e.target);
    const btn = $('#create-submit', modal);
    setLoading(btn, true, 'Creating…');
    try {
      await api.post('/communities', {
        name: form.get('name').trim(),
        description: form.get('description').trim(),
        members: picked.map((u) => u._id),
      });
      closeModal();
      toast('Community created', 'success');
      await load();
    } catch (err) {
      const box = $('#create-error', modal);
      box.textContent = err.message;
      box.hidden = false;
      setLoading(btn, false);
    }
  });
}

/* ---------------- Start ---------------- */

function start() {
  setHTML($('#ranking'), loaderHTML('Loading communities…'));

  $('#create-btn').addEventListener('click', openCreateModal);

  // One click handler for every button rendered inside the page
  $('#page').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-join], [data-leave], [data-delete], [data-create]');
    if (!btn) return;
    if (btn.dataset.join) join(btn.dataset.join, btn);
    else if (btn.dataset.leave) leave(btn.dataset.leave);
    else if (btn.dataset.delete) remove(btn.dataset.delete);
    else openCreateModal();
  });

  load();
}

if (initLayout('community')) start();
