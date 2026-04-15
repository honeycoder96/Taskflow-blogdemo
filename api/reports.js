/**
 * reports.js — Vercel serverless function (Post 5.3)
 *
 * Handles POST /api/reports  →  runs report generation in a piscina
 * worker_thread pool so the main serverless event loop stays free.
 *
 * piscina automatically:
 *   - Creates N worker_threads (defaults to CPU count)
 *   - Queues tasks when all workers are busy
 *   - Resolves the returned Promise when the worker finishes
 *
 * The function is intentionally stateless — each invocation creates its own
 * Piscina instance. In production you would initialise once at module level,
 * but for a blog demo this keeps the code readable.
 */

import Piscina from 'piscina';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed' });
  }

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  } catch {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }

  const { projectId, type } = body ?? {};
  if (!projectId || !type) {
    return res.status(400).json({ error: 'projectId and type are required' });
  }

  const pool = new Piscina({
    filename: resolve(__dirname, 'report-worker.js'),
    maxThreads: Math.max(2, 4),
  });

  try {
    const result = await pool.run({ projectId, type });
    res.status(200).json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  } finally {
    await pool.destroy();
  }
}
