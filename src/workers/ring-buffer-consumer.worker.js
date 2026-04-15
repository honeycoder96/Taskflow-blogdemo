/**
 * ring-buffer-consumer.worker.js — drains the ring buffer and reports throughput (Post 4.2)
 *
 * Messages in:
 *   { type: 'start', sab: SharedArrayBuffer, capacity: number }
 *   { type: 'stop' }
 *
 * Messages out:
 *   { type: 'tick', consumed: number, depth: number }  — every ~250 ms
 */

import { RingBuffer } from '../lib/ring-buffer.js';

let ring     = null;
let timer    = null;
let consumed = 0;

self.onmessage = ({ data }) => {
  if (data.type === 'start') {
    ring     = new RingBuffer(data.capacity, data.sab);
    consumed = 0;
    drain();
  }

  if (data.type === 'stop') {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    ring = null;
  }
};

function drain() {
  if (!ring) return;

  // Drain everything currently available in one burst
  let value;
  while ((value = ring.read()) !== undefined) {
    consumed++;
    void value; // in a real use-case: process(value)
  }

  // Report depth and total consumed ~4× per second
  self.postMessage({ type: 'tick', consumed, depth: ring.depth });

  timer = setTimeout(drain, 250);
}
