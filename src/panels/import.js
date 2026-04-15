/**
 * Import panel — CSV task parser running entirely on the main thread.
 *
 * CURRENT STATE (main branch): synchronous parse blocks the UI.
 * With a 5,000-row Jira/Linear export this causes a 300–500 ms freeze.
 * Open DevTools → Performance tab → record while uploading to see it.
 *
 * TODO [Post 2.1 — post/03-*]: Move parseCSV() into a Dedicated Worker.
 *   new Worker(new URL('../workers/csv-parser.worker.js', import.meta.url))
 *   Transfer the ArrayBuffer from FileReader instead of cloning the string.
 */

export function initImportPanel() {
  const input    = document.getElementById('csv-input');
  const zone     = document.getElementById('upload-zone');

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
  const reader = new FileReader();

  reader.onload = (e) => {
    const t0 = performance.now();

    // ─── Main-thread bottleneck ───────────────────────────────────────────
    // TODO [Post 2.1]: replace these two lines with a worker postMessage call
    //
    //   const worker = new Worker(
    //     new URL('../workers/csv-parser.worker.js', import.meta.url)
    //   );
    //   worker.postMessage({ type: 'parse', buffer: e.target.result }, [e.target.result]);
    //   worker.onmessage = ({ data }) => {
    //     if (data.type === 'result') {
    //       renderStats(data.tasks, data.elapsed);
    //       renderTable(data.tasks);
    //       window.__tf_tasks = data.tasks;
    //       window.dispatchEvent(new CustomEvent('tf:tasks-loaded', { detail: { tasks: data.tasks } }));
    //       worker.terminate();
    //     }
    //   };
    //   // Also switch FileReader.readAsText() → readAsArrayBuffer() below.
    const tasks = parseCSV(e.target.result);
    // ─────────────────────────────────────────────────────────────────────

    const elapsed = (performance.now() - t0).toFixed(1);
    console.log(`[TaskFlow] CSV parse: ${elapsed}ms — ${tasks.length} tasks (main thread)`);

    if (elapsed > 50) {
      console.warn(`[TaskFlow] ⚠ Long task detected: ${elapsed}ms. This blocks the UI.`);
    }

    renderStats(tasks, elapsed);
    renderTable(tasks);

    // Expose parsed tasks globally so Gantt can redraw with real data
    window.__tf_tasks = tasks;
    window.dispatchEvent(new CustomEvent('tf:tasks-loaded', { detail: { tasks } }));
  };

  // Read as text — in Post 2.1 we'll switch to readAsArrayBuffer for transfer
  reader.readAsText(file);
}

// ── CSV parser ───────────────────────────────────────────────────────────────

function parseCSV(text) {
  const lines = text.trim().split('\n');
  if (lines.length < 2) return [];

  const headers = parseCSVLine(lines[0]);
  const rows    = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const values = parseCSVLine(line);
    const row    = {};
    headers.forEach((h, j) => {
      row[h.trim()] = (values[j] ?? '').trim().replace(/^"|"$/g, '');
    });
    rows.push(row);
  }

  // Synchronous sort + group — expensive on large datasets
  rows.sort((a, b) => {
    const order = { High: 0, Medium: 1, Low: 2 };
    return (order[a.Priority] ?? 3) - (order[b.Priority] ?? 3);
  });

  return rows;
}

/** Handles quoted fields and escaped commas. */
function parseCSVLine(line) {
  const values  = [];
  let   current = '';
  let   inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      // Handle escaped double-quotes ("")
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      values.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  values.push(current);
  return values;
}

// ── Render helpers ────────────────────────────────────────────────────────────

function renderStats(tasks, elapsed) {
  const el = document.getElementById('import-stats');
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
      ? `<div class="perf-note">⚠ Parse took ${elapsed}ms on the main thread — check the Performance panel</div>`
      : `<div class="perf-note" style="color: var(--green)">✓ Parse: ${elapsed}ms</div>`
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

  // Detect which columns are actually present
  const available = tasks.length > 0
    ? DISPLAY_COLS.filter(c => c in tasks[0])
    : DISPLAY_COLS;

  table.querySelector('thead').innerHTML = `
    <tr>${available.map(c => `<th>${c}</th>`).join('')}</tr>
  `;

  const shown = tasks.slice(0, 200); // cap at 200 rows for performance
  table.querySelector('tbody').innerHTML = shown.map(row => `
    <tr>
      ${available.map(col => {
        const val = row[col] ?? '';
        if (col === 'Status') return `<td><span class="status-pill status-pill--${slugify(val)}">${val}</span></td>`;
        if (col === 'Issue Key') return `<td><span class="activity-issue">${val}</span></td>`;
        return `<td title="${val}">${val}</td>`;
      }).join('')}
    </tr>
  `).join('');

  if (tasks.length > 200) {
    table.querySelector('tbody').insertAdjacentHTML(
      'beforeend',
      `<tr><td colspan="${available.length}" style="color:var(--text-faint);text-align:center;padding:0.5rem">
        … ${tasks.length - 200} more rows not shown
       </td></tr>`
    );
  }

  wrap.classList.remove('hidden');
}

function slugify(s) {
  return s.toLowerCase().replace(/\s+/g, '-');
}
