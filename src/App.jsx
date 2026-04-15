/**
 * App.jsx — root React component (Post 5.2)
 *
 * Composes the three panels: Import, Gantt, Activity.
 * Task data flows down: Import lifts tasks to App state, which passes them
 * to GanttPanel so the Gantt updates when CSV is uploaded.
 */

import { useState, useCallback, useEffect } from 'react';
import { ImportPanel }  from './components/ImportPanel.jsx';
import { GanttPanel }   from './components/GanttPanel.jsx';
import { ActivityFeed } from './components/ActivityFeed.jsx';

export default function App() {
  const [csvTasks, setCsvTasks] = useState(null);

  // Persist theme across renders (mirrors vanilla main.js)
  useEffect(() => {
    const html  = document.documentElement;
    const saved = localStorage.getItem('tf-theme') ?? 'light';
    html.dataset.theme = saved;

    const btn = document.getElementById('theme-toggle');
    if (!btn) return;

    const toggle = () => {
      const next = html.dataset.theme === 'dark' ? 'light' : 'dark';
      html.dataset.theme = next;
      localStorage.setItem('tf-theme', next);
    };
    btn.addEventListener('click', toggle);
    return () => btn.removeEventListener('click', toggle);
  }, []);

  const handleTasksLoaded = useCallback((tasks) => {
    setCsvTasks(tasks);
    // Dispatch for any legacy vanilla code still listening (e.g. other routes)
    window.__tf_tasks = tasks;
    window.dispatchEvent(new CustomEvent('tf:tasks-loaded', { detail: { tasks } }));
  }, []);

  return (
    <main className="app-layout">
      <ImportPanel onTasksLoaded={handleTasksLoaded} />
      <GanttPanel  tasks={csvTasks} />
      <ActivityFeed />
    </main>
  );
}
