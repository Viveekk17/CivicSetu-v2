/**
 * adminLayout.js — sidebar + top bar for every admin page.
 *
 * Every admin page has the same shell as citizen pages
 * (#sidebar, #sidebar-overlay, .main-col > #header + #page)
 * and calls:   if (initAdminLayout('users')) start();
 *
 * Desktop: the sidebar is always visible; the menu button shrinks it to icons.
 * Mobile:  the sidebar slides in over the page.
 */
import { api } from '../core/api.js';
import { getUser, requireAdmin, logout } from '../core/auth.js';
import { $, esc, icon, setHTML, setupDropdowns } from '../core/ui.js';

const SECTIONS = [
  {
    title: 'Overview',
    items: [
      { page: 'dashboard', href: '/admin/dashboard', label: 'Dashboard', icon: 'layout-dashboard' },
      { page: 'analytics', href: '/admin/analytics', label: 'Analytics', icon: 'chart-column' },
    ],
  },
  {
    title: 'Operations',
    items: [
      { page: 'requests', href: '/admin/requests', label: 'Review Queue', icon: 'inbox', count: 'queue' },
      { page: 'submissions', href: '/admin/submissions', label: 'Verified Cleanups', icon: 'circle-check' },
      { page: 'tree-requests', href: '/admin/tree-requests', label: 'Tree Requests', icon: 'sprout', count: 'trees' },
    ],
  },
  {
    title: 'Community',
    items: [
      { page: 'feed', href: '/admin/feed', label: 'Public Feed', icon: 'newspaper' },
      { page: 'communities', href: '/admin/communities', label: 'Communities & NGOs', icon: 'users' },
    ],
  },
  {
    title: 'Manage',
    items: [
      { page: 'users', href: '/admin/users', label: 'Users', icon: 'user-cog' },
      { page: 'transactions', href: '/admin/transactions', label: 'Transactions', icon: 'coins' },
      { page: 'settings', href: '/admin/settings', label: 'Settings', icon: 'settings' },
    ],
  },
];

const ALL_ITEMS = SECTIONS.flatMap((s) => s.items);

const BRAND_HTML = `
  <a href="/admin/dashboard" class="brand">
    <img src="/assets/civicsetu-brand.png" alt="CivicSetu logo">
    <div>
      <div class="wordmark">CIVIC<span>सेतु</span></div>
      <div class="tagline">Admin Portal</div>
    </div>
  </a>`;

/* ---------------- Rendering ---------------- */

function renderSidebar(activePage) {
  const nav = SECTIONS.map((section) => `
    <p class="nav-section">${section.title}</p>
    ${section.items.map((item) => `
      <a href="${item.href}" class="nav-link ${item.page === activePage ? 'active' : ''}" title="${item.label}">
        ${icon(item.icon)}<span class="nav-label">${item.label}</span>
        ${item.count ? `<span class="nav-count" data-count-for="${item.count}" hidden></span>` : ''}
      </a>`).join('')}`).join('');

  setHTML($('#sidebar'), `
    <div class="sidebar-head">
      ${BRAND_HTML}
      <button class="icon-btn sidebar-close hide-desktop" id="sidebar-close" aria-label="Close menu">${icon('x')}</button>
    </div>
    <nav class="sidebar-nav">${nav}</nav>
    <div class="sidebar-foot">
      <a class="system-status" href="/admin/settings"><span class="live-dot"></span><span>System status</span></a>
    </div>`);
}

