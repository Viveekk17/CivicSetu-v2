/**
 * admin/login.js — email + password sign-in for administrators.
 * The server checks the password (POST /auth/login); adminLogin() then
 * refuses any account whose role is not "admin".
 */
import { adminLogin, isLoggedIn, getUser } from '../../core/auth.js';
import { $, refreshIcons, setLoading } from '../../core/ui.js';

// Already signed in as admin → straight to the dashboard
if (isLoggedIn() && getUser()?.role === 'admin') window.location.replace('/admin/dashboard');

refreshIcons();

$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const error = $('#error');
  error.hidden = true;

  const btn = $('#submit');
  setLoading(btn, true, 'Signing in…');
  try {
    await adminLogin($('#email').value.trim(), $('#password').value);
    window.location.href = '/admin/dashboard';
  } catch (err) {
    error.textContent = err.message || 'Invalid credentials';
    error.hidden = false;
    setLoading(btn, false);
  }
});
