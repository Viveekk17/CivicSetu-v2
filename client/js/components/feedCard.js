/**
 * feedCard.js — one post in the public feed.
 *
 * feedCardHTML(post)   → HTML string for a card
 * handleFeedClick(e)   → one click handler for every card on the page
 *                        (event delegation: buttons carry data-action)
 */
import { api } from '../core/api.js';
import { getUser, userId } from '../core/auth.js';
import { $, esc, icon, timeAgo, formatNumber, titleCase, avatarImg, imageUrl, refreshIcons, confirmDialog, notify, toast } from '../core/ui.js';

/** Posts currently on the page, by id (so handlers can update them). */
export const postsById = new Map();

const me = () => userId(getUser());
const isLiked = (post) => (post.likes || []).some((id) => String(id) === me());

function photosOf(post) {
  const photos = post.submission?.photos || [];
  const list = [];
  if (post.selectedPhotos?.includes('before') && photos[0]) list.push({ url: photos[0], label: 'Before' });
  if (post.selectedPhotos?.includes('after') && photos[1]) list.push({ url: photos[1], label: 'After' });
  return list;
}

function carouselHTML(post) {
  const photos = photosOf(post);
  if (!photos.length) return '';
  return `
    <div class="carousel" data-index="0">
      <div class="carousel-track">
        ${photos.map((p) => `
          <figure class="carousel-slide">
            <img src="${esc(imageUrl(p.url))}" alt="${p.label} photo" loading="lazy">
            <figcaption class="slide-label ${p.label.toLowerCase()}">${p.label}</figcaption>
          </figure>`).join('')}
      </div>
      ${photos.length > 1 ? `
        <button class="carousel-btn prev" data-action="slide" data-dir="-1" aria-label="Previous photo">${icon('chevron-left')}</button>
        <button class="carousel-btn next" data-action="slide" data-dir="1" aria-label="Next photo">${icon('chevron-right')}</button>
        <div class="carousel-dots">${photos.map((_, i) => `<i class="${i === 0 ? 'active' : ''}"></i>`).join('')}</div>` : ''}
      <span class="heart-burst">${icon('heart')}</span>
    </div>`;
}

function commentHTML(post, c) {
  const canDelete = String(c.user?._id || c.user) === me() || getUser()?.role === 'admin';
  return `
    <div class="comment" data-comment="${c._id}">
      ${avatarImg(c.user, 'sm')}
      <div class="comment-body">
        <p><strong>${esc(c.user?.name || 'User')}</strong> ${esc(c.text)}</p>
        <p class="tiny faint">${timeAgo(c.createdAt)}</p>
      </div>
      ${canDelete ? `<button class="icon-btn sm" data-action="delete-comment" data-comment-id="${c._id}" aria-label="Delete comment">${icon('trash-2')}</button>` : ''}
    </div>`;
}

