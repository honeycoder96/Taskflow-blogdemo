# TaskFlow — Implementation Phases

Each phase maps to one git branch and one or more blog posts in the **Web Workers: JavaScript Off the Main Thread** series. Work through them in order — every branch builds on the previous one.

The `main` branch (this boilerplate) is the only completed phase. Everything below is pending.

---

## Branching strategy

Branches form a **linear chain** — each is created from the previous branch, not from `main`. This means every branch is a fully working, cumulative app state. A reader cloning any branch gets all prior fixes included.

```
main → post/01-* → post/02-* → post/03-* → ... → post/14-* → merge into main
```

The final branch (`post/14-*`) is merged back into `main` when the series is complete, so `main` ends up containing the finished multi-threaded app.

**To start a new phase:**
```bash
# Always branch from the previous post's branch
git checkout post/03-first-worker
git checkout -b post/04-transferables

# ... make changes, commit ...

# When the post is written and code is reviewed, merge forward:
git checkout post/05-inline-module-pool   # (or create it first)
git merge post/04-transferables
```

**Final merge (series complete):**
```bash
git checkout main
git merge post/14-final-architecture
git push origin main
```

---

## Status legend

- `[ ]` Not started
- `[~]` In progress
- `[x]` Done

---

## Phase 0 — Boilerplate `main` ✅

The starting state. Intentionally broken in three ways:

- [x] Three-panel dashboard (Import / Gantt / Activity)
- [x] Synchronous CSV parser in `src/panels/import.js`
- [x] Synchronous canvas Gantt in `src/panels/gantt.js`
- [x] Broken cross-tab activity sync in `src/panels/activity.js`
- [x] CSS custom properties, light/dark mode
- [x] `public/sample-tasks.csv` — 30-row test file
- [x] `README.md` and `PHASES.md`

---

## Block 1 — The Why

### Phase 1a — `post/01-main-thread` (Posts 1.1 + 1.2) ✅

**No app code changes.** This branch exists so readers can clone it for DevTools walkthroughs.

```bash
git checkout main
git checkout -b post/01-main-thread
```

- [x] Create the branch from `main`
- [x] Verify the app still runs — no regressions

---

### Phase 1b — `post/02-worker-types` (Post 1.3) ✅

Adds empty worker stubs so readers can see the intended file structure before any worker is wired up.

```bash
git checkout post/01-main-thread
git checkout -b post/02-worker-types
```

**New files:**
- [x] `src/workers/` directory
- [x] `src/workers/csv-parser.worker.js` — stub with `// TODO: implement in post/03-*`
- [x] `src/workers/gantt.worker.js` — stub with `// TODO: implement in post/04-*`
- [x] `src/workers/shared-state.worker.js` — stub with `// TODO: implement in post/06-*`

**Modified files:**
- [x] `src/panels/import.js` — add `// TODO [Post 2.1]` comment block above `parseCSV()` call showing what the worker call will look like
- [x] `src/panels/gantt.js` — add `// TODO [Post 2.2]` comment block above `renderGantt()` call
- [x] `src/panels/activity.js` — add `// TODO [Post 3.1]` comment block above `markAllRead()`

---

## Block 2 — Dedicated Workers

### Phase 2 — `post/03-first-worker` (Post 2.1) ✅

Move the CSV parser off the main thread into a Dedicated Worker.

```bash
git checkout post/02-worker-types
git checkout -b post/03-first-worker
```

**New files:**
- [x] `src/workers/csv-parser.worker.js`
  - Receives `{ type: 'parse', buffer: ArrayBuffer }` via `onmessage`
  - Runs `parseCSV()` (move the function from `import.js`)
  - Posts back `{ type: 'result', tasks, elapsed }` or `{ type: 'error', message }`

