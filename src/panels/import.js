/**
 * Import panel — CSV parsing with a WorkerPool for parallel chunk processing (Post 2.3).
 *
 * BEFORE (post/03-*): one worker, one task, terminated after result.
 * AFTER  (this branch): N persistent workers created once; large files are
 *   split into chunks and parsed in parallel; results merged in order.
 *
 * Key APIs introduced:
 *   WorkerPool(url, N)           — persistent pool, round-robin dispatch
 *   pool.run(data, transferables) — Promise-based task dispatch
 *
 * Also included below as commented reference blocks:
 *   [A] Inline worker  — create a worker from a Blob URL (no separate file)
 *   [B] Comlink usage  — RPC-style wrapper that hides postMessage completely
 */

import { WorkerPool } from '../lib/worker-pool.js';

// One pool for the lifetime of the page — workers are reused across uploads
const pool = new WorkerPool(
  new URL('../workers/csv-parser.worker.js', import.meta.url),
  Math.max(2, (navigator.hardwareConcurrency ?? 4))
);

export function initImportPanel() {
  const input = document.getElementById('csv-input');
  const zone  = document.getElementById('upload-zone');

  // Drag-and-drop
  zone.addEventListener('dragover',  (e) => { e.preventDefault(); zone.classList.add('upload-zone--drag'); });
  zone.addEventListener('dragleave', ()  => zone.classList.remove('upload-zone--drag'));
  zone.addEventListener('drop', (e) => {
    e.preventDefault();
    zone.classList.remove('upload-zone--drag');
    const file = e.dataTransfer.files[0];
    if (file?.name.endsWith('.csv')) handleFile(file);
  });

  input.addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (file) handleFile(file);
  });
}

async function handleFile(file) {
  const zone    = document.getElementById('upload-zone');
  const input   = document.getElementById('csv-input');
  const statsEl = document.getElementById('import-stats');

  // ── Loading state ──────────────────────────────────────────────────────────
  zone.style.opacity       = '0.5';
  zone.style.pointerEvents = 'none';
  input.disabled = true;
  statsEl.innerHTML = '<div class="perf-note">Parsing CSV in worker pool\u2026</div>';
  statsEl.classList.remove('hidden');

  try {
    const t0     = performance.now();
    const buffer = await readAsArrayBuffer(file);
    const text   = new TextDecoder().decode(buffer);

    // Split into chunks: one header line + equal-sized row groups per worker
    const lines      = text.split('\n');
    const header     = lines[0];
    const dataLines  = lines.slice(1).filter(l => l.trim());
    const chunkSize  = Math.max(1, Math.ceil(dataLines.length / pool.size));
    const chunks     = [];

    for (let i = 0; i < dataLines.length; i += chunkSize) {
      chunks.push(header + '\n' + dataLines.slice(i, i + chunkSize).join('\n'));
    }

    // Dispatch all chunks in parallel — pool queues any overflow
    const results = await Promise.all(
      chunks.map(chunk => {
        const buf = new TextEncoder().encode(chunk).buffer;
        return pool.run({ type: 'parse', buffer: buf }, [buf]);
      })
    );

    // Merge sorted chunks (each chunk is already priority-sorted by the worker)
    const tasks = results
      .filter(r => r.type === 'result')
      .flatMap(r => r.tasks);

    const elapsed = (performance.now() - t0).toFixed(1);
    console.log(`[TaskFlow] CSV parse: ${elapsed}ms \u2014 ${tasks.length} tasks (pool \xd7${chunks.length})`);

    renderStats(tasks, elapsed);
    renderTable(tasks);
    window.__tf_tasks = tasks;
    window.dispatchEvent(new CustomEvent('tf:tasks-loaded', { detail: { tasks } }));

  } catch (err) {
    statsEl.innerHTML = `<div class="perf-note" style="color:var(--red,#ef4444)">Error: ${err.message}</div>`;
  } finally {
    zone.style.opacity       = '';
    zone.style.pointerEvents = '';
    input.disabled = false;
  }
}

