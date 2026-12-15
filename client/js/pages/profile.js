/**
 * profile.js — the signed-in user's profile.
 * Avatar upload, name/phone editing, rank progress, badges earned from real
 * numbers, and password change (only for email + password accounts).
 *
 * API: GET /users/profile, GET /users/stats, PUT /users/profile, POST /users/avatar
 * Password change happens in Firebase (see auth.js → changePassword).
 */
import { api } from '../core/api.js';
import { getUser, saveUser, hasPasswordLogin, changePassword } from '../core/auth.js';
import { firebaseMessage } from '../core/firebase.js';
import { $, icon, setHTML, avatarImg, formatNumber, statCard, runCountUps, stagger, setLoading, toast } from '../core/ui.js';
import { initLayout, RANKS, rankFor } from '../components/layout.js';

const MAX_AVATAR = 5 * 1024 * 1024;

// Each badge is unlocked by a simple rule on the user's numbers
const BADGES = [
  { name: 'First Steps', icon: 'footprints', color: '#14248a', hint: 'Submit a cleanup', test: (u, s) => s.totalSubmissions >= 1 },
  { name: 'Tree Planter', icon: 'tree-pine', color: '#16a34a', hint: 'Plant 1 tree', test: (u) => (u.impact?.treesPlanted || 0) >= 1 },
  { name: 'Waste Warrior', icon: 'trash-2', color: '#2563eb', hint: 'Clean 50 kg', test: (u) => (u.impact?.pollutionSaved || 0) >= 50 },
  { name: 'Credit Collector', icon: 'coins', color: '#d97706', hint: 'Hold 1,000 credits', test: (u) => (u.credits || 0) >= 1000 },
  { name: 'Grove Guardian', icon: 'trees', color: '#059669', hint: 'Plant 10 trees', test: (u) => (u.impact?.treesPlanted || 0) >= 10 },
  { name: 'Civic Hero', icon: 'crown', color: '#998fc7', hint: 'Hold 5,000 credits', test: (u) => (u.credits || 0) >= 5000 },
];

let user = getUser() || {};
let stats = { totalSubmissions: 0 };

/* ---------------- Rendering ---------------- */

function renderIdentity() {
  setHTML($('#avatar'), avatarImg(user));
  $('#name').textContent = user.name || 'Citizen';
  $('#email').textContent = user.email || user.phoneNumber || '';
}

function renderRank() {
  const credits = user.credits || 0;
  const next = RANKS.find((r) => r.min > credits);
  const current = [...RANKS].reverse().find((r) => credits >= r.min);

  $('#rank').textContent = rankFor(credits);
  const pct = next ? ((credits - current.min) / (next.min - current.min)) * 100 : 100;
  $('#rank-next').textContent = next
    ? `${formatNumber(next.min - credits)} credits to ${next.name}`
    : 'Highest rank reached — thank you!';
  // Wait one frame so the width change is animated by the CSS transition
  requestAnimationFrame(() => { $('#rank-fill').style.width = `${pct}%`; });
}

function renderStats() {
  const box = $('#stats');
  setHTML(box, [
    statCard({ label: 'Trees planted', value: user.impact?.treesPlanted || 0, iconName: 'tree-pine', color: '#22c55e' }),
    statCard({ label: 'Waste cleaned', value: user.impact?.pollutionSaved || 0, suffix: 'kg', digits: 1, iconName: 'trash-2', color: '#14248a' }),
    statCard({ label: 'Credits', value: user.credits || 0, iconName: 'coins', color: '#f59e0b' }),
    statCard({ label: 'Submissions', value: stats.totalSubmissions, iconName: 'upload', color: '#998fc7' }),
  ].join(''));
  stagger(box);
  runCountUps(box);
}

function renderBadges() {
  setHTML($('#badges'), BADGES.map((b) => {
    const earned = b.test(user, stats);
    return `
      <div class="achievement ${earned ? '' : 'locked'}" ${earned ? `style="--ach:${b.color}"` : ''} title="${earned ? 'Unlocked' : `Locked: ${b.hint}`}">
        ${icon(earned ? b.icon : 'lock')}
        <span>${b.name}</span>
        <small>${earned ? 'Unlocked' : b.hint}</small>
      </div>`;
  }).join(''));
}

