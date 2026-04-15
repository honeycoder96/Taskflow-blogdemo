/**
 * shared-counter.worker.js — intentionally racy counter (Post 4.1)
 *
 * Receives : { sab: SharedArrayBuffer, iterations: number, atomic: boolean }
 * Posts    : { done: true }
 *
 * When atomic=false (Phase 7): performs a non-atomic read-modify-write.
 *   Two workers running simultaneously will overwrite each other's increments
 *   so the final sum is usually less than iterations*2. This is the race.
 *
 * When atomic=true (Phase 8): uses Atomics.add() — result is always exact.
 */

self.onmessage = ({ data }) => {
  const counter = new Int32Array(data.sab);

  if (data.atomic) {
    // Phase 8 fix: atomic increment — always correct
    for (let i = 0; i < data.iterations; i++) {
      Atomics.add(counter, 0, 1);
    }
  } else {
    // Phase 7 race: read-modify-write is NOT atomic — two workers race here
    for (let i = 0; i < data.iterations; i++) {
      counter[0] = counter[0] + 1;   // load, add, store — three separate steps
    }
  }

  self.postMessage({ done: true });
};
