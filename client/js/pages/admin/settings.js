/**
 * admin/settings.js — admin account + which outside services are configured.
 *
 * API: GET /admin/system, PUT /auth/password
 */
import { api } from '../../core/api.js';
import { getUser } from '../../core/auth.js';
import { $, esc, icon, setHTML, formatDate, avatarImg, setLoading, toast, loaderHTML, errorHTML } from '../../core/ui.js';
import { initAdminLayout } from '../../components/adminLayout.js';

/** 3725 seconds → "1 h 2 min" */
function uptime(seconds) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h ? `${h} h ${m} min` : `${m} min`;
}

async function loadStatus() {
  const btn = $('#recheck');
  btn.disabled = true;
  setHTML($('#services'), loaderHTML('Checking services…'));
  try {
    const { data } = await api.get('/admin/system');
    const ready = data.services.filter((s) => s.ok).length;
    setHTML($('#services'), `
      <p class="small" style="font-weight:600">${ready} of ${data.services.length} services ready</p>
      ${data.services.map((s) => `
        <div class="service-row">
          <span class="service-dot ${s.ok ? 'ok' : ''}" aria-hidden="true"></span>
          <div class="grow" style="min-width:0">
            <p class="small" style="font-weight:600">${esc(s.name)}</p>
            <p class="tiny faint">${esc(s.use)}</p>
          </div>
          <span class="badge ${s.ok ? 'badge-success' : 'badge-neutral'}">${s.ok ? 'Ready' : 'Not set up'}</span>
        </div>`).join('')}`);
    $('#server-info').textContent = `Node ${data.server.node} · ${data.server.environment} · up for ${uptime(data.server.uptimeSeconds)}`;
  } catch (err) {
    setHTML($('#services'), errorHTML(err.message));
  } finally {
    btn.disabled = false;
  }
}

function renderAccount() {
  const user = getUser() || {};
  setHTML($('#account'), `
    ${avatarImg(user, 'avatar-lg')}
    <div style="min-width:0">
      <p style="font-weight:700">${esc(user.name || 'Admin')}</p>
      <p class="small faint truncate">${esc(user.email || '')}</p>
      <p class="tiny faint">${icon('shield-check')} Administrator${user.createdAt ? ` · since ${formatDate(user.createdAt)}` : ''}</p>
    </div>`);
}

function setupPasswordForm() {
  const form = $('#password-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const currentPassword = form.currentPassword.value;
    const newPassword = form.newPassword.value;

    if (!currentPassword || !newPassword) return toast('Fill in both passwords', 'error');
    if (newPassword.length < 8) return toast('New password must be at least 8 characters', 'error');
    if (newPassword !== form.confirmPassword.value) return toast('The new passwords do not match', 'error');
    if (newPassword === currentPassword) return toast('Choose a password different from the current one', 'error');

    const btn = $('#password-btn');
    setLoading(btn, true, 'Updating…');
    try {
      await api.put('/auth/password', { currentPassword, newPassword });
      toast('Password updated. Use it next time you log in.', 'success');
      form.reset();
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setLoading(btn, false);
    }
  });
}

function start() {
  renderAccount();
  setupPasswordForm();
  $('#recheck').addEventListener('click', loadStatus);
  loadStatus();
}

if (initAdminLayout('settings')) start();
