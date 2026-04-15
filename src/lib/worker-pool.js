/**
 * worker-pool.js — Reusable Dedicated Worker pool (Post 2.3)
 *
 * Usage:
 *   const pool = new WorkerPool(workerUrl, poolSize);
 *   const result = await pool.run({ type: 'parse', buffer }, [buffer]);
 *   pool.terminate();
 *
 * Internals:
 *   - N persistent workers created at construction time (never torn down
 *     between tasks — avoids per-task startup cost).
 *   - A shared task queue drains tasks to the next free worker (round-robin
 *     cursor so no single worker is unfairly preferred).
 *   - Each worker holds at most one in-flight task; extras wait in the queue.
 *   - pool.run() returns a Promise that resolves with the worker's postMessage
 *     payload (or rejects on onerror).
 */

export class WorkerPool {
  #workers = [];
  #queue   = [];
  #next    = 0;   // round-robin cursor

  /**
   * @param {string | URL} workerUrl  — passed to new Worker()
   * @param {number}       [poolSize] — defaults to hardware concurrency (min 2)
   */
  constructor(workerUrl, poolSize = Math.max(2, navigator.hardwareConcurrency ?? 4)) {
    for (let i = 0; i < poolSize; i++) {
      const slot = {
        worker:  new Worker(workerUrl, { type: 'module' }),
        busy:    false,
        resolve: null,
        reject:  null,
      };
      slot.worker.onmessage = ({ data }) => this.#settle(slot, data, null);
      slot.worker.onerror   = (err)      => this.#settle(slot, null, err);
      this.#workers.push(slot);
    }
  }

  /**
   * Run a task on the next available worker.
   * @param   {*}        data          — passed to worker.postMessage()
   * @param   {Transferable[]} [xfer]  — optional transfer list
   * @returns {Promise<*>}             — resolves with the worker's response
   */
  run(data, xfer = []) {
    return new Promise((resolve, reject) => {
      this.#queue.push({ data, xfer, resolve, reject });
      this.#drain();
    });
  }

  /** Number of workers in the pool. */
  get size() { return this.#workers.length; }

  /** Release all workers immediately. In-flight tasks will never resolve. */
  terminate() {
    for (const slot of this.#workers) slot.worker.terminate();
    this.#queue = [];
  }

  // ── Private ─────────────────────────────────────────────────────────────────

  /** Dispatch queued tasks to free workers (round-robin). */
  #drain() {
    while (this.#queue.length) {
      // Search for the next free worker starting at the round-robin cursor
      let found = false;
      for (let i = 0; i < this.#workers.length; i++) {
        const idx  = (this.#next + i) % this.#workers.length;
        const slot = this.#workers[idx];
        if (!slot.busy) {
          const { data, xfer, resolve, reject } = this.#queue.shift();
          slot.busy    = true;
          slot.resolve = resolve;
          slot.reject  = reject;
          this.#next   = (idx + 1) % this.#workers.length; // advance cursor
          slot.worker.postMessage(data, xfer);
          found = true;
          break;
        }
      }
      if (!found) break; // all workers busy — stop draining
    }
  }

  /** Called when a worker posts a message or fires onerror. */
  #settle(slot, data, err) {
    const { resolve, reject } = slot;
    slot.busy    = false;
    slot.resolve = null;
    slot.reject  = null;
    if (err) reject(err); else resolve(data);
    this.#drain(); // a worker just freed up — pull next task from queue
  }
}
