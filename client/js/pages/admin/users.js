/**
 * admin/users.js — every citizen account.
 * Click a row to open the user: Overview (numbers + cleanups), Credits
 * (add or deduct with a reason) and Manage (email the user, delete the account).
 *
 * API: GET /admin/users, GET /admin/users/:id, PUT /admin/users/:id/credits,
 *      POST /admin/users/:id/notify, DELETE /admin/users/:id
 */
import { api } from '../../core/api.js';
import {
  $, $$, esc, icon, setHTML, debounce, formatDate, formatNumber, imageUrl, avatarImg, statusBadge,
  runCountUps, openModal, closeModal, confirmDialog, setLoading, toast, loaderHTML, errorHTML, emptyHTML,
} from '../../core/ui.js';
import { initAdminLayout } from '../../components/adminLayout.js';
import { rankFor } from '../../components/layout.js';

let users = [];
const view = { q: '', sort: 'new' };

const kg = (u) => u.impact?.pollutionSaved || 0;

/* ---------------- KPIs ---------------- */

const kpi = ({ label, value, iconName, color, note, digits = 0 }) => `
  <div class="card kpi" style="--kpi:${color}">
    <p class="label">${label}${icon(iconName)}</p>
    <p class="value" data-count="${value}" data-digits="${digits}">0</p>
    <p class="note">${note}</p>
  </div>`;

function renderKpis() {
  const monthAgo = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const newUsers = users.filter((u) => new Date(u.createdAt) > monthAgo).length;
  const credits = users.reduce((sum, u) => sum + (u.credits || 0), 0);
  const waste = users.reduce((sum, u) => sum + kg(u), 0);
  const active = users.filter((u) => kg(u) > 0).length;

  setHTML($('#kpis'), [
    kpi({ label: 'Citizens', value: users.length, iconName: 'users', color: '#2563eb', note: `${newUsers} joined in the last 30 days` }),
    kpi({ label: 'Active cleaners', value: active, iconName: 'recycle', color: '#059669', note: 'Have at least one verified cleanup' }),
    kpi({ label: 'Credits held', value: credits, iconName: 'coins', color: '#d97706', note: 'Total balance across all users' }),
    kpi({ label: 'Waste cleaned (kg)', value: waste, digits: 1, iconName: 'trash-2', color: '#7c3aed', note: 'From verified cleanups' }),
  ].join(''));
  runCountUps($('#kpis'));
}

/* ---------------- Table ---------------- */

const SORTS = {
  new: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
  credits: (a, b) => (b.credits || 0) - (a.credits || 0),
  impact: (a, b) => kg(b) - kg(a),
  name: (a, b) => (a.name || '').localeCompare(b.name || ''),
};

function visible() {
  const q = view.q.toLowerCase();
  const list = q
    ? users.filter((u) => [u.name, u.email, u.phone].some((v) => String(v || '').toLowerCase().includes(q)))
    : [...users];
  return list.sort(SORTS[view.sort]);
}

function renderRows() {
  const list = visible();
  $('#shown').textContent = `Showing ${list.length} of ${users.length}`;
  if (!list.length) {
    setHTML($('#rows'), `<tr><td colspan="7">${emptyHTML('user-x', 'No users found', view.q ? 'Try another name or email.' : 'Nobody has signed up yet.')}</td></tr>`);
    return;
  }
  setHTML($('#rows'), list.map((u) => `
    <tr data-id="${u._id}">
      <td><div class="cell-user">${avatarImg(u)}<div style="min-width:0"><p class="small truncate" style="font-weight:600">${esc(u.name || 'Unnamed')}</p><p class="tiny faint truncate">${esc(u.email || '')}</p></div></div></td>
      <td><span class="badge badge-purple">${rankFor(u.credits || 0)}</span></td>
      <td class="text-right" style="font-weight:700">${formatNumber(u.credits || 0)}</td>
      <td class="text-right small">${formatNumber(kg(u), 1)} kg</td>
      <td class="text-right small">${formatNumber(u.impact?.treesPlanted || 0)}</td>
      <td class="small">${formatDate(u.createdAt)}</td>
      <td class="text-right"><button class="btn btn-ghost btn-sm">${icon('eye')} View</button></td>
    </tr>`).join(''));
}

async function load() {
  setHTML($('#rows'), `<tr><td colspan="7">${loaderHTML('Loading users…')}</td></tr>`);
  try {
    const { data } = await api.get('/admin/users');
    users = data;
    renderKpis();
    renderRows();
  } catch (err) {
    setHTML($('#rows'), `<tr><td colspan="7">${errorHTML(err.message)}</td></tr>`);
  }
}

