# TaskFlow

**Repo:** https://github.com/honeycoder96/Taskflow-blogdemo  
**Live:** https://taskflow-blogdemo.vercel.app

A lightweight project management dashboard built as the companion demo app for the **Web Workers: JavaScript Off the Main Thread** blog series.

TaskFlow starts broken. Each post in the series fixes one piece of it by moving work off the main thread. The `main` branch is the starting point — intentionally janky. The `post/14-*` branch is the finished, production-quality multi-threaded frontend — **final · all workers**.

---

## Getting started

```bash
npm install
npm run dev
```

Open `http://localhost:5173`. Then open **DevTools → Performance tab** and record while you upload a CSV — you'll see the freeze.

---

## The app

Three panels, one page:

### Import panel
Upload a CSV export from Jira or Linear. On upload, the file is read and parsed synchronously on the main thread. With a 5,000-row export this blocks the UI for 300–500 ms — no button clicks register, no animations run, the page is completely frozen.

Try it: upload `public/sample-tasks.csv` and watch the Performance panel. Then try a larger CSV.

To generate a large test file (5,000 rows):

```bash
node -e "
const h = 'Issue Key,Summary,Status,Assignee,Priority,Sprint,Story Points,Created,Due Date';
const rows = Array.from({length: 5000}, (_, i) => {
  const n = String(i+1).padStart(4,'0');
  const s = ['Todo','In Progress','In Review','Done'][i % 4];
  const p = ['High','Medium','Low'][i % 3];
  return \`PROJ-\${n},Task \${n},\${s},User \${i%5},\${p},Sprint \${Math.floor(i/50)+1},\${(i%8)+1},2024-01-01,2024-03-31\`;
});
console.log([h, ...rows].join('\n'));
" > /tmp/large-tasks.csv
```

### Gantt panel
Canvas-rendered sprint Gantt chart. The "Redraw" button re-renders synchronously on the main thread. On a dense sprint with hundreds of tasks this causes dropped frames.

Timing is logged to the console:
```
[TaskFlow] Gantt render: 12.4ms — 10 tasks (main thread)
```

### Activity feed
Shows teammate task updates. The **Mark all read** button clears the unread badge — but only in the current tab. Open a second tab, mark all read in one, and the other tab's badge stays. This is the broken starting state that Post 3.1 and 3.2 fix.

---

## Project structure

```
taskflow/
├── index.html                  # App shell — three panels
├── src/
│   ├── main.js                 # Entry point: theme toggle + panel init
│   ├── style.css               # Design tokens, layout, panel styles
│   └── panels/
│       ├── import.js           # CSV file reader + synchronous parser
│       ├── gantt.js            # Canvas Gantt chart renderer
│       └── activity.js         # Activity feed + broken cross-tab sync
├── public/
│   └── sample-tasks.csv        # 30-row Jira-like CSV for testing
├── vite.config.js
└── package.json
```

As the series progresses, each branch adds to this structure:

```
src/
└── workers/                    # Added from post/03-* onwards
    ├── csv-parser.worker.js    # Post 2.1
    ├── image-blur.worker.js    # Post 2.2
    ├── gantt.worker.js         # Post 2.2
    ├── shared-state.worker.js  # Post 3.1 (SharedWorker)
    └── schedule.wasm           # Post 5.1 (pre-compiled binary)
```

---

## Branch map

Each branch corresponds to one or more blog posts. The `main` branch is always the broken starting state.

| Branch | Post(s) | What changes |
|--------|---------|--------------|
| `main` | — | TaskFlow v0: all work on main thread, Activity feed broken |
| `post/01-*` | 1.1 + 1.2 | No app code changes — DevTools analysis + event loop explainer |
| `post/02-*` | 1.3 | Adds commented-out worker scaffolding for orientation |
| `post/03-*` | 2.1 | CSV parser moved to a Dedicated Worker |
| `post/04-*` | 2.2 | Gantt render via OffscreenCanvas worker; adds `/image-blur` route |
| `post/05-*` | 2.3 | Worker pool implementation; Comlink wrapper example |
| `post/06-*` | 3.1 | Activity feed sync via SharedWorker |
| `post/07-*` | 3.2 | BroadcastChannel "mark all read"; adds `/broadcast-logout` route |
| `post/08-*` | 4.1 | SharedArrayBuffer counter; adds COOP/COEP headers to `vercel.json` |
| `post/09-*` | 4.2 | Atomics mutex fixing the race; adds `/ring-buffer` route |
| `post/10-*` | 5.1 | WASM schedule analyzer; adds `/wasm-basics` route |
| `post/11-*` | 5.2 | React + Vite port (worker files identical, only integration layer changes) |
| `post/12-*` | 5.3 | Node `worker_threads` via Vercel function; adds `/node-workers` + `/api/reports` |
| `post/13-*` | 6.1 | Service Workers explainer — no app code changes |
| `post/14-*` | 8.1 | Final architecture: all workers wired, annotated, deployed |

