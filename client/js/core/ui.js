/**
 * ui.js — small helpers shared by every page.
 *
 *  DOM:         $, $$, setHTML, icon, refreshIcons
 *  Safety:      esc (escape text before putting it in HTML)
 *  Feedback:    toast, notify, setLoading, confirmDialog
 *  Modals:      openModal, closeModal
 *  Formatting:  formatNumber, formatDate, timeAgo
 *  Animation:   countUp, initReveal
 *  Images:      avatarUrl, imageUrl
 */

/* ---------------- DOM ---------------- */

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

/**
 * Escape text so user content (names, comments…) can never inject HTML.
 * ALWAYS wrap API data with esc() inside template strings.
 */
export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** <i data-lucide="..."> placeholder that Lucide turns into an SVG icon. */
export const icon = (name, className = '') => `<i data-lucide="${name}" class="${className}"></i>`;

/** Convert every <i data-lucide> on the page into an SVG. */
export function refreshIcons() {
  if (window.lucide) window.lucide.createIcons();
}

/** Replace an element's content and draw its icons. */
export function setHTML(element, html) {
  if (!element) return;
  element.innerHTML = html;
  refreshIcons();
}

/* ---------------- Formatting ---------------- */

export const formatNumber = (n, digits = 0) =>
  Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: digits });

export const formatDate = (date, withTime = false) => {
  if (!date) return '—';
  const options = { day: 'numeric', month: 'short', year: 'numeric' };
  if (withTime) Object.assign(options, { hour: '2-digit', minute: '2-digit' });
  return new Date(date).toLocaleDateString('en-IN', options);
};

export function timeAgo(date) {
  const seconds = Math.floor((Date.now() - new Date(date)) / 1000);
  if (seconds < 60) return 'Just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;
  return formatDate(date);
}

export const titleCase = (text = '') =>
  String(text).replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

