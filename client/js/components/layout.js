/**
 * layout.js — builds the shared app shell (sidebar + header + chatbot)
 * so every page HTML only contains its own content.
 *
 * Each citizen page calls:  initLayout('dashboard')
 * The page HTML must contain:
 *   <aside id="sidebar" class="sidebar"></aside>
 *   <div id="sidebar-overlay" class="sidebar-overlay"></div>
 *   <header id="header" class="header"></header>
 */
import { api } from '../core/api.js';
import { getUser, refreshUser, requireAuth, logout } from '../core/auth.js';
import { t, applyTranslations, toggleLanguage, getLanguage } from '../core/i18n.js';
import { $, $$, esc, icon, setHTML, refreshIcons, formatNumber, formatDate, timeAgo, avatarImg, notify, statusBadge } from '../core/ui.js';
import { initChatbot } from './chatbot.js';

const NAV_ITEMS = [
  { page: 'dashboard', href: '/dashboard', key: 'nav_dashboard', icon: 'layout-dashboard' },
  { page: 'upload', href: '/upload', key: 'nav_upload', icon: 'upload' },
  { page: 'feed', href: '/feed', key: 'nav_feed', icon: 'rss' },
  { page: 'redeem', href: '/redeem', key: 'nav_redeem', icon: 'gift' },
  { page: 'analytics', href: '/analytics', key: 'nav_analytics', icon: 'chart-column' },
  { page: 'ngos', href: '/ngos', key: 'nav_ngos', icon: 'users' },
  { page: 'community', href: '/community', key: 'nav_community', icon: 'message-square' },
  { page: 'report-issue', href: '/report-issue', key: 'nav_report_issue', icon: 'triangle-alert' },
  { page: 'my-tickets', href: '/my-tickets', key: 'nav_tickets', icon: 'ticket' },
  { page: 'my-transactions', href: '/my-transactions', key: 'nav_transactions', icon: 'receipt' },
  { page: 'about', href: '/about', key: 'nav_about', icon: 'info' },
];

const BRAND_HTML = `
  <a href="/dashboard" class="brand">
    <img src="/assets/civicsetu-brand.png" alt="CivicSetu logo">
    <div>
      <div class="wordmark">CIVIC<span>सेतु</span></div>
      <div class="tagline">स्वच्छ भारत अपना भारत</div>
    </div>
  </a>`;

/* =====================================================================
   Sidebar
   ===================================================================== */

function renderSidebar(activePage) {
  const links = NAV_ITEMS.map((item) => `
    <a href="${item.href}" class="nav-link ${item.page === activePage ? 'active' : ''}">
      ${icon(item.icon)}<span data-i18n="${item.key}">${t(item.key)}</span>
    </a>`).join('');

  setHTML($('#sidebar'), `
    <div class="sidebar-head">
      ${BRAND_HTML}
      <button class="icon-btn" id="sidebar-close" aria-label="Close menu">${icon('x')}</button>
    </div>
    <nav class="sidebar-nav">${links}</nav>
    <div class="sidebar-foot">
      <button class="btn btn-danger btn-block" data-logout>${icon('log-out')}<span data-i18n="logout">${t('logout')}</span></button>
    </div>`);
}

/** Open/close the sidebar by toggling one class on <body>; CSS does the slide. */
function setSidebar(open) {
  document.body.classList.toggle('sidebar-open', open);
  // Remember the choice on desktop so it stays open between pages
  if (window.innerWidth >= 768) localStorage.setItem('sidebarOpen', open ? '1' : '0');
}

/* =====================================================================
   Header
   ===================================================================== */