**Modified files:**
- [x] `src/panels/import.js`
  - Replace synchronous `parseCSV()` call with worker instantiation:
    ```js
    new Worker(new URL('../workers/csv-parser.worker.js', import.meta.url))
    ```
  - Switch `FileReader.readAsText()` → `readAsArrayBuffer()` and transfer the buffer
  - Add loading state: disable upload zone, show spinner while worker is running
  - Handle `worker.onmessage` for result and `worker.onerror` for errors
  - Terminate the worker after result is received (one-shot task)

**Expected observable change:** uploading a CSV no longer freezes the UI — the upload zone stays interactive during parsing.

---

### Phase 3 — `post/04-transferables` (Post 2.2) ✅

Teach Transferables and OffscreenCanvas with two applications: image blur as the primary teaching vehicle, Gantt as the secondary application.

```bash
git checkout post/03-first-worker
git checkout -b post/04-transferables
```

**New files:**
- [x] `src/workers/image-blur.worker.js`
  - Receives `{ type: 'blur', buffer: ArrayBuffer, width, height, radius }` — buffer is a transferred `ArrayBuffer` (not cloned)
  - Applies a box blur kernel via `Uint8ClampedArray` iteration
  - Posts back `{ type: 'result', buffer }` — transfer the result buffer back
- [x] `src/workers/gantt.worker.js`
  - Receives an `OffscreenCanvas` via `transferControlToOffscreen()` + task data
  - Runs the full `renderGantt()` logic (move from `gantt.js`)
  - Posts back `{ type: 'done' }` when the frame is committed
- [x] `image-blur/index.html` — new route
  - File input accepting `.jpg` / `.png`
  - Side-by-side: original `<canvas>` | blurred result `<canvas>`
  - Blur radius slider (1–20)
  - Shows timing: "clone: Xms" vs "transfer: Xms" with a `MetricCard`-style display
- [x] `image-blur/image-blur.js` — entry script for the route
  - Reads file → draws to source canvas → `ctx.getImageData()` → transfers `ArrayBuffer` to worker
  - On result: creates `ImageData` from returned buffer → `ctx.putImageData()`

**Modified files:**
- [x] `src/panels/gantt.js`
  - Replace synchronous `renderGantt()` with worker + `transferControlToOffscreen()`:
    ```js
    const offscreen = canvas.transferControlToOffscreen();
    worker.postMessage({ canvas: offscreen, tasks }, [offscreen]);
    ```
  - Remove direct `ctx` usage from `gantt.js` — canvas is owned by the worker after transfer
- [x] `index.html` — no nav yet (added in post/07-*)

**Expected observable change:**
- "Redraw" no longer jank — main thread posts a message and stays responsive
- `/image-blur`: uploading a 5 MB photo blurs without any UI freeze; before/after timing visible

---

### Phase 4 — `post/05-inline-module-pool` (Post 2.3) ✅

Teach inline workers, module workers, and worker pools.

```bash
git checkout post/04-transferables
git checkout -b post/05-inline-module-pool
```

**New files:**
- [x] `src/lib/worker-pool.js` — reusable pool implementation (~60 lines)
  - Constructor: `new WorkerPool(workerUrl, poolSize)`
  - `pool.run(data, transferables?)` → returns `Promise` resolving with result
  - Internal: `N` persistent workers, task queue, round-robin dispatch
  - Exposes `pool.terminate()` for cleanup

**Modified files:**
- [x] `src/panels/import.js`
  - Replace single worker with `WorkerPool` for parallel chunk parsing
  - Add inline worker example as a commented block (for blog reference)
  - Add Comlink usage as a commented alternative block

---

## Block 3 — Cross-Tab Sync

### Phase 5 — `post/06-shared-workers` (Post 3.1) ✅

Sync activity notifications across all open tabs via a SharedWorker.

```bash
git checkout post/05-inline-module-pool
git checkout -b post/06-shared-workers
```

**New files:**
- [x] `src/workers/shared-state.worker.js` — SharedWorker
  - Maintains a single `unread` count and `items[]` array in worker scope
  - On `connect`: adds port to `ports` set; sends current state to new tab
  - Handles messages: `{ type: 'mark-read' }` → broadcasts updated state to all ports
  - Handles messages: `{ type: 'new-activity', item }` → appends, broadcasts

