# TaskFlow — Thread Ownership Map

This document maps every worker in the final codebase to its role, data contract, and which blog post introduced it. It mirrors the architecture retrospective in Post 8.1.

---

## Threading model overview

```
┌─────────────────────────────────────────────────────────────────────┐
│  Main Thread (UI)                                                   │
│                                                                     │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────────┐  │
│  │ ImportPanel  │  │  GanttPanel  │  │     ActivityFeed         │  │
│  └──────┬───────┘  └──────┬───────┘  └────────────┬─────────────┘  │
│         │                 │                        │                │
└─────────┼─────────────────┼────────────────────────┼────────────────┘
          │                 │                        │
    ┌─────▼──────┐   ┌──────▼──────┐         ┌──────▼──────┐
    │ WorkerPool │   │gantt.worker │         │shared-state │
    │(csv-parser)│   │(OffscreenCvs│         │  .worker    │
    └────────────┘   └─────────────┘         │ (SharedWkr) │
                            │                └─────────────┘
                    ┌───────▼──────┐
                    │schedule-anal-│  ← WASM (schedule.wasm)
                    │yzer.worker   │
                    └──────────────┘
```

---

## Workers

### `src/workers/csv-parser.worker.js`
**Type:** Dedicated Worker (pooled via `WorkerPool`)  
**Introduced:** Post 2.1 (`post/03-first-worker`)  
**Transfer:** `ArrayBuffer` in (no clone); result object cloned out  

| Direction | Message shape |
|-----------|--------------|
| In        | `{ type: 'parse', buffer: ArrayBuffer }` |
| Out       | `{ type: 'result', tasks: Object[], elapsed: string }` |
| Out       | `{ type: 'error', message: string }` |

**Why a pool?** The CSV is split into N chunks and dispatched in parallel (Post 2.3). The pool persists workers across uploads so there's no spawn overhead.

---

### `src/workers/gantt.worker.js`
**Type:** Dedicated Worker (long-lived)  
**Introduced:** Post 2.2 (`post/04-transferables`)  
**Transfer:** `OffscreenCanvas` transferred once permanently  

| Direction | Message shape |
|-----------|--------------|
| In        | `{ type: 'init', canvas: OffscreenCanvas, tasks, theme, dpr, width, criticalIndex }` |
| In        | `{ type: 'render', tasks, theme, dpr, width, criticalIndex }` |
| Out       | `{ type: 'done', cssH: number }` |

**Key constraint:** After `transferControlToOffscreen()`, the main thread can never draw on the canvas again. It can still set `canvas.style.height` for layout — the worker echoes `cssH` back after each frame so the main thread knows what height to apply.

**Post 5.1 addition:** `criticalIndex` (from `schedule-analyzer.worker.js`) marks one task bar red with a ★ label.

---

### `src/workers/image-blur.worker.js`
**Type:** Dedicated Worker (per-operation)  
**Introduced:** Post 2.2 (`post/04-transferables`)  
**Transfer:** RGBA `ArrayBuffer` both directions (zero-copy)  

| Direction | Message shape |
|-----------|--------------|
| In        | `{ type: 'blur', buffer: ArrayBuffer, width, height, radius, phase }` |
| Out       | `{ type: 'result', buffer: ArrayBuffer, elapsed, phase }` |

**Teaching point:** The `phase` field distinguishes the clone run from the transfer run. Round-trip times are measured and displayed side-by-side on `/image-blur`.

---