function renderHeader() {
  setHTML($('#header'), `
    <div class="header-left">
      <button class="icon-btn menu-toggle" id="menu-toggle" aria-label="Open menu">${icon('menu')}</button>
      <div class="hide-md">${BRAND_HTML}</div>
    </div>

    <div class="header-right">
      <div class="header-pill hide-sm" title="Your credits">
        ${icon('coins', 'text-warning')}<span id="hdr-credits">0</span>
      </div>

      <div class="dropdown hide-sm" id="dd-trees">
        <button class="header-pill" data-toggle="dd-trees" title="Trees planted">
          ${icon('tree-pine', 'text-primary')}<span id="hdr-trees">0</span>${icon('chevron-down', 'chev')}
        </button>
        <div class="dropdown-panel" style="width:380px">
          <div class="dropdown-head"><strong class="small">${icon('tree-pine', 'text-primary')} Tree Redemption History</strong></div>
          <div class="dropdown-body" id="tree-history"></div>
        </div>
      </div>

      <button class="lang-toggle hide-sm" id="lang-toggle" title="Switch language">${getLanguage().toUpperCase()}</button>

      <div class="dropdown" id="dd-bag">
        <button class="icon-btn" data-toggle="dd-bag" aria-label="My bag">
          ${icon('shopping-bag')}<span class="count-badge brand" id="bag-count" hidden></span>
        </button>
        <div class="dropdown-panel">
          <div class="dropdown-head"><strong class="small">My Bag</strong><span class="tiny faint" id="bag-total"></span></div>
          <div class="dropdown-body" id="bag-list" style="padding:0.5rem"></div>
        </div>
      </div>

      <div class="dropdown" id="dd-notif">
        <button class="icon-btn" data-toggle="dd-notif" aria-label="Notifications">
          ${icon('bell')}<span class="count-badge" id="notif-count" hidden></span>
        </button>
        <div class="dropdown-panel">
          <div class="dropdown-head">
            <strong class="small">Notifications</strong>
            <button class="tiny bold text-danger" id="notif-clear">Clear All</button>
          </div>
          <div class="dropdown-body" id="notif-list"></div>
        </div>
      </div>

      <div class="dropdown" id="dd-user">
        <button class="user-btn" data-toggle="dd-user">
          <span id="hdr-avatar"></span>
          <span class="name hide-md" id="hdr-name"></span>
          ${icon('chevron-down', 'faint small')}
        </button>
        <div class="dropdown-panel" style="width:250px">
          <div class="dropdown-head" style="flex-direction:column;align-items:stretch">
            <div class="flex items-center gap-sm">
              <span id="menu-avatar"></span>
              <div class="grow">
                <p class="bold small truncate" id="menu-name"></p>
                <p class="tiny faint" id="menu-rank"></p>
              </div>
            </div>
            <p class="tiny semibold flex items-center gap-xs">${icon('coins', 'text-warning')}<span id="menu-credits"></span> Credits</p>
          </div>
          <div style="padding:0.5rem">
            <a class="dropdown-item" href="/profile">${icon('user')} My Profile</a>
            <a class="dropdown-item" href="/feed?myPosts=true">${icon('newspaper')} My Posts</a>
            <a class="dropdown-item" href="/submissions">${icon('circle-check')} Submissions</a>
            <button class="btn btn-danger btn-block btn-sm mt-sm" data-logout>${icon('log-out')} Logout</button>
          </div>
        </div>
      </div>
    </div>`);
}

/** Ranks by credits, lowest first. Also used by the Profile page. */
export const RANKS = [
  { min: 0, name: 'Civic Beginner' },
  { min: 1000, name: 'Civic Warrior' },
  { min: 5000, name: 'Civic Hero' },
  { min: 10000, name: 'Civic Champion' },
];

/** Title shown under the user's name, based on credits. */
export function rankFor(credits) {
  return [...RANKS].reverse().find((r) => credits >= r.min).name;
}

/** Put the current user's numbers and avatar into the header. */
function updateUserInfo() {
  const user = getUser() || {};
  const credits = user.credits || 0;
  $('#hdr-credits').textContent = formatNumber(credits);
  $('#hdr-trees').textContent = formatNumber(user.impact?.treesPlanted || 0);
  $('#hdr-name').textContent = user.name || 'User';
  $('#menu-name').textContent = user.name || 'User';
  $('#menu-rank').textContent = rankFor(credits);
  $('#menu-credits').textContent = formatNumber(credits);
  $('#hdr-avatar').innerHTML = avatarImg(user, 'sm');
  $('#menu-avatar').innerHTML = avatarImg(user);
}

/* ---------- Dropdowns: only one open at a time, close on outside click ---------- */

