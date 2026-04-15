/**
 * report-worker.js — piscina worker for report generation (Post 5.3)
 *
 * piscina calls the default export with the task data passed to pool.run().
 * This function runs in a Node.js worker_thread — it can do CPU-bound work
 * without blocking the main event loop of the Vercel serverless function.
 *
 * The blog teaching point: browser Workers and Node worker_threads share the
 * same mental model (isolated execution context, message passing) but the
 * API differs:
 *   Browser : new Worker(url) + postMessage
 *   Node    : worker_threads module; piscina hides the wiring behind a pool
 *
 * @param {{ projectId: string, type: 'velocity'|'burndown'|'distribution'|'forecast' }} input
 * @returns {{ projectId, type, data, elapsed }}
 */

export default async function generateReport({ projectId, type }) {
  const t0 = performance.now();

  // Simulate CPU-bound analytics: build a dataset, compute aggregates
  const TASK_COUNT = 500;
  const tasks = Array.from({ length: TASK_COUNT }, (_, i) => ({
    id:        `${projectId}-${i + 1}`,
    points:    Math.floor(Math.random() * 8) + 1,
    status:    ['done', 'in-progress', 'todo'][i % 3],
    day:       Math.floor(Math.random() * 14),
    sprint:    Math.floor(i / 50) + 1,
  }));

  let data;

  switch (type) {
    case 'velocity': {
      // Velocity per sprint — sum of completed story points
      const sprints = {};
      for (const t of tasks) {
        if (t.status !== 'done') continue;
        sprints[t.sprint] = (sprints[t.sprint] || 0) + t.points;
      }
      const values = Object.values(sprints);
      data = {
        sprints: Object.entries(sprints).map(([s, v]) => ({ sprint: Number(s), points: v })),
        average: values.reduce((a, b) => a + b, 0) / values.length,
      };
      break;
    }

    case 'burndown': {
      // Cumulative remaining points per day
      const totalPoints = tasks.reduce((s, t) => s + t.points, 0);
      const doneByDay   = {};
      for (const t of tasks) {
        if (t.status === 'done') doneByDay[t.day] = (doneByDay[t.day] || 0) + t.points;
      }
      let remaining = totalPoints;
      data = {
        points: Array.from({ length: 14 }, (_, d) => {
          remaining -= (doneByDay[d] || 0);
          return { day: d, remaining };
        }),
        ideal: Array.from({ length: 14 }, (_, d) => ({
          day: d, remaining: totalPoints * (1 - d / 13),
        })),
      };
      break;
    }

    case 'distribution': {
      // Status distribution with assignee breakdown
      const dist = { done: 0, 'in-progress': 0, todo: 0 };
      for (const t of tasks) dist[t.status]++;
      data = { distribution: dist, total: TASK_COUNT };
      break;
    }

    case 'forecast': {
      // Rough forecast: average velocity × remaining sprints
      const done   = tasks.filter(t => t.status === 'done');
      const todo   = tasks.filter(t => t.status !== 'done');
      const avgVel = done.reduce((s, t) => s + t.points, 0) / 5; // 5 sprints
      const rem    = todo.reduce((s, t) => s + t.points, 0);
      data = {
        sprintsRemaining: Math.ceil(rem / avgVel),
        averageVelocity:  avgVel,
        remainingPoints:  rem,
      };
      break;
    }

    default:
      data = { error: `Unknown report type: ${type}` };
  }

  const elapsed = performance.now() - t0;
  return { projectId, type, data, elapsed };
}
