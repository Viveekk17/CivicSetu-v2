/**
 * chatbot.js — floating "CivicSetu Assistant" (Gemini on the server).
 *
 * The widget is a single <div class="chatbot"> appended to <body>.
 * State is shown with CSS classes:
 *   .open       → chat window visible
 *   .minimized  → only the window header is visible
 */
import { api } from '../core/api.js';
import { isLoggedIn } from '../core/auth.js';
import { $, esc, icon, refreshIcons } from '../core/ui.js';

const WELCOME = "Namaste! I'm your CivicSetu Assistant. How can I help you today? You can ask me about your ticket status by typing something like 'Status of TKT-123456'.";

let root;
let messagesBox;
let historyLoaded = false;
let busy = false;

/** Escape the text, then turn **bold** into <strong>bold</strong>. */
function formatMessage(text) {
  return esc(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
}

function addMessage(type, text) {
  const div = document.createElement('div');
  div.className = `msg ${type}`;
  div.innerHTML = formatMessage(text || '');
  messagesBox.appendChild(div);
  messagesBox.scrollTop = messagesBox.scrollHeight;
}

function showTyping(show) {
  $('#chat-typing')?.remove();
  if (!show) return;
  messagesBox.insertAdjacentHTML('beforeend', '<div class="msg bot" id="chat-typing"><span class="typing"><i></i><i></i><i></i></span></div>');
  messagesBox.scrollTop = messagesBox.scrollHeight;
}

/** Previous conversation is loaded the first time the chat is opened. */
async function loadHistory() {
  if (historyLoaded || !isLoggedIn()) return;
  historyLoaded = true;
  try {
    const { data } = await api.get('/chat/history');
    data.forEach((m) => addMessage(m.type, m.text));
  } catch {
    /* history is optional — ignore errors */
  }
}

function setOpen(open) {
  root.classList.toggle('open', open);
  root.classList.remove('minimized');
  $('.chat-toggle', root).innerHTML = icon(open ? 'x' : 'bot');
  refreshIcons();
  if (open) {
    loadHistory();
    $('#chat-input').focus();
  }
}

async function sendMessage(event) {
  event.preventDefault();
  const input = $('#chat-input');
  const text = input.value.trim();
  if (!text || busy) return;

  input.value = '';
  addMessage('user', text);
  busy = true;
  showTyping(true);

  try {
    const { data } = await api.post('/chat', { message: text });
    addMessage('bot', data.response);
  } catch (err) {
    addMessage('bot', err.status
      ? 'I encountered an error while processing your request. Please try again later.'
      : "I'm having trouble connecting to the server. Please check if the backend is running.");
  } finally {
    busy = false;
    showTyping(false);
  }
}

export function initChatbot() {
  if ($('.chatbot')) return; // already on the page

  root = document.createElement('div');
  root.className = 'chatbot';
  root.innerHTML = `
    <div class="chat-window" role="dialog" aria-label="CivicSetu Assistant">
      <div class="chat-head">
        <div class="flex items-center gap-sm">
          <span class="chat-avatar">${icon('bot')}</span>
          <div>
            <p class="bold small">CivicSetu Assistant</p>
            <p class="tiny flex items-center gap-xs" style="opacity:.85"><span class="live-dot"></span> Online</p>
          </div>
        </div>
        <div class="flex gap-xs">
          <button class="icon-btn" id="chat-min" aria-label="Minimise">${icon('minus')}</button>
          <button class="icon-btn" id="chat-close" aria-label="Close">${icon('x')}</button>
        </div>
      </div>
      <div class="chat-messages" id="chat-messages"></div>
      <form class="chat-form" id="chat-form">
        <input class="input" id="chat-input" placeholder="Type your message..." autocomplete="off" maxlength="500">
        <button class="btn btn-primary" type="submit" aria-label="Send">${icon('send')}</button>
      </form>
    </div>
    <button class="chat-toggle" aria-label="Open assistant">${icon('bot')}</button>`;
  document.body.appendChild(root);

  messagesBox = $('#chat-messages');
  addMessage('bot', WELCOME);

  $('.chat-toggle', root).addEventListener('click', () => setOpen(!root.classList.contains('open')));
  $('#chat-close').addEventListener('click', () => setOpen(false));
  $('#chat-min').addEventListener('click', () => root.classList.toggle('minimized'));
  $('.chat-head', root).addEventListener('click', (e) => {
    if (root.classList.contains('minimized') && !e.target.closest('button')) root.classList.remove('minimized');
  });
  $('#chat-form').addEventListener('submit', sendMessage);

  refreshIcons();
}
