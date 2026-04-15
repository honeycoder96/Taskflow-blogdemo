/**
 * main.jsx — React entry point (Post 5.2)
 *
 * Replaces main.js. Renders <App /> into the existing #app div.
 * The HTML shell (header, nav, theme button) stays in index.html as-is —
 * only the <main> region is owned by React.
 */

import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';

createRoot(document.getElementById('app')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