/** Promise wrapper for FileReader.readAsArrayBuffer */
function readAsArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload  = (e) => resolve(e.target.result);
    reader.onerror = ()  => reject(new Error('FileReader failed'));
    reader.readAsArrayBuffer(file);
  });
}

// ── Shared Counter demo (Post 4.1 · SharedArrayBuffer) ───────────────────────

/**
 * runSharedCounterDemo — spawns two workers that both increment a shared
 * Int32 counter (backed by SharedArrayBuffer) 10 000 times each.
 *
 * When atomic=false the final sum is usually LESS than 20 000 — the race
 * condition is visible because the read-modify-write is not atomic.
 *
 * When atomic=true (Phase 8 fix) the result is always exactly 20 000.
 *
 * crossOriginIsolated must be true for SAB to be available; this function
 * prints a clear warning when the COOP/COEP headers are missing.
 */
export async function runSharedCounterDemo(atomic = true) {
  if (!crossOriginIsolated) {
    console.warn(
      '[TaskFlow] SharedArrayBuffer requires crossOriginIsolated = true.\n' +
      'Make sure the page is served with:\n' +
      '  Cross-Origin-Opener-Policy: same-origin\n' +
      '  Cross-Origin-Embedder-Policy: require-corp\n' +
      'The COI service worker should handle this in local dev after a reload.'
    );
    return;
  }

  const ITERATIONS = 10_000;
  const RUNS       = 3;
  const workerUrl  = new URL('../workers/shared-counter.worker.js', import.meta.url);

  console.group(`[TaskFlow] Shared Counter demo — atomic=${atomic}`);

  for (let run = 1; run <= RUNS; run++) {
    const sab     = new SharedArrayBuffer(4);   // one Int32
    const counter = new Int32Array(sab);
    counter[0]    = 0;

    // Two workers share the same SAB — both increment the same slot
    const w1 = new Worker(workerUrl, { type: 'module' });
    const w2 = new Worker(workerUrl, { type: 'module' });

    await Promise.all([
      new Promise(resolve => {
        w1.onmessage = ({ data }) => { if (data.done) { w1.terminate(); resolve(); } };
        w1.postMessage({ sab, iterations: ITERATIONS, atomic });
      }),
      new Promise(resolve => {
        w2.onmessage = ({ data }) => { if (data.done) { w2.terminate(); resolve(); } };
        w2.postMessage({ sab, iterations: ITERATIONS, atomic });
      }),
    ]);

    const expected = ITERATIONS * 2;
    const result   = counter[0];
    const lost     = expected - result;

    if (atomic) {
      console.log(`Run ${run}: ${result} / ${expected} — ${lost === 0 ? '✓ exact (Atomics)' : `✗ lost ${lost}`}`);
    } else {
      console.log(`Run ${run}: ${result} / ${expected} — lost ${lost} increments (race condition)`);
    }
  }

  console.groupEnd();
}

// Expose for use from DevTools and from Phase 8 (atomics fix)
window.__tf_runSharedCounterDemo = runSharedCounterDemo;

// Auto-run the atomic (fixed) version on page load — race is now resolved.
// Open DevTools console to see "✓ exact (Atomics)" for all 3 runs.
// To repro the race from Post 4.1: window.__tf_runSharedCounterDemo(false)
setTimeout(() => runSharedCounterDemo(true), 800);

// ── [A] Inline Worker reference (commented — for blog readers) ────────────────
//
// An inline worker is defined as a string and turned into a Blob URL.
// No separate file needed — handy for short, self-contained tasks.
//
//   const src = `
//     self.onmessage = ({ data }) => {
//       const result = data.values.reduce((a, b) => a + b, 0);
//       self.postMessage({ sum: result });
//     };
//   `;
//   const url    = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
//   const worker = new Worker(url);
//   worker.postMessage({ values: [1, 2, 3] });
//   worker.onmessage = ({ data }) => console.log(data.sum); // 6
//   URL.revokeObjectURL(url); // safe to revoke after the worker is created

