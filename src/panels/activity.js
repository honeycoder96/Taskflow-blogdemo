/**
 * Activity feed — cross-tab sync via SharedWorker (Post 3.1).
 *
 * BEFORE (main branch): in-memory items array, mark-read only clears the
 *   badge in the current tab. Second tab is unaffected.
 * AFTER  (this branch): a SharedWorker holds the single source of truth.
 *   Marking all read in one tab immediately clears the badge in every other
 *   tab — they all receive the broadcast from the shared worker.
 *
 * Key APIs introduced:
 *   new SharedWorker(url)    — one instance shared across all same-origin tabs
 *   worker.port.start()      — required before sending/receiving messages
 *   worker.port.postMessage  — send to the shared worker
 *   worker.port.onmessage    — receive broadcasts from the shared worker
 */

const sharedWorker = new SharedWorker(
  new URL('../workers/shared-state.worker.js', import.meta.url)
);
sharedWorker.port.start();

export function initActivityPanel() {
  // Receive canonical state from the SharedWorker
  // Fires immediately on connect (worker sends current state) and on every broadcast
  sharedWorker.port.onmessage = ({ data }) => {
    if (data.type === 'state') {
      renderActivity(data.items);
      updateBadge(data.items);
    }
  };

  const markReadBtn = document.getElementById('mark-read');
  markReadBtn.addEventListener('click', () => {
    // Tell the SharedWorker — it will mark all items read and broadcast
    // the updated state to every connected tab (including this one)
    sharedWorker.port.postMessage({ type: 'mark-read' });
  });
}

// ── Render ────────────────────────────────────────────────────────────────────

function renderActivity(items) {
  const list = document.getElementById('activity-list');

  list.innerHTML = items.map(item => {
    const initial = item.user.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
    return `
      <li class="activity-item ${item.unread ? 'activity-item--unread' : ''}">
        <div class="activity-avatar" title="${item.user}">${initial}</div>
        <div class="activity-body">
          <span class="activity-user">${item.user}</span>
          ${item.action}
          <span class="activity-issue">${item.issue}</span>
          <em style="color:var(--text-faint);font-style:normal"> &middot; ${item.detail}</em>
          <span class="activity-time">${item.time}</span>
        </div>
        ${item.unread ? '<div class="activity-dot" aria-label="Unread"></div>' : ''}
      </li>
    `;
  }).join('');
}

function updateBadge(items) {
  const badge   = document.getElementById('activity-badge');
  const unreadN = items.filter(i => i.unread).length;

  if (unreadN > 0) {
    badge.textContent = unreadN;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}
