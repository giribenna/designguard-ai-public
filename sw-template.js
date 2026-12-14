// DesignGuard offline service worker (generated at build time from sw-template.js).
const CACHE = '__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new URL(f, self.registration.scope).href))));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('designguard-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('message', (e) => { if (e.data === 'skip-waiting') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  if (req.mode === 'navigate') {
    // Online: always load the newest app from the network, so updates show up on the next reload.
    // Offline: fall back to the cached copy, which works the same.
    const cached = () => caches.match(new URL('index.html', self.registration.scope).href);
    e.respondWith(fetch(req, { cache: 'no-cache' }).then((res) => (res.ok ? res : cached().then((hit) => hit || res))).catch(() => cached().then((hit) => hit || Response.error())));
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit || fetch(req)));
});
