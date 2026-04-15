/**
 * Activity feed — cross-tab sync with two strategies (Post 3.2).
 *
 * SYNC_STRATEGY controls which cross-tab mechanism is used:
 *
 *   'shared-worker'    (Post 3.1) — SharedWorker holds canonical state,
 *                                   broadcasts to all ports on every change.
 *                                   New tabs receive current state on connect.
 *
 *   'broadcast-channel' (Post 3.2) — BroadcastChannel fires events to sibling
 *                                    tabs. Simpler, no worker file, but new tabs
 *                                    start from local state (no shared memory).
 *
 * Switch the constant below to compare the two approaches side-by-side.
 */

// ── Strategy selector ─────────────────────────────────────────────────────────
const SYNC_STRATEGY = 'broadcast-channel'; // 'shared-worker' | 'broadcast-channel'

// ── Initial local state (used as seed for broadcast-channel strategy) ─────────
const INITIAL_ITEMS = [
  { id: 1, user: 'Alice Chen', action: 'completed',          issue: 'PROJ-003', detail: 'Auth service',          time: '2m ago',  unread: true  },
  { id: 2, user: 'Bob Smith',  action: 'moved to In Review',  issue: 'PROJ-006', detail: 'Import CSV parser',     time: '8m ago',  unread: true  },
  { id: 3, user: 'Carol Lee',  action: 'commented on',        issue: 'PROJ-007', detail: 'Gantt chart component', time: '15m ago', unread: true  },
  { id: 4, user: 'Dan Park',   action: 'started',             issue: 'PROJ-008', detail: 'Activity feed',         time: '1h ago',  unread: false },
  { id: 5, user: 'Alice Chen', action: 'assigned PROJ-009 to you', issue: 'PROJ-009', detail: 'Cross-tab sync',   time: '2h ago',  unread: false },
  { id: 6, user: 'Bob Smith',  action: 'updated estimate on', issue: 'PROJ-010', detail: 'Performance audit',     time: '3h ago',  unread: false },
];

// ── Init ──────────────────────────────────────────────────────────────────────

export function initActivityPanel() {
  if (SYNC_STRATEGY === 'shared-worker') {
    initWithSharedWorker();
  } else {
    initWithBroadcastChannel();
  }
}

// ── Strategy A: SharedWorker (Post 3.1) ───────────────────────────────────────

function initWithSharedWorker() {
  const worker = new SharedWorker(
    new URL('../workers/shared-state.worker.js', import.meta.url)
  );
  worker.port.start();

  worker.port.onmessage = ({ data }) => {
    if (data.type === 'state') {
      renderActivity(data.items);
      updateBadge(data.items);
    }
  };

  document.getElementById('mark-read').addEventListener('click', () => {
    worker.port.postMessage({ type: 'mark-read' });
  });
}

// ── Strategy B: BroadcastChannel (Post 3.2) ───────────────────────────────────

function initWithBroadcastChannel() {
  // Local state — each tab starts with the seed; BroadcastChannel keeps them
  // in sync going forward but does NOT backfill a freshly opened tab
  let items = INITIAL_ITEMS.map(i => ({ ...i }));

  const channel = new BroadcastChannel('taskflow-activity');

  // Receive events from other tabs
  channel.onmessage = ({ data }) => {
    if (data.type === 'mark-read') {
      items = items.map(i => ({ ...i, unread: false }));
      renderActivity(items);
      updateBadge(items);
    }
  };

  // Initial render from local state
  renderActivity(items);
  updateBadge(items);

  document.getElementById('mark-read').addEventListener('click', () => {
    // Update this tab immediately (BroadcastChannel doesn't echo to sender)
    items = items.map(i => ({ ...i, unread: false }));
    renderActivity(items);
    updateBadge(items);
    // Notify all other tabs
    channel.postMessage({ type: 'mark-read' });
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
