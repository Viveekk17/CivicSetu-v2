/**
 * feed.js — public feed: All / My Posts tabs, search, sort, "load more",
 * plus a sidebar with top contributors and trending tags.
 */
import { api } from '../core/api.js';
import { getUser, userId } from '../core/auth.js';
import { $, $$, esc, icon, setHTML, refreshIcons, avatarImg, emptyHTML, errorHTML } from '../core/ui.js';
import { initLayout } from '../components/layout.js';
import { feedCardHTML, handleFeedClick, handleFeedDoubleClick, handleFeedSubmit, postsById } from '../components/feedCard.js';

const PAGE_SIZE = 10;
let posts = [];
let page = 1;
let hasMore = false;
let tab = new URLSearchParams(location.search).get('myPosts') === 'true' ? 'mine' : 'all';
let sort = 'recent';
let search = '';

const skeletonHTML = () => `
  <div class="card skeleton-card">
    <div class="flex items-center gap-sm"><span class="skeleton" style="width:40px;height:40px;border-radius:50%"></span><span class="skeleton line" style="width:40%"></span></div>
    <span class="skeleton photo"></span>
    <span class="skeleton line" style="width:80%"></span>
    <span class="skeleton line" style="width:55%"></span>
  </div>`;

/* ---------------- Data ---------------- */

async function fetchPosts(reset) {
  if (reset) {
    page = 1;
    posts = [];
    postsById.clear();
    setHTML($('#feed-list'), skeletonHTML() + skeletonHTML());
    setHTML($('#feed-more'), '');
  }
  const path = tab === 'mine' ? `/posts/user/${userId(getUser())}` : '/posts';
  try {
    const res = await api.get(`${path}?page=${page}&limit=${PAGE_SIZE}`);
    posts = reset ? res.data : [...posts, ...res.data];
    hasMore = res.pagination.page < res.pagination.pages;
    render();
  } catch (err) {
    setHTML($('#feed-list'), errorHTML(err.message || 'Failed to load posts'));
  }
}

/** Search + sort happen in the browser on the posts already loaded. */
function visiblePosts() {
  let list = posts;
  const q = search.toLowerCase();
  if (q) {
    list = list.filter((p) => [p.description, p.user?.name, p.submission?.location?.name]
      .some((v) => (v || '').toLowerCase().includes(q)));
  }
  if (sort === 'top') {
    list = [...list].sort((a, b) => (b.likes?.length || 0) - (a.likes?.length || 0));
  } else if (sort === 'trend') {
    // trending = (likes + 2 × comments) ÷ age in hours (min 2h)
    const score = (p) => ((p.likes?.length || 0) + 2 * (p.comments?.length || 0))
      / Math.max(2, (Date.now() - new Date(p.createdAt)) / 36e5);
    list = [...list].sort((a, b) => score(b) - score(a));
  }
  return list;
}

/* ---------------- Rendering ---------------- */

function render() {
  const list = visiblePosts();
  if (!list.length) {
    setHTML($('#feed-list'), `<div class="card">${emptyHTML(
      'image',
      search ? 'No posts match your search' : tab === 'mine' ? "You haven't shared any cleanups yet" : 'Be the first to share a cleanup.',
      tab === 'mine' && !search ? 'Turn on "Share Publicly" when you submit a cleanup.' : '',
    )}<div class="text-center" style="padding-bottom:1.5rem"><a href="/upload" class="btn btn-primary">${icon('camera')} Share a cleanup</a></div></div>`);
  } else {
    setHTML($('#feed-list'), list.map((p, i) => feedCardHTML(p, i % PAGE_SIZE)).join(''));
  }

  setHTML($('#feed-more'), hasMore
    ? `<button class="btn btn-soft" id="load-more">${icon('rotate-cw')} Load more</button>`
    : posts.length ? `<p class="tiny faint">${icon('circle-check')} You're all caught up</p>` : '');

  renderSidebar();
}

function renderSidebar() {
  // Top contributors: total kg across the loaded posts
  const people = new Map();
  posts.forEach((p) => {
    if (!p.user?._id) return;
    const entry = people.get(p.user._id) || { user: p.user, posts: 0, kg: 0 };
    entry.posts += 1;
    entry.kg += p.submission?.weightKg || p.submission?.weight || 0;
    people.set(p.user._id, entry);
  });
  const top = [...people.values()].sort((a, b) => b.kg - a.kg).slice(0, 5);
  setHTML($('#top-contributors'), top.map((e) => `
    <div class="contributor">
      ${avatarImg(e.user, 'sm')}
      <div class="grow" style="min-width:0"><p class="small semibold truncate">${esc(e.user.name)}</p><p class="tiny faint">${e.posts} post${e.posts === 1 ? '' : 's'}</p></div>
      <span class="tiny bold text-primary">${e.kg.toFixed(1)} kg</span>
    </div>`).join('') || '<p class="tiny faint">Be the first to share a cleanup.</p>');

  // Trending tags = most used community tags
  const counts = new Map();
  posts.forEach((p) => (p.tags || []).forEach((t) => t?.name && counts.set(t.name, (counts.get(t.name) || 0) + 1)));
  const tags = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  setHTML($('#trending-tags'), tags.map(([name, n]) => `<button class="chip" data-tag="${esc(name)}">#${esc(name)} <span class="faint">${n}</span></button>`).join('')
    || '<p class="tiny faint">No active hashtags yet. Tag a community on your next post.</p>');
}

/* ---------------- Events ---------------- */

function start() {
  $$('#feed-tabs .tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab));

  $('#feed-tabs').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tab]');
    if (!btn || btn.dataset.tab === tab) return;
    tab = btn.dataset.tab;
    $$('#feed-tabs .tab').forEach((t) => t.classList.toggle('active', t === btn));
    history.replaceState(null, '', tab === 'mine' ? '/feed?myPosts=true' : '/feed');
    fetchPosts(true);
  });

  $('#feed-sort').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-sort]');
    if (!chip) return;
    sort = chip.dataset.sort;
    $$('#feed-sort .chip').forEach((c) => c.classList.toggle('active', c === chip));
    render();
  });

  $('#feed-search').addEventListener('input', (e) => { search = e.target.value.trim(); render(); });
  $('#trending-tags').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-tag]');
    if (!chip) return;
    $('#feed-search').value = chip.dataset.tag;
    search = chip.dataset.tag;
    render();
  });

  const list = $('#feed-list');
  list.addEventListener('click', (e) => handleFeedClick(e, {
    onDeleted: () => { posts = posts.filter((p) => postsById.has(p._id)); renderSidebar(); },
  }));
  list.addEventListener('dblclick', handleFeedDoubleClick);
  list.addEventListener('submit', handleFeedSubmit);

  $('#feed-more').addEventListener('click', async (e) => {
    const btn = e.target.closest('#load-more');
    if (!btn) return;
    btn.disabled = true;
    page += 1;
    await fetchPosts(false);
  });

  // Back-to-top button
  window.addEventListener('scroll', () => $('#scroll-top').classList.toggle('show', window.scrollY > 700), { passive: true });
  $('#scroll-top').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));

  refreshIcons();
  fetchPosts(true);
}

if (initLayout('feed')) start();
