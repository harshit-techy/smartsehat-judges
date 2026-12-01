/* The build inserts the static file list and its content hash. */
const cachePrefix = 'centrebook-static-';
const cacheName = cachePrefix + '__CENTREBOOK_VERSION__';
const files = new Map(__CENTREBOOK_FILES__.map((file) => {
  const url = new URL(file, self.registration.scope);
  return [url.pathname, url.href];
}));
const home = new URL('index.html', self.registration.scope);
const offline = new URL('offline.html', self.registration.scope);

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(cacheName).then((cache) => (
    cache.addAll([...files.values()].map((url) => new Request(url, { cache: 'reload' })))
  )));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(cachePrefix) && key !== cacheName) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data === 'activate-update') event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== home.origin || url.pathname.startsWith('/api/')) return;

  const cachedUrl = url.pathname === new URL(self.registration.scope).pathname
    ? home.href : files.get(url.pathname);
  if (!cachedUrl && request.mode !== 'navigate') return;

  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    const cached = cachedUrl && await cache.match(cachedUrl);
    if (cached) return cached;
    try {
      return await fetch(request);
    } catch (error) {
      if (request.mode === 'navigate') return await cache.match(offline.href) ?? Response.error();
      throw error;
    }
  })());
});
