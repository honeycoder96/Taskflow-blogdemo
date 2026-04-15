/**
 * Gantt panel — synchronous canvas rendering on the main thread.
 *
 * CURRENT STATE (main branch): chart is computed and drawn synchronously.
 * With hundreds of tasks this causes dropped frames (jank visible in
 * DevTools → Performance → Frames).
 *
 * TODO [Post 2.2 — post/04-*]: Move renderGantt() to an OffscreenCanvas
 *   inside a Dedicated Worker. Transfer the canvas via transferControlToOffscreen().
 *   The /image-blur route on that branch shows the same pattern with pixel data.
 */

// ── Sample sprint data (shown before any CSV is imported) ────────────────────
const SPRINT_TASKS = [
  { key: 'PROJ-001', summary: 'Infrastructure setup',    assignee: 'Alice', startDay: 0,  endDay: 3,  status: 'done' },
  { key: 'PROJ-002', summary: 'Database schema',         assignee: 'Bob',   startDay: 1,  endDay: 5,  status: 'done' },
  { key: 'PROJ-003', summary: 'Auth service',            assignee: 'Carol', startDay: 3,  endDay: 7,  status: 'done' },
  { key: 'PROJ-004', summary: 'API design',              assignee: 'Alice', startDay: 4,  endDay: 8,  status: 'in-progress' },
  { key: 'PROJ-005', summary: 'Frontend scaffold',       assignee: 'Dan',   startDay: 5,  endDay: 9,  status: 'in-progress' },
  { key: 'PROJ-006', summary: 'Import CSV parser',       assignee: 'Bob',   startDay: 6,  endDay: 10, status: 'in-review' },
  { key: 'PROJ-007', summary: 'Gantt chart component',   assignee: 'Carol', startDay: 7,  endDay: 12, status: 'in-progress' },
  { key: 'PROJ-008', summary: 'Activity feed',           assignee: 'Dan',   startDay: 8,  endDay: 12, status: 'todo' },
  { key: 'PROJ-009', summary: 'Cross-tab sync',          assignee: 'Alice', startDay: 9,  endDay: 13, status: 'todo' },
  { key: 'PROJ-010', summary: 'Performance audit',       assignee: 'Bob',   startDay: 11, endDay: 14, status: 'todo' },
];

const STATUS_COLOR = {
  'done':        '#22c55e',
  'in-progress': '#6366f1',
  'in-review':   '#f59e0b',
  'todo':        '#94a3b8',
};

const SPRINT_DAYS = 14;
const LABEL_W     = 150;  // left column for task key + summary
const HEADER_H    = 36;   // date header height
const ROW_H       = 32;   // height per task row
const BAR_H       = 20;   // bar height inside row
const TODAY_DAY   = 7;    // which day "today" falls on (centre of sprint)

export function initGanttPanel() {
  const canvas     = document.getElementById('gantt-canvas');
  const refreshBtn = document.getElementById('gantt-refresh');

  setupCanvas(canvas);

  // Initial render with sample data
  renderGantt(canvas, SPRINT_TASKS);

  // Re-render when CSV is imported
  window.addEventListener('tf:tasks-loaded', (e) => {
    const sprinted = toGanttTasks(e.detail.tasks);
    if (sprinted.length > 0) renderGantt(canvas, sprinted);
  });

  // Manual refresh — deliberately on the main thread to show jank
  refreshBtn.addEventListener('click', () => {
    const tasks = window.__tf_gantt_tasks ?? SPRINT_TASKS;

    const t0 = performance.now();
    // TODO [Post 2.2]: transfer canvas to OffscreenCanvas worker here
    //
    //   const worker = new Worker(
    //     new URL('../workers/gantt.worker.js', import.meta.url)
    //   );
    //   const offscreen = canvas.transferControlToOffscreen();
    //   worker.postMessage({ canvas: offscreen, tasks }, [offscreen]);
    //   // After transfer, the main thread no longer owns the canvas context.
    //   // worker.onmessage handles { type: 'done' } to update UI state.
    renderGantt(canvas, tasks);
    const elapsed = (performance.now() - t0).toFixed(1);

    console.log(`[TaskFlow] Gantt render: ${elapsed}ms — ${tasks.length} tasks (main thread)`);
  });

  // Redraw on resize
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      setupCanvas(canvas);
      renderGantt(canvas, window.__tf_gantt_tasks ?? SPRINT_TASKS);
    }, 100);
  });
}

