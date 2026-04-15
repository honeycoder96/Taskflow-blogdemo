// [Architecture note] Post 3.1: SharedWorker. Single instance, multiple MessagePorts.
// Ownership: one worker instance shared across all tabs; each tab gets its own port.
// Data flow: tab → port.postMessage → worker → ports.forEach(broadcast) → all tabs
/**
 * shared-state.worker.js — SharedWorker (Post 3.1)
 *
 * One instance of this worker is shared across every tab that connects to it.
 * It holds the single source of truth for activity state.
 *
 * Inbound messages (from any tab's port):
 *   { type: 'mark-read' }               — mark all items unread: false
 *   { type: 'new-activity', item: {...} } — prepend a new item
 *
 * Outbound messages (broadcast to ALL connected ports):
 *   { type: 'state', items: [...] }      — full canonical state snapshot
 *
 * On connect: the new port immediately receives the current state so it
 * renders correctly even if another tab already modified things.
 *
 * Key difference from a Dedicated Worker:
 *   self.onconnect fires per tab — each tab gets its own MessagePort.
 *   There is no self.onmessage at the top level; messages arrive on ports.
 */

// ── Shared state (lives only in this worker, shared across all tabs) ──────────

const INITIAL_ITEMS = [
  { id: 1, user: 'Alice Chen', action: 'completed',         issue: 'PROJ-003', detail: 'Auth service',         time: '2m ago',  unread: true  },
  { id: 2, user: 'Bob Smith',  action: 'moved to In Review', issue: 'PROJ-006', detail: 'Import CSV parser',    time: '8m ago',  unread: true  },
  { id: 3, user: 'Carol Lee',  action: 'commented on',       issue: 'PROJ-007', detail: 'Gantt chart component', time: '15m ago', unread: true  },
  { id: 4, user: 'Dan Park',   action: 'started',            issue: 'PROJ-008', detail: 'Activity feed',        time: '1h ago',  unread: false },
  { id: 5, user: 'Alice Chen', action: 'assigned PROJ-009 to you', issue: 'PROJ-009', detail: 'Cross-tab sync', time: '2h ago',  unread: false },
  { id: 6, user: 'Bob Smith',  action: 'updated estimate on', issue: 'PROJ-010', detail: 'Performance audit',   time: '3h ago',  unread: false },
];

let items = INITIAL_ITEMS.map(i => ({ ...i }));

// Set of every active MessagePort (one per connected tab/window)
const ports = new Set();

// ── Connection handler ────────────────────────────────────────────────────────

self.onconnect = (connectEvent) => {
  const port = connectEvent.ports[0];
  ports.add(port);
  port.start();

  // Send the current canonical state immediately so this tab is in sync
  port.postMessage({ type: 'state', items });

  port.onmessage = ({ data }) => {
    switch (data.type) {
      case 'mark-read':
        items = items.map(item => ({ ...item, unread: false }));
        broadcast({ type: 'state', items });
        break;

      case 'new-activity':
        items = [{ ...data.item, id: Date.now(), unread: true }, ...items];
        broadcast({ type: 'state', items });
        break;
    }
  };

  // Clean up disconnected ports to avoid leaking memory on long sessions
  port.onmessageerror = () => ports.delete(port);
};

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Post a message to every connected port (every open tab). */
function broadcast(message) {
  for (const port of ports) {
    try {
      port.postMessage(message);
    } catch {
      // Port may have been closed without triggering onmessageerror
      ports.delete(port);
    }
  }
}
