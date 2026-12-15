/**
 * about.js — About page.
 * Most content is static HTML. This script only:
 *   1. loads live platform numbers (GET /analytics/global-impact)
 *   2. renders the "How to use" guide tabs
 *   3. starts the scroll-reveal animations
 */
import { api } from '../core/api.js';
import { $, $$, esc, icon, setHTML, statCard, runCountUps, stagger, initReveal } from '../core/ui.js';
import { initLayout } from '../components/layout.js';

const GUIDES = [
  {
    id: 'upload', title: 'Upload an activity', icon: 'upload', color: '#998fc7',
    steps: [
      ['map-pin', 'Open Upload. The app detects your GPS location and turns it into a place name.'],
      ['camera', 'Take the Before photo with the in-app camera or pick one from your gallery.'],
      ['history', 'Not ready for the After photo? Save a draft — it is kept in your browser and can be resumed from your Dashboard.'],
      ['recycle', 'After the cleanup, resume the draft and take the After photo of the same spot.'],
      ['users', 'Tag co-participants, or choose Community / NGO mode for large group cleanups.'],
      ['brain', 'Tap Analyze. After a duplicate check, both photos are verified by AI.'],
      ['circle-check', 'Review the category, estimated weight and credits, then submit. An admin confirms it and credits reach your wallet.'],
    ],
  },
  {
    id: 'redeem', title: 'Redeem credits', icon: 'gift', color: '#f59e0b',
    steps: [
      ['coins', 'Open Redeem. Your current balance is shown at the top.'],
      ['layers', 'Choose a category: Environment, Transport, Utilities, Goodies or Recognition.'],
      ['search', 'Search or sort the rewards — affordable ones come first.'],
      ['gift', 'Click Redeem. A dialog shows the cost and your balance after redemption.'],
      ['tree-pine', 'Trees become planting requests for partner NGOs — track them from the trees menu in the header.'],
      ['shopping-bag', 'Other rewards go into your Bag in the header — use them when you need them.'],
    ],
  },
  {
    id: 'feed', title: 'Public feed', icon: 'rss', color: '#14248a',
    steps: [
      ['newspaper', 'Open Public Feed to see verified civic actions from across India.'],
      ['filter', 'Switch between All posts and My Posts, search, or sort by recent, top or trending.'],
      ['heart', 'Like and comment on posts — double-click a photo to like it.'],
      ['share-2', 'Share a post with friends using your device\'s share menu.'],
      ['upload', 'When uploading, turn on "Share to feed" with a caption to publish directly.'],
    ],
  },
  {
    id: 'report', title: 'Report an issue', icon: 'triangle-alert', color: '#ef4444',
    steps: [
      ['circle-alert', 'Go to Report Issue and choose a category.'],
      ['building-2', 'Civic Issue — real-world problems: garbage dumping, water pollution, civic negligence.'],
      ['laptop', 'Platform Issue — app problems: stuck submissions, credit mismatches, bugs.'],
      ['list-checks', 'Pick the issue type and severity, then describe it (at least 10 characters).'],
      ['camera', 'Attach a photo (max 5 MB) — a screenshot or a real photo of the site.'],
      ['ticket', 'Submit and keep your ticket ID. Track progress anytime in My Tickets.'],
    ],
  },
  {
    id: 'community', title: 'Communities & NGOs', icon: 'users', color: '#998fc7',
    steps: [
      ['users', 'Visit Community to discover local groups — RWAs, eco-clubs and neighbourhood teams.'],
      ['user-plus', 'Join instantly, or create your own group and add members.'],
      ['trophy', 'Communities are ranked by the combined impact of their members.'],
      ['hand-heart', 'Verified NGOs are listed on the NGOs page — join one to tag it on large cleanups.'],
      ['upload', 'Tag your community or NGO when uploading to credit the cleanup to your group.'],
    ],
  },
  {
    id: 'analytics', title: 'Analytics', icon: 'chart-column', color: '#6366f1',
    steps: [
      ['chart-line', 'Open Analytics to see your civic impact with interactive charts.'],
      ['leaf', 'Track credits earned over the last 24 hours, week, month or year.'],
      ['chart-pie', 'See submissions by category and your monthly activity.'],
      ['star', 'The leaderboard shows your rank among all CivicSetu users.'],
      ['award', 'Your rank (Beginner → Warrior → Hero → Champion) grows with your credits.'],
    ],
  },
];

let activeGuide = 'upload';

function renderGuide() {
  setHTML($('#howto-tabs'), GUIDES.map((g) => `
    <button class="chip ${g.id === activeGuide ? 'active' : ''}" data-guide="${g.id}">${icon(g.icon)} ${g.title}</button>`).join(''));

  const guide = GUIDES.find((g) => g.id === activeGuide);
  const list = $('#howto-steps');
  list.style.setProperty('--c', guide.color);
  setHTML(list, guide.steps.map(([iconName, text], i) => `
    <li style="--i:${i}">${icon(iconName)}<span>${esc(text)}</span></li>`).join(''));
}

async function loadStats() {
  const box = $('#stats');
  try {
    const { data } = await api.get('/analytics/global-impact');
    setHTML(box, [
      statCard({ label: 'Civic actions', value: data.civicActions, iconName: 'circle-check', color: '#998fc7' }),
      statCard({ label: 'Active citizens', value: data.activeCitizens, iconName: 'users', color: '#14248a' }),
      statCard({ label: 'Trees planted', value: data.treesPlanted, iconName: 'tree-pine', color: '#22c55e' }),
      statCard({ label: 'Credits redeemed', value: data.creditsRedeemed, iconName: 'coins', color: '#f59e0b' }),
    ].join(''));
    stagger(box);
    runCountUps(box);
  } catch {
    box.closest('section').hidden = true; // the rest of the page still works
  }
}

function start() {
  renderGuide();
  $('#howto-tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('[data-guide]');
    if (!tab || tab.dataset.guide === activeGuide) return;
    activeGuide = tab.dataset.guide;
    renderGuide();
  });

  // Only one FAQ answer open at a time
  $$('.faq details').forEach((item) => item.addEventListener('toggle', () => {
    if (item.open) $$('.faq details[open]').forEach((other) => { if (other !== item) other.open = false; });
  }));

  loadStats();
  initReveal();
}

if (initLayout('about')) start();
