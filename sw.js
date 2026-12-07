// Service Worker：程式檔先試網路（3 秒逾時就用快取），大型素材直接用快取
const CACHE = 'mural-play-v3'; // 和 app.js 的 CACHE 一起改

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

const CODE = /\.(html|js|css|json|webmanifest)$|\/$/;

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    if (cached && !CODE.test(new URL(req.url).pathname)) return cached;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3000);
      const res = await fetch(req, { signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok && cached) cache.put(req, res.clone()); // 只更新任務包裡已有的檔案
      return res;
    } catch {
      return cached || new Response('離線中，且此檔案不在任務包裡', { status: 503 });
    }
  })());
});
