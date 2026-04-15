/**
 * ring-buffer.js — lock-free SAB-backed ring buffer (Post 4.2)
 *
 * Layout of the SharedArrayBuffer (all Int32, indices in 32-bit words):
 *
 *   [0]  writeHead  — next slot index to write into (mod capacity)
 *   [1]  readHead   — next slot index to read from  (mod capacity)
 *   [2…] data slots — ring of Int32 values
 *
 * Producer  : Atomics.add(buf, WRITE_HEAD, 1) claims a slot, then stores value.
 * Consumer  : Atomics.compareExchange() swaps readHead only if nothing else consumed first.
 *
 * This is a single-producer / single-consumer (SPSC) design — safe for
 * one producer worker and one consumer worker running simultaneously.
 */

const WRITE_HEAD = 0;  // SAB index of writeHead counter
const READ_HEAD  = 1;  // SAB index of readHead counter
const DATA_START = 2;  // first data slot index

export class RingBuffer {
  #buf;       // Int32Array view over the SharedArrayBuffer
  #capacity;  // number of data slots

  /**
   * @param {number} capacity  Number of Int32 slots (power of two recommended)
   * @param {SharedArrayBuffer} [sab]  Existing SAB — omit to allocate a new one
   */
  constructor(capacity, sab) {
    this.#capacity = capacity;
    const byteLength = (DATA_START + capacity) * 4;  // Int32 = 4 bytes

    const buffer   = sab ?? new SharedArrayBuffer(byteLength);
    this.#buf      = new Int32Array(buffer);
  }

  /** The underlying SharedArrayBuffer — share this with worker(s) */
  get sab() { return this.#buf.buffer; }

  /** How many slots are in the ring */
  get capacity() { return this.#capacity; }

  /**
   * Write a value into the next slot.
   * Returns false if the ring is full (consumer has not caught up).
   */
  write(value) {
    const writeIdx = Atomics.load(this.#buf, WRITE_HEAD);
    const readIdx  = Atomics.load(this.#buf, READ_HEAD);

    if (writeIdx - readIdx >= this.#capacity) return false; // full

    // Store value, then atomically advance write head
    const slot = (writeIdx % this.#capacity) + DATA_START;
    Atomics.store(this.#buf, slot, value);
    Atomics.add(this.#buf, WRITE_HEAD, 1);
    return true;
  }

  /**
   * Consume the next value from the ring.
   * Returns undefined if the ring is empty.
   */
  read() {
    const readIdx  = Atomics.load(this.#buf, READ_HEAD);
    const writeIdx = Atomics.load(this.#buf, WRITE_HEAD);

    if (readIdx >= writeIdx) return undefined; // empty

    const slot  = (readIdx % this.#capacity) + DATA_START;
    const value = Atomics.load(this.#buf, slot);

    // Atomically advance read head — only if no other consumer moved it
    const prev = Atomics.compareExchange(this.#buf, READ_HEAD, readIdx, readIdx + 1);
    if (prev !== readIdx) return undefined; // lost the race (multi-consumer scenario)

    return value;
  }

  /** Current number of unread items */
  get depth() {
    const w = Atomics.load(this.#buf, WRITE_HEAD);
    const r = Atomics.load(this.#buf, READ_HEAD);
    return Math.max(0, w - r);
  }

  /** Total values written so far */
  get written() { return Atomics.load(this.#buf, WRITE_HEAD); }

  /** Total values consumed so far */
  get consumed() { return Atomics.load(this.#buf, READ_HEAD); }
}