/* ---------------- User modal ---------------- */

const mini = (label, value, color) => `
  <div class="card kpi mini" style="--kpi:${color}"><p class="label">${label}</p><p class="value">${value}</p></div>`;

function overviewTab({ user, submissions }) {
  const verified = submissions.filter((s) => s.status === 'verified').length;
  return `
    <div class="a-kpis" style="grid-template-columns:repeat(auto-fit,minmax(130px,1fr))">
      ${mini('Credits', formatNumber(user.credits || 0), '#2563eb')}
      ${mini('Trees planted', formatNumber(user.impact?.treesPlanted || 0), '#059669')}
      ${mini('Waste cleaned', `${formatNumber(kg(user), 1)} kg`, '#0d9488')}
      ${mini('Cleanups', `${verified} / ${submissions.length}`, '#7c3aed')}
    </div>
    <h4 class="card-title mt-lg">Cleanups (${submissions.length})</h4>
    <div class="user-subs mt-sm">
      ${submissions.length ? submissions.map((s) => `
        <a class="user-sub" href="/admin/submissions" title="Open Cleanups">
          ${s.photos?.[0] ? `<img class="thumb" src="${esc(imageUrl(s.photos[0]))}" alt="">` : `<span class="thumb" style="display:grid;place-items:center">${icon('image-off')}</span>`}
          <div class="grow" style="min-width:0">
            <p class="small truncate" style="font-weight:600">${esc(s.location?.name || 'Unknown location')}</p>
            <p class="tiny faint"><span class="mono">${esc(s.ticketId || '')}</span> · ${formatDate(s.createdAt)} · ${s.weightKg || 0} kg</p>
          </div>
          <div class="text-right">
            ${statusBadge(s.status)}
            <p class="tiny ${s.status === 'verified' ? 'credit-plus' : 'faint'}">${s.status === 'verified' ? `+${formatNumber(s.creditsAwarded || 0)}` : '—'}</p>
          </div>
        </a>`).join('') : emptyHTML('recycle', 'No cleanups yet', '')}
    </div>`;
}

function creditsTab({ user }) {
  return `
    <form id="credits-form" class="mt-sm">
      <div class="tabs" id="credit-action" role="radiogroup" aria-label="Add or deduct">
        <button type="button" class="tab active" data-action="add">${icon('plus')} Add credits</button>
        <button type="button" class="tab" data-action="deduct">${icon('minus')} Deduct credits</button>
      </div>
      <div class="field mt-md">
        <label class="label" for="credit-amount">Amount</label>
        <input class="input" id="credit-amount" name="amount" type="number" min="1" max="100000" step="1" required placeholder="e.g. 50">
        <span class="hint" id="credit-preview">Current balance: ${formatNumber(user.credits || 0)} credits</span>
      </div>
      <div class="field mt-md">
        <label class="label" for="credit-reason">Reason</label>
        <input class="input" id="credit-reason" name="reason" required minlength="3" maxlength="120" placeholder="Shown in the user's transaction history">
      </div>
      <button class="btn btn-primary w-full mt-md" id="credit-submit">${icon('check')} Add credits</button>
    </form>`;
}

function manageTab({ user }) {
  return `
    <form id="notify-form" class="manage-box mt-sm">
      <h4 class="card-title">${icon('mail')} Email this user</h4>
      <p class="tiny faint">Sent to ${esc(user.email || 'no email on file')} from the CivicSetu mail account.</p>
      <textarea class="textarea mt-sm" name="message" rows="4" minlength="5" maxlength="2000" required placeholder="Write your message…"></textarea>
      <button class="btn btn-primary mt-sm" id="notify-submit">${icon('send')} Send email</button>
    </form>
    <div class="manage-box danger mt-md">
      <h4 class="card-title">${icon('triangle-alert')} Danger zone</h4>
      <p class="small mt-sm">Deleting this account also removes their cleanups, transactions, reports, posts, comments, likes and tree requests. It cannot be undone.</p>
      <button class="btn btn-danger mt-sm" id="delete-user">${icon('trash-2')} Delete user permanently</button>
    </div>`;
}

const TABS = { overview: overviewTab, credits: creditsTab, manage: manageTab };

