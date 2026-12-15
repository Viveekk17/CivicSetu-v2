/**
 * ngos.js — NGO Dashboard.
 * NGOs are communities that an admin has marked as verified (isNGO = true),
 * so joining and leaving reuse the community endpoints.
 * Members of an NGO can tag it on large (NGO-mode) cleanups in Upload.
 *
 * API: GET /communities?ngo=true, PUT /communities/:id/join | /leave
 */
import { api } from '../core/api.js';
import { getUser, userId } from '../core/auth.js';
import {
  $, esc, icon, setHTML, formatNumber, formatDate,
  loaderHTML, errorHTML, emptyHTML, openModal, closeModal, setLoading, toast, confirmDialog,
} from '../core/ui.js';
import { initLayout } from '../components/layout.js';

let ngos = [];

const me = () => userId(getUser());
const isMember = (ngo) => (ngo.members || []).some((m) => String(m._id || m) === me());
const isCreator = (ngo) => String(ngo.creator?._id || ngo.creator) === me();

/* ---------------- Rendering ---------------- */

function ngoCard(ngo, index) {
  const joined = isMember(ngo);
  let action;
  if (!joined) action = `<button class="btn btn-primary w-full" data-join="${ngo._id}">${icon('user-plus')} Join NGO</button>`;
  else if (isCreator(ngo)) action = `<p class="tiny faint text-center">You manage this NGO</p>`;
  else action = `<button class="btn btn-ghost w-full" data-leave="${ngo._id}">${icon('user-minus')} Leave</button>`;

  return `
    <article class="card ngo-card hover-lift ${joined ? 'joined' : ''}" style="--i:${index}">
      <div class="flex items-center gap-sm">
        <span class="icon-tile">${icon('hand-heart')}</span>
        <div class="grow" style="min-width:0">
          <h3 class="card-title truncate">${esc(ngo.name)}</h3>
          <p class="tiny faint">Since ${formatDate(ngo.createdAt)}</p>
        </div>
        ${joined ? `<span class="badge badge-success">${icon('check')} Joined</span>` : ''}
      </div>
      <p class="desc">${esc(ngo.description || 'A verified partner NGO working on civic and environmental causes.')}</p>
      <div class="ngo-stats">
        <div><strong>${formatNumber(ngo.members.length)}</strong><span>Members</span></div>
        <div><strong>${formatNumber(ngo.totalPollutionSaved || 0)}</strong><span>kg cleaned</span></div>
        <div><strong>${formatNumber(ngo.totalTreesPlanted || 0)}</strong><span>Trees</span></div>
      </div>
      ${action}
    </article>`;
}

function render() {
  const mine = ngos.filter(isMember);
  const others = ngos.filter((n) => !isMember(n));

  $('#my-section').hidden = mine.length === 0;
  setHTML($('#my-ngos'), mine.map(ngoCard).join(''));

  let available;
  if (!ngos.length) available = emptyHTML('hand-heart', 'No NGOs registered yet', 'Verified NGOs will appear here once an admin approves them.');
  else if (!others.length) available = emptyHTML('party-popper', 'Great job!', 'You have joined all available NGOs on our platform.');
  else available = others.map(ngoCard).join('');
  setHTML($('#available'), available);
}

async function load() {
  try {
    const { data } = await api.get('/communities?ngo=true');
    ngos = data;
    render();
  } catch (err) {
    setHTML($('#available'), errorHTML(err.message));
  }
}

/* ---------------- Actions ---------------- */

function confirmJoin(id) {
  const ngo = ngos.find((n) => n._id === id);
  if (!ngo) return;

  const modal = openModal(`
    <h3 class="section-title" style="font-size:1.15rem">Join ${esc(ngo.name)}?</h3>
    <p class="muted small mt-sm">
      You will become a member and can tag this NGO on large cleanup drives
      (over 50 kg) when you upload them.
    </p>
    <div class="modal-footer">
      <button class="btn btn-ghost" data-close>Cancel</button>
      <button class="btn btn-primary" id="confirm-join">Confirm Join</button>
    </div>`);

  $('#confirm-join', modal).addEventListener('click', async (e) => {
    setLoading(e.currentTarget, true, 'Joining…');
    try {
      await api.put(`/communities/${id}/join`);
      closeModal();
      toast(`Welcome to ${ngo.name}!`, 'success');
      await load();
    } catch (err) {
      closeModal();
      toast(err.message, 'error');
    }
  });
}

async function leave(id) {
  const ngo = ngos.find((n) => n._id === id);
  const ok = await confirmDialog({ title: 'Leave NGO?', message: `You will no longer be a member of "${ngo?.name}".`, confirmText: 'Leave', danger: true });
  if (!ok) return;
  try {
    await api.put(`/communities/${id}/leave`);
    toast('You left the NGO', 'success');
    await load();
  } catch (err) {
    toast(err.message, 'error');
  }
}

/* ---------------- Start ---------------- */

function start() {
  setHTML($('#available'), loaderHTML('Loading NGOs…'));

  $('#page').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-join], [data-leave]');
    if (!btn) return;
    if (btn.dataset.join) confirmJoin(btn.dataset.join);
    else leave(btn.dataset.leave);
  });

  load();
}

if (initLayout('ngos')) start();
