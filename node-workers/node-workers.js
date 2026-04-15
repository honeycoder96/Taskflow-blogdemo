/**
 * node-workers.js — entry script for /node-workers route (Post 5.3)
 *
 * Demonstrates the difference between sequential and parallel server-side
 * report generation backed by Node.js worker_threads (via piscina).
 *
 * The API endpoint is /api/reports — served by Vercel serverless functions.
 */

// ── Theme toggle ───────────────────────────────────────────────────────────────
document.getElementById('theme-toggle')?.addEventListener('click', () => {
  const html  = document.documentElement;
  const theme = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', theme);
});

// ── Report types to fetch ─────────────────────────────────────────────────────
const REPORTS = [
  { projectId: 'PROJ-A', type: 'velocity' },
  { projectId: 'PROJ-A', type: 'burndown' },
  { projectId: 'PROJ-A', type: 'distribution' },
  { projectId: 'PROJ-A', type: 'forecast' },
];

// ── API helper ────────────────────────────────────────────────────────────────

async function fetchReport({ projectId, type }) {
  const t0  = performance.now();
  const res = await fetch('/api/reports', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({ projectId, type }),
  });
  const data    = await res.json();
  const elapsed = performance.now() - t0;
  return { type, projectId, elapsed, serverElapsed: data.elapsed, ok: res.ok, error: data.error };
}

// ── Render helpers ────────────────────────────────────────────────────────────

function renderResults(containerId, results, totalMs) {
  const container  = document.getElementById(containerId);
  const totalEl    = document.getElementById(containerId.replace('results', 'total'));
  const fastest    = Math.min(...results.map(r => r.elapsed));

  container.innerHTML = results.map(r => `
    <div class="activity-item" style="padding:0.6rem 0.5rem">
      <div class="activity-body" style="width:100%">
        <span class="activity-issue">${r.type}</span>
        <em style="color:var(--text-faint);font-style:normal"> · ${r.projectId}</em>
        <span class="activity-time">${r.elapsed.toFixed(0)}ms round-trip</span>
        ${r.serverElapsed
          ? `<br><span style="font-size:0.72rem;color:var(--text-faint)">server: ${r.serverElapsed.toFixed(1)}ms</span>`
          : ''}
        ${r.error
          ? `<br><span style="font-size:0.72rem;color:var(--red,#ef4444)">${r.error}</span>`
          : ''}
      </div>
    </div>
  `).join('');

  if (totalEl) {
    totalEl.textContent = `Total: ${totalMs.toFixed(0)}ms`;
    totalEl.style.color = totalMs < 2000 ? 'var(--green,#22c55e)' : '';
  }
}

function setRunning(btnId, running) {
  const btn = document.getElementById(btnId);
  if (btn) btn.disabled = running;
}

// ── Sequential run ────────────────────────────────────────────────────────────

document.getElementById('btn-sequential').addEventListener('click', async () => {
  setRunning('btn-sequential', true);
  document.getElementById('sequential-results').innerHTML =
    '<div style="color:var(--text-faint);font-size:0.8rem">Running…</div>';

  const t0      = performance.now();
  const results = [];
  for (const r of REPORTS) {
    results.push(await fetchReport(r));
  }
  const total = performance.now() - t0;

  renderResults('sequential-results', results, total);
  setRunning('btn-sequential', false);
});

// ── Parallel run ──────────────────────────────────────────────────────────────

document.getElementById('btn-parallel').addEventListener('click', async () => {
  setRunning('btn-parallel', true);
  document.getElementById('parallel-results').innerHTML =
    '<div style="color:var(--text-faint);font-size:0.8rem">Running…</div>';

  const t0      = performance.now();
  const results = await Promise.all(REPORTS.map(fetchReport));
  const total   = performance.now() - t0;

  renderResults('parallel-results', results, total);
  setRunning('btn-parallel', false);
});