function renderHeader(activePage) {
  const user = getUser() || {};
  const label = ALL_ITEMS.find((i) => i.page === activePage)?.label || 'Dashboard';

  setHTML($('#header'), `
    <div class="header-left">
      <button class="icon-btn" id="admin-menu" aria-label="Toggle menu">${icon('menu')}</button>
      <nav class="crumbs hide-sm"><span>Admin</span>${icon('chevron-right')}<strong>${esc(label)}</strong></nav>
    </div>
    <div class="header-right">
      <div class="dropdown" id="dd-pending">
        <button class="icon-btn" data-toggle="dd-pending" aria-label="Pending work" style="position:relative">
          ${icon('bell')}<span class="bell-dot" id="bell-count" hidden></span>
        </button>
        <div class="dropdown-panel" style="width:300px">
          <div class="dropdown-head"><strong class="small">Waiting for you</strong></div>
          <div class="dropdown-body" id="pending-list" style="padding:.5rem"></div>
        </div>
      </div>
      <div class="dropdown" id="dd-admin">
        <button class="user-btn" data-toggle="dd-admin">
          <span class="admin-avatar">${esc((user.name || 'A').charAt(0).toUpperCase())}</span>
          <span class="hide-sm" style="text-align:left;line-height:1.2">
            <span class="small" style="font-weight:600;display:block">${esc(user.name || 'Admin')}</span>
            <span class="tiny faint" style="text-transform:uppercase;letter-spacing:.08em">Administrator</span>
          </span>
          ${icon('chevron-down', 'chev')}
        </button>
        <div class="dropdown-panel" style="width:240px">
          <div class="dropdown-head" style="flex-direction:column;align-items:flex-start">
            <strong class="small">${esc(user.name || 'Admin')}</strong>
            <span class="tiny faint">${esc(user.email || '')}</span>
          </div>
          <div class="dropdown-body" style="padding:.5rem">
            <a class="dropdown-item" href="/" target="_blank">${icon('external-link')} Open citizen site</a>
            <a class="dropdown-item" href="/admin/settings">${icon('settings')} Settings</a>
            <button class="btn btn-danger btn-block btn-sm mt-sm" data-admin-logout>${icon('log-out')} Logout</button>
          </div>
        </div>
      </div>
    </div>`);
}

/* ---------------- Pending counts (bell + sidebar badges) ---------------- */

async function loadPendingCounts() {
  try {
    const [stats, trees] = await Promise.all([api.get('/admin/stats'), api.get('/admin/tree-redemptions/stats')]);
    const counts = {
      submissions: stats.data.kpi.pendingSubmissions,
      tickets: stats.data.kpi.openReports,
      trees: trees.data.pendingCount,
    };
    const queue = counts.submissions + counts.tickets;
    const total = queue + counts.trees;

    document.querySelectorAll('[data-count-for]').forEach((badge) => {
      const value = badge.dataset.countFor === 'queue' ? queue : counts.trees;
      badge.textContent = value;
      badge.hidden = value === 0;
    });

    const bell = $('#bell-count');
    bell.textContent = total > 99 ? '99+' : total;
    bell.hidden = total === 0;

    const rows = [
      ['upload', 'Cleanups to verify', counts.submissions, '/admin/requests?type=cleanup'],
      ['ticket', 'Open helpdesk tickets', counts.tickets, '/admin/requests?type=complaint'],
      ['sprout', 'Tree requests pending', counts.trees, '/admin/tree-requests'],
    ];
    setHTML($('#pending-list'), total
      ? rows.filter((r) => r[2] > 0).map(([ic, text, n, href]) => `
          <a class="dropdown-item" href="${href}">${icon(ic)}<span class="grow">${text}</span><span class="badge badge-danger">${n}</span></a>`).join('')
      : `<p class="tiny faint text-center" style="padding:1rem">${icon('check')} You're all caught up</p>`);
  } catch {
    setHTML($('#pending-list'), '<p class="tiny faint text-center" style="padding:1rem">Could not load pending work</p>');
  }
}

/** Pages call this after they approve/reject something so the counts stay right. */
export const refreshPendingCounts = loadPendingCounts;

/* ---------------- Entry point ---------------- */

/**
 * Build the admin shell.
 * @param {string} activePage  sidebar link to highlight
 * @returns {boolean} false if the visitor is not an admin (page should stop)
 */
export function initAdminLayout(activePage) {
  if (!requireAdmin()) return false;

  document.body.classList.add('admin');
  if (localStorage.getItem('adminCollapsed') === '1') document.body.classList.add('collapsed');

  renderSidebar(activePage);
  renderHeader(activePage);
  setupDropdowns();
  loadPendingCounts();

  // Desktop: collapse to icons. Mobile: slide the sidebar in.
  $('#admin-menu').addEventListener('click', () => {
    if (window.innerWidth >= 768) {
      const collapsed = document.body.classList.toggle('collapsed');
      localStorage.setItem('adminCollapsed', collapsed ? '1' : '0');
    } else {
      document.body.classList.add('sidebar-open');
    }
  });
  $('#sidebar-close').addEventListener('click', () => document.body.classList.remove('sidebar-open'));
  $('#sidebar-overlay')?.addEventListener('click', () => document.body.classList.remove('sidebar-open'));

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-admin-logout]')) logout('/admin/login');
  });

  return true;
}
