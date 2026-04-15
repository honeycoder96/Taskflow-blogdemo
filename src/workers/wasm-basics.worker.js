/**
 * wasm-basics.worker.js — minimal WASM worker (Post 5.1)
 *
 * Loads schedule.wasm and exposes the `add` export.
 * Used by the /wasm-basics route to demonstrate:
 *   1. Loading WASM inside a Dedicated Worker
 *   2. WebAssembly.instantiateStreaming() with a fetch()
 *   3. Calling an exported WASM function from JS
 *
 * Messages in:
 *   { type: 'add', a: number, b: number }
 *
 * Messages out:
 *   { type: 'result', value: number, elapsed: number }
 *   { type: 'error',  message: string }
 */

let wasmInstance = null;

async function loadWasm() {
  if (wasmInstance) return wasmInstance;
  const result = await WebAssembly.instantiateStreaming(fetch('/schedule.wasm'));
  wasmInstance = result.instance;
  return wasmInstance;
}

self.onmessage = async ({ data }) => {
  if (data.type !== 'add') return;

  try {
    const instance = await loadWasm();
    const t0       = performance.now();
    const value    = instance.exports.add(data.a, data.b);
    const elapsed  = performance.now() - t0;

    self.postMessage({ type: 'result', value, elapsed });
  } catch (err) {
    self.postMessage({ type: 'error', message: err.message });
  }
};