function fillForm() {
  const form = $('#profile-form');
  form.fullName.value = user.name || '';
  form.email.value = user.email || '';
  form.phoneNumber.value = user.phoneNumber || '';
}

function renderAll() {
  renderIdentity();
  renderRank();
  renderStats();
  renderBadges();
  fillForm();
}

/* ---------------- Edit profile ---------------- */

function setEditing(on) {
  const form = $('#profile-form');
  form.fullName.disabled = !on;
  form.phoneNumber.disabled = !on;
  $('#profile-actions').hidden = !on;
  $('#edit-btn').hidden = on;
  if (on) form.fullName.focus();
  else fillForm();
}

async function saveProfile(e) {
  e.preventDefault();
  const form = e.target;
  const name = form.fullName.value.trim();
  const phoneNumber = form.phoneNumber.value.trim();
  if (!name) return toast('Name cannot be empty', 'error');
  if (phoneNumber && !/^\+?[0-9 ]{7,15}$/.test(phoneNumber)) return toast('Please enter a valid phone number', 'error');

  const btn = $('#save-btn');
  setLoading(btn, true, 'Saving…');
  try {
    const { data } = await api.put('/users/profile', { name, phoneNumber });
    user = data;
    saveUser(user); // updates the header too
    setEditing(false);
    renderIdentity();
    toast('Profile updated successfully', 'success');
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    setLoading(btn, false);
  }
}

/* ---------------- Avatar ---------------- */

async function uploadAvatar(file) {
  if (!file.type.startsWith('image/')) return toast('Please select an image file', 'error');
  if (file.size > MAX_AVATAR) return toast('Image must be smaller than 5 MB', 'error');

  const box = $('#avatar-box');
  box.classList.add('loading');
  try {
    const body = new FormData();
    body.append('avatar', file);
    const { data } = await api.post('/users/avatar', body);
    user = data;
    saveUser(user);
    renderIdentity();
    toast('Profile picture updated', 'success');
  } catch (err) {
    toast(err.message || 'Failed to upload picture', 'error');
  } finally {
    box.classList.remove('loading');
    $('#avatar-input').value = '';
  }
}

/* ---------------- Password ---------------- */

async function setupPassword() {
  if (await hasPasswordLogin()) {
    $('#password-form').hidden = false;
    return;
  }
  const note = $('#password-note');
  note.textContent = 'You signed in with Google or phone, so there is no CivicSetu password to change. Manage your security from that account.';
  note.hidden = false;
}

async function savePassword(e) {
  e.preventDefault();
  const form = e.target;
  const current = form.current.value;
  const next = form.next.value;
  if (next.length < 6) return toast('Password must be at least 6 characters', 'error');
  if (next !== form.confirm.value) return toast('Passwords do not match', 'error');
  if (next === current) return toast('New password must be different', 'error');

  const btn = $('#password-btn');
  setLoading(btn, true, 'Updating…');
  try {
    await changePassword(current, next);
    form.reset();
    toast('Password updated successfully', 'success');
  } catch (err) {
    toast(err.code ? firebaseMessage(err) : err.message, 'error');
  } finally {
    setLoading(btn, false);
  }
}

/* ---------------- Start ---------------- */

async function start() {
  // Show the cached user straight away; numbers follow from the server
  renderIdentity();
  renderRank();
  fillForm();

  $('#avatar-btn').addEventListener('click', () => $('#avatar-input').click());
  $('#avatar-input').addEventListener('change', (e) => e.target.files[0] && uploadAvatar(e.target.files[0]));
  $('#edit-btn').addEventListener('click', () => setEditing(true));
  $('#cancel-btn').addEventListener('click', () => setEditing(false));
  $('#profile-form').addEventListener('submit', saveProfile);
  $('#password-form').addEventListener('submit', savePassword);
  setupPassword();

  // Then refresh with the latest numbers from the server
  try {
    const [profile, userStats] = await Promise.all([api.get('/users/profile'), api.get('/users/stats')]);
    user = profile.data;
    stats = userStats.data;
    saveUser(user);
  } catch (err) {
    toast(err.message, 'error');
  }
  renderAll();
}

if (initLayout('profile')) start();
