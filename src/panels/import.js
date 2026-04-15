/**
 * Import panel — CSV task parser now running in a Dedicated Worker (Post 2.1).
 *
 * BEFORE (main branch): synchronous parseCSV() blocked the UI thread.
 * AFTER  (this branch): FileReader reads as ArrayBuffer, transfers it to the
 *   worker (zero-copy), the worker decodes + parses off the main thread, and
 *   posts back the result. The upload zone stays interactive the whole time.
 *
 * Key APIs introduced:
 *   new Worker(new URL(..., import.meta.url))  — Vite-compatible worker URL
 *   FileReader.readAsArrayBuffer()             — get a transferable buffer
 *   worker.postMessage(msg, [transfer])        — transfer instead of clone
 *   worker.terminate()                         — one-shot: clean up after use
 */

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

function handleFile(file) {
  const zone    = document.getElementById('upload-zone');
  const input   = document.getElementById('csv-input');
  const statsEl = document.getElementById('import-stats');

  // ── Loading state: disable zone while worker is running ───────────────────
  zone.style.opacity       = '0.5';
  zone.style.pointerEvents = 'none';
  input.disabled = true;
  statsEl.innerHTML = '<div class="perf-note">Parsing CSV in worker\u2026</div>';
  statsEl.classList.remove('hidden');

  const reader = new FileReader();

  reader.onload = (e) => {
    const buffer = e.target.result; // ArrayBuffer — ready to transfer

    // ── Spin up a one-shot Dedicated Worker ──────────────────────────────────
    const worker = new Worker(
      new URL('../workers/csv-parser.worker.js', import.meta.url)
    );

    worker.onmessage = ({ data }) => {
      worker.terminate(); // one-shot: free the thread
      restoreZone(zone, input);

      if (data.type === 'result') {
        console.log(`[TaskFlow] CSV parse: ${data.elapsed}ms \u2014 ${data.tasks.length} tasks (worker)`);
        renderStats(data.tasks, data.elapsed);
        renderTable(data.tasks);
        window.__tf_tasks = data.tasks;
        window.dispatchEvent(new CustomEvent('tf:tasks-loaded', { detail: { tasks: data.tasks } }));
      } else if (data.type === 'error') {
        statsEl.innerHTML = `<div class="perf-note" style="color:var(--red,#ef4444)">Parse error: ${data.message}</div>`;
      }
    };

    worker.onerror = (err) => {
      worker.terminate();
      restoreZone(zone, input);
      statsEl.innerHTML = `<div class="perf-note" style="color:var(--red,#ef4444)">Worker error: ${err.message}</div>`;
    };

    // Transfer the ArrayBuffer — zero-copy, buffer becomes detached here
    worker.postMessage({ type: 'parse', buffer }, [buffer]);
  };

  // readAsArrayBuffer instead of readAsText — gives us a transferable buffer
  reader.readAsArrayBuffer(file);
}

function restoreZone(zone, input) {
  zone.style.opacity       = '';
  zone.style.pointerEvents = '';
  input.disabled = false;
}

// ── Render helpers ────────────────────────────────────────────────────────────
// Note: parseCSV / parseCSVLine moved to src/workers/csv-parser.worker.js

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
      ? `<div class="perf-note">\u26a0 Parse took ${elapsed}ms in worker (was blocking main thread)</div>`
      : `<div class="perf-note" style="color: var(--green)">\u2713 Parse: ${elapsed}ms (worker)</div>`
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
