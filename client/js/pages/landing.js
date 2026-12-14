/**
 * landing.js — public landing page.
 *  1. Logged-in visitors go straight to their dashboard.
 *  2. Load platform-wide stats and count them up.
 *  3. Build the "Platform" pillars from a data array.
 *  4. Auth modal with three tabs: Sign In, Sign Up, Admin (+ Google).
 */
import { api } from '../core/api.js';
import { isLoggedIn, getUser, loginWithEmail, registerWithEmail, loginWithGoogle, adminLogin } from '../core/auth.js';
import { firebaseMessage } from '../core/firebase.js';
import { $, $$, icon, refreshIcons, countUp, initReveal, openModal, setLoading } from '../core/ui.js';

// 1. Already signed in → skip the marketing page
if (isLoggedIn()) {
  window.location.replace(getUser()?.role === 'admin' ? '/admin' : '/dashboard');
}

/* ---------------- Static content ---------------- */

const PROCESS_STEPS = ['Capture', 'Verify', 'Earn', 'Restore'];

const PILLARS = [
  {
    label: 'Verification', icon: 'brain', title: 'Gemini Vision authenticity check',
    description: 'Every photo is classified, scored, and screened for AI-generated fraud before a single credit is issued.',
    specLabel: 'Avg. decision', spec: '< 6 seconds',
  },
  {
    label: 'Provenance', icon: 'map-pin', title: 'EXIF + GPS metadata anchoring',
    description: 'Submissions are pinned to camera-derived coordinates and timestamps — not user-entered claims.',
    specLabel: 'Anchored to', spec: 'Device EXIF',
  },
  {
    label: 'Restoration', icon: 'hand-heart', title: 'Verified NGO redemption network',
    description: 'Earned credits convert into on-ground tree plantations through NGO Darpan-listed partner organizations.',
    specLabel: 'Partners', spec: 'Darpan-verified',
  },
  {
    label: 'Community', icon: 'users', title: 'Hyper-local civic cohorts',
    description: 'Form neighbourhood groups, surface high-impact contributors, and rally citizens around measurable action.',
    specLabel: 'Scope', spec: 'Ward-level',
  },
];

const AUTH_TABS = {
  signin: {
    title: 'Welcome back', sub: 'Sign in to continue your civic journey', icon: 'sprout',
    switchText: 'New here?', switchLabel: 'Create an account', switchTo: 'signup',
  },
  signup: {
    title: 'Join CivicSetu', sub: 'Create your account in seconds', icon: 'sprout',
    switchText: 'Already a citizen?', switchLabel: 'Sign in', switchTo: 'signin',
  },
  admin: {
    title: 'Admin Portal', sub: 'Restricted — authorized officers only', icon: 'shield-user',
    switchText: 'Not an admin?', switchLabel: 'Citizen sign in', switchTo: 'signin',
  },
};

/* ---------------- 2. Live stats ---------------- */

async function loadStats() {
  try {
    const { data } = await api.get('/analytics/global-impact');
    $$('[data-stat]').forEach((el) => countUp(el, data[el.dataset.stat] || 0));
  } catch {
    /* stats are decorative — keep the zeros */
  }
}

/* ---------------- 3. Pillars + process strip ---------------- */

function renderPlatform() {
  $('#process-steps').innerHTML = PROCESS_STEPS.map((step, i) => `
    <span class="process-step"><b>0${i + 1}</b> ${step}</span>
    ${i < PROCESS_STEPS.length - 1 ? icon('chevron-right') : ''}`).join('');

  $('#pillars').innerHTML = PILLARS.map((p) => `
    <div class="pillar reveal">
      <span class="pillar-icon">${icon(p.icon)}</span>
      <div>
        <p class="pillar-label">${p.label}</p>
        <h3 class="pillar-title">${p.title}</h3>
        <p class="pillar-desc">${p.description}</p>
      </div>
      <div class="pillar-spec"><p>${p.specLabel}</p><p>${p.spec}</p></div>
    </div>`).join('');
}

/* ---------------- 4. Auth modal ---------------- */

function openAuth(tab) {
  const modal = openModal($('#auth-template').innerHTML);
  showTab(modal, tab);

  // Tab buttons + "switch" link at the bottom
  modal.addEventListener('click', (e) => {
    const target = e.target.closest('[data-tab]');
    if (target) showTab(modal, target.dataset.tab);
  });

  $$('form', modal).forEach((form) => form.addEventListener('submit', (e) => handleSubmit(e, modal)));
  $('#google-btn', modal).addEventListener('click', (e) => runAuth(e.currentTarget, modal, () => loginWithGoogle()));
}

/** Show one form and update the heading, icon and switch link. */
function showTab(modal, tab) {
  const info = AUTH_TABS[tab];
  $$('.tab', modal).forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $$('.auth-form', modal).forEach((f) => { f.hidden = f.dataset.form !== tab; });
  $('#google-block', modal).hidden = tab === 'admin';
  $('#auth-title', modal).textContent = info.title;
  $('#auth-sub', modal).textContent = info.sub;
  $('#auth-icon', modal).innerHTML = icon(info.icon);
  $('#auth-switch', modal).innerHTML = `${info.switchText} <button type="button" data-tab="${info.switchTo}">${info.switchLabel}</button>`;
  $('#auth-error', modal).hidden = true;
  refreshIcons();
  $('.auth-form:not([hidden]) input', modal)?.focus();
}

function handleSubmit(event, modal) {
  event.preventDefault();
  const form = event.target;
  const values = Object.fromEntries(new FormData(form));
  const button = $('button[type="submit"]', form);

  const actions = {
    signin: () => loginWithEmail(values.email.trim(), values.password),
    signup: () => registerWithEmail(values.name.trim(), values.email.trim(), values.password),
    admin: () => adminLogin(values.email.trim(), values.password),
  };
  runAuth(button, modal, actions[form.dataset.form], form.dataset.form === 'admin' ? '/admin' : '/dashboard');
}

/** Run a login function with a loading button and friendly error message. */
async function runAuth(button, modal, loginFn, redirectTo = '/dashboard') {
  const errorBox = $('#auth-error', modal);
  errorBox.hidden = true;
  setLoading(button, true, 'Please wait…');
  try {
    await loginFn();
    window.location.assign(redirectTo);
  } catch (err) {
    // The user simply closed the Google pop-up — not an error worth showing
    if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') {
      setLoading(button, false);
      return;
    }
    errorBox.textContent = err.code ? firebaseMessage(err) : err.message;
    errorBox.hidden = false;
    setLoading(button, false);
  }
}

/* ---------------- Start ---------------- */

document.addEventListener('click', (e) => {
  const trigger = e.target.closest('[data-auth]');
  if (trigger) openAuth(trigger.dataset.auth);
});

// Stagger the stat cards (sets --i on each child)
$$('#impact-stats > *').forEach((card, i) => card.style.setProperty('--i', i));

renderPlatform();
refreshIcons();
initReveal();
loadStats();

// Allow links like /?auth=signin (used by other pages) to open the modal directly
const requestedTab = new URLSearchParams(location.search).get('auth');
if (AUTH_TABS[requestedTab]) openAuth(requestedTab);

