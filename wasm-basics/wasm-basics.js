/**
 * wasm-basics.js — entry script for /wasm-basics route (Post 5.1)
 *
 * Loads the WAT source for display, wires up the add() and
 * analyzeCriticalPath() demos, both of which run inside Dedicated Workers.
 */

// ── Theme toggle ──────────────────────────────────────────────────────────────
document.getElementById('theme-toggle')?.addEventListener('click', () => {
  const html  = document.documentElement;
  const theme = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', theme);
});

// ── Load and display WAT source ───────────────────────────────────────────────
fetch('/schedule.wat')
  .then(r => r.text())
  .then(src => {
    document.getElementById('wat-source').textContent = src;
  })
  .catch(() => {
    document.getElementById('wat-source').textContent = '(WAT source not available)';
  });

// ── Shared worker factory ─────────────────────────────────────────────────────
function makeWasmWorker() {
  return new Worker(
    new URL('/src/workers/wasm-basics.worker.js', import.meta.url),
    { type: 'module' }
  );
}

function makeAnalyzeWorker() {
  return new Worker(
    new URL('/src/workers/schedule-analyzer.worker.js', import.meta.url),
    { type: 'module' }
  );
}

// ── add() demo ────────────────────────────────────────────────────────────────
document.getElementById('btn-add').addEventListener('click', () => {
  const a = parseInt(document.getElementById('add-a').value, 10);
  const b = parseInt(document.getElementById('add-b').value, 10);

  if (isNaN(a) || isNaN(b)) return;

  const worker = makeWasmWorker();
  const t0     = performance.now();

  worker.onmessage = ({ data }) => {
    worker.terminate();
    if (data.type === 'result') {
      document.getElementById('add-result').textContent = data.value;
      document.getElementById('add-timing').textContent =
        `Worker round-trip: ${(performance.now() - t0).toFixed(2)}ms` +
        ` · WASM call: ${data.elapsed.toFixed(4)}ms`;
    } else {
      document.getElementById('add-result').textContent = 'Error';
      console.error('[wasm-basics] add error:', data.message);
    }
  };

  worker.postMessage({ type: 'add', a, b });
  document.getElementById('add-result').textContent = '…';
});

// ── analyzeCriticalPath() demo ────────────────────────────────────────────────
document.getElementById('btn-analyze').addEventListener('click', () => {
  const raw    = document.getElementById('scores-input').value;
  const scores = raw.split(',').map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));

  if (scores.length === 0) return;

  const buffer = new Int32Array(scores).buffer;
  const worker = makeAnalyzeWorker();
  const t0     = performance.now();

  worker.onmessage = ({ data }) => {
    worker.terminate();

    const resultEl = document.getElementById('analyze-result');
    if (data.type === 'result') {
      resultEl.innerHTML = `
        Critical task: index <strong>${data.criticalIndex}</strong>,
        score <strong style="color:var(--accent)">${data.criticalValue}</strong>
        <br>
        <span style="font-size:0.75rem">
          Input: [${scores.join(', ')}]
        </span>
      `;
      document.getElementById('analyze-timing').textContent =
        `Worker round-trip: ${(performance.now() - t0).toFixed(2)}ms` +
        ` · WASM call: ${data.elapsed.toFixed(4)}ms`;
    } else {
      resultEl.textContent = `Error: ${data.message}`;
    }
  };

  // Transfer the buffer — zero-copy handoff to the worker
  worker.postMessage({ type: 'analyze', buffer, length: scores.length }, [buffer]);
  document.getElementById('analyze-result').textContent = 'Analyzing…';
});
