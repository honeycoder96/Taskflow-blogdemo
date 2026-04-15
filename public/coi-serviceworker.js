/**
 * coi-serviceworker.js — Cross-Origin Isolation Service Worker (Post 4.1)
 *
 * SharedArrayBuffer requires crossOriginIsolated = true, which needs:
 *   Cross-Origin-Opener-Policy:  same-origin
 *   Cross-Origin-Embedder-Policy: require-corp
 *
 * vercel.json sets these headers in production. For local Vite dev the
 * Vite server doesn't inject them automatically, so this service worker
 * intercepts every fetch and re-serves responses with the headers added.
 *
 * Based on: https://github.com/nicolo-ribaudo/coi-serviceworker (public domain)
 * Simplified for this project — do not use in production as-is.
 *
 * Registration: see the <script> block at the top of index.html body.
 */

/* eslint-env serviceworker */

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (e) => {
  const req = e.request;

  // Let opaque cross-origin requests pass through unmodified
  if (req.mode === 'no-cors') return;

  e.respondWith(
    fetch(req).then((res) => {
      // Only rewrite same-origin or cors responses
      if (!res || res.status === 0) return res;

      const headers = new Headers(res.headers);
      headers.set('Cross-Origin-Opener-Policy',   'same-origin');
      headers.set('Cross-Origin-Embedder-Policy',  'require-corp');
      headers.set('Cross-Origin-Resource-Policy',  'cross-origin');

      return new Response(res.body, {
        status:     res.status,
        statusText: res.statusText,
        headers,
      });
    })
  );
});