// ── [B] Comlink reference (commented — for blog readers) ──────────────────────
//
// Comlink (by Surma / Google) wraps postMessage in a Proxy so the worker
// looks like a regular async module — no message types, no onmessage handler.
//
// Worker file (csv-parser.worker.js with Comlink):
//   import * as Comlink from 'comlink';
//   Comlink.expose({ parse(buffer) { return parseCSV(new TextDecoder().decode(buffer)); } });
//
// Main thread:
//   import * as Comlink from 'comlink';
//   const worker = new Worker(new URL('../workers/csv-parser.worker.js', import.meta.url));
//   const api    = Comlink.wrap(worker);
//   const tasks  = await api.parse(buffer);   // feels like a normal async call
//
// Comlink uses the Transferable list internally for ArrayBuffer arguments.

// ── Render helpers ─────────────────────────────────────────────────────────────

function renderStats(tasks, elapsed) {
  const el      = document.getElementById('import-stats');
  const countEl = document.getElementById('import-count');

  const byStatus = tasks.reduce((acc, t) => {
    const s = t.Status || t.status || 'Unknown';
    acc[s] = (acc[s] || 0) + 1;
    return acc;
  }, {});

  const points = tasks.reduce((sum, t) => {
    return sum + (parseFloat(t['Story Points'] || t.Points || 0) || 0);
  }, 0);

  el.innerHTML = `
    <div class="stats-row">
      <span class="stat"><strong>${tasks.length}</strong> tasks</span>
      <span class="stat"><strong>${points}</strong> pts</span>
      ${Object.entries(byStatus)
        .map(([s, n]) => `<span class="stat">${n} ${s}</span>`)
        .join('')}
    </div>
    ${parseFloat(elapsed) > 50
      ? `<div class="perf-note">\u26a0 Parse took ${elapsed}ms (pool)</div>`
      : `<div class="perf-note" style="color: var(--green)">\u2713 Parse: ${elapsed}ms (pool)</div>`
    }
  `;
  el.classList.remove('hidden');

  if (countEl) {
    countEl.textContent = tasks.length;
    countEl.classList.remove('hidden');
  }
}

const DISPLAY_COLS = ['Issue Key', 'Summary', 'Status', 'Assignee', 'Priority', 'Story Points'];

function renderTable(tasks) {
  const wrap  = document.getElementById('import-table-wrap');
  const table = document.getElementById('import-table');

  const available = tasks.length > 0
    ? DISPLAY_COLS.filter(c => c in tasks[0])
    : DISPLAY_COLS;

  table.querySelector('thead').innerHTML = `
    <tr>${available.map(c => `<th>${c}</th>`).join('')}</tr>
  `;

  const shown = tasks.slice(0, 200);
  table.querySelector('tbody').innerHTML = shown.map(row => `
    <tr>
      ${available.map(col => {
        const val = row[col] ?? '';
        if (col === 'Status')    return `<td><span class="status-pill status-pill--${slugify(val)}">${val}</span></td>`;
        if (col === 'Issue Key') return `<td><span class="activity-issue">${val}</span></td>`;
        return `<td title="${val}">${val}</td>`;
      }).join('')}
    </tr>
  `).join('');

  if (tasks.length > 200) {
    table.querySelector('tbody').insertAdjacentHTML(
      'beforeend',
      `<tr><td colspan="${available.length}" style="color:var(--text-faint);text-align:center;padding:0.5rem">
        \u2026 ${tasks.length - 200} more rows not shown
       </td></tr>`
    );
  }

  wrap.classList.remove('hidden');
}

function slugify(s) {
  return s.toLowerCase().replace(/\s+/g, '-');
}