---

## Routes

| Route | Added in | What it demonstrates |
|-------|----------|----------------------|
| `/` | `main` | Main dashboard (Import / Gantt / Activity) |
| `/image-blur` | `post/04-*` | Upload photo → worker blurs via OffscreenCanvas → result without UI freeze |
| `/broadcast-logout` | `post/07-*` | Cross-tab logout via BroadcastChannel |
| `/ring-buffer` | `post/09-*` | SAB + Atomics ring buffer — a lock-free data structure |
| `/wasm-basics` | `post/10-*` | Minimal WASM module (WAT source shown) wired to a worker |
| `/node-workers` | `post/12-*` | Fires concurrent report requests to `/api/reports` |
| `/api/reports` | `post/12-*` | Vercel serverless function using `worker_threads` + piscina |

All routes share the same Vite project and Vercel deployment — one origin, no context switching.

---

## The performance problems (starting state)

These are the three intentional jank sources in `main`. Each has a `TODO` comment pointing to the post that fixes it.

### 1. CSV parse blocks the main thread (`import.js`)

```
[TaskFlow] CSV parse: 412.3ms — 5000 tasks (main thread)
[TaskFlow] ⚠ Long task detected: 412.3ms. This blocks the UI.
```

The browser is completely unresponsive during the parse. In DevTools Performance, this appears as a single red **Long Task** bar spanning the entire duration.

**Fixed in:** Post 2.1 (`post/03-*`) — Dedicated Worker with `postMessage`.

### 2. Gantt render blocks the main thread (`gantt.js`)

```
[TaskFlow] Gantt render: 28.7ms — 40 tasks (main thread)
```

Every "Redraw" click computes task positions and draws to canvas synchronously. Worse, if the Gantt is wired to re-render on every CSV row loaded, it fires repeatedly and causes dropped frames.

**Fixed in:** Post 2.2 (`post/04-*`) — OffscreenCanvas transferred to a Dedicated Worker.

### 3. Activity feed doesn't sync across tabs (`activity.js`)

"Mark all read" updates `items` in memory and re-renders the current tab only. No message is sent to other tabs. The badge stays in every other open tab indefinitely.

**Fixed in:** Post 3.2 (`post/07-*`) — BroadcastChannel.

---

## Measuring jank

Open DevTools before you start:

1. **Performance tab** → Record → upload a CSV → Stop. Look for the red **Long Task** bar.
2. **Console** — every panel logs its timing: `[TaskFlow] CSV parse: Xms`.
3. **Rendering panel** (⋮ → More tools → Rendering) → enable **Frame Rendering Stats** to see dropped frames during Gantt redraw.

Expected numbers on a mid-range laptop with the 5,000-row CSV:

| Operation | `main` branch | Fixed branch |
|-----------|--------------|--------------|
| CSV parse | 300–500 ms | < 5 ms (worker) |
| Gantt render | 15–40 ms | < 1 ms main thread (worker) |
| Mark all read (other tabs) | never clears | clears in < 5 ms |

---

## Technology

- **Vite** — dev server and build tool (no framework until `post/11-*` adds React)
- **Vanilla JS + CSS** — no UI framework, no component library; keeps every browser API visible
- **CSS custom properties** — `--bg`, `--text`, `--accent`, etc.; light/dark mode with `data-theme` on `<html>`
- **No external runtime dependencies** — `devDependencies` only; this is intentional because COOP/COEP headers (added in `post/08-*`) require no third-party iframes or scripts

Worker files use the Vite-correct syntax from the start:
```js
new Worker(new URL('./workers/csv-parser.worker.js', import.meta.url))
```
This ensures Vite bundles the worker as a separate entry point and hashes the output filename correctly for production.

---

## Deployment

`post/08-*` adds `vercel.json` with global COOP/COEP headers:

```json
{
  "headers": [
    {
      "source": "/(.*)",
      "headers": [
        { "key": "Cross-Origin-Opener-Policy",   "value": "same-origin" },
        { "key": "Cross-Origin-Embedder-Policy",  "value": "require-corp" }
      ]
    }
  ]
}
```

These are safe to apply globally because TaskFlow has no third-party iframes, OAuth popups, or analytics scripts. After deploying, confirm isolation:

```js
// DevTools console
console.log(crossOriginIsolated); // → true
```

`SharedArrayBuffer` is only available when `crossOriginIsolated === true`.

For local development (`post/08-*` onwards), `coi-serviceworker.js` is served from `public/` to inject the headers without a real server.