function setupDropdowns() {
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

/* ---------- Tree redemption history ---------- */

async function loadTreeHistory() {
  const box = $('#tree-history');
  setHTML(box, '<div class="loader-block" style="min-height:120px"><span class="spinner"></span></div>');
  try {
    const { data } = await api.get('/trees/my-redemptions');
    if (!data.length) {
      setHTML(box, `<div class="empty-state">${icon('tree-pine')}<p>No tree redemptions yet</p></div>`);
      return;
    }
    setHTML(box, data.map((r) => `
      <div class="notif" style="cursor:default">
        <span class="icon-tile sm">${icon('tree-pine')}</span>
        <div class="grow">
          <p class="notif-title">${r.treesRequested} ${r.treesRequested === 1 ? 'Tree' : 'Trees'}</p>
          <p class="notif-msg">${esc(r.itemName)}</p>
          <div class="mt-sm">${statusBadge(r.status)}</div>
          <p class="notif-time">${r.status === 'completed' && r.completedAt
            ? `Completed: ${formatDate(r.completedAt)}` : `Requested: ${formatDate(r.createdAt)}`}</p>
        </div>
        <span class="tiny semibold faint">${r.creditsSpent} credits</span>
      </div>`).join(''));
  } catch (err) {
    setHTML(box, `<p class="empty-state text-danger small">${esc(err.message)}</p>`);
  }
}

/* ---------- Bag (redeemed vouchers / goodies) ---------- */

const BAG_ICONS = { transport: 'bus', utilities: 'zap', goodies: 'gift' };

async function loadBag() {
  try {
    const { data } = await api.get('/trees/inventory');
    renderBag(data);
  } catch {
    renderBag([]);
  }
}

function renderBag(items) {
  const count = $('#bag-count');
  count.hidden = items.length === 0;
  count.textContent = items.length;
  $('#bag-total').textContent = `${items.length} items`;

  if (!items.length) {
    setHTML($('#bag-list'), `<div class="empty-state">${icon('shopping-bag')}<p>Your bag is empty</p></div>`);
    return;
  }
  setHTML($('#bag-list'), items.map((item) => `
    <div class="card card-pad-sm flex items-center gap-sm" style="margin-bottom:6px;box-shadow:none">
      <span class="icon-tile sm">${icon(BAG_ICONS[item.category] || 'gift')}</span>
      <div class="grow">
        <p class="small semibold truncate">${esc(item.name)}</p>
        <p class="tiny muted capitalize">${esc(item.category)}</p>
      </div>
      <button class="btn btn-primary btn-sm" data-use-item="${item._id}" data-name="${esc(item.name)}">Use</button>
    </div>`).join(''));
}

async function useBagItem(button) {
  button.disabled = true;
  button.textContent = '…';
  try {
    const res = await api.post(`/trees/inventory/${button.dataset.useItem}/use`);
    renderBag(res.data);
    notify({ type: 'success', title: 'Item Used', message: `Successfully used ${button.dataset.name}` });
  } catch (err) {
    notify({ type: 'error', title: 'Error', message: err.message || 'Failed to use item' });
    button.disabled = false;
    button.textContent = 'Use';
  }
}

/* ---------- Notifications (saved in localStorage by notify()) ---------- */

const NOTIF_STYLE = {
  success: ['success', 'circle-check'],
  error: ['danger', 'circle-alert'],
  info: ['', 'bell'],
};

const readNotifications = () => JSON.parse(localStorage.getItem('notifications') || '[]');
const writeNotifications = (list) => localStorage.setItem('notifications', JSON.stringify(list));

function renderNotifications() {
  const list = readNotifications();
  const unread = list.filter((n) => !n.read).length;
  const badge = $('#notif-count');
  badge.hidden = unread === 0;
  badge.textContent = unread > 9 ? '9+' : unread;
  $('#notif-clear').hidden = list.length === 0;

  if (!list.length) {
    setHTML($('#notif-list'), `<div class="empty-state">${icon('bell')}<p>No notifications yet</p></div>`);
    return;
  }
  setHTML($('#notif-list'), list.map((n) => {
    const [tone, iconName] = NOTIF_STYLE[n.type] || NOTIF_STYLE.info;
    return `
      <div class="notif ${n.read ? '' : 'unread'}" data-notif="${n.id}">
        <span class="icon-tile sm ${tone}">${icon(iconName)}</span>
        <div class="grow">
          <div class="flex justify-between gap-sm">
            <p class="notif-title">${esc(n.title)}</p>
            <button class="faint" data-delete-notif="${n.id}" aria-label="Delete">${icon('trash-2')}</button>
          </div>
          <p class="notif-msg">${esc(n.message)}</p>
          <p class="notif-time">${icon('clock')} ${timeAgo(n.timestamp)}</p>
        </div>
      </div>`;
  }).join(''));
}

/* =====================================================================
   Public entry point
   ===================================================================== */

/**
 * Build the shell for a citizen page.
 * @param {string} activePage  which sidebar link to highlight
 * @returns {boolean} false if the visitor is not logged in (page should stop)
 */
export function initLayout(activePage) {
  if (!requireAuth()) return false;

  renderSidebar(activePage);
  renderHeader();
  updateUserInfo();
  renderNotifications();
  setupDropdowns();
  initChatbot();

  // Restore sidebar state on desktop
  if (window.innerWidth >= 768 && localStorage.getItem('sidebarOpen') === '1') {
    document.body.classList.add('sidebar-open');
  }

  // ---- Events ----
  $('#menu-toggle').addEventListener('click', () => setSidebar(true));
  $('#sidebar-close').addEventListener('click', () => setSidebar(false));
  $('#sidebar-overlay')?.addEventListener('click', () => setSidebar(false));
  $('#lang-toggle').addEventListener('click', (e) => {
    toggleLanguage();
    e.currentTarget.textContent = getLanguage().toUpperCase();
  });
  $('#dd-trees').addEventListener('dropdown:open', loadTreeHistory);

  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-logout]')) logout();

    const useBtn = e.target.closest('[data-use-item]');
    if (useBtn) useBagItem(useBtn);

    const del = e.target.closest('[data-delete-notif]');
    if (del) {
      e.stopPropagation();
      writeNotifications(readNotifications().filter((n) => String(n.id) !== del.dataset.deleteNotif));
      renderNotifications();
      return;
    }
    const row = e.target.closest('[data-notif]');
    if (row) {
      writeNotifications(readNotifications().map((n) => (String(n.id) === row.dataset.notif ? { ...n, read: true } : n)));
      renderNotifications();
    }
  });
  $('#notif-clear').addEventListener('click', () => {
    writeNotifications([]);
    renderNotifications();
  });

  window.addEventListener('user:updated', () => {
    updateUserInfo();
    loadBag();
  });
  window.addEventListener('notifications:changed', renderNotifications);

  applyTranslations();
  refreshIcons();
  loadBag();
  refreshUser(); // get fresh credits from the server in the background
  return true;
}