// ── Canvas setup ──────────────────────────────────────────────────────────────

function setupCanvas(canvas) {
  const dpr  = window.devicePixelRatio || 1;
  const rect = canvas.parentElement.getBoundingClientRect();
  const cssW = rect.width;
  const cssH = HEADER_H + SPRINT_TASKS.length * ROW_H + 16;

  canvas.style.width  = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  canvas.width  = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
}

// ── Render ────────────────────────────────────────────────────────────────────

function renderGantt(canvas, tasks) {
  window.__tf_gantt_tasks = tasks;

  const dpr  = window.devicePixelRatio || 1;
  const ctx  = canvas.getContext('2d');
  const cssW = canvas.offsetWidth;
  const cssH = HEADER_H + tasks.length * ROW_H + 16;

  // Resize if task count changed
  if (canvas.height !== Math.round(cssH * dpr)) {
    canvas.style.height = `${cssH}px`;
    canvas.height = Math.round(cssH * dpr);
  }

  // Absolute DPR transform — safe to call on every render
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const W       = cssW;
  const CHART_W = W - LABEL_W;
  const DAY_W   = CHART_W / SPRINT_DAYS;

  // Resolve theme colours from CSS custom properties
  const style   = getComputedStyle(document.documentElement);
  const bg      = style.getPropertyValue('--bg-raised').trim()   || '#f8fafc';
  const bgInset = style.getPropertyValue('--bg-inset').trim()    || '#f1f5f9';
  const border  = style.getPropertyValue('--border').trim()      || '#e2e8f0';
  const textCol = style.getPropertyValue('--text').trim()        || '#0f172a';
  const muted   = style.getPropertyValue('--text-muted').trim()  || '#475569';
  const faint   = style.getPropertyValue('--text-faint').trim()  || '#94a3b8';
  const accent  = style.getPropertyValue('--accent').trim()      || '#6366f1';

  // Background
  ctx.fillStyle = bgInset;
  ctx.fillRect(0, 0, W, cssH);

  // ── Date header ────────────────────────────────────────────────────────────
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, HEADER_H);

  // Header/body separator
  ctx.strokeStyle = border;
  ctx.lineWidth   = 1;
  ctx.beginPath();
  ctx.moveTo(0, HEADER_H);
  ctx.lineTo(W, HEADER_H);
  ctx.stroke();

  // Label column separator
  ctx.beginPath();
  ctx.moveTo(LABEL_W, 0);
  ctx.lineTo(LABEL_W, cssH);
  ctx.stroke();

  const sprintStart = new Date();
  sprintStart.setDate(sprintStart.getDate() - TODAY_DAY);

  for (let d = 0; d <= SPRINT_DAYS; d++) {
    const x   = LABEL_W + d * DAY_W;
    const day = new Date(sprintStart);
    day.setDate(sprintStart.getDate() + d);

    // Vertical grid line
    ctx.strokeStyle = border;
    ctx.lineWidth   = 1;
    ctx.beginPath();
    ctx.moveTo(x, HEADER_H);
    ctx.lineTo(x, cssH);
    ctx.stroke();

    // Day label — show Mon/Wed/Fri only
    if (d < SPRINT_DAYS && d % 2 === 0) {
      ctx.fillStyle  = faint;
      ctx.font       = `11px ${monoFont()}`;
      ctx.textAlign  = 'center';
      ctx.fillText(
        day.toLocaleDateString('en', { month: 'numeric', day: 'numeric' }),
        x + DAY_W / 2,
        HEADER_H - 9
      );
    }
  }

  // Header label column text
  ctx.fillStyle = muted;
  ctx.font      = `600 11px ${monoFont()}`;
  ctx.textAlign = 'left';
  ctx.fillText('ISSUE', 12, HEADER_H - 9);

  // ── Today marker ───────────────────────────────────────────────────────────
  const todayX = LABEL_W + TODAY_DAY * DAY_W;
  ctx.strokeStyle = accent;
  ctx.lineWidth   = 1.5;
  ctx.setLineDash([4, 3]);
  ctx.beginPath();
  ctx.moveTo(todayX, HEADER_H);
  ctx.lineTo(todayX, cssH);
  ctx.stroke();
  ctx.setLineDash([]);

  // "Today" label
  ctx.fillStyle  = accent;
  ctx.font       = `600 10px ${monoFont()}`;
  ctx.textAlign  = 'center';
  ctx.fillText('TODAY', todayX, HEADER_H - 9);

  // ── Task rows ──────────────────────────────────────────────────────────────
  tasks.forEach((task, i) => {
    const rowY   = HEADER_H + i * ROW_H;
    const barY   = rowY + (ROW_H - BAR_H) / 2;
    const color  = STATUS_COLOR[task.status] || STATUS_COLOR.todo;
    const barX   = LABEL_W + (task.startDay ?? 0) * DAY_W;
    const rawW   = ((task.endDay ?? task.startDay + 1) - (task.startDay ?? 0)) * DAY_W;
    const barW   = Math.max(rawW - 2, 4);

    // Alternating row background
    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(0,0,0,0.025)';
      ctx.fillRect(0, rowY, W, ROW_H);
    }

    // Row bottom border
    ctx.strokeStyle = border;
    ctx.lineWidth   = 0.5;
    ctx.beginPath();
    ctx.moveTo(0, rowY + ROW_H);
    ctx.lineTo(W, rowY + ROW_H);
    ctx.stroke();

    // Issue key (left column)
    ctx.fillStyle  = accent;
    ctx.font       = `600 11px ${monoFont()}`;
    ctx.textAlign  = 'left';
    ctx.fillText(task.key, 10, rowY + ROW_H / 2 + 4);

    // Gantt bar — filled rect (rounded if supported)
    ctx.fillStyle = color + '28';  // 16% fill
    roundRect(ctx, barX, barY, barW, BAR_H, 3);
    ctx.fill();

    ctx.fillStyle = color;
    roundRect(ctx, barX, barY, Math.min(barW, 4), BAR_H, 3);
    ctx.fill();

    // Bar full fill
    ctx.globalAlpha = 0.75;
    ctx.fillStyle   = color;
    roundRect(ctx, barX, barY, barW, BAR_H, 3);
    ctx.fill();
    ctx.globalAlpha = 1;

    // Assignee initial inside bar (if room)
    if (barW > 20 && task.assignee) {
      const initX = barX + barW - 13;
      const initY = rowY + ROW_H / 2;

      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath();
      ctx.arc(initX, initY, 7, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle  = color;
      ctx.font       = `700 9px ${sansFont()}`;
      ctx.textAlign  = 'center';
      ctx.fillText(task.assignee[0].toUpperCase(), initX, initY + 3);
    }
  });

  // Sprint label in header label column
  ctx.fillStyle = muted;
  ctx.font      = `500 10px ${sansFont()}`;
  ctx.textAlign = 'left';
  ctx.fillText(`${tasks.length} tasks`, 10, 14);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function roundRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  } else {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.arcTo(x + w, y, x + w, y + r, r);
    ctx.lineTo(x + w, y + h - r);
    ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
    ctx.lineTo(x + r, y + h);
    ctx.arcTo(x, y + h, x, y + h - r, r);
    ctx.lineTo(x, y + r);
    ctx.arcTo(x, y, x + r, y, r);
    ctx.closePath();
  }
}

function monoFont() {
  return 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace';
}

function sansFont() {
  return 'system-ui, -apple-system, sans-serif';
}

/**
 * Convert parsed CSV rows to Gantt task format.
 * Maps Created/Due Date to sprint day offsets from the current sprint start.
 */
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
    .slice(0, 40); // cap at 40 rows for readability
}

function parseDate(str) {
  if (!str) return null;
  const d = new Date(str);
  return isNaN(d.getTime()) ? null : d;
}

function csvStatusToGantt(status) {
  const s = status.toLowerCase();
  if (s === 'done' || s === 'closed' || s === 'completed') return 'done';
  if (s.includes('progress'))  return 'in-progress';
  if (s.includes('review'))    return 'in-review';
  return 'todo';
}
