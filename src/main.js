import { initImportPanel } from './panels/import.js';
import { initGanttPanel } from './panels/gantt.js';
import { initActivityPanel } from './panels/activity.js';

// ── Theme ─────────────────────────────────────────────────────────────────────
const html = document.documentElement;
const themeBtn = document.getElementById('theme-toggle');

const saved = localStorage.getItem('tf-theme') ?? 'light';
html.dataset.theme = saved;

themeBtn.addEventListener('click', () => {
  const next = html.dataset.theme === 'dark' ? 'light' : 'dark';
  html.dataset.theme = next;
  localStorage.setItem('tf-theme', next);
});

// ── Panels ────────────────────────────────────────────────────────────────────
initImportPanel();
initGanttPanel();
initActivityPanel();
