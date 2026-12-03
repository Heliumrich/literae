/* Generated at build time. Only the comparator and its local assets are cached. */
const CACHE = 'literae-comparator-__CACHE_VERSION__';
const ASSETS = __PRECACHE__;
const TTS_CACHE = __TTS_CACHE__;
const TTS_PATH = __TTS_PATH__;
const PAGE = '/scriptorium/comparateur';
self.addEventListener('install', event => {
  event.waitUntil((async () => {
    try { await (await caches.open(CACHE)).addAll(ASSETS); }
    catch (error) { await caches.delete(CACHE); throw error; }
  })());
});
self.addEventListener('message', event => {
  if (event.data === 'ACTIVATE_UPDATE') self.skipWaiting();
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('literae-comparator-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith(TTS_PATH)) {
    event.respondWith(caches.open(TTS_CACHE).then(async cache => await cache.match(event.request) || fetch(event.request)));
    return;
  }
  const isPage = event.request.mode === 'navigate' && (url.pathname === PAGE || url.pathname === PAGE + '/');
  if (!isPage && !ASSETS.includes(url.pathname)) return;
  // Apply the same canonical path as Astro, including during offline navigation.
  if (isPage && url.pathname !== PAGE) {
    event.respondWith(Response.redirect(new URL(PAGE + url.search, url.origin).href, 301));
    return;
  }
  event.respondWith((async () => {
    const cached = await (await caches.open(CACHE)).match(isPage ? PAGE : url.pathname);
    return cached || fetch(event.request);
  })());
});
