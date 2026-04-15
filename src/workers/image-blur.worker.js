// [Architecture note] Post 2.2: Dedicated Worker. Transfer ArrayBuffer in, transfer result ArrayBuffer out.
// Ownership: created per blur operation; terminated after result.
// Data flow: main → [ArrayBuffer transfer] → worker → [ArrayBuffer transfer] → main
/**
 * image-blur.worker.js — Dedicated Worker, ArrayBuffer transfer demo (Post 2.2)
 *
 * Receives : { type: 'blur', buffer: ArrayBuffer, width, height, radius, phase }
 *            buffer is an RGBA pixel array — either cloned or transferred
 * Posts    : { type: 'result', buffer: ArrayBuffer, elapsed, phase }
 *            buffer is transferred back (zero-copy)
 *          | { type: 'error', message, phase }
 *
 * The 'phase' field is echoed back so the caller can distinguish a
 * clone-mode run from a transfer-mode run without extra bookkeeping.
 */

self.onmessage = ({ data }) => {
  if (data.type !== 'blur') return;

  const { buffer, width, height, radius, phase } = data;

  try {
    const t0     = performance.now();
    const src    = new Uint8ClampedArray(buffer);
    const result = boxBlur(src, width, height, Math.max(1, Math.min(20, Math.floor(radius))));
    const elapsed = (performance.now() - t0).toFixed(1);

    // Transfer the result buffer back — zero-copy
    self.postMessage({ type: 'result', buffer: result.buffer, elapsed, phase }, [result.buffer]);
  } catch (err) {
    self.postMessage({ type: 'error', message: err.message, phase });
  }
};

// ── Separable box blur ────────────────────────────────────────────────────────
// Two-pass (horizontal then vertical) makes it O(n) in radius rather than O(n²).

function boxBlur(src, width, height, r) {
  const size = 2 * r + 1;
  const tmp  = new Uint8ClampedArray(src.length);
  const dst  = new Uint8ClampedArray(src.length);

  // Horizontal pass: src → tmp
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let rr = 0, g = 0, b = 0, a = 0;
      for (let dx = -r; dx <= r; dx++) {
        const xx  = Math.max(0, Math.min(width - 1, x + dx));
        const idx = (y * width + xx) * 4;
        rr += src[idx];
        g  += src[idx + 1];
        b  += src[idx + 2];
        a  += src[idx + 3];
      }
      const i = (y * width + x) * 4;
      tmp[i] = rr / size; tmp[i + 1] = g / size;
      tmp[i + 2] = b / size; tmp[i + 3] = a / size;
    }
  }

  // Vertical pass: tmp → dst
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let rr = 0, g = 0, b = 0, a = 0;
      for (let dy = -r; dy <= r; dy++) {
        const yy  = Math.max(0, Math.min(height - 1, y + dy));
        const idx = (yy * width + x) * 4;
        rr += tmp[idx];
        g  += tmp[idx + 1];
        b  += tmp[idx + 2];
        a  += tmp[idx + 3];
      }
      const i = (y * width + x) * 4;
      dst[i] = rr / size; dst[i + 1] = g / size;
      dst[i + 2] = b / size; dst[i + 3] = a / size;
    }
  }

  return dst;
}
