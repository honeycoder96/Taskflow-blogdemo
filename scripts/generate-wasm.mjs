/**
 * generate-wasm.mjs — generates public/schedule.wasm programmatically (Post 5.1)
 *
 * Encodes a WebAssembly binary by hand (no wat2wasm toolchain required).
 * Exports:
 *   memory                               — 1 page of linear memory
 *   add(a: i32, b: i32) -> i32           — simple addition
 *   analyzeCriticalPath(ptr: i32, n: i32) -> i32
 *       scans an Int32 array at [ptr, ptr+n*4) and returns the index of the
 *       maximum value (the "critical" task in a priority-sorted schedule).
 *
 * Equivalent WAT:
 *
 *   (module
 *     (memory (export "memory") 1)
 *
 *     (func (export "add") (param i32 i32) (result i32)
 *       local.get 0
 *       local.get 1
 *       i32.add)
 *
 *     (func (export "analyzeCriticalPath") (param i32 i32) (result i32)
 *       (local i32 i32 i32 i32)          ;; i, bestIdx, bestVal, val
 *       ;; bestVal = mem[ptr]
 *       local.get 0  i32.load  local.set 4
 *       ;; i = 1
 *       i32.const 1  local.set 2
 *       (block
 *         (loop
 *           ;; if i >= n: break
 *           local.get 2  local.get 1  i32.ge_s  br_if 1
 *           ;; val = mem[ptr + i*4]
 *           local.get 0  local.get 2  i32.const 4  i32.mul  i32.add
 *           i32.load  local.set 5
 *           ;; if val > bestVal: update
 *           local.get 5  local.get 4  i32.gt_s
 *           (if (then local.get 2  local.set 3
 *                     local.get 5  local.set 4))
 *           local.get 2  i32.const 1  i32.add  local.set 2
 *           br 0))
 *       local.get 3)
 *   )
 */

import { writeFileSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

// ── LEB128 ────────────────────────────────────────────────────────────────────

function u32(n) {
  const out = [];
  do {
    let b = n & 0x7f;
    n >>>= 7;
    if (n !== 0) b |= 0x80;
    out.push(b);
  } while (n !== 0);
  return out;
}

// ── Section builder ───────────────────────────────────────────────────────────

function section(id, ...parts) {
  const body = parts.flat(Infinity);
  return [id, ...u32(body.length), ...body];
}

// ── Encode a UTF-8 name ───────────────────────────────────────────────────────

function str(s) {
  const enc = new TextEncoder().encode(s);
  return [...u32(enc.length), ...enc];
}

// ── WASM module bytes ─────────────────────────────────────────────────────────

const magic   = [0x00, 0x61, 0x73, 0x6d];
const version = [0x01, 0x00, 0x00, 0x00];

// Type section — one type: (i32, i32) -> i32
// 0x60 = func, [0x02 0x7f 0x7f] = 2 i32 params, [0x01 0x7f] = 1 i32 result
const typeSection = section(1,
  u32(1),                                       // 1 type
  [0x60, 0x02, 0x7f, 0x7f, 0x01, 0x7f],         // type[0]: (i32,i32)->i32
);

// Function section — two functions, both using type index 0
const funcSection = section(3,
  u32(2),             // 2 functions
  u32(0),             // func[0] -> type 0 (add)
  u32(0),             // func[1] -> type 0 (analyzeCriticalPath)
);

// Memory section — one memory, min 1 page (64 KB), no max
const memSection = section(5,
  u32(1),             // 1 memory
  [0x00, 0x01],       // flags=0 (no max), min=1
);

// Export section — three exports
const exportSection = section(7,
  u32(3),                           // 3 exports
  [...str('memory'), 0x02, ...u32(0)],              // memory[0]
  [...str('add'),    0x00, ...u32(0)],              // func[0]
  [...str('analyzeCriticalPath'), 0x00, ...u32(1)], // func[1]
);

// Code section

// func[0]: add — no locals; local.get 0, local.get 1, i32.add, end
const addLocals = [0x00];                          // 0 local groups
const addCode   = [0x20, 0x00, 0x20, 0x01, 0x6a, 0x0b];
const addBody   = [...addLocals, ...addCode];      // 7 bytes

// func[1]: analyzeCriticalPath
//   params: 0=ptr  1=n
//   locals: 2=i  3=bestIdx  4=bestVal  5=val
//   (local declaration: 1 group of 4 × i32)
const analyzeLocals = [
  0x01,               // 1 local declaration entry
  0x04, 0x7f,         // 4 locals of type i32
];

const analyzeCode = [
  // bestVal = i32.load(memory[ptr])
  0x20, 0x00,         // local.get 0  (ptr)
  0x28, 0x02, 0x00,   // i32.load align=2 offset=0
  0x21, 0x04,         // local.set 4  (bestVal)

  // i = 1
  0x41, 0x01,         // i32.const 1
  0x21, 0x02,         // local.set 2  (i)

  // block $break (void)
  0x02, 0x40,
    // loop $loop (void)
    0x03, 0x40,

      // if i >= n: br_if $break (label 1)
      0x20, 0x02,     // local.get 2  (i)
      0x20, 0x01,     // local.get 1  (n)
      0x4e,           // i32.ge_s
      0x0d, 0x01,     // br_if 1

      // val = i32.load(memory[ptr + i*4])
      0x20, 0x00,     // local.get 0  (ptr)
      0x20, 0x02,     // local.get 2  (i)
      0x41, 0x04,     // i32.const 4
      0x6c,           // i32.mul
      0x6a,           // i32.add
      0x28, 0x02, 0x00, // i32.load align=2 offset=0
      0x21, 0x05,     // local.set 5  (val)

      // if val > bestVal: bestIdx = i; bestVal = val
      0x20, 0x05,     // local.get 5  (val)
      0x20, 0x04,     // local.get 4  (bestVal)
      0x4a,           // i32.gt_s
      0x04, 0x40,     // if (void)
        0x20, 0x02,   // local.get 2  (i)
        0x21, 0x03,   // local.set 3  (bestIdx)
        0x20, 0x05,   // local.get 5  (val)
        0x21, 0x04,   // local.set 4  (bestVal)
      0x0b,           // end if

      // i = i + 1
      0x20, 0x02,     // local.get 2  (i)
      0x41, 0x01,     // i32.const 1
      0x6a,           // i32.add
      0x21, 0x02,     // local.set 2  (i)

      // br $loop (label 0)
      0x0c, 0x00,

    0x0b,             // end loop
  0x0b,               // end block

  // return bestIdx
  0x20, 0x03,         // local.get 3  (bestIdx)
  0x0b,               // end func
];

const analyzeBody = [...analyzeLocals, ...analyzeCode];

function encodeBody(bodyBytes) {
  return [...u32(bodyBytes.length), ...bodyBytes];
}

const codeSection = section(10,
  u32(2),                             // 2 bodies
  encodeBody(addBody),
  encodeBody(analyzeBody),
);

// ── Assemble full module ───────────────────────────────────────────────────────

const bytes = [
  ...magic,
  ...version,
  ...typeSection,
  ...funcSection,
  ...memSection,
  ...exportSection,
  ...codeSection,
].flat(Infinity);

const wasm = new Uint8Array(bytes);

// ── Validate ──────────────────────────────────────────────────────────────────

const valid = WebAssembly.validate(wasm);
if (!valid) {
  // Print hex dump for debugging
  const hex = [...wasm].map(b => b.toString(16).padStart(2, '0')).join(' ');
  console.error('Generated bytes:', hex);
  console.error('❌  WebAssembly.validate() returned false — binary is malformed');
  process.exit(1);
}
console.log(`✓  WebAssembly.validate() passed — ${wasm.length} bytes`);

// ── Write ─────────────────────────────────────────────────────────────────────

const outPath = resolve(__dirname, '../public/schedule.wasm');
writeFileSync(outPath, wasm);
console.log(`✓  Written to ${outPath}`);

// ── Smoke-test via instantiation ──────────────────────────────────────────────

const { instance } = await WebAssembly.instantiate(wasm);
const { add, analyzeCriticalPath, memory } = instance.exports;

const addResult = add(3, 4);
console.log(`✓  add(3, 4) = ${addResult}`);
console.assert(addResult === 7, 'add smoke test failed');

// Write [5, 99, 12, 7] at offset 0 and find index of max (expected: 1)
const mem = new Int32Array(memory.buffer);
mem.set([5, 99, 12, 7]);
const idx = analyzeCriticalPath(0, 4);
console.log(`✓  analyzeCriticalPath([5,99,12,7]) = index ${idx} (value ${mem[idx]})`);
console.assert(idx === 1, `Expected index 1, got ${idx}`);

// Single-element array — index must be 0
mem.set([42]);
const idx2 = analyzeCriticalPath(0, 1);
console.assert(idx2 === 0, `Single-element: expected 0, got ${idx2}`);

console.log('✅  schedule.wasm generated and validated.');
