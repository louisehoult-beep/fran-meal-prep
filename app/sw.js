/* Service worker — the reason this thing works in a hospital basement.
 *
 * The whole app shell is precached on install. Navigations are served from the
 * cache first so start-up is instant and signal-independent; the network is only
 * consulted to freshen the cache in the background.
 *
 * Bump CACHE when shipping a change, or returning users keep the old shell.
 */

const CACHE = 'msih-v2';

const SHELL = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './intel.js',
  './charts.js',
  './data/cardiology.json',
  './data/moving-handling.json',
  './data/radar.json',
  './manifest.webmanifest',
  './icons/icon-180.png',
  './icons/icon-192.png',
  './icons/icon-512.png',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE)
      .then(c => c.addAll(SHELL))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  /* Navigations always resolve to the app shell — the router is client-side, so
     any in-app URL is the same document. */
  if (req.mode === 'navigate') {
    event.respondWith(
      caches.match('./index.html').then(hit => hit || fetch(req))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(hit => {
      const network = fetch(req)
        .then(res => {
          if (res && res.status === 200 && res.type === 'basic') {
            const copy = res.clone();
            caches.open(CACHE).then(c => c.put(req, copy));
          }
          return res;
        })
        .catch(() => hit);
      return hit || network;
    })
  );
});