async function openUser(id, tab = 'overview') {
  const modal = openModal(loaderHTML('Loading user…'), { size: 'lg' });
  let details;
  try {
    ({ data: details } = await api.get(`/admin/users/${id}`));
  } catch (err) {
    setHTML(modal.querySelector('.modal-body'), errorHTML(err.message));
    return;
  }
  const { user } = details;
  const body = modal.querySelector('.modal-body');

  setHTML(body, `
    <div class="flex gap-md" style="align-items:center">
      ${avatarImg(user, 'avatar-lg')}
      <div style="min-width:0">
        <h3 class="section-title truncate" style="font-size:1.2rem">${esc(user.name || 'Unnamed')}</h3>
        <p class="tiny faint truncate">${esc(user.email || '')}${user.phone ? ` · ${esc(user.phone)}` : ''}</p>
        <p class="tiny faint">Joined ${formatDate(user.createdAt)} · <span class="badge badge-purple">${rankFor(user.credits || 0)}</span></p>
      </div>
    </div>
    <div class="tabs mt-md" id="user-tabs">
      <button class="tab" data-tab="overview">${icon('layout-dashboard')} Overview</button>
      <button class="tab" data-tab="credits">${icon('coins')} Credits</button>
      <button class="tab" data-tab="manage">${icon('settings')} Manage</button>
    </div>
    <div id="tab-body" class="mt-md"></div>`);

  const showTab = (name) => {
    $$('#user-tabs .tab', body).forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
    setHTML($('#tab-body', body), TABS[name](details));
    if (name === 'credits') wireCredits(body, user);
    if (name === 'manage') wireManage(body, user);
  };
  $('#user-tabs', body).addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) showTab(t.dataset.tab);
  });
  showTab(tab);
}

function wireCredits(body, user) {
  let action = 'add';
  const form = $('#credits-form', body);
  const submit = $('#credit-submit', body);
  const preview = $('#credit-preview', body);

  // Show what the balance will become while the admin types
  const updatePreview = () => {
    const amount = parseInt(form.amount.value, 10) || 0;
    const after = (user.credits || 0) + (action === 'add' ? amount : -amount);
    preview.textContent = amount
      ? `Balance: ${formatNumber(user.credits || 0)} → ${formatNumber(after)} credits`
      : `Current balance: ${formatNumber(user.credits || 0)} credits`;
    preview.classList.toggle('text-danger', after < 0);
  };

  $('#credit-action', body).addEventListener('click', (e) => {
    const t = e.target.closest('[data-action]');
    if (!t) return;
    action = t.dataset.action;
    $$('#credit-action .tab', body).forEach((x) => x.classList.toggle('active', x === t));
    setHTML(submit, `${icon('check')} ${action === 'add' ? 'Add' : 'Deduct'} credits`);
    updatePreview();
  });
  form.amount.addEventListener('input', updatePreview);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const amount = parseInt(form.amount.value, 10);
    if (action === 'deduct' && amount > (user.credits || 0)) {
      toast(`This user only has ${formatNumber(user.credits || 0)} credits`, 'error');
      return;
    }
    setLoading(submit, true);
    try {
      await api.put(`/admin/users/${user._id}/credits`, { amount, action, reason: form.reason.value.trim() });
      toast(`${formatNumber(amount)} credits ${action === 'add' ? 'added to' : 'deducted from'} ${user.name}`, 'success');
      await load();
      openUser(user._id, 'overview');
    } catch (err) {
      toast(err.message, 'error');
      setLoading(submit, false);
    }
  });
}

function wireManage(body, user) {
  const form = $('#notify-form', body);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#notify-submit', body);
    setLoading(btn, true, 'Sending…');
    try {
      const res = await api.post(`/admin/users/${user._id}/notify`, { message: form.message.value.trim() });
      toast(res.message, 'success');
      form.reset();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(btn, false);
    }
  });

  $('#delete-user', body).addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: `Delete ${user.name}?`,
      message: 'Their account and all their cleanups, transactions, reports, posts and tree requests will be removed. This cannot be undone.',
      confirmText: 'Delete user',
      danger: true,
    });
    if (!ok) { openUser(user._id, 'manage'); return; } // the confirm replaced the user modal, so bring it back
    try {
      const res = await api.delete(`/admin/users/${user._id}`);
      toast(`${user.name} deleted (${res.data.submissionsDeleted} cleanups, ${res.data.transactionsDeleted} transactions)`, 'success');
      closeModal();
      load();
    } catch (err) {
      toast(err.message, 'error');
    }
  });
}

/* ---------------- Start ---------------- */

function start() {
  $('#search').addEventListener('input', debounce((e) => { view.q = e.target.value.trim(); renderRows(); }, 200));
  $('#sort').addEventListener('change', (e) => { view.sort = e.target.value; renderRows(); });
  $('#rows').addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-id]');
    if (row) openUser(row.dataset.id);
  });
  load();
}

if (initAdminLayout('users')) start();
