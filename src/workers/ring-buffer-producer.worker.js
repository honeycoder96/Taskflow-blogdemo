/**
 * ring-buffer-producer.worker.js — writes values at ~60 fps (Post 4.2)
 *
 * Messages in:
 *   { type: 'start', sab: SharedArrayBuffer, capacity: number }
 *   { type: 'stop' }
 *
 * Messages out:
 *   { type: 'tick', written: number }   — sent every 60 frames (~1 s)
 */

import { RingBuffer } from '../lib/ring-buffer.js';

let ring    = null;
let timer   = null;
let written = 0;
let dropped = 0;
let frame   = 0;

self.onmessage = ({ data }) => {
  if (data.type === 'start') {
    ring    = new RingBuffer(data.capacity, data.sab);
    written = 0;
    dropped = 0;
    frame   = 0;
    tick();
  }

  if (data.type === 'stop') {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    ring = null;
  }
};

function tick() {
  if (!ring) return;

  // Write one value per frame — value encodes the frame counter
  const ok = ring.write(frame);
  if (ok) {
    written++;
  } else {
    dropped++;
  }
  frame++;

  // Report throughput once per 60 frames
  if (frame % 60 === 0) {
    self.postMessage({ type: 'tick', written, dropped });
  }

  // ~60 fps schedule
  timer = setTimeout(tick, 16);
}