export function debounce(fn, wait = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

/* ---------------- Images ---------------- */

/** Photos are either full Cloudinary URLs or "/uploads/…" paths on our server. */
export const imageUrl = (path) => (!path ? '' : path);

const DICEBEAR = 'https://api.dicebear.com/9.x/personas/svg';

/** A user's photo, or a friendly generated avatar based on their id/name. */
export function avatarUrl(user) {
  const pic = user?.profilePicture;
  if (pic && !pic.includes('default-avatar')) {
    // Ask Google for a sharper version of profile pictures
    return pic.includes('googleusercontent.com') ? pic.replace(/=s\d+(-c)?$/i, '=s256-c') : pic;
  }
  const seed = user?._id || user?.id || user?.email || user?.name || 'guest';
  return `${DICEBEAR}?seed=${encodeURIComponent(seed)}&backgroundType=gradientLinear&backgroundColor=ebe3ff,d4c2fc,f9f5ff`;
}

/** <img> for an avatar that falls back to the generated one if the photo fails. */
export function avatarImg(user, className = '') {
  const fallback = `${DICEBEAR}?seed=${encodeURIComponent(user?._id || user?.id || user?.name || 'guest')}`;
  return `<img class="avatar ${className}" src="${esc(avatarUrl(user))}" alt="${esc(user?.name || 'User')}"
    referrerpolicy="no-referrer" data-fallback="${esc(fallback)}">`;
}

// One listener for the whole page: if an image with data-fallback fails to
// load, swap in the fallback once. ("error" doesn't bubble, so we capture.)
document.addEventListener('error', (e) => {
  const img = e.target;
  if (img.tagName === 'IMG' && img.dataset.fallback && img.src !== img.dataset.fallback) {
    img.src = img.dataset.fallback;
  }
}, true);

/* ---------------- Toasts & notifications ---------------- */

function toastStack() {
  let stack = $('.toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.className = 'toast-stack';
    document.body.appendChild(stack);
  }
  return stack;
}

const TOAST_ICONS = { success: 'circle-check', error: 'circle-alert', info: 'info' };

/** Small pop-up in the top-right corner that disappears on its own. */
export function toast(message, type = 'info', title = '') {
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.setAttribute('role', 'status');
  el.innerHTML = `
    ${icon(TOAST_ICONS[type] || 'info')}
    <div>
      ${title ? `<div class="toast-title">${esc(title)}</div>` : ''}
      <div>${esc(message)}</div>
    </div>
    <button class="toast-close" aria-label="Close">${icon('x')}</button>`;
  toastStack().appendChild(el);
  refreshIcons();

  const remove = () => {
    el.classList.add('leaving');           // CSS fades it out…
    setTimeout(() => el.remove(), 300);    // …then we delete it
  };
  el.querySelector('.toast-close').addEventListener('click', remove);
  setTimeout(remove, 5000);
}

/**
 * Show a toast AND save it in the bell-icon notification list (header).
 * Use for things worth remembering: credits earned, redemptions, tickets.
 */
export function notify({ type = 'info', title, message }) {
  toast(message, type, title);
  const list = JSON.parse(localStorage.getItem('notifications') || '[]');
  list.unshift({ id: Date.now(), type, title, message, timestamp: new Date().toISOString(), read: false });
  localStorage.setItem('notifications', JSON.stringify(list.slice(0, 20)));
  window.dispatchEvent(new Event('notifications:changed'));
}

/* ---------------- Buttons ---------------- */

/** Show a spinner in a button while an async action runs. */
export function setLoading(button, loading, loadingText = '') {
  if (!button) return;
  if (loading) {
    button.dataset.original = button.innerHTML;
    button.disabled = true;
    button.innerHTML = `<span class="spinner"></span>${loadingText ? ` ${esc(loadingText)}` : ''}`;
  } else {
    button.disabled = false;
    if (button.dataset.original) button.innerHTML = button.dataset.original;
    refreshIcons();
  }
}

/* ---------------- Modals ---------------- */

/**
 * Open a modal with the given inner HTML. Returns the modal element.
 * Closes on the × button, on a backdrop click, or on the Escape key.
 */
export function openModal(innerHtml, { size = '', onClose } = {}) {
  closeModal();
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal ${size}" role="dialog" aria-modal="true">
      <div class="modal-accent"></div>
      <button class="modal-close" data-close aria-label="Close">${icon('x')}</button>
      <div class="modal-body">${innerHtml}</div>
    </div>`;
  document.body.appendChild(backdrop);
  document.body.style.overflow = 'hidden';
  refreshIcons();

  backdrop._onClose = onClose;
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target.closest('[data-close]')) closeModal();
  });
  return backdrop.querySelector('.modal');
}

export function closeModal() {
  const backdrop = $('.modal-backdrop');
  if (!backdrop) return;
  backdrop.remove();
  document.body.style.overflow = '';
  if (backdrop._onClose) backdrop._onClose();
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

/** Promise-based "Are you sure?" dialog. Resolves true/false. */
export function confirmDialog({ title = 'Are you sure?', message = '', confirmText = 'Confirm', danger = false } = {}) {
  return new Promise((resolve) => {
    let answered = false;
    const modal = openModal(`
      <h3 class="section-title" style="font-size:1.15rem">${esc(title)}</h3>
      <p class="muted small mt-sm">${esc(message)}</p>
      <div class="modal-footer">
        <button class="btn btn-ghost" data-answer="no">Cancel</button>
        <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-answer="yes">${esc(confirmText)}</button>
      </div>`, { onClose: () => { if (!answered) resolve(false); } });

    modal.addEventListener('click', (e) => {
      const button = e.target.closest('[data-answer]');
      if (!button) return;
      answered = true;
      resolve(button.dataset.answer === 'yes');
      closeModal();
    });
  });
}

/* ---------------- Animations ---------------- */

/**
 * Count a number up from 0 using requestAnimationFrame.
 * easeOutCubic makes it start fast and slow down at the end.
 */
export function countUp(element, target, duration = 1200, digits = 0) {
  if (!element) return;
  const end = Number(target) || 0;
  const start = performance.now();

  function frame(now) {
    const progress = Math.min((now - start) / duration, 1);
    const eased = 1 - (1 - progress) ** 3;
    element.textContent = formatNumber(end * eased, digits);
    if (progress < 1) requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/**
 * Scroll reveal: every element with class "reveal" fades up the first time
 * it scrolls into view. IntersectionObserver tells us when that happens.
 */
export function initReveal(root = document) {
  const elements = $$('.reveal:not(.is-visible)', root);
  if (!('IntersectionObserver' in window)) {
    elements.forEach((el) => el.classList.add('is-visible'));
    return;
  }
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        entry.target.classList.add('is-visible');
        observer.unobserve(entry.target); // animate only once
      }
    });
  }, { threshold: 0.12 });
  elements.forEach((el) => observer.observe(el));
}

/** Give children of a container --i = 0,1,2… so CSS can stagger them. */
export function stagger(container) {
  [...(container?.children || [])].forEach((child, i) => child.style.setProperty('--i', i));
}

/* ---------------- Shared small renderers ---------------- */

export const loaderHTML = (text = 'Loading…') =>
  `<div class="loader-block"><span class="spinner"></span><p>${esc(text)}</p></div>`;

export const emptyHTML = (iconName, title, sub = '') => `
  <div class="empty-state">
    ${icon(iconName)}
    <p>${esc(title)}</p>
    ${sub ? `<p>${esc(sub)}</p>` : ''}
  </div>`;

export const errorHTML = (message) => `
  <div class="loader-block">
    <p class="text-danger">${esc(message)}</p>
    <button class="btn btn-primary" onclick="location.reload()">Retry</button>
  </div>`;

/** Coloured status pill used on submissions, tickets, redemptions. */
export function statusBadge(status) {
  const map = {
    pending: ['warning', 'Pending'],
    open: ['info', 'Open'],
    'in-progress': ['purple', 'In Progress'],
    approved: ['success', 'Approved'],
    verified: ['success', 'Verified'],
    resolved: ['success', 'Resolved'],
    completed: ['success', 'Completed'],
    rejected: ['danger', 'Rejected'],
    closed: ['neutral', 'Closed'],
    escalated: ['danger', 'Escalated'],
    sent_to_ngo: ['info', 'Sent to NGO'],
    planting_in_process: ['purple', 'Planting in Progress'],
  };
  const [tone, label] = map[status] || ['neutral', titleCase(status || 'unknown')];
  return `<span class="badge badge-${tone}">${esc(label)}</span>`;
}

/**
 * Stat card used on the dashboard, analytics and admin pages.
 * The number starts at 0; call runCountUps() afterwards to animate it.
 */
export function statCard({ label, value = 0, suffix = '', iconName, color = 'var(--primary)', digits = 0 }) {
  return `
    <div class="card stat-card hover-lift" style="--stat-color:${color}">
      <span class="icon-tile">${icon(iconName)}</span>
      <div style="position:relative">
        <p class="stat-label">${esc(label)}</p>
        <p class="mt-sm"><span class="stat-value" data-count="${Number(value) || 0}" data-digits="${digits}">0</span>${suffix ? `<span class="stat-suffix">${esc(suffix)}</span>` : ''}</p>
      </div>
      <div class="tricolor"><i style="background:#FF9933"></i><i style="background:#fff;box-shadow:0 0 0 .5px rgba(0,0,0,.15)"></i><i style="background:#138808"></i></div>
    </div>`;
}

/** Start the count-up animation on every [data-count] element inside root. */
export function runCountUps(root = document) {
  $$('[data-count]', root).forEach((el) => countUp(el, Number(el.dataset.count), 1200, Number(el.dataset.digits) || 0));
}

/* ---------------- Dropdowns ---------------- */

/**
 * Dropdown menus: a button with data-toggle="<id>" opens the .dropdown with
 * that id (adds .open). Clicking anywhere else closes it.
 */
let dropdownsReady = false;
export function setupDropdowns() {
  if (dropdownsReady) return; // one document listener is enough
  dropdownsReady = true;
  document.addEventListener('click', (e) => {
    const toggle = e.target.closest('[data-toggle]');
    const openDropdown = $('.dropdown.open');

    if (toggle) {
      const dropdown = document.getElementById(toggle.dataset.toggle);
      const willOpen = !dropdown.classList.contains('open');
      $$('.dropdown.open').forEach((d) => d.classList.remove('open'));
      dropdown.classList.toggle('open', willOpen);
      if (willOpen) dropdown.dispatchEvent(new Event('dropdown:open'));
      return;
    }
    // Click outside any open dropdown → close it
    if (openDropdown && !e.target.closest('.dropdown-panel')) openDropdown.classList.remove('open');
  });
}
