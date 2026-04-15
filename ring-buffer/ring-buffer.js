/**
 * ring-buffer.js — entry script for /ring-buffer route (Post 4.2)
 *
 * Wires up the Start/Stop buttons to two workers that share a
 * SAB-backed RingBuffer. Live stats are updated every 250 ms.
 */

import { RingBuffer } from '/src/lib/ring-buffer.js';

// ── Constants ─────────────────────────────────────────────────────────────────
const CAPACITY = 256;  // ring buffer slots

// ── DOM refs ──────────────────────────────────────────────────────────────────
const btnStart     = document.getElementById('btn-start');
const btnStop      = document.getElementById('btn-stop');
const statusPill   = document.getElementById('status-pill');
const isolatedNote = document.getElementById('isolated-note');
const statWritten  = document.getElementById('stat-written');
const statConsumed = document.getElementById('stat-consumed');
const statDepth    = document.getElementById('stat-depth');
const statDropped  = document.getElementById('stat-dropped');

// ── Cross-origin isolation note ───────────────────────────────────────────────
isolatedNote.textContent = crossOriginIsolated
  ? '✓ crossOriginIsolated — SharedArrayBuffer available'
  : '✗ Not cross-origin isolated — SAB unavailable (check COOP/COEP headers)';
isolatedNote.style.color = crossOriginIsolated ? 'var(--green, #22c55e)' : 'var(--red, #ef4444)';

// ── Worker state ──────────────────────────────────────────────────────────────
let producer = null;
let consumer = null;
let ring     = null;

// ── Counters (main-thread totals aggregated from worker ticks) ────────────────
let written  = 0;
let consumed = 0;
let dropped  = 0;

// ── Theme toggle (shared pattern across routes) ───────────────────────────────
const themeToggle = document.getElementById('theme-toggle');
themeToggle?.addEventListener('click', () => {
  const html  = document.documentElement;
  const theme = html.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  html.setAttribute('data-theme', theme);
});

// ── Start ─────────────────────────────────────────────────────────────────────
btnStart.addEventListener('click', () => {
  if (!crossOriginIsolated) {
    alert(
      'SharedArrayBuffer requires cross-origin isolation.\n\n' +
      'The page must be served with:\n' +
      '  Cross-Origin-Opener-Policy: same-origin\n' +
      '  Cross-Origin-Embedder-Policy: require-corp\n\n' +
      'The COI service worker should activate after a reload.'
    );
    return;
  }

  written  = 0;
  consumed = 0;
  dropped  = 0;
  updateStats(0);

  ring = new RingBuffer(CAPACITY);

  producer = new Worker(
    new URL('/src/workers/ring-buffer-producer.worker.js', import.meta.url),
    { type: 'module' }
  );
  consumer = new Worker(
    new URL('/src/workers/ring-buffer-consumer.worker.js', import.meta.url),
    { type: 'module' }
  );

  producer.onmessage = ({ data }) => {
    if (data.type === 'tick') {
      written  = data.written;
      dropped  = data.dropped;
    }
  };

  consumer.onmessage = ({ data }) => {
    if (data.type === 'tick') {
      consumed = data.consumed;
      updateStats(data.depth);
    }
  };

  producer.postMessage({ type: 'start', sab: ring.sab, capacity: CAPACITY });
  consumer.postMessage({ type: 'start', sab: ring.sab, capacity: CAPACITY });

  setRunning(true);
});

// ── Stop ──────────────────────────────────────────────────────────────────────
btnStop.addEventListener('click', stop);

function stop() {
  producer?.postMessage({ type: 'stop' });
  consumer?.postMessage({ type: 'stop' });
  setTimeout(() => {
    producer?.terminate();
    consumer?.terminate();
    producer = null;
    consumer = null;
    ring     = null;
    setRunning(false);
  }, 50);
}

// ── Helpers ───────────────────────────────────────────────────────────────────
function setRunning(running) {
  btnStart.disabled = running;
  btnStop.disabled  = !running;
  statusPill.textContent = running ? 'Running' : 'Stopped';
  statusPill.className   = `status-pill status-pill--${running ? 'in-progress' : 'to-do'}`;
}

function updateStats(depth) {
  statWritten.textContent  = written.toLocaleString();
  statConsumed.textContent = consumed.toLocaleString();
  statDepth.textContent    = depth.toLocaleString();
  statDropped.textContent  = dropped.toLocaleString();
}
