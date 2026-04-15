// [Architecture note] Post 2.1: Dedicated Worker. Transfer: ArrayBuffer in (no clone).
// Ownership: created by WorkerPool; persists for app lifetime (not one-shot).
// Data flow: main → [ArrayBuffer transfer] → worker → [result clone] → main
/**
 * csv-parser.worker.js — Dedicated Worker (Post 2.1)
 *
 * Receives : { type: 'parse', buffer: ArrayBuffer }   ← transferred, not cloned
 * Posts    : { type: 'result', tasks: Object[], elapsed: string }
 *          | { type: 'error',  message: string }
 *
 * Running parseCSV() here means the main thread stays responsive while
 * even a 5,000-row Jira export is being decoded and sorted.
 */

self.onmessage = ({ data }) => {
  if (data.type !== 'parse') return;

  try {
    const t0 = performance.now();

    // Decode the transferred ArrayBuffer back into a UTF-8 string
    const text  = new TextDecoder().decode(data.buffer);
    const tasks = parseCSV(text);

    const elapsed = (performance.now() - t0).toFixed(1);
    self.postMessage({ type: 'result', tasks, elapsed });
  } catch (err) {
    self.postMessage({ type: 'error', message: err.message });
  }
};

// ── CSV parser (moved from src/panels/import.js) ──────────────────────────────

function parseCSV(text) {
  const lines = text.trim().split('\n');
  if (lines.length < 2) return [];

  const headers = parseCSVLine(lines[0]);
  const rows    = [];

  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;

    const values = parseCSVLine(line);
    const row    = {};
    headers.forEach((h, j) => {
      row[h.trim()] = (values[j] ?? '').trim().replace(/^"|"$/g, '');
    });
    rows.push(row);
  }

  // Sort by priority — still off the main thread
  rows.sort((a, b) => {
    const order = { High: 0, Medium: 1, Low: 2 };
    return (order[a.Priority] ?? 3) - (order[b.Priority] ?? 3);
  });

  return rows;
}

/** Handles quoted fields and escaped commas. */
function parseCSVLine(line) {
  const values   = [];
  let   current  = '';
  let   inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      values.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  values.push(current);
  return values;
}
