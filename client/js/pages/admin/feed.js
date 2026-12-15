/**
 * admin/feed.js — moderate the public feed.
 * Reuses the citizen feed card: for an admin it already shows "Delete post"
 * and a delete button on every comment (the server allows admins both).
 *
 * API: GET /posts?page=&limit=, DELETE /posts/:id, DELETE /posts/:id/comment/:commentId
 */
import { api } from '../../core/api.js';
import { $, icon, setHTML, debounce, loaderHTML, errorHTML, emptyHTML } from '../../core/ui.js';
import { initAdminLayout } from '../../components/adminLayout.js';
import { feedCardHTML, handleFeedClick, handleFeedDoubleClick, handleFeedSubmit, postsById } from '../../components/feedCard.js';

const PAGE_SIZE = 12;
let posts = [];
let page = 1;
let hasMore = false;
let total = 0;
let search = '';

function visiblePosts() {
  const q = search.toLowerCase();
  if (!q) return posts;
  return posts.filter((p) => [p.description, p.user?.name, p.submission?.location?.name]
    .some((v) => (v || '').toLowerCase().includes(q)));
}

function render() {
  const list = visiblePosts();
  $('#count').textContent = `${posts.length} of ${total} posts loaded`;
  setHTML($('#feed-list'), list.length
    ? list.map((p, i) => feedCardHTML(p, i % PAGE_SIZE)).join('')
    : `<div class="card" style="grid-column:1/-1">${emptyHTML('image', search ? 'No posts match your search' : 'No posts yet', '')}</div>`);
  setHTML($('#feed-more'), hasMore
    ? `<button class="btn btn-ghost" id="more-btn">${icon('chevrons-down')} Load more</button>` : '');
}

async function fetchPosts(reset) {
  if (reset) {
    page = 1;
    posts = [];
    postsById.clear();
    setHTML($('#feed-list'), `<div style="grid-column:1/-1">${loaderHTML('Loading posts…')}</div>`);
  }
  try {
    const res = await api.get(`/posts?page=${page}&limit=${PAGE_SIZE}`);
    posts = reset ? res.data : [...posts, ...res.data];
    hasMore = res.pagination.page < res.pagination.pages;
    total = res.pagination.total ?? posts.length;
    render();
  } catch (err) {
    setHTML($('#feed-list'), errorHTML(err.message));
  }
}

function start() {
  const list = $('#feed-list');
  // When a post is deleted, drop it from the list we keep in memory too
  list.addEventListener('click', (e) => handleFeedClick(e, {
    onDeleted: (id) => {
      posts = posts.filter((p) => p._id !== id);
      total -= 1;
      render();
    },
  }));
  list.addEventListener('dblclick', handleFeedDoubleClick);
  list.addEventListener('submit', handleFeedSubmit);

  $('#feed-more').addEventListener('click', (e) => {
    if (!e.target.closest('#more-btn')) return;
    page += 1;
    fetchPosts(false);
  });
  $('#search').addEventListener('input', debounce((e) => { search = e.target.value.trim(); render(); }, 200));

  fetchPosts(true);
}

if (initAdminLayout('feed')) start();
