/**
 * ActivityFeed.jsx — React port of panels/activity.js (Post 5.2)
 *
 * Uses BroadcastChannel (the Post 3.2 strategy) for cross-tab sync.
 * The channel is set up in useEffect and torn down on unmount.
 *
 * Thread model (unchanged):
 *   BroadcastChannel fires events to sibling tabs.
 *   New tabs start from local INITIAL_ITEMS seed (no backfill).
 */

import { useState, useEffect, useCallback, useRef } from 'react';

const INITIAL_ITEMS = [
  { id: 1, user: 'Alice Chen', action: 'completed',          issue: 'PROJ-003', detail: 'Auth service',          time: '2m ago',  unread: true  },
  { id: 2, user: 'Bob Smith',  action: 'moved to In Review',  issue: 'PROJ-006', detail: 'Import CSV parser',     time: '8m ago',  unread: true  },
  { id: 3, user: 'Carol Lee',  action: 'commented on',        issue: 'PROJ-007', detail: 'Gantt chart component', time: '15m ago', unread: true  },
  { id: 4, user: 'Dan Park',   action: 'started',             issue: 'PROJ-008', detail: 'Activity feed',         time: '1h ago',  unread: false },
  { id: 5, user: 'Alice Chen', action: 'assigned PROJ-009 to you', issue: 'PROJ-009', detail: 'Cross-tab sync',   time: '2h ago',  unread: false },
  { id: 6, user: 'Bob Smith',  action: 'updated estimate on', issue: 'PROJ-010', detail: 'Performance audit',     time: '3h ago',  unread: false },
];

export function ActivityFeed() {
  const [items, setItems] = useState(() => INITIAL_ITEMS.map(i => ({ ...i })));
  const channelRef = useRef(null);

  useEffect(() => {
    const channel = new BroadcastChannel('taskflow-activity');
    channelRef.current = channel;

    channel.onmessage = ({ data }) => {
      if (data.type === 'mark-read') {
        setItems(prev => prev.map(i => ({ ...i, unread: false })));
      }
    };

    return () => {
      channel.close();
      channelRef.current = null;
    };
  }, []);

  const markAllRead = useCallback(() => {
    setItems(prev => prev.map(i => ({ ...i, unread: false })));
    channelRef.current?.postMessage({ type: 'mark-read' });
  }, []);

  const unreadCount = items.filter(i => i.unread).length;

  return (
    <section className="panel" id="panel-activity">
      <div className="panel-header">
        <div className="panel-title-group">
          <h2 className="panel-title">
            Activity
            {unreadCount > 0 && (
              <span className="badge" style={{ marginLeft: '0.4rem' }}>{unreadCount}</span>
            )}
          </h2>
          <span className="panel-sub">Teammate updates</span>
        </div>
        <button className="btn btn--sm btn--ghost" onClick={markAllRead}>
          Mark all read
        </button>
      </div>
      <div className="panel-body">
        <ul className="activity-list" id="activity-list" role="list">
          {items.map(item => {
            const initial = item.user.split(' ').map(w => w[0]).join('').slice(0, 2).toUpperCase();
            return (
              <li key={item.id} className={`activity-item${item.unread ? ' activity-item--unread' : ''}`}>
                <div className="activity-avatar" title={item.user}>{initial}</div>
                <div className="activity-body">
                  <span className="activity-user">{item.user}</span>
                  {' '}{item.action}{' '}
                  <span className="activity-issue">{item.issue}</span>
                  <em style={{ color: 'var(--text-faint)', fontStyle: 'normal' }}>
                    {' · '}{item.detail}
                  </em>
                  <span className="activity-time">{item.time}</span>
                </div>
                {item.unread && <div className="activity-dot" aria-label="Unread" />}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
