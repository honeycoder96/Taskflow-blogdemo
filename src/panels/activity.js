/**
 * Activity feed — cross-tab task update notifications.
 *
 * CURRENT STATE (main branch): "Mark all read" only clears the badge in
 * the current tab. Open a second tab and the badge stays. This is broken.
 *
 * TODO [Post 3.1 — post/06-*]: Replace with a SharedWorker that holds a
 *   single unread-count and broadcasts state to all connected tabs.
 *
 * TODO [Post 3.2 — post/07-*]: Simpler option for fire-and-forget: replace
 *   with BroadcastChannel.postMessage({ type: 'mark-read' }).
 *   The /broadcast-logout route on that branch shows the same pattern.
 */

const ACTIVITY_ITEMS = [
  {
    id: 1,
    user: 'Alice Chen',
    action: 'completed',
    issue: 'PROJ-003',
    detail: 'Auth service',
    time: '2m ago',
    unread: true,
  },
  {
    id: 2,
    user: 'Bob Smith',
    action: 'moved to In Review',
    issue: 'PROJ-006',
    detail: 'Import CSV parser',
    time: '8m ago',
    unread: true,
  },
  {
    id: 3,
    user: 'Carol Lee',
    action: 'commented on',
    issue: 'PROJ-007',
    detail: 'Gantt chart component',
    time: '15m ago',
    unread: true,
  },
  {
    id: 4,
    user: 'Dan Park',
    action: 'started',
    issue: 'PROJ-008',
    detail: 'Activity feed',
    time: '1h ago',
    unread: false,
  },
  {
    id: 5,
    user: 'Alice Chen',
    action: 'assigned PROJ-009 to you',
    issue: 'PROJ-009',
    detail: 'Cross-tab sync',
    time: '2h ago',
    unread: false,
  },
  {
    id: 6,
    user: 'Bob Smith',
    action: 'updated estimate on',
    issue: 'PROJ-010',
    detail: 'Performance audit',
    time: '3h ago',
    unread: false,
  },
];

let items = ACTIVITY_ITEMS.map(i => ({ ...i }));

export function initActivityPanel() {
  renderActivity(items);
  updateBadge(items);

  // TODO [Post 3.1]: replace the in-memory items array with a SharedWorker connection
  //
  //   const worker = new SharedWorker(
  //     new URL('../workers/shared-state.worker.js', import.meta.url)
  //   );
  //   worker.port.start();
  //   worker.port.postMessage({ type: 'mark-read' });
  //   worker.port.onmessage = ({ data }) => {
  //     items = data.items;
  //     renderActivity(items);
  //     updateBadge(items);
  //   };
  //   // This makes mark-read sync to all open tabs instantly.
  const markReadBtn = document.getElementById('mark-read');
  markReadBtn.addEventListener('click', () => {
    // ── Main-thread only — does not sync to other tabs ─────────────────────
    // TODO [Post 3.2]: replace with:
    //   channel.postMessage({ type: 'mark-read' });
    items = items.map(i => ({ ...i, unread: false }));
    renderActivity(items);
    updateBadge(items);
    // ────────────────────────────────────────────────────────────────────────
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
          <em style="color:var(--text-faint);font-style:normal"> · ${item.detail}</em>
          <span class="activity-time">${item.time}</span>
        </div>
        ${item.unread ? '<div class="activity-dot" aria-label="Unread"></div>' : ''}
      </li>
    `;
  }).join('');
}

function updateBadge(items) {
  const badge    = document.getElementById('activity-badge');
  const unreadN  = items.filter(i => i.unread).length;

  if (unreadN > 0) {
    badge.textContent = unreadN;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}