/** index is only used to stagger the entrance animation. */
export function feedCardHTML(post, index = 0) {
  postsById.set(post._id, post);
  const sub = post.submission || {};
  const kg = sub.weightKg || sub.weight || 0;
  const credits = sub.perPersonCreditsAwarded || sub.creditsAwarded || 0;
  const isOwner = String(post.user?._id) === me();
  const canDelete = isOwner || getUser()?.role === 'admin';
  const liked = isLiked(post);
  const description = post.description || '';
  const isLong = description.length > 220;

  return `
    <article class="card feed-card" data-post="${post._id}" style="--i:${index}">
      <header class="feed-head">
        ${avatarImg(post.user)}
        <div class="grow" style="min-width:0">
          <p class="semibold small">${esc(post.user?.name || 'Anonymous')}
            ${sub.status === 'verified' ? `<span class="verified-tick" title="Verified cleanup">${icon('badge-check')}</span>` : ''}</p>
          <p class="tiny faint truncate">${timeAgo(post.createdAt)}${sub.location?.name ? ` · ${icon('map-pin')} ${esc(sub.location.name)}` : ''}</p>
        </div>
        <div class="dropdown" id="menu-${post._id}">
          <button class="icon-btn" data-toggle="menu-${post._id}" aria-label="Post options">${icon('ellipsis')}</button>
          <div class="dropdown-panel" style="width:180px">
            <div style="padding:.35rem">
              <button class="dropdown-item" data-action="share">${icon('share-2')} Share</button>
              ${canDelete ? `<button class="dropdown-item text-danger" data-action="delete-post">${icon('trash-2')} Delete post</button>` : ''}
            </div>
          </div>
        </div>
      </header>

      ${carouselHTML(post)}

      <div class="feed-body">
        <div class="feed-actions">
          <button class="feed-action like ${liked ? 'liked' : ''}" data-action="like" aria-label="Like">${icon('heart')}<span>${formatNumber(post.likes?.length || 0)}</span></button>
          <button class="feed-action" data-action="toggle-comments" aria-label="Comments">${icon('message-circle')}<span>${formatNumber(post.comments?.length || 0)}</span></button>
          <button class="feed-action" data-action="share" aria-label="Share">${icon('send')}</button>
        </div>

        <div class="impact-pills">
          ${kg ? `<span class="pill" style="--c:#0284c7">${icon('weight')} ${kg} kg</span>` : ''}
          ${sub.wasteType ? `<span class="pill" style="--c:#7a6fb3">${icon('recycle')} ${esc(titleCase(sub.wasteType))}</span>` : ''}
          ${credits ? `<span class="pill" style="--c:#d97706">${icon('coins')} ${formatNumber(credits)} credits</span>` : ''}
          ${(post.tags || []).map((t) => `<span class="pill" style="--c:var(--primary)">#${esc(t.name)}</span>`).join('')}
        </div>

        <p class="feed-text">
          <strong>${esc(post.user?.name || '')}</strong>
          <span class="desc">${esc(isLong ? `${description.slice(0, 220)}…` : description)}</span>
          ${isLong ? '<button class="link-btn" data-action="more">more</button>' : ''}
        </p>

        <div class="comments" hidden>
          <div class="comment-list">
            ${(post.comments || []).map((c) => commentHTML(post, c)).join('') || '<p class="tiny faint no-comments">No comments yet — start the conversation.</p>'}
          </div>
          <form class="comment-form" data-action-form="comment">
            <input class="input" name="text" placeholder="Add a comment…" maxlength="500" autocomplete="off" required>
            <button class="btn btn-primary btn-sm" type="submit" aria-label="Post comment">${icon('send')}</button>
          </form>
        </div>
      </div>
    </article>`;
}

/* ---------------- Actions ---------------- */

function updateLikeButton(card, post) {
  const btn = $('[data-action="like"]', card);
  btn.classList.toggle('liked', isLiked(post));
  $('span', btn).textContent = formatNumber(post.likes.length);
}

async function like(card, post) {
  // Optimistic update: change the UI first, undo if the request fails
  const before = [...(post.likes || [])];
  post.likes = isLiked(post) ? before.filter((id) => String(id) !== me()) : [...before, me()];
  updateLikeButton(card, post);
  try {
    const { data } = await api.post(`/posts/${post._id}/like`);
    post.likes = data.likes;
    updateLikeButton(card, post);
  } catch (err) {
    post.likes = before;
    updateLikeButton(card, post);
    toast(err.message || 'Could not like this post', 'error');
  }
}

function slide(card, dir) {
  const carousel = $('.carousel', card);
  const count = carousel.querySelectorAll('.carousel-slide').length;
  const index = (Number(carousel.dataset.index) + dir + count) % count;
  carousel.dataset.index = index;
  $('.carousel-track', carousel).style.transform = `translateX(-${index * 100}%)`;
  carousel.querySelectorAll('.carousel-dots i').forEach((dot, i) => dot.classList.toggle('active', i === index));
}

async function share(post) {
  const url = `${location.origin}/feed?post=${post._id}`;
  try {
    if (navigator.share) {
      await navigator.share({ title: `${post.user?.name || 'Citizen'} on CivicSetu`, text: (post.description || '').slice(0, 140), url });
    } else {
      await navigator.clipboard.writeText(url);
      toast('Link copied to clipboard', 'success');
    }
  } catch { /* user cancelled */ }
}

async function deletePost(card, post, onDeleted) {
  const ok = await confirmDialog({ title: 'Delete this post?', message: 'This cannot be undone.', confirmText: 'Delete', danger: true });
  if (!ok) return;
  try {
    await api.delete(`/posts/${post._id}`);
    postsById.delete(post._id);
    card.classList.add('removing');
    setTimeout(() => { card.remove(); onDeleted?.(post._id); }, 250);
    if (String(post.user?._id) === me()) {
      notify({ type: 'success', title: 'Post deleted', message: 'Your post was removed from the feed.' });
    } else {
      toast('Post removed from the feed', 'success'); // an admin moderating someone else's post
    }
  } catch (err) {
    toast(err.message, 'error');
  }
}

/** Click handler for the whole feed (attach once to the feed container). */
export function handleFeedClick(e, { onDeleted } = {}) {
  const card = e.target.closest('[data-post]');
  if (!card) return;
  const post = postsById.get(card.dataset.post);
  const action = e.target.closest('[data-action]')?.dataset.action;
  if (action) e.target.closest('.dropdown')?.classList.remove('open'); // close the ⋯ menu

  switch (action) {
    case 'like': like(card, post); break;
    case 'slide': slide(card, Number(e.target.closest('[data-dir]').dataset.dir)); break;
    case 'share': share(post); break;
    case 'delete-post': deletePost(card, post, onDeleted); break;
    case 'toggle-comments': {
      const box = $('.comments', card);
      box.hidden = !box.hidden;
      if (!box.hidden) $('input', box).focus();
      break;
    }
    case 'more':
      $('.desc', card).textContent = post.description;
      e.target.remove();
      break;
    case 'delete-comment': deleteComment(card, post, e.target.closest('[data-comment-id]').dataset.commentId); break;
    default: break;
  }
}

/** Double-click a photo to like it (with a heart animation). */
export function handleFeedDoubleClick(e) {
  const carousel = e.target.closest('.carousel');
  if (!carousel) return;
  const card = carousel.closest('[data-post]');
  const post = postsById.get(card.dataset.post);
  const heart = $('.heart-burst', carousel);
  heart.classList.remove('show');
  void heart.offsetWidth; // restart the CSS animation
  heart.classList.add('show');
  if (!isLiked(post)) like(card, post);
}

export async function handleFeedSubmit(e) {
  const form = e.target.closest('[data-action-form="comment"]');
  if (!form) return;
  e.preventDefault();
  const card = form.closest('[data-post]');
  const post = postsById.get(card.dataset.post);
  const input = form.elements.text;
  const text = input.value.trim();
  if (!text) return;

  input.disabled = true;
  try {
    const { data } = await api.post(`/posts/${post._id}/comment`, { text });
    post.comments = [...(post.comments || []), data];
    $('.no-comments', card)?.remove();
    $('.comment-list', card).insertAdjacentHTML('beforeend', commentHTML(post, data));
    $('[data-action="toggle-comments"] span', card).textContent = post.comments.length;
    input.value = '';
    refreshIcons();
  } catch (err) {
    toast(err.message || 'Could not add comment', 'error');
  } finally {
    input.disabled = false;
    input.focus();
  }
}

async function deleteComment(card, post, commentId) {
  try {
    await api.delete(`/posts/${post._id}/comment/${commentId}`);
    post.comments = post.comments.filter((c) => c._id !== commentId);
    $(`[data-comment="${commentId}"]`, card)?.remove();
    $('[data-action="toggle-comments"] span', card).textContent = post.comments.length;
  } catch (err) {
    toast(err.message || 'Could not delete comment', 'error');
  }
}
