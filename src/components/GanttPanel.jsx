/**
 * GanttPanel.jsx — React port of panels/gantt.js (Post 5.2)
 *
 * The OffscreenCanvas worker (gantt.worker.js) is IDENTICAL to the vanilla
 * version.  The difference is how we wire it: useEffect replaces the
 * imperative init(), and a resize observer uses useCallback.
 *
 * Thread model (unchanged):
 *   Main thread  →  transferControlToOffscreen()  →  gantt.worker.js
 *   Worker owns all drawing; main thread can still set canvas CSS dimensions.
 */

import { useEffect, useRef, useCallback } from 'react';

const SPRINT_TASKS = [
  { key: 'PROJ-001', summary: 'Infrastructure setup',  assignee: 'Alice', startDay: 0,  endDay: 3,  status: 'done' },
  { key: 'PROJ-002', summary: 'Database schema',       assignee: 'Bob',   startDay: 1,  endDay: 5,  status: 'done' },
  { key: 'PROJ-003', summary: 'Auth service',          assignee: 'Carol', startDay: 3,  endDay: 7,  status: 'done' },
  { key: 'PROJ-004', summary: 'API design',            assignee: 'Alice', startDay: 4,  endDay: 8,  status: 'in-progress' },
  { key: 'PROJ-005', summary: 'Frontend scaffold',     assignee: 'Dan',   startDay: 5,  endDay: 9,  status: 'in-progress' },
  { key: 'PROJ-006', summary: 'Import CSV parser',     assignee: 'Bob',   startDay: 6,  endDay: 10, status: 'in-review' },
  { key: 'PROJ-007', summary: 'Gantt chart component', assignee: 'Carol', startDay: 7,  endDay: 12, status: 'in-progress' },
  { key: 'PROJ-008', summary: 'Activity feed',         assignee: 'Dan',   startDay: 8,  endDay: 12, status: 'todo' },
  { key: 'PROJ-009', summary: 'Cross-tab sync',        assignee: 'Alice', startDay: 9,  endDay: 13, status: 'todo' },
  { key: 'PROJ-010', summary: 'Performance audit',     assignee: 'Bob',   startDay: 11, endDay: 14, status: 'todo' },
];

const HEADER_H  = 36;
const ROW_H     = 32;

export function GanttPanel({ tasks }) {
  const canvasRef  = useRef(null);
  const workerRef  = useRef(null);
  const tasksRef   = useRef(tasks ?? SPRINT_TASKS);

  // Keep tasksRef current
  useEffect(() => { tasksRef.current = tasks ?? SPRINT_TASKS; }, [tasks]);

  const getTheme = useCallback(() => {
    const s = getComputedStyle(document.documentElement);
    return {
      bg:      s.getPropertyValue('--bg-raised').trim()  || '#f8fafc',
      bgInset: s.getPropertyValue('--bg-inset').trim()   || '#f1f5f9',
      border:  s.getPropertyValue('--border').trim()     || '#e2e8f0',
      muted:   s.getPropertyValue('--text-muted').trim() || '#475569',
      faint:   s.getPropertyValue('--text-faint').trim() || '#94a3b8',
      accent:  s.getPropertyValue('--accent').trim()     || '#6366f1',
    };
  }, []);

  const postRender = useCallback((taskList, criticalIndex = -1) => {
    workerRef.current?.postMessage({
      type:  'render',
      tasks: taskList,
      theme: getTheme(),
      dpr:   window.devicePixelRatio || 1,
      width: canvasRef.current?.offsetWidth ?? 800,
      criticalIndex,
    });
  }, [getTheme]);

  const analyzeCritical = useCallback((taskList) => {
    return new Promise(resolve => {
      const scores = new Int32Array(taskList.map(t => (t.endDay ?? 1) - (t.startDay ?? 0)));
      const buffer = scores.buffer;
      const w = new Worker(
        new URL('../workers/schedule-analyzer.worker.js', import.meta.url),
        { type: 'module' }
      );
      w.onmessage = ({ data }) => {
        w.terminate();
        resolve(data.type === 'result' ? data.criticalIndex : -1);
      };
      w.onerror = () => { w.terminate(); resolve(-1); };
      w.postMessage({ type: 'analyze', buffer, length: taskList.length }, [buffer]);
    });
  }, []);

  // Init worker and transfer canvas — runs once on mount
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const rect = canvas.parentElement.getBoundingClientRect();
    canvas.style.width  = `${rect.width}px`;
    canvas.style.height = `${HEADER_H + SPRINT_TASKS.length * ROW_H + 16}px`;

    const worker = new Worker(
      new URL('../workers/gantt.worker.js', import.meta.url)
    );
    workerRef.current = worker;

    worker.onmessage = ({ data }) => {
      if (data.type === 'done' && canvasRef.current) {
        canvasRef.current.style.height = `${data.cssH}px`;
      }
    };

    const offscreen = canvas.transferControlToOffscreen();
    worker.postMessage(
      { type: 'init', canvas: offscreen, tasks: SPRINT_TASKS,
        theme: getTheme(), dpr: window.devicePixelRatio || 1,
        width: canvas.offsetWidth, criticalIndex: -1 },
      [offscreen]
    );

    // Resize observer
    const ro = new ResizeObserver(() => postRender(tasksRef.current));
    ro.observe(canvas.parentElement);

    return () => {
      worker.terminate();
      ro.disconnect();
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Re-render when tasks prop changes
  useEffect(() => {
    if (!workerRef.current || !tasks?.length) return;
    analyzeCritical(tasks).then(ci => postRender(tasks, ci));
  }, [tasks, analyzeCritical, postRender]);

  const handleRefresh = useCallback(() => {
    const taskList = tasksRef.current;
    analyzeCritical(taskList).then(ci => postRender(taskList, ci));
  }, [analyzeCritical, postRender]);

  return (
    <section className="panel" id="panel-gantt">
      <div className="panel-header">
        <div className="panel-title-group">
          <h2 className="panel-title">Sprint Gantt</h2>
          <span className="panel-sub" id="gantt-sprint-label">Current Sprint</span>
        </div>
        <button className="btn btn--sm" onClick={handleRefresh}>Redraw</button>
      </div>
      <div className="panel-body panel-body--canvas">
        <canvas ref={canvasRef} id="gantt-canvas" className="gantt-canvas" />
      </div>
    </section>
  );
}