**Modified files:**
- [x] `src/panels/activity.js`
  - Replace in-memory `items` array with SharedWorker connection:
    ```js
    const worker = new SharedWorker(new URL('../workers/shared-state.worker.js', import.meta.url));
    worker.port.start();
    ```
  - Send `{ type: 'mark-read' }` on button click
  - Listen on `worker.port.onmessage` to re-render with canonical state

**Expected observable change:** opening two tabs, marking all read in one tab immediately clears the badge in the other.

---

### Phase 6 — `post/07-broadcast-channel` (Post 3.2) ✅

Add BroadcastChannel as the simpler cross-tab pattern. Also adds the first additional route and the top nav.

```bash
git checkout post/06-shared-workers
git checkout -b post/07-broadcast-channel
```

**New files:**
- [x] `broadcast-logout/index.html` — new route
  - Two buttons: "Log in" and "Log out"
  - On logout: `channel.postMessage({ type: 'logout' })` + redirect to login
  - On `channel.onmessage`: if `type === 'logout'`, clear session and redirect
  - Demonstrates that all open tabs log out simultaneously
- [x] `broadcast-logout/broadcast-logout.js`

**Modified files:**
- [x] `src/panels/activity.js`
  - Add `BroadcastChannel` as a lighter alternative for the "mark all read" sync path
  - Can co-exist with or replace the SharedWorker approach (configurable via a const)
- [x] `index.html`
  - Add top nav `<nav>` with links to `/` and `/broadcast-logout`
- [x] `broadcast-logout/index.html`
  - Uses the same nav

---

## Block 4 — Shared Memory

### Phase 7 — `post/08-shared-array-buffer` (Post 4.1)

Introduce SharedArrayBuffer, observe a race condition, add COOP/COEP headers.

```bash
git checkout post/07-broadcast-channel
git checkout -b post/08-shared-array-buffer
```

**New files:**
- [ ] `vercel.json`
  ```json
  {
    "headers": [{
      "source": "/(.*)",
      "headers": [
        { "key": "Cross-Origin-Opener-Policy",  "value": "same-origin" },
        { "key": "Cross-Origin-Embedder-Policy", "value": "require-corp" }
      ]
    }]
  }
  ```
