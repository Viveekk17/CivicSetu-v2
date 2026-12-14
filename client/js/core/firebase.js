/**
 * firebase.js — loads Firebase Authentication straight from Google's CDN.
 *
 * The Firebase web config comes from our own server (GET /api/config),
 * so all keys live in one place: server/.env.
 *
 * Firebase is only loaded when it is actually needed (login / sign-up),
 * using dynamic import(), so other pages stay fast.
 */
import { api } from './api.js';

const FIREBASE_VERSION = '12.8.0';
const CDN = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;

let cached = null; // { auth, fb } after the first load

/** Load Firebase once and return { auth, fb } where fb holds the auth functions. */
export async function getFirebase() {
  if (cached) return cached;

  const { data } = await api.get('/config');
  if (!data.firebase?.apiKey) {
    throw new Error('Firebase is not configured. Add the FIREBASE_* values to server/.env.');
  }

  const { initializeApp } = await import(`${CDN}/firebase-app.js`);
  const fb = await import(`${CDN}/firebase-auth.js`);

  const app = initializeApp(data.firebase);
  const auth = fb.getAuth(app);

  cached = { auth, fb };
  return cached;
}

/** Turn Firebase error codes into friendly sentences. */
export function firebaseMessage(error) {
  const messages = {
    'auth/invalid-credential': 'Invalid email or password.',
    'auth/wrong-password': 'Invalid email or password.',
    'auth/user-not-found': 'No account found with this email.',
    'auth/email-already-in-use': 'An account with this email already exists. Try signing in.',
    'auth/weak-password': 'Password should be at least 6 characters.',
    'auth/invalid-email': 'Please enter a valid email address.',
    'auth/popup-closed-by-user': 'Google sign-in was cancelled.',
    'auth/too-many-requests': 'Too many attempts. Please wait a moment and try again.',
    'auth/network-request-failed': 'Network error. Check your internet connection.',
  };
  return messages[error?.code] || error?.message || 'Something went wrong. Please try again.';
}
