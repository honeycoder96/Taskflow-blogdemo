/**
 * Gantt panel — canvas rendering delegated to a Dedicated Worker (Post 2.2).
 * Post 5.1 adds: WASM schedule analyzer finds the critical task, and the
 * gantt worker highlights that bar with a star marker.
 *
 * Key APIs:
 *   canvas.transferControlToOffscreen()   — hand canvas ownership to worker
 *   worker.postMessage(msg, [offscreen])  — transfer, not clone
 *   getComputedStyle() on main thread     — CSS vars can't be read in a worker,
 *                                           so we snapshot them and pass as theme
 *   WebAssembly.instantiateStreaming()    — inside schedule-analyzer.worker.js
 */

// ── Sample sprint data (shown before any CSV is imported) ────────────────────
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

const SPRINT_DAYS = 14;
const HEADER_H    = 36;
const ROW_H       = 32;

let ganttWorker = null;
let ganttCanvas = null; // keep reference for width reads + CSS height updates

export function initGanttPanel() {
  ganttCanvas      = document.getElementById('gantt-canvas');
  const refreshBtn = document.getElementById('gantt-refresh');

  // Set initial CSS dimensions before we lose main-thread control of the canvas
  setupCanvasStyle(ganttCanvas, SPRINT_TASKS.length);

  // Create the persistent Gantt worker
  ganttWorker = new Worker(
    new URL('../workers/gantt.worker.js', import.meta.url)
  );

  // Worker posts { type: 'done', cssH } after each frame — update CSS height
  // so the DOM panel expands/contracts to match the task count
  ganttWorker.onmessage = ({ data }) => {
    if (data.type === 'done') {
      ganttCanvas.style.height = `${data.cssH}px`;
    }
  };

  // Transfer the canvas — after this the main thread can no longer draw on it
  const offscreen = ganttCanvas.transferControlToOffscreen();
  // Run WASM analyzer on initial sprint tasks to find critical task
  analyzeCritical(SPRINT_TASKS).then(criticalIndex => {
    window.__tf_critical_index = criticalIndex;
  });
  ganttWorker.postMessage(
    { type: 'init', canvas: offscreen, tasks: SPRINT_TASKS, theme: getTheme(),
      dpr: window.devicePixelRatio || 1, width: ganttCanvas.offsetWidth, criticalIndex: -1 },
    [offscreen]
  );

  // Re-render when CSV is imported — run WASM analyzer first to find critical task
  window.addEventListener('tf:tasks-loaded', (e) => {
    const sprinted = toGanttTasks(e.detail.tasks);
    if (sprinted.length === 0) return;
    analyzeCritical(sprinted).then(criticalIndex => postRender(sprinted, criticalIndex));
  });

  // Manual refresh — re-run analyzer then redraw
  refreshBtn.addEventListener('click', () => {
    const tasks = window.__tf_gantt_tasks ?? SPRINT_TASKS;
    analyzeCritical(tasks).then(ci => postRender(tasks, ci));
  });

  // Redraw on resize — pass new width, worker resizes its OffscreenCanvas
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      const tasks = window.__tf_gantt_tasks ?? SPRINT_TASKS;
      postRender(tasks, window.__tf_critical_index ?? -1);
    }, 100);
  });
}

/**
 * Run the WASM schedule analyzer in a Dedicated Worker.
 * Uses task duration (endDay - startDay) as the priority score.
 * Returns the index of the task with the longest duration.
 */
function analyzeCritical(tasks) {
  return new Promise((resolve) => {
    const scores = new Int32Array(tasks.map(t => (t.endDay ?? 1) - (t.startDay ?? 0)));
    const buffer = scores.buffer;

    const worker = new Worker(
      new URL('../workers/schedule-analyzer.worker.js', import.meta.url),
      { type: 'module' }
    );

    worker.onmessage = ({ data }) => {
      worker.terminate();
      if (data.type === 'result') {
        resolve(data.criticalIndex);
      } else {
        resolve(0); // fallback: first task
      }
    };
    worker.onerror = () => { worker.terminate(); resolve(0); };

    worker.postMessage({ type: 'analyze', buffer, length: tasks.length }, [buffer]);
  });
}

/** Send a render message with the latest theme snapshot and canvas width. */
function postRender(tasks, criticalIndex = -1) {
  window.__tf_gantt_tasks = tasks;
  ganttWorker.postMessage({
    type:  'render',
    tasks,
    theme: getTheme(),
    dpr:   window.devicePixelRatio || 1,
    width: ganttCanvas.offsetWidth,
    criticalIndex,
  });
}

/** Read CSS custom properties and return a plain-object theme snapshot. */
function getTheme() {
  const s = getComputedStyle(document.documentElement);
  return {
    bg:      s.getPropertyValue('--bg-raised').trim()  || '#f8fafc',
    bgInset: s.getPropertyValue('--bg-inset').trim()   || '#f1f5f9',
    border:  s.getPropertyValue('--border').trim()     || '#e2e8f0',
    muted:   s.getPropertyValue('--text-muted').trim() || '#475569',
    faint:   s.getPropertyValue('--text-faint').trim() || '#94a3b8',
    accent:  s.getPropertyValue('--accent').trim()     || '#6366f1',
  };
}

/** Set the canvas CSS width/height before ownership is transferred. */
function setupCanvasStyle(canvas, taskCount) {
  const rect = canvas.parentElement.getBoundingClientRect();
  canvas.style.width  = `${rect.width}px`;
  canvas.style.height = `${HEADER_H + taskCount * ROW_H + 16}px`;
}

// ── CSV row → Gantt task conversion ──────────────────────────────────────────

const TODAY_DAY = 7;

function toGanttTasks(rows) {
  const sprintStart = new Date();
  sprintStart.setDate(sprintStart.getDate() - TODAY_DAY);
  sprintStart.setHours(0, 0, 0, 0);

  return rows
    .filter(r => r['Due Date'] || r['Created'])
    .map((r, i) => {
      const created = parseDate(r['Created']);
      const due     = parseDate(r['Due Date']);
      const start   = created ? Math.round((created - sprintStart) / 86400000) : i % SPRINT_DAYS;
      const end     = due     ? Math.round((due     - sprintStart) / 86400000) : start + 2;
      return {
        key:      r['Issue Key'] || r.ID || `TASK-${i + 1}`,
        summary:  r['Summary']   || r.Title || '',
        assignee: r['Assignee']  || '?',
        status:   csvStatusToGantt(r['Status'] || r.State || ''),
        startDay: Math.max(0, Math.min(start, SPRINT_DAYS - 1)),
        endDay:   Math.max(1, Math.min(end,   SPRINT_DAYS)),
      };
    })
    .slice(0, 40);
}

function parseDate(str) {
  if (!str) return null;
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

function csvStatusToGantt(status) {
  const s = status.toLowerCase();
  if (s === 'done' || s === 'closed' || s === 'completed') return 'done';
  if (s.includes('progress')) return 'in-progress';
  if (s.includes('review'))   return 'in-review';
  return 'todo';
}
