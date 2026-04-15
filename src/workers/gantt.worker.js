// [Architecture note] Post 2.2: Dedicated Worker. OffscreenCanvas transferred permanently.
// Ownership: main thread creates canvas, transfers it once via transferControlToOffscreen().
// Data flow: main → [OffscreenCanvas transfer] → worker (worker owns all drawing forever).
//            main can still set canvas.style.height; worker posts cssH back after each frame.
/**
 * gantt.worker.js — Dedicated Worker with OffscreenCanvas (Post 2.2)
 *
 * Receives : { type: 'init',   canvas: OffscreenCanvas, tasks, theme, dpr, width }
 *          | { type: 'render', tasks, theme, dpr, width }
 * Posts    : { type: 'done', cssH: number }
 *
 * The OffscreenCanvas is transferred once on 'init'. Subsequent 'render'
 * messages re-use the same ctx — the main thread just sends updated data.
 * CSS theme colours must be passed from the main thread because workers
 * have no access to getComputedStyle().
 */

const SPRINT_DAYS = 14;
const LABEL_W     = 150;
const HEADER_H    = 36;
const ROW_H       = 32;
const BAR_H       = 20;
const TODAY_DAY   = 7;

const STATUS_COLOR = {
  'done':        '#22c55e',
  'in-progress': '#6366f1',
  'in-review':   '#f59e0b',
  'todo':        '#94a3b8',
};

let ctx = null;

self.onmessage = ({ data }) => {
  if (data.type === 'init') {
    ctx = data.canvas.getContext('2d');
  }
  if (data.type === 'init' || data.type === 'render') {
    const cssH = renderGantt(ctx, data);
    self.postMessage({ type: 'done', cssH });
  }
};

// ── Render ────────────────────────────────────────────────────────────────────

function renderGantt(ctx, { tasks, theme, dpr, width, criticalIndex = -1 }) {
  const W     = width;
  const cssH  = HEADER_H + tasks.length * ROW_H + 16;

  // Resize the OffscreenCanvas to match current dimensions
  ctx.canvas.width  = Math.round(W * dpr);
  ctx.canvas.height = Math.round(cssH * dpr);

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const CHART_W = W - LABEL_W;
  const DAY_W   = CHART_W / SPRINT_DAYS;

  const { bg, bgInset, border, muted, faint, accent } = theme;

  // Background
  ctx.fillStyle = bgInset;
  ctx.fillRect(0, 0, W, cssH);

  // ── Date header ────────────────────────────────────────────────────────────
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, HEADER_H);

  ctx.strokeStyle = border;
  ctx.lineWidth   = 1;
  ctx.beginPath(); ctx.moveTo(0, HEADER_H); ctx.lineTo(W, HEADER_H); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(LABEL_W, 0);  ctx.lineTo(LABEL_W, cssH); ctx.stroke();

  const sprintStart = new Date();
  sprintStart.setDate(sprintStart.getDate() - TODAY_DAY);

  for (let d = 0; d <= SPRINT_DAYS; d++) {
    const x   = LABEL_W + d * DAY_W;
    const day = new Date(sprintStart);
    day.setDate(sprintStart.getDate() + d);

    ctx.strokeStyle = border;
    ctx.lineWidth   = 1;
    ctx.beginPath(); ctx.moveTo(x, HEADER_H); ctx.lineTo(x, cssH); ctx.stroke();

    if (d < SPRINT_DAYS && d % 2 === 0) {
      ctx.fillStyle = faint;
      ctx.font      = `11px ${monoFont()}`;
      ctx.textAlign = 'center';
      ctx.fillText(
        day.toLocaleDateString('en', { month: 'numeric', day: 'numeric' }),
        x + DAY_W / 2,
        HEADER_H - 9
      );
    }
  }

  ctx.fillStyle = muted;
  ctx.font      = `600 11px ${monoFont()}`;
  ctx.textAlign = 'left';
  ctx.fillText('ISSUE', 12, HEADER_H - 9);

  // ── Today marker ───────────────────────────────────────────────────────────
  const todayX = LABEL_W + TODAY_DAY * DAY_W;
  ctx.strokeStyle = accent;
  ctx.lineWidth   = 1.5;
  ctx.setLineDash([4, 3]);
  ctx.beginPath(); ctx.moveTo(todayX, HEADER_H); ctx.lineTo(todayX, cssH); ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = accent;
  ctx.font      = `600 10px ${monoFont()}`;
  ctx.textAlign = 'center';
  ctx.fillText('TODAY', todayX, HEADER_H - 9);

  // ── Task rows ──────────────────────────────────────────────────────────────
  tasks.forEach((task, i) => {
    const rowY      = HEADER_H + i * ROW_H;
    const barY      = rowY + (ROW_H - BAR_H) / 2;
    const isCritical = i === criticalIndex;
    const color     = isCritical
      ? '#ef4444'                                         // red highlight for critical
      : (STATUS_COLOR[task.status] || STATUS_COLOR.todo);
    const barX  = LABEL_W + (task.startDay ?? 0) * DAY_W;
    const rawW  = ((task.endDay ?? task.startDay + 1) - (task.startDay ?? 0)) * DAY_W;
    const barW  = Math.max(rawW - 2, 4);

    if (i % 2 === 0) {
      ctx.fillStyle = 'rgba(0,0,0,0.025)';
      ctx.fillRect(0, rowY, W, ROW_H);
    }

    ctx.strokeStyle = border;
    ctx.lineWidth   = 0.5;
    ctx.beginPath(); ctx.moveTo(0, rowY + ROW_H); ctx.lineTo(W, rowY + ROW_H); ctx.stroke();

    ctx.fillStyle = accent;
    ctx.font      = `600 11px ${monoFont()}`;
    ctx.textAlign = 'left';
    ctx.fillText(task.key, 10, rowY + ROW_H / 2 + 4);

    ctx.fillStyle = color + '28';
    roundRect(ctx, barX, barY, barW, BAR_H, 3); ctx.fill();

    ctx.fillStyle = color;
    roundRect(ctx, barX, barY, Math.min(barW, 4), BAR_H, 3); ctx.fill();

    ctx.globalAlpha = 0.75;
    ctx.fillStyle   = color;
    roundRect(ctx, barX, barY, barW, BAR_H, 3); ctx.fill();
    ctx.globalAlpha = 1;

    if (barW > 20 && task.assignee) {
      const initX = barX + barW - 13;
      const initY = rowY + ROW_H / 2;
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.beginPath(); ctx.arc(initX, initY, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = color;
      ctx.font      = `700 9px ${sansFont()}`;
      ctx.textAlign = 'center';
      ctx.fillText(task.assignee[0].toUpperCase(), initX, initY + 3);
    }

    // WASM-identified critical task: draw a ★ marker at the bar's right edge
    if (isCritical) {
      ctx.fillStyle = '#ef4444';
      ctx.font      = `bold 11px ${sansFont()}`;
      ctx.textAlign = 'left';
      ctx.fillText('★ critical', barX + barW + 4, rowY + ROW_H / 2 + 4);
    }
  });

  ctx.fillStyle = muted;
  ctx.font      = `500 10px ${sansFont()}`;
  ctx.textAlign = 'left';
  ctx.fillText(`${tasks.length} tasks`, 10, 14);

  return cssH;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function roundRect(ctx, x, y, w, h, r) {
  if (typeof ctx.roundRect === 'function') {
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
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
