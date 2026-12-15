/**
 * auth.js — everything about the logged-in session.
 *
 * After any login, the server gives us { user, token }.
 * We store both in localStorage:
 *   token → sent as "Authorization: Bearer <token>" by api.js
 *   user  → used to show the name, credits, avatar without another request
 */
import { api } from './api.js';
import { getFirebase } from './firebase.js';

/* ---------------- Session storage ---------------- */

export const getToken = () => localStorage.getItem('token');
export const isLoggedIn = () => Boolean(getToken());

export function getUser() {
  try {
    return JSON.parse(localStorage.getItem('user')) || null;
  } catch {
    return null;
  }
}

export function saveUser(user) {
  localStorage.setItem('user', JSON.stringify(user));
  // Tell the header (and anything else listening) to redraw
  window.dispatchEvent(new CustomEvent('user:updated', { detail: user }));
}

function saveSession({ user, token }) {
  localStorage.setItem('token', token);
  saveUser(user);
}

export function clearSession() {
  localStorage.removeItem('token');
  localStorage.removeItem('user');
}

/** Same id regardless of whether the object came from login (id) or Mongo (_id). */
export const userId = (user) => String(user?._id || user?.id || '');

/* ---------------- Page guards ---------------- */

/** Use at the top of every citizen page. Sends guests to the landing page. */
export function requireAuth() {
  if (!isLoggedIn()) {
    window.location.replace('/');
    return false;
  }
  return true;
}

/** Use at the top of every admin page. */
export function requireAdmin() {
  if (!isLoggedIn() || getUser()?.role !== 'admin') {
    window.location.replace('/admin/login');
    return false;
  }
  return true;
}

/** Fetch the latest user (credits, trees, avatar) from the server. */
export async function refreshUser() {
  try {
    const res = await api.get('/auth/me');
    saveUser(res.data);
    return res.data;
  } catch {
    return getUser();
  }
}

/** Sign out everywhere, then go to `redirect` (admins go back to /admin/login). */
export async function logout(redirect = '/') {
  clearSession();
  try {
    const { auth, fb } = await getFirebase();
    await fb.signOut(auth);
  } catch {
    // Firebase not configured / not loaded — nothing else to do
  }
  window.location.href = redirect;
}

/* ---------------- Login methods ---------------- */

/**
 * Send a Firebase ID token to our server and finish the login.
 * New users are created with the given display name.
 */
async function exchangeFirebaseToken(firebaseUser, fallbackName) {
  const idToken = await firebaseUser.getIdToken();
  const res = await api.post('/auth/firebase', { token: idToken });

  if (res.isNewUser) {
    const name = fallbackName || firebaseUser.displayName || (firebaseUser.email || 'Citizen').split('@')[0];
    const created = await api.post('/auth/phone-register', { token: idToken, name });
    saveSession(created.data);
    return created;
  }

  saveSession(res.data);
  return res;
}

/** Citizen: email + password sign in (Firebase). */
export async function loginWithEmail(email, password) {
  const { auth, fb } = await getFirebase();
  const cred = await fb.signInWithEmailAndPassword(auth, email, password);
  return exchangeFirebaseToken(cred.user);
}

/** Citizen: create an account (Firebase) and register it on our server. */
export async function registerWithEmail(name, email, password) {
  const { auth, fb } = await getFirebase();
  const cred = await fb.createUserWithEmailAndPassword(auth, email, password);
  await fb.updateProfile(cred.user, { displayName: name });
  return exchangeFirebaseToken(cred.user, name);
}

/** Citizen: Google pop-up sign in. */
export async function loginWithGoogle() {
  const { auth, fb } = await getFirebase();
  const cred = await fb.signInWithPopup(auth, new fb.GoogleAuthProvider());
  return exchangeFirebaseToken(cred.user);
}

/** Admin: email + password checked by our own server (no Firebase). */
export async function adminLogin(email, password) {
  const res = await api.post('/auth/login', { email, password });
  if (res.data.user.role !== 'admin') {
    throw new Error('This account does not have admin access.');
  }
  saveSession(res.data);
  return res;
}

/** Change password (only for email/password Firebase accounts). */
/** True when the signed-in Firebase account uses email + password (not only Google). */
export async function hasPasswordLogin() {
  try {
    const { auth } = await getFirebase();
    await auth.authStateReady();
    return Boolean(auth.currentUser?.providerData.some((p) => p.providerId === 'password'));
  } catch {
    return false;
  }
}

export async function changePassword(currentPassword, newPassword) {
  const { auth, fb } = await getFirebase();
  // After a page reload Firebase restores the signed-in user asynchronously
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Please sign out and sign in again with email & password to change your password.');
  }
  const credential = fb.EmailAuthProvider.credential(user.email, currentPassword);
  await fb.reauthenticateWithCredential(user, credential);
  await fb.updatePassword(user, newPassword);
}
