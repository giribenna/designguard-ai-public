// DesignGuard offline service worker (generated at build time from sw-template.js).
const CACHE = '__VERSION__';
const FILES = __FILES__;

self.addEventListener('install', (e) => {
  // Take over straight away. Older versions of the app never asked a new worker to take over,
  // so without this a new release waited until every tab and installed-app window was closed.
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new URL(f, self.registration.scope).href))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  const done = (async () => {
    const old = (await caches.keys()).filter((k) => k.startsWith('designguard-') && k !== CACHE);
    await Promise.all(old.map((k) => caches.delete(k)));
    await self.clients.claim();
    return old.length > 0;
  })();
  e.waitUntil(done);
  // If this replaced an older version, reload open windows so they show the new app now. This runs after
  // activation finishes (the reload needs this worker to be active). Newer pages also reload themselves.
  done.then(async (replaced) => {
    if (!replaced) return;
    const wins = await self.clients.matchAll({ type: 'window' });
    await Promise.all(wins.map((w) => w.navigate(w.url).catch(() => undefined)));
  }).catch(() => undefined);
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
