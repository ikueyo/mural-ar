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
// 3D 模型也先問伺服器：換了模型（同檔名）才不會一直用快取裡的舊版；沒改過時伺服器只回 304，很快
const FRESH = /\.(glb|gltf)$/;
// 編輯器（含測試模式）一律拿最新檔案，不用任務包快取
async function fromEditor(e) {
  try { const c = e.clientId && await self.clients.get(e.clientId); return !!c && /editor\.html/.test(new URL(c.url).pathname); } catch { return false; }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    const path = new URL(req.url).pathname;
    const editor = await fromEditor(e);
    const wantFresh = editor || req.cache === 'no-cache' || req.cache === 'reload';
    if (cached && !wantFresh && !CODE.test(path) && !FRESH.test(path)) return cached;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), wantFresh ? 15000 : FRESH.test(path) ? 6000 : 3000);
      // no-cache：帶 ETag 去問伺服器，瀏覽器自己的 HTTP 快取（Firebase 預設 1 小時）也不會擋住新版
      const res = await fetch(req, { signal: ctrl.signal, cache: CODE.test(path) || FRESH.test(path) || wantFresh ? 'no-cache' : 'default' });
      clearTimeout(timer);
      if (res.ok && cached) cache.put(req, res.clone());   // 只更新任務包裡已有的檔案
      return res;
    } catch {
      return cached || new Response('離線中，且此檔案不在任務包裡', { status: 503 });
    }
  })());
});
