/**
 * image-blur.js — entry script for the /image-blur route (Post 2.2)
 *
 * Demonstrates ArrayBuffer transfer vs structured clone:
 *   1. Reads file → draws to source canvas → grabs RGBA pixel data
 *   2. Run A (clone):    postMessage without transferable — buffer is copied
 *   3. Run B (transfer): postMessage with [buffer] in transfer list — zero-copy
 *   4. Compare round-trip times to show the serialisation cost of cloning
 */

import '/src/style.css';

const worker = new Worker(
  new URL('../src/workers/image-blur.worker.js', import.meta.url)
);

// ── DOM refs ─────────────────────────────────────────────────────────────────
const fileInput    = document.getElementById('file-input');
const radiusSlider = document.getElementById('radius-slider');
const radiusLabel  = document.getElementById('radius-label');
const srcCanvas    = document.getElementById('src-canvas');
const dstCanvas    = document.getElementById('dst-canvas');
const cloneMetric  = document.getElementById('metric-clone');
const transferMetric = document.getElementById('metric-transfer');
const runBtn       = document.getElementById('run-btn');
const placeholder  = document.getElementById('dst-placeholder');

const srcCtx = srcCanvas.getContext('2d');
const dstCtx = dstCanvas.getContext('2d');

let imgW = 0, imgH = 0;
let cloneMs = null, transferMs = null;
let phase = null;   // 'clone' | 'transfer'
let sendTime = 0;

// ── File load ────────────────────────────────────────────────────────────────

fileInput.addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;

  const img = new Image();
  img.onload = () => {
    // Cap display size for performance
    const maxW = 600;
    const scale = Math.min(1, maxW / img.naturalWidth);
    imgW = Math.round(img.naturalWidth  * scale);
    imgH = Math.round(img.naturalHeight * scale);

    srcCanvas.width  = imgW; srcCanvas.height = imgH;
    dstCanvas.width  = imgW; dstCanvas.height = imgH;
    srcCanvas.style.width  = imgW + 'px'; srcCanvas.style.height = imgH + 'px';
    dstCanvas.style.width  = imgW + 'px'; dstCanvas.style.height = imgH + 'px';

    srcCtx.drawImage(img, 0, 0, imgW, imgH);
    placeholder.style.display = 'none';
    runBtn.disabled = false;
    resetMetrics();
  };
  img.src = URL.createObjectURL(file);
});

// ── Radius slider ─────────────────────────────────────────────────────────────

radiusSlider.addEventListener('input', () => {
  radiusLabel.textContent = radiusSlider.value;
});

// ── Run button ────────────────────────────────────────────────────────────────

runBtn.addEventListener('click', startBlurRuns);

function startBlurRuns() {
  if (imgW === 0) return;
  runBtn.disabled = true;
  cloneMs = transferMs = null;
  resetMetrics();
  setMetric(cloneMetric,    '\u2026', 'pending');
  setMetric(transferMetric, '\u2026', 'pending');

  // Phase 1: clone run — send a copy of the buffer (no transferable)
  const imgData = srcCtx.getImageData(0, 0, imgW, imgH);
  const radius  = Number(radiusSlider.value);

  phase    = 'clone';
  sendTime = performance.now();
  worker.postMessage(
    { type: 'blur', buffer: imgData.data.buffer.slice(0), width: imgW, height: imgH, radius, phase: 'clone' }
    // No transfer list — buffer is structured-cloned (copied)
  );
}

// ── Worker response ───────────────────────────────────────────────────────────

worker.onmessage = ({ data }) => {
  const roundTrip = (performance.now() - sendTime).toFixed(1);

  if (data.type === 'error') {
    console.error('[image-blur] Worker error:', data.message);
    runBtn.disabled = false;
    return;
  }

  if (data.phase === 'clone') {
    cloneMs = roundTrip;
    setMetric(cloneMetric, `${roundTrip}ms`, 'done');

    // Phase 2: transfer run — send the real buffer as a transferable
    const imgData = srcCtx.getImageData(0, 0, imgW, imgH);
    const radius  = Number(radiusSlider.value);
    sendTime = performance.now();
    worker.postMessage(
      { type: 'blur', buffer: imgData.data.buffer, width: imgW, height: imgH, radius, phase: 'transfer' },
      [imgData.data.buffer]   // ← transfer list: zero-copy
    );
    return;
  }

  if (data.phase === 'transfer') {
    transferMs = roundTrip;
    setMetric(transferMetric, `${roundTrip}ms`, 'done');

    // Draw blurred result and reveal the canvas
    const pixels = new Uint8ClampedArray(data.buffer);
    const result = new ImageData(pixels, imgW, imgH);
    dstCtx.putImageData(result, 0, 0);
    dstCanvas.style.display   = 'block';
    placeholder.style.display = 'none';

    runBtn.disabled = false;
  }
};

worker.onerror = (err) => {
  console.error('[image-blur] Worker error:', err);
  runBtn.disabled = false;
};

// ── UI helpers ────────────────────────────────────────────────────────────────

function resetMetrics() {
  setMetric(cloneMetric,    '\u2014', 'idle');
  setMetric(transferMetric, '\u2014', 'idle');
}

function setMetric(el, value, state) {
  el.querySelector('.metric-value').textContent = value;
  el.dataset.state = state;
}
