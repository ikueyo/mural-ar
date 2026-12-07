// Service Worker：任務包放在固定名稱的快取，更新程式時不必重新下載整包
// - 程式檔（html/js/css/json）：先試網路（3 秒逾時就用快取），所以有網路時一定是最新版
// - 圖片等素材：直接用快取；app 在背景檢查更新時會帶 cache: 'no-cache'，這時改走網路
const CACHE = 'mural-pack';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    // 舊版本的快取（mural-ar-v1、mural-play-v4 之類）：先把內容搬進新的快取，再刪掉，iPad 不用重新下載
    const cache = await caches.open(CACHE);
    for (const k of await caches.keys()) {
      if (k === CACHE || !/^mural-/.test(k)) continue;
      const old = await caches.open(k);
      for (const req of await old.keys()) if (!(await cache.match(req))) await cache.put(req, await old.match(req));
      await caches.delete(k);
    }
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
    const wantFresh = req.cache === 'no-cache' || req.cache === 'reload';
    if (cached && !wantFresh && !CODE.test(new URL(req.url).pathname)) return cached;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), wantFresh ? 15000 : 3000);
      const res = await fetch(req, { signal: ctrl.signal });
      clearTimeout(timer);
      if (res.ok && cached) cache.put(req, res.clone());   // 只更新任務包裡已有的檔案
      return res;
    } catch {
      return cached || new Response('離線中，且此檔案不在任務包裡', { status: 503 });
    }
  })());
});