### `src/workers/shared-state.worker.js`
**Type:** SharedWorker (one instance, N ports)  
**Introduced:** Post 3.1 (`post/06-shared-workers`)  
**Transfer:** None — state is cloned (it's small)  

| Direction | Message shape |
|-----------|--------------|
| In        | `{ type: 'mark-read' }` |
| In        | `{ type: 'new-activity', item: Object }` |
| Out       | `{ type: 'state', items: Object[], unread: number }` |

**SharedWorker lifecycle:** One instance across all tabs. `self.onconnect` fires per tab; each port is added to a `Set`. On tab close the port silently dies — stale ports are caught with try/catch in `broadcast()` and removed.

---

### `src/workers/schedule-analyzer.worker.js`
**Type:** Dedicated Worker (per-analysis)  
**Introduced:** Post 5.1 (`post/10-wasm-workers`)  
**Transfer:** `Int32Array.buffer` in (task scores); result cloned out  

| Direction | Message shape |
|-----------|--------------|
| In        | `{ type: 'analyze', buffer: ArrayBuffer, length: number }` |
| Out       | `{ type: 'result', criticalIndex, criticalValue, elapsed }` |

**WASM integration:** `WebAssembly.instantiateStreaming(fetch('/schedule.wasm'))` is called once on first message and cached. The WASM function `analyzeCriticalPath(ptr, n)` scans an `Int32` array in WASM linear memory and returns the index of the maximum value.

---

### `src/workers/wasm-basics.worker.js`
**Type:** Dedicated Worker (per-call)  
**Introduced:** Post 5.1 (`post/10-wasm-workers`)  
**Transfer:** None — scalar arguments  

| Direction | Message shape |
|-----------|--------------|
| In        | `{ type: 'add', a: number, b: number }` |
| Out       | `{ type: 'result', value: number, elapsed: number }` |

**Teaching purpose:** The simplest possible WASM-in-worker demo. Used on `/wasm-basics` to show `add(a, b)` works and to display sub-millisecond timing.

---

### `src/workers/ring-buffer-producer.worker.js`
**Type:** Dedicated Worker (long-lived while running)  
**Introduced:** Post 4.2 (`post/09-atomics`)  
**Shared memory:** `SharedArrayBuffer` passed via `postMessage` (not transferred)  

Writes frame values into the ring buffer at ~60fps using `Atomics.add()` on the write head.

---

### `src/workers/ring-buffer-consumer.worker.js`
**Type:** Dedicated Worker (long-lived while running)  
**Introduced:** Post 4.2 (`post/09-atomics`)  
**Shared memory:** Same `SharedArrayBuffer` as the producer  

Drains the ring buffer every 250ms using `Atomics.compareExchange()` to atomically advance the read head.

---

### `src/workers/shared-counter.worker.js`
**Type:** Dedicated Worker (per-demo run)  
**Introduced:** Post 4.1 (`post/08-shared-array-buffer`)  
**Shared memory:** `SharedArrayBuffer` (one `Int32`)  

When `atomic=false`: demonstrates the read-modify-write race (result < 20,000).  
When `atomic=true`: uses `Atomics.add()` — result is always exactly 20,000.

---

### Node: `api/report-worker.js` (piscina)
**Type:** Node `worker_thread` (managed by piscina pool)  
**Introduced:** Post 5.3 (`post/12-node-worker-threads`)  

Runs in a Node.js serverless context. Generates analytics reports (velocity, burndown, distribution, forecast) for a given project. piscina handles thread creation, task queuing, and Promise resolution — no `worker_threads` boilerplate in user code.

---

## Performance summary

| Operation | `main` branch | Final branch | Mechanism |
|-----------|--------------|--------------|-----------|
| CSV parse (5k rows) | 300–500 ms (blocks UI) | < 5 ms main thread | WorkerPool × N |
| Gantt render (40 tasks) | 15–40 ms (blocks UI) | < 1 ms main thread | OffscreenCanvas |
| Image blur (5 MP photo, r=10) | ~200 ms (blocks UI) | ~80 ms off-thread | ArrayBuffer transfer |
| Mark all read (cross-tab) | never (broken) | < 5 ms | BroadcastChannel |
| SAB counter (2×10k, no Atomics) | — | < 20,000 (race) | SharedArrayBuffer |
| SAB counter (2×10k, Atomics) | — | exactly 20,000 | Atomics.add |
| WASM add() | — | < 0.01 ms | WebAssembly |
| Critical-path analysis (500 tasks) | main thread | sub-ms off-thread | WASM + Worker |

---

## Cross-origin isolation

`SharedArrayBuffer` requires `crossOriginIsolated = true`, enforced by:

- **Production:** `vercel.json` sets `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp` globally.
- **Local dev:** `public/coi-serviceworker.js` intercepts all fetch responses and injects the same headers.

Verify in DevTools console:
```js
console.log(crossOriginIsolated); // → true
```

---

## File ownership at a glance

```
Thread          Owns                            Communicates via
─────────────── ─────────────────────────────── ─────────────────────────────
Main thread     DOM, CSS, event handlers        postMessage / BroadcastChannel
csv-parser      CSV parsing, sort               postMessage (ArrayBuffer xfer)
gantt           OffscreenCanvas drawing         postMessage (canvas xfer)
image-blur      Pixel manipulation              postMessage (ArrayBuffer xfer)
shared-state    Activity state across tabs      MessagePort (SharedWorker)
schedule-anal.  WASM execution                  postMessage (ArrayBuffer xfer)
ring-buffer-*   SAB ring slots                  SharedArrayBuffer + Atomics
report-worker   CPU analytics (Node)            piscina (worker_threads)
```
