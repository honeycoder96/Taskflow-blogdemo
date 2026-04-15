// [Architecture note] Post 5.1: Dedicated Worker + WebAssembly.
// Ownership: created per analysis; WASM instance cached within worker lifetime.
// Data flow: main → [Int32Array buffer transfer] → worker → WASM linear memory
//            → analyzeCriticalPath() → [result clone] → main
/**
 * schedule-analyzer.worker.js — WASM critical-path analyzer (Post 5.1)
 *
 * Loads schedule.wasm and calls analyzeCriticalPath() on a transferred
 * Int32Array of task priority scores.  The result (index of the highest-
 * priority task) is posted back to the main thread.
 *
 * Messages in:
 *   { type: 'analyze', buffer: ArrayBuffer, length: number }
 *     buffer  — transferred Int32Array.buffer containing task scores
 *     length  — number of valid elements in the buffer
 *
 * Messages out:
 *   { type: 'result', criticalIndex: number, criticalValue: number, elapsed: number }
 *   { type: 'error',  message: string }
 *
 * Data flow:
 *   Main thread         →  [transfer buffer]  →  Worker
 *   Worker writes scores to WASM linear memory (ptr=0)
 *   Worker calls analyzeCriticalPath(0, length)
 *   Worker posts result back
 */

let wasmInstance = null;

async function loadWasm() {
  if (wasmInstance) return wasmInstance;
  const result = await WebAssembly.instantiateStreaming(fetch('/schedule.wasm'));
  wasmInstance = result.instance;
  return wasmInstance;
}

self.onmessage = async ({ data }) => {
  if (data.type !== 'analyze') return;

  try {
    const t0       = performance.now();
    const instance = await loadWasm();
    const { analyzeCriticalPath, memory } = instance.exports;

    // Copy task scores into WASM linear memory starting at byte offset 0
    const scores   = new Int32Array(data.buffer, 0, data.length);
    const wasmMem  = new Int32Array(memory.buffer);
    wasmMem.set(scores);

    // Call the WASM function — ptr=0, n=length
    const criticalIndex = analyzeCriticalPath(0, data.length);
    const criticalValue = wasmMem[criticalIndex];
    const elapsed       = performance.now() - t0;

    self.postMessage({ type: 'result', criticalIndex, criticalValue, elapsed });
  } catch (err) {
    self.postMessage({ type: 'error', message: err.message });
  }
};
