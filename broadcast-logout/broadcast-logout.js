/**
 * broadcast-logout.js — BroadcastChannel cross-tab logout demo (Post 3.2)
 *
 * BroadcastChannel is the simplest cross-tab messaging primitive:
 *   - No worker file needed — the channel lives on the main thread
 *   - All same-origin tabs/windows sharing the same channel name receive
 *     every postMessage, including the sender itself (unlike SharedWorker)
 *   - Ideal for fire-and-forget events (logout, theme change, cache bust)
 *     where you don't need shared state or bidirectional sync
 *
 * Key API:
 *   const ch = new BroadcastChannel('channel-name')
 *   ch.postMessage({ type: 'event' })   — send to all tabs on this channel
 *   ch.onmessage = ({ data }) => { }    — receive from OTHER tabs on this channel
 *   ch.close()                          — unsubscribe (GC-safe)
 */

import '/src/style.css';

const CHANNEL = 'taskflow-auth';
const channel = new BroadcastChannel(CHANNEL);

// ── Simulated session ─────────────────────────────────────────────────────────
// In a real app this would be a cookie/localStorage flag; here it's just a var
let loggedIn = true;

// ── DOM refs ──────────────────────────────────────────────────────────────────
const loginBtn  = document.getElementById('login-btn');
const logoutBtn = document.getElementById('logout-btn');
const statusEl  = document.getElementById('auth-status');
const logEl     = document.getElementById('event-log');

// ── Render initial state ──────────────────────────────────────────────────────
renderState();

// ── Button handlers ───────────────────────────────────────────────────────────

loginBtn.addEventListener('click', () => {
  loggedIn = true;
  renderState();
  channel.postMessage({ type: 'login', ts: Date.now() });
  addLog('sent', 'login', 'this tab');
});

logoutBtn.addEventListener('click', () => {
  loggedIn = false;
  renderState();
  channel.postMessage({ type: 'logout', ts: Date.now() });
  addLog('sent', 'logout', 'this tab');
});

// ── Cross-tab listener ────────────────────────────────────────────────────────
// NOTE: BroadcastChannel.onmessage does NOT fire in the tab that sent the
// message — only in other tabs. That's why we update state synchronously above
// in the button handler, then broadcast to the rest.

channel.onmessage = ({ data }) => {
  if (data.type === 'logout') {
    loggedIn = false;
    renderState();
    addLog('received', 'logout', 'another tab');
  } else if (data.type === 'login') {
    loggedIn = true;
    renderState();
    addLog('received', 'login', 'another tab');
  }
};

channel.onmessageerror = (err) => {
  console.error('[broadcast-logout] Message error:', err);
};

// ── Render helpers ────────────────────────────────────────────────────────────

function renderState() {
  loginBtn.disabled  = loggedIn;
  logoutBtn.disabled = !loggedIn;

  statusEl.textContent  = loggedIn ? 'Logged in' : 'Logged out';
  statusEl.dataset.auth = loggedIn ? 'in' : 'out';
}

function addLog(direction, type, source) {
  const time = new Date().toLocaleTimeString('en', { hour12: false });
  const row  = document.createElement('div');
  row.className = `log-row log-row--${direction}`;
  row.innerHTML = `
    <span class="log-time">${time}</span>
    <span class="log-dir">${direction === 'sent' ? '&uarr; sent' : '&darr; received'}</span>
    <span class="log-type">${type}</span>
    <span class="log-source">from ${source}</span>
  `;
  logEl.prepend(row);
}