- [ ] `public/coi-serviceworker.js` — for local dev (inject COOP/COEP headers without a real server)
  - Source: [GoogleChromeLabs/coi-serviceworker](https://github.com/GoogleChromeLabs/coi-serviceworker)
  - Register at the top of `index.html` before other scripts

**Modified files:**
- [ ] `index.html` — register `coi-serviceworker.js` at top of `<body>`
- [ ] `src/panels/import.js` or a new panel section
  - Add a "Shared Counter" demo: two workers both increment a `SharedArrayBuffer` counter 10,000 times each
  - Run it 3 times and log the result — it should be less than 20,000 most runs (race visible in console)
  - Add a `crossOriginIsolated` guard: warn if headers are not active

**Expected observable change:** `console.log(crossOriginIsolated)` → `true`; the race condition demo logs a non-20,000 result.

---

### Phase 8 — `post/09-atomics` (Post 4.2)

Fix the race with Atomics. Add the ring buffer demo route.

```bash
git checkout post/08-shared-array-buffer
git checkout -b post/09-atomics
```

**New files:**
- [ ] `src/lib/ring-buffer.js` — SAB-backed ring buffer
  - `RingBuffer(capacity)` — allocates SAB, exports `write(value)` and `read()`
  - Uses `Atomics.add()` for the write head and `Atomics.compareExchange()` for consume
- [ ] `src/workers/ring-buffer-producer.worker.js` — writes values at 60 fps
- [ ] `src/workers/ring-buffer-consumer.worker.js` — reads and logs throughput
- [ ] `ring-buffer/index.html` — new route
  - Start/stop buttons
  - Live display: values written, values consumed, queue depth
  - Shows lock-free throughput with no `postMessage` overhead
- [ ] `ring-buffer/ring-buffer.js`

**Modified files:**
- [ ] `src/panels/import.js` (or wherever the counter demo lives from post/08-*)
  - Wrap the counter increment with `Atomics.add()` instead of a read-modify-write
  - Result is now consistently 20,000 — the race is fixed
- [ ] `index.html` — add `/ring-buffer` to nav

---

## Block 5 — Power Users (optional / advanced)

### Phase 9 — `post/10-wasm-workers` (Post 5.1)

Run a WASM schedule analyzer inside a Dedicated Worker.

```bash
git checkout post/09-atomics
git checkout -b post/10-wasm-workers
```

**New files:**
- [ ] `src/workers/schedule-analyzer.worker.js`
  - Instantiates `WebAssembly.instantiateStreaming(fetch('/schedule.wasm'))`
  - Receives `{ type: 'analyze', tasks: Int32Array }` — transferred buffer
  - Writes dependency data into WASM linear memory
  - Calls exported `analyzeCriticalPath()` function
  - Reads `Float64Array` layout coordinates back from memory
  - Posts `{ type: 'result', layout: Float64Array }` — transfer back
- [ ] `public/schedule.wasm` — pre-compiled binary (readers do not compile it)
- [ ] `public/schedule.wat` — WAT source shown in the blog post as a reading reference
- [ ] `wasm-basics/index.html` — new route
  - Shows the WAT source inline (syntax-highlighted `<pre>`)
  - Button: "Run in worker" — calls the minimal WASM add function
  - Shows result and timing
- [ ] `wasm-basics/wasm-basics.js`
- [ ] `src/workers/wasm-basics.worker.js` — minimal worker wrapping the add function

**Modified files:**
- [ ] `src/panels/gantt.js` — use layout coordinates from `schedule-analyzer.worker.js` to position Gantt bars instead of computing them on the main thread
- [ ] `index.html` — add `/wasm-basics` to nav

---

### Phase 10 — `post/11-react-vite` (Post 5.2)

Add React to the existing Vite project. Worker files are **identical** — only the integration layer changes.

```bash
git checkout post/10-wasm-workers
git checkout -b post/11-react-vite
```

**New files:**
- [ ] `src/hooks/useWorker.js` — generic React hook
  ```js
  // Creates worker on mount, updates state on onmessage, terminates on unmount
  function useWorker(workerUrl, onMessage) { ... }
  ```
- [ ] `src/components/ImportPanel.jsx` — React port of `panels/import.js`
- [ ] `src/components/GanttPanel.jsx` — React port of `panels/gantt.js`
- [ ] `src/components/ActivityFeed.jsx` — React port of `panels/activity.js`
- [ ] `src/App.jsx` — root component, layout

**Modified files:**
- [ ] `package.json` — add `react`, `react-dom`, `@vitejs/plugin-react`
- [ ] `vite.config.js` — add `react()` plugin
- [ ] `index.html` — change `<script type="module" src="/src/main.js">` to `src/main.jsx`
- [ ] `src/main.js` → `src/main.jsx` — render `<App />`

**Worker files unchanged:** `src/workers/*.worker.js` files require zero modification.

---

### Phase 11 — `post/12-node-worker-threads` (Post 5.3)

Add Node `worker_threads` as a Vercel serverless function.

```bash
git checkout post/11-react-vite
git checkout -b post/12-node-worker-threads
```

**New files:**
- [ ] `api/reports.js` — Vercel serverless function
  - Creates a `piscina` pool from `api/report-worker.js`
  - Accepts `POST /api/reports` with `{ projectId, type }` body
  - Runs report generation in the pool, returns JSON result
- [ ] `api/report-worker.js` — piscina worker
  - Exports a default async function (piscina worker contract)
  - Generates a project analytics report (task counts, velocity, burndown data)
  - CPU-bound: simulates real computation with array processing
- [ ] `node-workers/index.html` — new route
  - Fires 4 concurrent report requests with `Promise.all()`
  - Shows each request's start time, end time, duration
  - Side-by-side: sequential (one after another) vs parallel (all at once)
- [ ] `node-workers/node-workers.js`

**Modified files:**
- [ ] `package.json` — add `piscina` to `dependencies` (Vercel runtime dep)
- [ ] `vercel.json` — add `builds` entry for the API function if needed
- [ ] `index.html` — add `/node-workers` to nav

---

## Block 6 — Clearing Confusion

### Phase 12 — `post/13-sw-vs-ww` (Post 6.1)

**No app code changes.** This branch exists so readers can clone the most recent working state while reading the Service Workers explainer.

```bash
git checkout post/12-node-worker-threads
git checkout -b post/13-sw-vs-ww
```

- [ ] Create the branch from `post/12-node-worker-threads`
- [ ] Verify all routes still work — no regressions

---

## Closing

### Phase 13 — `post/14-final-architecture` (Post 8.1)

Final annotated, production-ready state. All workers wired, all routes active, deployed to Vercel.

```bash
git checkout post/13-sw-vs-ww
git checkout -b post/14-final-architecture
```

**Modified files:**
- [ ] Every panel and worker file — add `/* [Architecture note] */` JSDoc comments explaining the threading model, ownership, and data flow for the retrospective post
- [ ] `src/workers/csv-parser.worker.js` — add `// Post 2.1: Dedicated Worker. Clone: No (ArrayBuffer transfer).`
- [ ] `src/workers/image-blur.worker.js` — add `// Post 2.2: OffscreenCanvas. Transfer ArrayBuffer in, ImageBitmap out.`
- [ ] `src/workers/gantt.worker.js` — add `// Post 2.2: OffscreenCanvas. Canvas ownership transferred permanently.`
- [ ] `src/workers/shared-state.worker.js` — add `// Post 3.1: SharedWorker. Single instance, multiple ports.`
- [ ] `src/workers/schedule-analyzer.worker.js` — add `// Post 5.1: WASM in Dedicated Worker. SAB for result read-back.`
- [ ] `vercel.json` — confirm COOP/COEP headers present, add comment block
- [ ] `README.md` — update branch badge reference from `v0 · main thread` to `final · all workers`

**New files:**
- [ ] `ARCHITECTURE.md` — thread ownership map (mirrors the closing blog post)
  - One section per worker: what it does, what data it receives, what it returns, which branch introduced it
  - Performance summary table: before/after TBT, Gantt frame rate, image blur time

---

**Series complete — merge into `main`:**
```bash
git checkout main
git merge post/14-final-architecture
git push origin main
# main now contains the full production-ready multi-threaded app
```

---

## Quick reference

| Branch | Post | App changes | New route |
|--------|------|-------------|-----------|
| `post/01-*` | 1.1 + 1.2 | None | — |
| `post/02-*` | 1.3 | Worker stubs | — |
| `post/03-*` | 2.1 | CSV → Dedicated Worker | — |
| `post/04-*` | 2.2 | Gantt → OffscreenCanvas worker | `/image-blur` |
| `post/05-*` | 2.3 | Worker pool + inline + Comlink | — |
| `post/06-*` | 3.1 | Activity → SharedWorker | — |
| `post/07-*` | 3.2 | Activity → BroadcastChannel + top nav | `/broadcast-logout` |
| `post/08-*` | 4.1 | SAB counter + COOP/COEP + coi-serviceworker | — |
| `post/09-*` | 4.2 | Atomics counter fix | `/ring-buffer` |
| `post/10-*` | 5.1 | WASM schedule analyzer + Gantt layout | `/wasm-basics` |
| `post/11-*` | 5.2 | React port (worker files identical) | — |
| `post/12-*` | 5.3 | Node `worker_threads` API | `/node-workers` + `/api/reports` |
| `post/13-*` | 6.1 | None | — |
| `post/14-*` | 8.1 | Annotations + architecture doc | — |
