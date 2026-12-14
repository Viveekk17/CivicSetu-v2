/**
 * api.js — one small wrapper around fetch() for talking to our Express API.
 *
 *   const res = await api.get('/analytics/dashboard');
 *   const res = await api.post('/posts', { description: 'Hi' });
 *   const res = await api.post('/submissions', formData);   // file upload
 *
 * Every call returns the JSON body ({ success, data, ... }).
 * If the server answers with an error status, the promise rejects with an
 * Error whose .message is the server's message.
 */

const API_BASE = '/api';

// Pages where a 401 is expected (e.g. wrong password) and must not redirect
const AUTH_PAGES = ['/', '/index.html', '/admin/login', '/admin/login.html'];

/** Read the saved login token. */
const getToken = () => localStorage.getItem('token');

/** Clear the session and send the user back to the right login page. */
function handleUnauthorized() {
  const path = window.location.pathname;
  if (AUTH_PAGES.includes(path)) return;

  localStorage.removeItem('token');
  localStorage.removeItem('user');
  window.location.href = path.startsWith('/admin') ? '/admin/login' : '/';
}

/**
 * Send a request.
 * @param {string} method  GET | POST | PUT | PATCH | DELETE
 * @param {string} path    e.g. '/auth/me'
 * @param {object|FormData} [body]
 */
async function request(method, path, body) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;

  const options = { method, headers };

  if (body instanceof FormData) {
    // Let the browser set the multipart boundary itself
    options.body = body;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(API_BASE + path, options);
  } catch {
    throw new Error('Cannot reach the server. Please check your connection.');
  }

  // Some error pages are not JSON — fall back to an empty object
  const data = await response.json().catch(() => ({}));

  if (!response.ok) {
    if (response.status === 401) handleUnauthorized();
    const error = new Error(data.message || `Request failed (${response.status})`);
    error.status = response.status;
    error.data = data;
    throw error;
  }

  return data;
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body),
  put: (path, body) => request('PUT', path, body),
  patch: (path, body) => request('PATCH', path, body),
  delete: (path) => request('DELETE', path),
};

/** Build a query string from an object, skipping empty values. */
export function toQuery(params = {}) {
  const query = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== '') query.set(key, value);
  });
  const text = query.toString();
  return text ? `?${text}` : '';
}
