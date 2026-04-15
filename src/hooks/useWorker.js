/**
 * useWorker.js — generic React hook for Dedicated Workers (Post 5.2)
 *
 * Creates a worker on mount, forwards onmessage to the provided callback,
 * and terminates the worker on unmount.  The worker reference is stable
 * across re-renders (stored in a ref).
 *
 * Usage:
 *   const worker = useWorker(
 *     new URL('../workers/csv-parser.worker.js', import.meta.url),
 *     (data) => setState(data)
 *   );
 *   worker.current?.postMessage({ type: 'parse', buffer });
 *
 * Key insight from the blog: the worker file itself does NOT change at all
 * when you move from vanilla JS to React — only this hook replaces the
 * imperative wiring in the panel JS files.
 */

import { useEffect, useRef } from 'react';

/**
 * @param {URL}      workerUrl  Worker script URL (use `new URL(...)`)
 * @param {Function} onMessage  Called with `data` from each worker message
 * @param {object}   [options]  Worker constructor options (e.g. { type: 'module' })
 * @returns {React.MutableRefObject<Worker|null>}
 */
export function useWorker(workerUrl, onMessage, options = { type: 'module' }) {
  const workerRef   = useRef(null);
  const callbackRef = useRef(onMessage);

  // Keep callback ref current without restarting the worker on every render
  useEffect(() => {
    callbackRef.current = onMessage;
  });

  useEffect(() => {
    const worker = new Worker(workerUrl, options);
    worker.onmessage  = ({ data }) => callbackRef.current(data);
    worker.onerror    = (e)       => console.error('[useWorker] error:', e);
    workerRef.current = worker;

    return () => {
      worker.terminate();
      workerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workerUrl.href]);  // only restart if the URL itself changes

  return workerRef;
}
