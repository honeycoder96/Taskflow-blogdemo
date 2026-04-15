/**
 * ImportPanel.jsx — React port of panels/import.js (Post 5.2)
 *
 * The worker files are identical to the vanilla version.
 * Only the wiring changes: imperative DOM manipulation → React state + JSX.
 *
 * Thread model (unchanged from vanilla):
 *   WorkerPool  ←→  csv-parser.worker.js
 *   Main thread dispatches chunks; pool workers parse in parallel.
 */

import { useState, useCallback, useRef } from 'react';
import { WorkerPool } from '../lib/worker-pool.js';

// One pool for the lifetime of the component — workers persist across uploads
const pool = new WorkerPool(
  new URL('../workers/csv-parser.worker.js', import.meta.url),
  Math.max(2, navigator.hardwareConcurrency ?? 4)
);

const DISPLAY_COLS = ['Issue Key', 'Summary', 'Status', 'Assignee', 'Priority', 'Story Points'];

export function ImportPanel({ onTasksLoaded }) {
  const [tasks,   setTasks]   = useState([]);
  const [stats,   setStats]   = useState(null);   // { elapsed, byStatus, points }
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState(null);
  const inputRef = useRef(null);

  const handleFile = useCallback(async (file) => {
    if (!file?.name.endsWith('.csv')) return;

    setLoading(true);
    setError(null);

    try {
      const t0     = performance.now();
      const buffer = await readAsArrayBuffer(file);
      const text   = new TextDecoder().decode(buffer);

      const lines     = text.split('\n');
      const header    = lines[0];
      const dataLines = lines.slice(1).filter(l => l.trim());
      const chunkSize = Math.max(1, Math.ceil(dataLines.length / pool.size));
      const chunks    = [];

      for (let i = 0; i < dataLines.length; i += chunkSize) {
        chunks.push(header + '\n' + dataLines.slice(i, i + chunkSize).join('\n'));
      }

      const results = await Promise.all(
        chunks.map(chunk => {
          const buf = new TextEncoder().encode(chunk).buffer;
          return pool.run({ type: 'parse', buffer: buf }, [buf]);
        })
      );

      const parsed  = results.filter(r => r.type === 'result').flatMap(r => r.tasks);
      const elapsed = (performance.now() - t0).toFixed(1);

      const byStatus = parsed.reduce((acc, t) => {
        const s = t.Status || t.status || 'Unknown';
        acc[s] = (acc[s] || 0) + 1;
        return acc;
      }, {});

      const points = parsed.reduce((sum, t) =>
        sum + (parseFloat(t['Story Points'] || t.Points || 0) || 0), 0);

      setTasks(parsed);
      setStats({ elapsed, byStatus, points });
      onTasksLoaded?.(parsed);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [onTasksLoaded]);

  const onDrop = useCallback((e) => {
    e.preventDefault();
    handleFile(e.dataTransfer.files[0]);
  }, [handleFile]);

  const available = tasks.length > 0
    ? DISPLAY_COLS.filter(c => c in tasks[0])
    : DISPLAY_COLS;

  return (
    <section className="panel" id="panel-import">
      <div className="panel-header">
        <div className="panel-title-group">
          <h2 className="panel-title">Import</h2>
          <span className="panel-sub">Jira / Linear CSV</span>
        </div>
        {tasks.length > 0 && (
          <span className="panel-badge">{tasks.length}</span>
        )}
      </div>

      <div className="panel-body" id="import-body">
        {/* Upload zone */}
        <div
          className={`upload-zone${loading ? ' upload-zone--loading' : ''}`}
          id="upload-zone"
          onDragOver={e => e.preventDefault()}
          onDrop={onDrop}
          style={{ opacity: loading ? 0.5 : 1, pointerEvents: loading ? 'none' : undefined }}
        >
          <input
            type="file"
            id="csv-input"
            accept=".csv"
            className="upload-input"
            ref={inputRef}
            disabled={loading}
            onChange={e => handleFile(e.target.files[0])}
          />
          <label htmlFor="csv-input" className="upload-label">
            <svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 24 24"
              fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"
              strokeLinejoin="round" className="upload-icon" aria-hidden="true">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
              <polyline points="17 8 12 3 7 8"/>
              <line x1="12" y1="3" x2="12" y2="15"/>
            </svg>
            <span className="upload-text">
              {loading ? 'Parsing…' : <>Drop a CSV or <u>browse</u></>}
            </span>
            <span className="upload-hint">Jira: Project → Export issues → CSV · Linear: Settings → Export</span>
          </label>
        </div>

        {/* Stats */}
        {stats && !error && (
          <div className="import-stats">
            <div className="stats-row">
              <span className="stat"><strong>{tasks.length}</strong> tasks</span>
              <span className="stat"><strong>{stats.points}</strong> pts</span>
              {Object.entries(stats.byStatus).map(([s, n]) => (
                <span key={s} className="stat">{n} {s}</span>
              ))}
            </div>
            <div className={`perf-note${parseFloat(stats.elapsed) > 50 ? '' : ''}`}
              style={{ color: parseFloat(stats.elapsed) > 50 ? undefined : 'var(--green)' }}>
              {parseFloat(stats.elapsed) > 50
                ? `⚠ Parse took ${stats.elapsed}ms (pool)`
                : `✓ Parse: ${stats.elapsed}ms (pool)`}
            </div>
          </div>
        )}

        {error && (
          <div className="import-stats">
            <div className="perf-note" style={{ color: 'var(--red,#ef4444)' }}>
              Error: {error}
            </div>
          </div>
        )}

        {/* Table */}
        {tasks.length > 0 && (
          <div className="table-wrap">
            <table className="data-table" id="import-table">
              <thead>
                <tr>{available.map(c => <th key={c}>{c}</th>)}</tr>
              </thead>
              <tbody>
                {tasks.slice(0, 200).map((row, i) => (
                  <tr key={i}>
                    {available.map(col => {
                      const val = row[col] ?? '';
                      if (col === 'Status')
                        return <td key={col}><span className={`status-pill status-pill--${slugify(val)}`}>{val}</span></td>;
                      if (col === 'Issue Key')
                        return <td key={col}><span className="activity-issue">{val}</span></td>;
                      return <td key={col} title={val}>{val}</td>;
                    })}
                  </tr>
                ))}
                {tasks.length > 200 && (
                  <tr>
                    <td colSpan={available.length}
                      style={{ color: 'var(--text-faint)', textAlign: 'center', padding: '0.5rem' }}>
                      … {tasks.length - 200} more rows not shown
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

function readAsArrayBuffer(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload  = e => resolve(e.target.result);
    reader.onerror = () => reject(new Error('FileReader failed'));
    reader.readAsArrayBuffer(file);
  });
}

function slugify(s) {
  return s.toLowerCase().replace(/\s+/g, '-');
}
